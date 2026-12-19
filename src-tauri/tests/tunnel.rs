//! Tunnel end to end: a fake relay with the same route behavior as
//! `relay/relay.ts` (prove T, silent join, 1:1 forwarding, nudges, knock
//! expiry) on loopback over `ws://`, two desktops, one transfer through it.

use std::collections::HashMap;
use std::io::Write;
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use tokio::net::TcpListener;
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::handshake::server::Request;
use tokio_tungstenite::tungstenite::Message;
use yon_lib::client::{self, OutFile, SendOutcome, Target, Transport};
use yon_lib::identity::Identity;
use yon_lib::link::remote::{self, room_id, TunnelHooks};
use yon_lib::link::tunnel;
use yon_lib::link::{Link, LinkLimits, CHUNK};
use yon_lib::protocol::{hex, unhex};
use yon_lib::server::{Decision, IncomingRequest, Limits, Receiver, ReceiverUi, RecvOutcome};
use yon_lib::settings::PairedComputer;

/// Half-open knocks: (room, nonce) → (socket id, queue sender).
type KnockMap = HashMap<(String, String), (usize, mpsc::UnboundedSender<Message>)>;

struct TestUi {
    accept: bool,
    asked: AtomicUsize,
    from_tunnel: AtomicBool,
    done: mpsc::UnboundedSender<RecvOutcome>,
}

impl ReceiverUi for TestUi {
    fn ask(&self, _req: IncomingRequest, from_tunnel: bool) -> oneshot::Receiver<Decision> {
        self.asked.fetch_add(1, Ordering::SeqCst);
        self.from_tunnel.store(from_tunnel, Ordering::SeqCst);
        let (tx, rx) = oneshot::channel();
        let _ = tx.send(if self.accept {
            Decision::Accept
        } else {
            Decision::Decline
        });
        rx
    }
    fn progress(&self, _: u64, _: u64, _: u64) {}
    fn finished(&self, _: u64, outcome: RecvOutcome) {
        let _ = self.done.send(outcome);
    }
}

// ---------- the fake relay ----------

#[derive(Default)]
struct Relay {
    /// Tunnel room id → queue senders of registered `/computer` sockets.
    regs: Mutex<HashMap<String, Vec<mpsc::UnboundedSender<Message>>>>,
    /// Half-open knocks: (room, nonce) → (socket id, queue sender).
    knocks: Mutex<KnockMap>,
    /// Joined tunnel sockets: own id → peer queue sender.
    peers: Mutex<HashMap<usize, mpsc::UnboundedSender<Message>>>,
    next_id: AtomicUsize,
    /// Knock expiry, mirroring the relay's `authMs` (short for tests).
    knock_expiry: Duration,
}

async fn run_relay(listener: TcpListener, relay: Arc<Relay>) {
    loop {
        let (tcp, _) = match listener.accept().await {
            Ok(x) => x,
            Err(_) => break,
        };
        let relay = relay.clone();
        tokio::spawn(async move {
            let path = Arc::new(Mutex::new(String::new()));
            let path2 = path.clone();
            // WHY: accept_hdr_async's error type is large by design; the
            // callback can't fail here, so allow the lint on this call.
            #[allow(clippy::result_large_err)]
            let ws = tokio_tungstenite::accept_hdr_async(tcp, move |req: &Request, resp| {
                *path2.lock().unwrap() = req.uri().path().to_string();
                Ok(resp)
            })
            .await;
            let Ok(ws) = ws else { return };
            let path = path.lock().unwrap().clone();
            serve_socket(ws, path, relay).await;
        });
    }
}

/// Serve one socket with the relay's route behavior. Each socket gets a
/// writer task fed through a queue, so other sockets can reach its sink.
async fn serve_socket(
    ws: tokio_tungstenite::WebSocketStream<tokio::net::TcpStream>,
    path: String,
    relay: Arc<Relay>,
) {
    let (mut sink, mut stream) = ws.split();
    let (qtx, mut qrx) = mpsc::unbounded_channel::<Message>();
    let writer = tokio::spawn(async move {
        while let Some(m) = qrx.recv().await {
            if sink.send(m).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });
    let id = relay.next_id.fetch_add(1, Ordering::SeqCst);

    if let Some(rest) = path.strip_prefix("/tunnel/") {
        let Some((room, nonce)) = rest.split_once('/') else {
            return;
        };
        tunnel_socket(id, room, nonce, &mut stream, qtx.clone(), relay).await;
        writer.abort();
        return;
    }
    if path != "/computer" {
        return;
    }
    // Phone room proof first, then `reg <T>` for tunnel rooms.
    let mut proved = false;
    loop {
        let Some(Ok(msg)) = stream.next().await else {
            break;
        };
        match msg {
            Message::Text(t) if !proved => {
                let Some(secret) = unhex::<32>(&t) else { break };
                let _ = qtx.send(Message::Text(room_id(&secret).into()));
                proved = true;
            }
            Message::Text(t) => {
                if let Some(secret_hex) = t.strip_prefix("reg ") {
                    if let Some(secret) = unhex::<32>(secret_hex) {
                        relay
                            .regs
                            .lock()
                            .unwrap()
                            .entry(room_id(&secret))
                            .or_default()
                            .push(qtx.clone());
                    }
                }
            }
            _ => {}
        }
    }
    writer.abort();
}

async fn tunnel_socket(
    id: usize,
    room: &str,
    nonce: &str,
    stream: &mut futures_util::stream::SplitStream<
        tokio_tungstenite::WebSocketStream<tokio::net::TcpStream>,
    >,
    qtx: mpsc::UnboundedSender<Message>,
    relay: Arc<Relay>,
) {
    // A socket that sends binary before both ends proved T is closed — the
    // race the join-credit wire amendment exists for.
    let mut proved = false;
    loop {
        let Some(Ok(msg)) = stream.next().await else {
            break;
        };
        match msg {
            Message::Text(t) if !proved => {
                let Some(secret) = unhex::<32>(&t) else { break };
                if room_id(&secret) != room {
                    break; // bad tunnel secret
                }
                proved = true;
                let knock = relay
                    .knocks
                    .lock()
                    .unwrap()
                    .remove(&(room.to_string(), nonce.to_string()));
                if let Some((knock_id, knock_qtx)) = knock {
                    // Second T-holder with this nonce: join, silently.
                    relay.peers.lock().unwrap().insert(knock_id, qtx.clone());
                    relay.peers.lock().unwrap().insert(id, knock_qtx);
                } else {
                    relay
                        .knocks
                        .lock()
                        .unwrap()
                        .insert((room.to_string(), nonce.to_string()), (id, qtx.clone()));
                    // Nudge every registered desktop of the pair.
                    let regs = relay.regs.lock().unwrap().get(room).cloned();
                    let nudge = Message::Text(format!("tunnel {room} {nonce}").into());
                    for reg in regs.unwrap_or_default() {
                        let _ = reg.send(nudge.clone());
                    }
                    // Expire an unanswered knock like the relay's authMs.
                    let relay2 = relay.clone();
                    let room2 = room.to_string();
                    let nonce2 = nonce.to_string();
                    let qtx2 = qtx.clone();
                    tokio::spawn(async move {
                        tokio::time::sleep(relay2.knock_expiry).await;
                        // The real relay deletes the knock when it expires;
                        // leaving it would let a later knock with the same
                        // nonce join this dead socket instead of filing fresh.
                        let expired = relay2.knocks.lock().unwrap().remove(&(room2, nonce2));
                        if expired.is_some() {
                            let _ = qtx2.send(Message::Close(None));
                        }
                    });
                }
            }
            Message::Binary(_b) if !proved => {
                break; // relay: badAuth close
            }
            Message::Binary(b) => {
                eprintln!("[fake-relay] fwd {} bytes from {}", b.len(), id);
                let peer = relay.peers.lock().unwrap().get(&id).cloned();
                if let Some(peer) = peer {
                    let _ = peer.send(Message::Binary(b));
                }
            }
            _ => {}
        }
    }
    // Hang up the far end like the relay's close handler does.
    let peer = relay.peers.lock().unwrap().remove(&id);
    if let Some(peer) = peer {
        let _ = peer.send(Message::Close(None));
    }
}

// ---------- desktop plumbing ----------

struct Desktop {
    identity: Arc<Identity>,
    fp: String,
    receiver: Arc<Receiver>,
    outcomes: mpsc::UnboundedReceiver<RecvOutcome>,
    ui: Arc<TestUi>,
}

async fn desktop(root: &Path, tag: &str, accept: bool) -> Desktop {
    let identity = Arc::new(Identity::load_or_create(&root.join(format!("id-{tag}"))).unwrap());
    let save_dir = root.join(format!("recv-{tag}"));
    let (tx, outcomes) = mpsc::unbounded_channel();
    let ui = Arc::new(TestUi {
        accept,
        asked: AtomicUsize::new(0),
        from_tunnel: AtomicBool::new(false),
        done: tx,
    });
    let receiver = Receiver::new(
        identity.clone(),
        Arc::new(std::sync::RwLock::new(save_dir)),
        ui.clone(),
        Limits::default(),
    );
    let fp = identity.id_hex();
    Desktop {
        identity,
        fp,
        receiver,
        outcomes,
        ui,
    }
}

/// Run the relay connection (registration + nudges) for a fake desktop.
/// `nonces` must be the registry the desktop's knocks are marked in — the
/// sender passes [`tunnel::global_nonces`] exactly like production code.
fn run_remote(
    d: &Desktop,
    relay_url: &str,
    secret: [u8; 32],
    computers: Vec<PairedComputer>,
    bump: tokio::sync::watch::Receiver<()>,
    nonces: &'static tunnel::NonceRegistry,
) -> tokio::task::JoinHandle<()> {
    let link = Link::new(
        d.receiver.clone(),
        "Test Mac".to_string(),
        LinkLimits::default(),
    );
    let receiver = d.receiver.clone();
    let caps = tokio::sync::watch::channel(false).0;
    let caps_for_hook = caps.clone();
    tokio::spawn(remote::run(
        link,
        relay_url.to_string(),
        secret,
        CHUNK + 64,
        |_| {},
        TunnelHooks {
            secrets: Arc::new(move || vec![hex(&secret)]),
            on_text: Arc::new(move |text| {
                tunnel::handle_relay_text(text, &computers, &receiver, nonces, &caps_for_hook);
            }),
            bump,
            caps,
        },
    ))
}

fn pairing(_my: &Desktop, peer_fp: &str, secret_hex: &str, relay: &str) -> Vec<PairedComputer> {
    vec![PairedComputer {
        id: peer_fp.to_string(),
        name: "peer".into(),
        tunnel_secret: secret_hex.to_string(),
        relay: relay.to_string(),
        created: 0,
    }]
}

fn write_file(root: &Path, name: &str, size: usize) -> PathBuf {
    let path = root.join(name);
    let mut f = std::fs::File::create(&path).unwrap();
    let mut bytes = Vec::with_capacity(size);
    let mut state = 0x1234_5678u32;
    for _ in 0..size {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        bytes.push(state as u8);
    }
    f.write_all(&bytes).unwrap();
    path
}

async fn start_relay() -> (std::net::SocketAddr, Arc<Relay>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let relay = Arc::new(Relay {
        knock_expiry: Duration::from_millis(300),
        ..Default::default()
    });
    tokio::spawn(run_relay(listener, relay.clone()));
    (addr, relay)
}

// ---------- the tests ----------

/// The full walk: knock → nudge → dial → pinned-key TLS handshake over the
/// tunnel → file transfer, against a loopback fake relay mirroring
/// `relay.ts` route behavior. `YON_E2E_RELAY=ws://…` points it at a live
/// relay (`YON_TUNNEL=1 bun relay/relay.ts`) for the real-relay check —
/// both pass; a mid-handshake stall these once showed came from a lost
/// wake in `poll_read`'s old `Notify`-based park, fixed with the
/// waker-slot in `ReadBuf::read_waker`.
#[tokio::test(flavor = "multi_thread")]
async fn transfer_walks_the_tunnel_end_to_end() {
    let root = std::env::temp_dir().join(format!("yon-tunnel-e2e-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    // YON_E2E_RELAY=ws://host:port runs the walk against the REAL relay
    // (`YON_TUNNEL=1 PORT=… bun relay/relay.ts`) instead of the fake — the
    // decisive check for the loopback stall documented above.
    let (relay_url, _relay) = match std::env::var("YON_E2E_RELAY") {
        Ok(url) => (url, None),
        Err(_) => {
            let (addr, relay) = start_relay().await;
            (format!("ws://{addr}"), Some(relay))
        }
    };

    let secret = [0x77u8; 32];
    let secret_hex = hex(&secret);

    let sender = desktop(&root, "send", true).await;
    let mut recv = desktop(&root, "recv", true).await;

    // Both desktops register their pair on the relay (both ends hold T).
    // The sender's knocks mark the global registry, so its session uses it
    // too (own knocks are never dialed — ADR-006); the receiver gets its
    // own, like the separate process it stands in for.
    static RECV_NONCES: LazyLock<tunnel::NonceRegistry> = LazyLock::new(tunnel::NonceRegistry::new);
    let (bump_tx, bump_rx) = tokio::sync::watch::channel(());
    let (_bump_tx2, bump_rx2) = tokio::sync::watch::channel(());
    let sender_task = run_remote(
        &sender,
        &relay_url,
        secret,
        pairing(&sender, &recv.fp, &secret_hex, &relay_url),
        bump_rx,
        tunnel::global_nonces(),
    );
    let recv_task = run_remote(
        &recv,
        &relay_url,
        secret,
        pairing(&recv, &sender.fp, &secret_hex, &relay_url),
        bump_rx2,
        &RECV_NONCES,
    );
    tokio::time::sleep(Duration::from_millis(200)).await;

    // 2.5 MiB: crosses the 1 MiB credit threshold twice.
    let path = write_file(&root, "through-the-tunnel.bin", 2_621_440);
    let file = OutFile {
        path: path.clone(),
        name: "through-the-tunnel.bin".into(),
        size: 2_621_440,
        dir: None,
    };

    let paired = pairing(&sender, &recv.fp, &secret_hex, &relay_url).remove(0);
    let stream = tunnel::knock_and_stream(&paired, &sender.fp)
        .await
        .expect("knock answered");
    let target = Target {
        fingerprint: unhex::<32>(&recv.fp).unwrap(),
        transport: Transport::Tunnel(Box::new(stream)),
    };
    let outcome = client::send(
        &sender.identity,
        "Sender",
        "macos",
        target,
        &[file],
        Arc::new(tokio::sync::Notify::new()),
        &mut |_| {},
    )
    .await;
    assert_eq!(outcome, SendOutcome::Completed, "transfer must complete");

    let saved = tokio::time::timeout(Duration::from_secs(5), recv.outcomes.recv())
        .await
        .expect("receiver finished")
        .expect("outcome sent");
    let RecvOutcome::Completed { saved } = saved else {
        panic!("receiver saw {saved:?}");
    };
    assert_eq!(saved.len(), 1);
    let got = std::fs::read(&saved[0]).unwrap();
    let want = std::fs::read(&path).unwrap();
    assert_eq!(got, want);
    assert_eq!(recv.ui.asked.load(Ordering::SeqCst), 1);
    assert!(
        recv.ui.from_tunnel.load(Ordering::SeqCst),
        "dialog must know it came over a tunnel"
    );

    sender_task.abort();
    recv_task.abort();
    drop(bump_tx);
    let _ = std::fs::remove_dir_all(&root);
}

#[tokio::test(flavor = "multi_thread")]
async fn knock_expires_when_nobody_answers() {
    let root = std::env::temp_dir().join(format!("yon-tunnel-exp-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let (addr, _relay) = start_relay().await;
    let relay_url = format!("ws://{addr}");

    let secret = [0x66u8; 32];
    let secret_hex = hex(&secret);
    let sender = desktop(&root, "send", true).await;
    // Nobody is registered: the knock is filed but never answered. The
    // knock-and-wait retries twice on no-answer (the peer's registration
    // race), so the deadline covers all three attempts.
    let paired = pairing(
        &sender,
        "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        &secret_hex,
        &relay_url,
    )
    .remove(0);
    let result = tokio::time::timeout(
        Duration::from_secs(10),
        tunnel::knock_and_stream(&paired, &sender.fp),
    )
    .await
    .expect("knock resolves inside the join wait");
    let Err(err) = result else {
        panic!("unanswered knock must fail");
    };
    assert!(err.contains("didn't answer"), "got: {err}");

    let _ = std::fs::remove_dir_all(&root);
}
