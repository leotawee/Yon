//! Desktop ↔ desktop tunnel over the Yon Link relay (ADR-006).
//!
//! Inside a relay tunnel the two desktops run the same mutual-TLS transfer
//! protocol they run on the LAN; the relay only ever sees sealed bytes. This
//! module is the byte pipe: [`TunnelStream`] turns one WebSocket into an
//! ordered byte stream with credit-window flow control, so the pinned-key
//! TLS handshake and the transfer run over it unchanged.
//!
//! # Wire contract between the two desktops
//!
//! The relay forwards binary frames unchanged, both directions, 1:1. Every
//! frame is `[kind u8][payload]`:
//!
//! - kind 0 — data: TLS record bytes, opaque;
//! - kind 1 — credit: u32 BE, bytes the sender may *additionally* send.
//!
//! A sender keeps its unacked in-flight bytes under `WINDOW` (8 MiB); a
//! receiver grants `CREDIT_EVERY` (1 MiB) once consumed. A WebSocket close
//! is the end of the stream — cancel and "sender gone" detection rely on it.
//!
//! # Join signal (wire amendment, 2026-12-19)
//!
//! The relay closes any tunnel socket that sends a *binary* frame before
//! both ends have proved T and been joined (`peer` still unset). The sender
//! speaks first (TLS ClientHello), so a naive sender races the join and its
//! knock dies with `badAuth`. Therefore:
//!
//! - **the joiner's first frame MUST be a credit granting the full window**,
//!   sent right after its proof (its proof is what made the relay join the
//!   two ends, so the frame can only be forwarded after the join);
//! - **the knocker MUST NOT send data until the first frame arrives** —
//!   ≤ 5 s (the relay hangs up an unanswered knock after `authMs`, which
//!   surfaces here as EOF), and the wait is capped at `JOIN_WAIT`.
//!
//! Both sides grant the full window on join, in both directions: the joiner
//! also writes protocol frames (accept/decline/done/cancel) and needs an
//! initial window from the knocker. Initial credits are ordinary credits;
//! the accounting rule (grant per `CREDIT_EVERY` consumed) is unchanged.

use std::collections::{HashMap, VecDeque};
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::pin::{pin, Pin};
use std::sync::{Arc, LazyLock, Mutex};
use std::task::{ready, Context, Poll, Waker};
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use std::future::Future;
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf as IoReadBuf};
use tokio::sync::{mpsc, oneshot, Notify};
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;

use super::remote::{connect_at, room_id, Ws};
use crate::protocol::{hex, unhex};
use crate::server::Receiver;
use crate::settings::PairedComputer;

/// Send window: unacked bytes in flight stay under this (ADR-006: 4–8 MiB).
pub(crate) const WINDOW: u64 = 8 * 1024 * 1024;
/// Grant credits once this much has been consumed since the last grant.
pub(crate) const CREDIT_EVERY: u64 = 1024 * 1024;
/// One data frame stays far under the relay's max frame (1 MiB + 4096).
const MAX_DATA: usize = 64 * 1024;
/// Bytes buffered before the tunnel is dropped as broken — only reachable
/// when the peer ignores credits (both ends run this code, so normally not).
const READ_BUFFER_CAP: usize = (WINDOW as usize) * 2;
/// Cap on the knocker's wait for the peer to dial; the relay closes an
/// unanswered knock after `authMs` (5 s) well inside this.
const JOIN_WAIT: Duration = Duration::from_secs(15);
/// How long a nonce stays marked as ours / handled — past any relay knock
/// expiry (`authMs`), so a late duplicate can't loop back into a dial.
const NONCE_TTL: Duration = Duration::from_secs(60);
/// Keep-alives independent of the TLS reader, as on the phone-room socket.
const PING_EVERY: Duration = Duration::from_secs(25);

const KIND_DATA: u8 = 0;
const KIND_CREDIT: u8 = 1;

/// The relay's tunnel close codes and how they read in the UI (ADR-006
/// Decision 7) — honest reasons, never raw close codes.
const CLOSE_QUOTA: u16 = 4010;
const QUOTA_MSG: &str = "The relay's tunnel size limit stopped this transfer (self-host a relay or ask the operator to raise the quota)";
const BUDGET_MSG: &str = "The relay's daily tunnel budget is exhausted. Try again later or self-host a relay.";
const OFFLINE_MSG: &str = "The other computer isn't reachable through the relay right now";
const UNSUPPORTED_MSG: &str = "This relay doesn't support tunnels. Ask its operator to enable YON_TUNNEL, or self-host a relay.";

/// One tunnel frame: data bytes, or a credit granting `Credit` further bytes.
enum Kind<'a> {
    Data(&'a [u8]),
    Credit(u32),
}

fn data_frame(payload: &[u8]) -> Vec<u8> {
    let mut f = Vec::with_capacity(payload.len() + 1);
    f.push(KIND_DATA);
    f.extend_from_slice(payload);
    f
}

fn credit_frame(extra: u32) -> Vec<u8> {
    let mut f = [0u8; 5];
    f[0] = KIND_CREDIT;
    f[1..].copy_from_slice(&extra.to_be_bytes());
    f.to_vec()
}

/// Decodes one tunnel frame. `None` for anything malformed.
fn parse_frame(frame: &[u8]) -> Option<Kind<'_>> {
    match frame.first()? {
        &KIND_DATA => Some(Kind::Data(&frame[1..])),
        &KIND_CREDIT => Some(Kind::Credit(u32::from_be_bytes(
            frame[1..].try_into().ok()?,
        ))),
        _ => None,
    }
}

/// Read-side credit accounting: grant once `CREDIT_EVERY` has been consumed
/// since the last grant, for exactly the consumed delta.
struct Credits {
    consumed: u64,
    granted: u64,
}

impl Credits {
    fn new() -> Self {
        Self { consumed: 0, granted: 0 }
    }

    fn consumed(&mut self, n: usize) -> Option<u32> {
        self.consumed += n as u64;
        let due = self.consumed - self.granted;
        (due >= CREDIT_EVERY).then(|| {
            self.granted = self.consumed;
            due.min(u32::MAX as u64) as u32
        })
    }
}

type Nonces = Mutex<HashMap<[u8; 8], Instant>>;

/// One desktop's nudge bookkeeping: the nonces it generated (its own knocks,
/// never dialed — ADR-006) and the nudges it already dialed (one dial per
/// nudge, ever). Marks outlive any relay knock expiry so a late duplicate
/// can't loop back into a dial. Production Yon is one instance per process
/// and uses [`global_nonces`]; the fake-relay test gives each fake desktop
/// its own registry.
pub struct NonceRegistry {
    ours: Nonces,
    handled: Nonces,
}

impl Default for NonceRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl NonceRegistry {
    pub fn new() -> Self {
        Self {
            ours: Mutex::new(HashMap::new()),
            handled: Mutex::new(HashMap::new()),
        }
    }

    pub fn mark_ours(&self, nonce: [u8; 8]) {
        self.ours.lock().expect("lock").insert(nonce, Instant::now());
    }

    pub fn is_ours(&self, nonce: &[u8; 8]) -> bool {
        let mut m = self.ours.lock().expect("lock");
        prune(&mut m);
        m.contains_key(nonce)
    }

    /// True the first time a nonce is seen: one dial per nudge, ever.
    pub fn mark_handled(&self, nonce: [u8; 8]) -> bool {
        let mut m = self.handled.lock().expect("lock");
        prune(&mut m);
        m.insert(nonce, Instant::now()).is_none()
    }
}

fn prune(m: &mut HashMap<[u8; 8], Instant>) {
    let now = Instant::now();
    m.retain(|_, seen| now.duration_since(*seen) < NONCE_TTL);
}

/// This process's registry: production Yon runs one instance per process,
/// so the process-wide registry is the desktop's.
pub fn global_nonces() -> &'static NonceRegistry {
    static G: LazyLock<NonceRegistry> = LazyLock::new(NonceRegistry::new);
    &G
}

/// `tunnel <room:64hex> <nonce:16hex>` — the relay's nudge text.
fn parse_nudge(text: &str) -> Option<(String, String)> {
    let rest = text.strip_prefix("tunnel ")?;
    let (room, nonce) = rest.split_once(' ')?;
    let hexish = |s: &str| s.bytes().all(|b| b.is_ascii_hexdigit());
    (room.len() == 64 && nonce.len() == 16 && hexish(room) && hexish(nonce))
        .then(|| (room.to_ascii_lowercase(), nonce.to_ascii_lowercase()))
}

/// `caps tunnels=1|0` — the relay's capability frame, sent right after the
/// room confirmation so desktops know whether this relay can serve tunnels
/// at all (one without YON_TUNNEL answers 501 to every knock).
pub fn parse_caps(text: &str) -> Option<bool> {
    let enabled = text.strip_prefix("caps tunnels=")?;
    match enabled {
        "1" => Some(true),
        "0" => Some(false),
        _ => None,
    }
}

/// Tunnel peers have no IP. Each paired computer gets its own address in
/// 241.0.0.0/8 (reserved, never on a LAN) from the low 24 bits of its
/// fingerprint — the same trick as the phone pseudo range (240/4,
/// `remote.rs::pseudo_ip`) but in a disjoint octet, so the shared
/// decline-cooldown map never maps a tunnel peer onto a phone, and a tunnel
/// peer's cooldown key survives reconnects (ADR-006: cooldowns key on the
/// device, not the address).
pub fn pseudo_ip_for(fp_hex: &str) -> Ipv4Addr {
    let low = unhex::<32>(fp_hex)
        .map(|fp| u32::from_be_bytes([fp[28], fp[29], fp[30], fp[31]]) & 0x00FF_FFFF)
        .unwrap_or(0);
    Ipv4Addr::from(0xF100_0000 | low)
}

// ---------- the byte pipe ----------

/// State shared between the WS reader/writer tasks and the poll functions.
struct Shared {
    /// Bytes arrived from the peer, waiting for the TLS layer to read.
    buf: Mutex<ReadBuf>,
    /// Bytes the peer still lets us send, paced by its credit frames.
    window: Mutex<SenderWindow>,
    /// First transport-level failure, surfaced on the next read or write.
    err: Mutex<Option<String>>,
}

struct ReadBuf {
    /// Whole frames from the peer, drained front-first (no large memmove).
    chunks: VecDeque<Vec<u8>>,
    /// Sum of the chunk lengths, kept so the cap check stays O(1).
    len: usize,
    credits: Credits,
    /// The peer's first frame arrived: the relay has joined the two ends.
    joined: bool,
    /// The peer (or relay) closed the tunnel: EOF once drained.
    eof: bool,
    /// The reader's poll waker, stored under this same lock while it waits
    /// for bytes. Registered in the critical section that saw an empty
    /// buffer, so a push either lands before the check (and gets drained)
    /// or after (and takes the waker) — a wake can never slip between.
    read_waker: Option<Waker>,
}

struct SenderWindow {
    left: u64,
    waker: Option<Waker>,
}

/// Queued for the WS writer, FIFO. `Data` carries the payload without the
/// kind byte; `Flush`/`Close` are barriers so "flushed" means "on the wire",
/// keeping TLS records and the close frame in order.
enum Out {
    Data(Vec<u8>),
    Flush(oneshot::Sender<Result<(), String>>),
    Close(oneshot::Sender<Result<(), String>>),
}

/// One end of a relay tunnel as a plain byte stream. Created by
/// [`knock_and_stream`] (sender) or a nudge dial (receiver, via
/// [`handle_relay_text`]); the transfer protocol's TLS handshake runs over
/// it unchanged. One background task owns the whole WebSocket and talks to
/// the poll functions through channels, so a stalled consumer
/// back-pressures at the window instead of buffering without bound.
pub struct TunnelStream {
    shared: Arc<Shared>,
    /// Data / flush / close commands, FIFO to the WS writer. Unbounded, but
    /// the credit window bounds the data in it: `poll_write` only hands out
    /// bytes the peer still allows, and those come back only as the peer
    /// consumes what already went through.
    out: mpsc::UnboundedSender<Out>,
    /// Credit frames to the peer. Separate from `out` so a full data queue
    /// can never starve flow control.
    credits: mpsc::UnboundedSender<u32>,
    /// Signalled when bytes arrive, the peer joins, or the tunnel closes.
    read_signal: Arc<Notify>,
    flush: Option<oneshot::Receiver<Result<(), String>>>,
    close: Option<oneshot::Receiver<Result<(), String>>>,
    closed: bool,
    task: tokio::task::JoinHandle<()>,
}

impl TunnelStream {
    /// Takes over an authenticated WebSocket (T proven) and runs the tunnel
    /// framing over it.
    fn open(mut ws: Ws) -> Self {
        let shared = Arc::new(Shared {
            buf: Mutex::new(ReadBuf {
                chunks: VecDeque::new(),
                len: 0,
                credits: Credits::new(),
                joined: false,
                eof: false,
                read_waker: None,
            }),
            window: Mutex::new(SenderWindow { left: 0, waker: None }),
            err: Mutex::new(None),
        });
        let (out_tx, mut out_rx) = mpsc::unbounded_channel();
        let (credit_tx, mut credit_rx) = mpsc::unbounded_channel();
        let read_signal = Arc::new(Notify::new());

        // One task owns the whole WebSocket and drives both directions, so
        // the send and receive halves of the TLS stream never race for the
        // socket's wakers (a split tungstenite sink/stream proved lossy
        // under concurrent bidirectional traffic).
        let t_shared = shared.clone();
        let t_signal = read_signal.clone();
        let task = tokio::spawn(async move {
            let mut ping = tokio::time::interval(PING_EVERY);
            loop {
                // Inbound and outbound share one loop, so neither half of the
                // TLS stream can starve the other for socket attention.
                tokio::select! {
                    out = out_rx.recv() => match out {
                        Some(Out::Data(d)) => {
                            if ws.send(Message::Binary(data_frame(&d).into()))
                                .await
                                .is_err()
                            {
                                *t_shared.err.lock().expect("lock") =
                                    Some("tunnel closed".into());
                                break;
                            }
                        }
                        // WHY barriers: poll_flush must mean "every queued byte
                        // is on the wire", so TLS records and the close frame
                        // keep their order through the relay.
                        Some(Out::Flush(ack)) => {
                            let _ = ack.send(ws.flush().await.map_err(|e| e.to_string()));
                        }
                        Some(Out::Close(ack)) => {
                            let _ = ack.send(ws.close(None).await.map_err(|e| e.to_string()));
                            break;
                        }
                        None => break,
                    },
                    extra = credit_rx.recv() => match extra {
                        Some(n) => {
                            if ws.send(Message::Binary(credit_frame(n).into()))
                                .await
                                .is_err()
                            {
                                *t_shared.err.lock().expect("lock") =
                                    Some("tunnel closed".into());
                                break;
                            }
                        }
                        None => break,
                    },
                    // Keep-alives independent of the TLS reader (ADR-006):
                    // the peer's "sender gone" detection must not trip while
                    // a dialog waits or a big file is hashed.
                    _ = ping.tick() => {
                        if ws.send(Message::Ping(Vec::new().into())).await.is_err() {
                            *t_shared.err.lock().expect("lock") =
                                Some("tunnel closed".into());
                            break;
                        }
                    }
                    inbound = ws.next() => match inbound {
                        // ANY inbound frame proves the relay joined the two
                        // ends (the joiner's first act is granting the window)
                        // and tells the knocker's wait (see `joined`). Outbound
                        // sends must never mark it: the knocker's own ping or
                        // credit would release its wait before the peer dialled,
                        // and its ClientHello would race the relay's
                        // binary-before-join close.
                        Some(Ok(Message::Binary(b))) => {
                            let mut jbuf = t_shared.buf.lock().expect("lock");
                            let joined_before = jbuf.joined;
                            jbuf.joined = true;
                            drop(jbuf);
                            if !joined_before {
                                t_signal.notify_one();
                            }
                            match parse_frame(&b) {
                            Some(Kind::Data(d)) => {
                                let mut buf = t_shared.buf.lock().expect("lock");
                                if buf.len + d.len() > READ_BUFFER_CAP {
                                    buf.read_waker = None; // dropped with the tunnel
                                    drop(buf);
                                    *t_shared.err.lock().expect("lock") = Some(
                                        "tunnel peer ignored flow control".into(),
                                    );
                                    break;
                                }
                                buf.len += d.len();
                                buf.chunks.push_back(d.to_vec());
                                // Same critical section as the push: the
                                // reader either drained this frame or holds
                                // the waker it needs to come back for it.
                                if let Some(w) = buf.read_waker.take() {
                                    w.wake();
                                }
                                drop(buf);
                            }
                                Some(Kind::Credit(extra)) => {
                                    let mut w = t_shared.window.lock().expect("lock");
                                    w.left += extra as u64;
                                    if let Some(waker) = w.waker.take() {
                                        waker.wake();
                                    }
                                }
                            None => {
                                *t_shared.err.lock().expect("lock") =
                                    Some("malformed tunnel frame".into());
                                t_shared.buf.lock().expect("lock").read_waker = None;
                                break;
                            }
                            }
                        }
                        // Pings and pongs are transport-level; the only text a
                        // tunnel socket ever carries is the T proof, which the
                        // relay consumes before joining.
                        Some(Ok(Message::Close(frame))) => {
                            // The relay's tunnel-quota close (ADR-006 Decision
                            // 7) is a reason, not just a broken pipe.
                            if frame.is_some_and(|f| u16::from(f.code) == CLOSE_QUOTA) {
                                *t_shared.err.lock().expect("lock") =
                                    Some(QUOTA_MSG.to_string());
                            }
                            break;
                        }
                        Some(Ok(_)) => {}
                        Some(Err(e)) => {
                            *t_shared.err.lock().expect("lock") =
                                Some(format!("tunnel closed: {e}"));
                            break;
                        }
                        None => break,
                    },
                }
            }
            let mut buf = t_shared.buf.lock().expect("lock");
            buf.eof = true;
            // Wake both waiters: the TLS reader parked in poll_read (waker
            // slot) and the knocker's join wait (notify).
            let w = buf.read_waker.take();
            drop(buf);
            if let Some(w) = w {
                w.wake();
            }
            t_signal.notify_one();
        });


        Self {
            shared,
            out: out_tx,
            credits: credit_tx,
            read_signal,
            flush: None,
            close: None,
            closed: false,
            task,
        }
    }

    /// Announce our send window to the peer. The joiner sends this right
    /// after its proof; the knocker once the peer's first frame arrives.
    fn grant_initial(&self) {
        let _ = self.credits.send(WINDOW.min(u32::MAX as u64) as u32);
    }

    /// Knocker side: wait for the peer's first frame — the proof that the
    /// relay joined the two ends and the tunnel may carry data. The relay
    /// hangs up an unanswered knock after `authMs`, which surfaces as EOF.
    async fn joined(&self) -> Result<(), String> {
        timeout(JOIN_WAIT, async {
            loop {
                {
                    let buf = self.shared.buf.lock().expect("lock");
                    if buf.joined {
                        return Ok::<(), String>(());
                    }
                    if buf.eof {
                        return Err("the other computer didn't answer the tunnel".to_string());
                    }
                }
                if let Some(e) = self.shared.err.lock().expect("lock").clone() {
                    return Err(e);
                }
                self.read_signal.notified().await;
            }
        })
        .await
        .unwrap_or_else(|_| Err("the other computer didn't answer the tunnel".to_string()))
    }
}

impl Drop for TunnelStream {
    fn drop(&mut self) {
        // No graceful hang-up here, on purpose: the normal completion path
        // already closed the socket through `poll_shutdown` (the receiver
        // shuts down after Done, and after a Cancel). Anything reaching
        // Drop mid-flight is a cancel, and an abrupt socket close matches
        // the LAN path's RST: the relay turns it into a peer-gone close for
        // the far end, which the peer reads as end of stream.
        self.task.abort();
    }
}

impl AsyncRead for TunnelStream {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut IoReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let this = self.get_mut();
        if let Some(e) = this.shared.err.lock().expect("lock").clone() {
            return Poll::Ready(Err(io::Error::new(io::ErrorKind::ConnectionReset, e)));
        }
        let grant;
        {
            let mut b = this.shared.buf.lock().expect("lock");
            let mut n = 0usize;
            while n < buf.remaining() {
                let Some(chunk) = b.chunks.front_mut() else {
                    break;
                };
                let take = chunk.len().min(buf.remaining() - n);
                buf.put_slice(&chunk[..take]);
                chunk.drain(..take);
                if chunk.is_empty() {
                    b.chunks.pop_front();
                }
                n += take;
            }
            if n > 0 {
                b.len -= n;
                grant = b.credits.consumed(n);
            } else if b.eof {
                return Poll::Ready(Ok(()));
            } else {
                // Park under the same lock that guards the buffer: a push
                // either landed before this check (and was drained) or takes
                // the waker on its way in — a wake can never slip between
                // check and registration. (A fresh `Notify::notified()` per
                // poll loses its waiter on drop and lost wakes with it.)
                b.read_waker = Some(cx.waker().clone());
                return Poll::Pending;
            }
        }
        if let Some(extra) = grant {
            let _ = this.credits.send(extra);
        }
        Poll::Ready(Ok(()))
    }
}

impl AsyncWrite for TunnelStream {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        let this = self.get_mut();
        if let Some(e) = this.shared.err.lock().expect("lock").clone() {
            return Poll::Ready(Err(io::Error::new(io::ErrorKind::ConnectionReset, e)));
        }
        let n = {
            let mut w = this.shared.window.lock().expect("lock");
            if w.left == 0 {
                // Paced by the peer's credits: stay under its window.
                w.waker = Some(cx.waker().clone());
                return Poll::Pending;
            }
            let n = buf.len().min(MAX_DATA).min(w.left as usize);
            w.left -= n as u64;
            n
        };
        if this.out.send(Out::Data(buf[..n].to_vec())).is_err() {
            // The writer task is gone; it set the shared error unless we
            // are mid-drop — either way, surface the break.
            *this.shared.err.lock().expect("lock") =
                Some("tunnel closed".to_string());
            return Poll::Ready(Err(io::Error::new(
                io::ErrorKind::ConnectionReset,
                "tunnel closed",
            )));
        }
        Poll::Ready(Ok(n))
    }

    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        let this = self.get_mut();
        loop {
            if let Some(rx) = &mut this.flush {
                match Pin::new(rx).poll(cx) {
                    Poll::Ready(Ok(Ok(()))) => {
                        this.flush = None;
                        return Poll::Ready(Ok(()));
                    }
                    Poll::Ready(Ok(Err(e))) => {
                        this.flush = None;
                        return Poll::Ready(Err(io::Error::new(
                            io::ErrorKind::ConnectionReset,
                            e,
                        )));
                    }
                    Poll::Ready(Err(_)) => {
                        this.flush = None;
                        return Poll::Ready(Err(io::Error::new(
                            io::ErrorKind::ConnectionReset,
                            "tunnel closed",
                        )));
                    }
                    Poll::Pending => return Poll::Pending,
                }
            }
            let (tx, rx) = oneshot::channel();
            this.out
                .send(Out::Flush(tx))
                .map_err(|_| {
                    io::Error::new(io::ErrorKind::ConnectionReset, "tunnel closed")
                })?;
            this.flush = Some(rx);
            // Loop: poll the barrier now so its waker is registered.
        }
    }

    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        let this = self.get_mut();
        if this.closed {
            return Poll::Ready(Ok(()));
        }
        loop {
            if let Some(rx) = &mut this.close {
                match Pin::new(rx).poll(cx) {
                    Poll::Ready(Ok(Ok(()))) => {
                        this.closed = true;
                        this.close = None;
                        return Poll::Ready(Ok(()));
                    }
                    Poll::Ready(Ok(Err(e))) => {
                        this.close = None;
                        return Poll::Ready(Err(io::Error::new(
                            io::ErrorKind::ConnectionReset,
                            e,
                        )));
                    }
                    Poll::Ready(Err(_)) => {
                        this.close = None;
                        return Poll::Ready(Err(io::Error::new(
                            io::ErrorKind::ConnectionReset,
                            "tunnel closed",
                        )));
                    }
                    Poll::Pending => return Poll::Pending,
                }
            }
            // Every TLS record queued so far (e.g. the Done frame) is on the
            // wire before the close frame is sent.
            ready!(Pin::new(&mut *this).poll_flush(cx))?;
            let (tx, rx) = oneshot::channel();
            this.out
                .send(Out::Close(tx))
                .map_err(|_| {
                    io::Error::new(io::ErrorKind::ConnectionReset, "tunnel closed")
                })?;
            this.close = Some(rx);
            // Loop: poll the ack now so its waker is registered.
        }
    }
}

// ---------- knocking and nudges ----------

/// Dial a tunnel URL and prove T as the first message (ADR-006). `knock`
/// opens a fresh knock (sender side) and waits for the peer to join;
/// otherwise we are answering a nudge and the relay just joined the ends,
/// so our first frame goes out immediately.
async fn dial_tunnel(
    relay: &str,
    room: &str,
    nonce: &str,
    secret: &[u8; 32],
    knock: bool,
) -> Result<TunnelStream, String> {
    // Relay refusals read as reasons, not HTTP/close codes (Decision 7).
    let mut ws = match connect_at(relay, &format!("/tunnel/{room}/{nonce}")).await {
        Ok(ws) => ws,
        Err(e) if e.contains("501") => return Err(UNSUPPORTED_MSG.into()),
        Err(e) if e.contains("429") => return Err(BUDGET_MSG.into()),
        Err(e) if e.contains("404") => return Err(OFFLINE_MSG.into()),
        Err(e) => return Err(e),
    };
    ws.send(Message::Text(hex(secret).into()))
        .await
        .map_err(|e| format!("relay tunnel: {e}"))?;
    let stream = TunnelStream::open(ws);
    if knock {
        stream.joined().await?;
    }
    stream.grant_initial();
    Ok(stream)
}

/// Open a tunnel to a paired computer: dial
/// `<relay>/tunnel/<SHA-256(T)>/<nonce>` with a fresh CSPRNG nonce and prove
/// T (ADR-006). The returned stream is ready for the pinned-key TLS
/// handshake of a transfer.
pub async fn knock_and_stream(
    paired: &PairedComputer,
    my_fp_hex: &str,
) -> Result<TunnelStream, String> {
    if paired.id == my_fp_hex {
        return Err("That pairing record lists this computer".into());
    }
    let secret = unhex::<32>(&paired.tunnel_secret)
        .ok_or("That pairing record is corrupt — pair the computers again")?;
    if paired.relay.is_empty() {
        return Err(
            "That pairing has no relay — pair the computers again with \"Reach from anywhere\" on"
                .into(),
        );
    }
    use ring::rand::{SecureRandom, SystemRandom};
    let mut nonce = [0u8; 8];
    SystemRandom::new()
        .fill(&mut nonce)
        .map_err(|_| "Couldn't create a tunnel nonce".to_string())?;
    global_nonces().mark_ours(nonce);
    let room = room_id(&secret);
    let nonce_hex = hex(&nonce);
    let mut last = dial_tunnel(&paired.relay, &room, &nonce_hex, &secret, true).await;
    // WHY the retries: the nudge goes to the desktops registered at knock
    // time, and the peer's registration can land a beat later (fresh
    // pairing, reconnecting session) — its dial then misses the knock and
    // the relay expires it. A peer that answered would never say this, so
    // only the no-answer error retries; every real refusal fails fast.
    for _ in 0..2 {
        if !matches!(&last, Err(e) if e.contains("didn't answer")) {
            return last;
        }
        tokio::time::sleep(Duration::from_millis(600)).await;
        last = dial_tunnel(&paired.relay, &room, &nonce_hex, &secret, true).await;
    }
    last
}

/// A text frame arrived on our `/computer` relay socket. Only tunnel nudges
/// matter (`tunnel <room> <nonce>`, sent by the relay to every registered
/// desktop of a pair): dial the tunnel, prove T, and hand the byte pipe to
/// `receiver.serve_stream`. A nudge whose nonce we generated is our own
/// knock — never dialed (ADR-006).
pub fn handle_relay_text(
    text: &str,
    computers: &[PairedComputer],
    receiver: &Arc<Receiver>,
    nonces: &NonceRegistry,
    caps: &tokio::sync::watch::Sender<bool>,
) {
    // The capability frame rides the same socket as nudges and refreshes on
    // every (re)connect; the UI reads the current value, never a stream.
    if let Some(supported) = parse_caps(text) {
        let _ = caps.send(supported);
        return;
    }
    let Some((room, nonce)) = parse_nudge(text) else {
        return;
    };
    let Some(nonce_bytes) = unhex::<8>(&nonce) else {
        return;
    };
    // A desktop never dials a nudge whose nonce it generated — this is our
    // own knock coming back (ADR-006).
    if nonces.is_ours(&nonce_bytes) || !nonces.mark_handled(nonce_bytes) {
        return;
    }
    let Some(computer) = computers.iter().find(|c| {
        unhex::<32>(&c.tunnel_secret).is_some_and(|s| room_id(&s) == room)
    }) else {
        return;
    };
    let Some(secret) = unhex::<32>(&computer.tunnel_secret) else {
        return;
    };
    if computer.relay.is_empty() {
        eprintln!("[yon] tunnel nudge for a pairing without a relay");
        return;
    }
    let (relay, peer_fp) = (computer.relay.clone(), computer.id.clone());
    let receiver = receiver.clone();
    tokio::spawn(async move {
        match dial_tunnel(&relay, &room, &nonce, &secret, false).await {
            Ok(stream) => {
                let addr = SocketAddr::new(IpAddr::V4(pseudo_ip_for(&peer_fp)), 0);
                if let Err(e) = receiver.serve_stream(stream, addr, true).await {
                    let short = &peer_fp[..peer_fp.len().min(16)];
                    eprintln!("[yon] tunnel transfer from {short}… ended: {e}");
                }
            }
            Err(e) => eprintln!("[yon] tunnel dial for a paired computer failed: {e}"),
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    // --- framing ---

    #[test]
    fn frame_roundtrip() {
        let payload: Vec<u8> = (0..500u32).map(|i| (i % 251) as u8).collect();
        let frame = data_frame(&payload);
        assert_eq!(frame[0], 0);
        match parse_frame(&frame) {
            Some(Kind::Data(d)) => assert_eq!(d, payload.as_slice()),
            _ => panic!("data frame did not round-trip"),
        }
    }

    #[test]
    fn credit_roundtrip_and_rejects() {
        let frame = credit_frame(4 * 1024 * 1024);
        assert_eq!(frame[0], 1);
        assert_eq!(frame.len(), 5);
        assert!(matches!(parse_frame(&frame), Some(Kind::Credit(n)) if n == 4 * 1024 * 1024));
        // Empty data frame is legal (kind byte only).
        assert!(matches!(parse_frame(&[0]), Some(Kind::Data(d)) if d.is_empty()));
        // Credit payloads must be exactly u32.
        assert!(parse_frame(&[1]).is_none());
        assert!(parse_frame(&[1, 0, 0]).is_none());
        assert!(parse_frame(&[1, 0, 0, 0, 0, 9]).is_none());
        // Unknown kinds and garbage are rejected.
        assert!(parse_frame(&[2, 1, 2, 3]).is_none());
        assert!(parse_frame(&[]).is_none());
        assert!(parse_frame(&[255]).is_none());
    }

    // --- credit accounting ---

    #[test]
    fn credits_grant_per_mebibyte_consumed() {
        let mut c = Credits::new();
        assert_eq!(c.consumed(CREDIT_EVERY as usize - 1), None);
        assert_eq!(c.consumed(1), Some(CREDIT_EVERY as u32));
        assert_eq!(c.consumed(0), None);
        assert_eq!(c.consumed(CREDIT_EVERY as usize), Some(CREDIT_EVERY as u32));
        // Below the threshold after a grant: deltas accumulate until the
        // threshold, then the whole delta is due at once.
        assert_eq!(c.consumed(512 * 1024), None);
        assert_eq!(c.consumed(512 * 1024 + 1), Some(1024 * 1024 + 1));
    }

    #[test]
    fn credits_survive_large_transfers() {
        // A multi-GiB transfer must keep granting, delta by delta.
        let mut c = Credits::new();
        let mut granted = 0u64;
        let mut grants = 0;
        for _ in 0..10_000 {
            if let Some(due) = c.consumed(123_457) {
                granted += due as u64;
                grants += 1;
            }
        }
        // Everything but the last sub-threshold remainder was granted.
        let consumed = 10_000u64 * 123_457;
        assert!(granted <= consumed);
        assert!(consumed - granted < CREDIT_EVERY);
        assert!(grants > 1_000);
    }

    // --- nudges ---

    #[test]
    fn parses_nudges_only() {
        let room = "a".repeat(64);
        let nonce = "0123456789abcdef";
        assert_eq!(
            parse_nudge(&format!("tunnel {room} {nonce}")),
            Some((room.clone(), nonce.into()))
        );
        assert_eq!(parse_nudge("tunnel short n"), None);
        assert_eq!(parse_nudge("reg aabbccdd"), None);
        assert_eq!(parse_nudge("tunnel"), None);
        // The relay confirms the phone room as text: not a nudge.
        assert_eq!(parse_nudge(&"b".repeat(64)), None);
    }

    #[test]
    fn own_nonce_is_ignored() {
        let r = NonceRegistry::new();
        let nonce = [0x5au8; 8];
        r.mark_ours(nonce);
        assert!(r.is_ours(&nonce));
        let other = [0xa5u8; 8];
        assert!(!r.is_ours(&other));
        // First sighting of a nudge is acted on, the second never is.
        let nudge = [0x11u8; 8];
        assert!(r.mark_handled(nudge));
        assert!(!r.mark_handled(nudge));
    }

    // --- pseudo IPs ---

    #[test]
    fn pseudo_ip_is_stable_and_disjoint_from_phones() {
        let fp = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        let ip = pseudo_ip_for(fp);
        assert_eq!(ip.octets()[0], 241); // first octet exactly 241
        // Low 24 bits of the fingerprint: last four bytes are 89 ab cd ef.
        let expected = 0xF100_0000u32 | 0x00AB_CDEF;
        assert_eq!(u32::from(ip), expected);
        // Same fingerprint, same address (cooldown keys survive reconnects).
        assert_eq!(pseudo_ip_for(&fp.to_uppercase()), ip);
        // Phones live in 240/4 (`remote.rs::pseudo_ip`): never overlapping.
        for i in 0..64u32 {
            let phone = Ipv4Addr::from(0xF000_0000 | i);
            assert_ne!(pseudo_ip_for(fp), phone);
            assert_ne!(pseudo_ip_for(fp).octets()[0], phone.octets()[0]);
        }
        // A malformed fingerprint still lands in the tunnel range.
        assert_eq!(pseudo_ip_for("nothex").octets()[0], 241);
    }

    #[test]
    fn nonce_marks_expire() {
        let r = NonceRegistry::new();
        let nonce = [0x77u8; 8];
        r.mark_ours(nonce);
        // Age the entry past NONCE_TTL.
        r.ours
            .lock()
            .expect("lock")
            .insert(nonce, Instant::now() - NONCE_TTL - Duration::from_secs(1));
        assert!(!r.is_ours(&nonce));
    }
}
