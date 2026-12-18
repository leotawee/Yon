# ADR-006: Desktop ↔ desktop across networks through a blind tunnel on the Yon Link relay

**Status:** Accepted (2026-12-19)
**Date:** 2026-12-19

## Context

Computers reach each other only on one subnet today: mDNS `_yon._tcp` adverts
carry the Ed25519 fingerprint used to pin the TLS key (`discovery.rs:62`,
verified at `identity.rs:216`). Two desktops on different Wi-Fi networks have
no path at all. Phones already cross networks through the Yon Link relay
(ADR-003), whose rooms hold exactly one computer and its phones; ADR-003
closed with "computer ↔ computer across networks isn't asked for yet". Users
now ask for exactly that, and this ADR supersedes that sentence.

A scrutiny pass on 2026-12-19 (four traced reviews) established the ground
rules:

- **The phone path is wrong for desktops.** No Rust-side Link client exists
  (`link/remote.rs:44-79` only answers requests; the clients are TypeScript in
  `web/link.ts`). The phone wire flattens folders (`offer_json` drops `dir`,
  `link/mod.rs:604-612`) and caps transfers at 1 GB (`outbox.rs:20`).
- **The desktop transfer protocol is generic over any byte stream**
  (`protocol.rs:1`): folders arrive intact, no size cap, SHA-256 per file,
  `photo (1).jpg` collisions, in-band version check. All of it reuses over a
  tunnel unchanged.
- **Fingerprints travel only in mDNS adverts.** No pairing surface carries
  one — pairing QR/URLs hold `{pair_id, K, room_id, relay_host}`
  (`link/mod.rs:1188-1212`).
- **`room_secret` R is one per machine, never rotates** (`settings.rs:48-53`),
  and whoever presents it on `/computer` replaces the socket and closes every
  phone in the room (`relay.ts:118-131,163-173`).
- **The relay has no flow control**: `closeOnBackpressureLimit: true`
  (`relay.ts:144`), the `send()` result ignored (`relay.ts:184-187`), a fixed
  1-second window that hard-closes past 64 MiB/s per socket
  (`relay.ts:89-96,158`), and the protocol has no resume — a drop is a cancel
  (`client.rs:72-73`). Bun's 16 MiB backpressure buffers against a 256 MiB
  container (`compose.yaml:33`) is an OOM risk under sustained tunnels.
- **The desktop server accepts any client certificate** (`AnyClientKey`,
  `identity.rs:148-160`); its defenses against strangers are the
  private-address gate (`server.rs:124-134`) and a per-IP decline cooldown
  (`server.rs:107,432`) — both meaningless behind a relay.
- **No byte quotas exist**, rooms open with any made-up secret
  (`relay.ts:163,172`), the maintainer relay sits behind Cloudflare (whose
  terms restrict bulk file serving through the CDN), and throughput on this
  relay is unmeasured (`check.ts:51-67` times one 1 MiB round trip).

## Decision

Carry the **existing desktop transfer protocol** through a **blind byte
tunnel** on the same relay. Not the phone Link path.

1. **Shape: tunnel, not Link frames.** The relay gains a `/tunnel` route that
   forwards raw binary frames 1:1 between exactly two authenticated sockets.
   Inside the tunnel the two desktops run the same mutual-TLS 1.3, pinned-key
   protocol they run on the LAN. Nothing about the phone path changes.
2. **Secrets stay per-role; R never leaves A.** The phone room keeps
   `room_secret` R on `/computer` only. Each desktop pair creates its own
   tunnel secret **T** (CSPRNG, 32 bytes) at pairing time. T lives in the
   paired-computer record (extends the `TrustedDevice` shape,
   `settings.rs:60-66`), dies with the pairing, and rotates per pair without
   touching phones. `/tunnel` admits only T, with room id `SHA-256(T)` in a
   separate room map that `closeRoom` never touches; `/computer` admits only
   R. Leak blast radius: a photographed desktop pairing QR gives a stranger
   that one tunnel — and pinned certificates still refuse it; deleting the
   pairing kills T. Phones are never affected.
   Route isolation governs admission and data: neither route accepts the
   other's secret, and tunnel data lives in its own room map. Signalling is
   the one deliberate crossing — see Decision 4; T itself crosses only as a
   proof of possession (registration, dial) and is never stored by the relay.
3. **Pairing exchanges fingerprints both ways.** The desktop pairing artifact
   is `{T, relay_url, A's fingerprint}`, and B's fingerprint returns to A.
   Both ends pin with the existing `client_config` (`identity.rs:88-89`).
   Paired remote computers appear in the device list from pairing, not mDNS.
   Both computers must point at the same relay.
4. **Relay handshake, backward compatible.** A and B are sender and receiver;
   both already keep a standing `/computer` socket on their own phone room.
   **Both ends register and both prove T.** Either desktop of a pair may
   initiate a transfer, so each registers every pair it holds over its own
   `/computer` socket with a text frame `reg <T>`, re-registering on every
   reconnect; the relay keeps a room→desktops set (never a credential — T is
   dropped after the check `SHA-256(T) == room id`, the same rule as a dial).
   A registration without a matching T can't land on the target room id, so
   someone who only learned `SHA-256(T)` (from a knock URL the relay logs,
   say) can neither squat the mapping nor catch or block knocks. The relay
   operator sees T at registration and dial time, but the operator can
   already drop or close tunnels by being the pipe — pinned certificates keep
   every such position at DoS, never impersonation.
   The sender connects `GET /tunnel/<SHA-256(T)>/<nonce>` and proves T as its
   first message; only then does the relay file the half-open knock and nudge
   **every registered desktop of the pair** with the text frame
   `tunnel <SHA-256(T)> <nonce>` (prove-then-nudge: a hash-only client can't
   even open a knock; current desktops ignore text frames, `remote.rs:235`).
   The knocking desktop recognizes its own nonce and stays quiet; the other
   desktop looks up the pair, dials the same URL, proves T, and the relay
   joins the two tunnel sockets and forwards bytes unchanged, both
   directions, no id prefix. **Desktop contract (steps 3–4): a desktop never
   dials a nudge whose nonce it generated.** A knock whose peer never dials
   expires the way a phone room answers "computer offline" today. Pending
   half-open tunnels are capped (~4 per room) and expire in ~`authMs`; a
   tunnel socket that proves nothing is closed on the same clock. Tunnel
   sockets count toward `perIp` but not `computersPerIp`.
5. **Flow control is part of the tunnel, not optional.** Credit window (the
   receiver acknowledges every N MiB; at most 4–8 MiB in flight),
   `backpressureLimit` under that window, senders self-pace to ~75% of the
   per-socket cap. Ordered delivery, flush-then-close, and a peer close that
   reaches the other end — cancel and "sender gone" detection depend on it
   (`server.rs:261,294-308`). Keep-alive pings run independently of the TLS
   reader.
6. **Stranger defenses move with the tunnel.** Tunnel streams refuse
   fingerprints outside the paired-computer list *before* any dialog appears.
   Cooldowns for tunnel peers key on device code, not IP (pseudo-IPs would
   rotate on reconnect). Tunnel peers get pseudo-IPs from a sub-range
   disjoint from phone ids (one shared cooldown map, `server.rs:107`). The
   desktop plumbing: `Receiver::handle` becomes generic over the stream type
   plus a `serve_stream(stream, pseudo_ip)` that skips `is_allowed_peer`
   (which rejects 240/4 pseudo-IPs today, `server.rs:123-134`); the sender
   gets a `Target` over a generic stream (socket-bound today,
   `client.rs:32,212-218`, device list from mDNS only, `app.rs:974-981`).
7. **Quotas and rollout.** Per-tunnel byte quota, daily per-IP budget, a
   volume log line, and a `YON_TUNNEL` flag. The maintainer relay (meox)
   stays phone-only at launch; bulk desktop transfers are documented as
   self-hosted-relay territory until quotas run there. No hostname decisions
   ride in this ADR.
8. **Docs updated with the feature**: the `relay.ts` header, the
   `threat-model-link-relay.md` rows (reads/changes files, stranger joins a
   room, free bandwidth, metadata), `security.md` ("accepts connections only
   from private addresses" gains "or paired computers through the tunnel"),
   and the README roadmap.

## Consequences

### Positive

- Desktop parity over any distance: folders intact, no size cap, SHA-256,
  progress and cancel on both sides — all existing, already-tested code
  (`src-tauri/tests/transfer.rs`).
- The relay stays blind: TLS 1.3 hides files and certificates; it still sees
  only who, when, and how much.
- Old desktops and old relays keep working: current clients ignore the text
  nudge, and tunnels ship behind a flag.
- Compromising a desktop pairing never affects phones; compromising R still
  requires breaching the computer's disk, as today.

### Negative / Trade-offs

- **No resume.** Any drop — a Cloudflare edge restart, a laptop changing
  networks — fails the whole multi-GB transfer. The mitigation is
  operational (stable relay, self-host), not protocol.
- **Throughput ceiling unmeasured**, bounded above by the 64 MiB/s per-socket
  hard close. A sustained benchmark must land before any speed promise.
- **The maintainer relay launches phone-only.** Day-one desktop tunnels
  require self-hosting a relay, or the maintainer turning `YON_TUNNEL=1` on
  after quotas exist — an explicit later decision.
- **New pairing UX**: two computers exchange codes in both directions
  (A shows `{T, relay_url, fingerprint}`; B confirms and returns its
  fingerprint), plus forget/rotate flows on both ends.
- **The relay learns new metadata**: tunnel volume and pair timing. Content
  stays sealed.
- **Tunnel signalling rides the receiving desktop's `/computer` socket.** A
  dropped or replaced phone-room connection also silences tunnel knocks until
  the desktop reconnects and re-registers (same backoff machinery as today).
  That window equals a "Reach from anywhere" outage for that machine, which
  is already a no-tunnel condition; established tunnels run on separate
  sockets and keep flowing through it.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Desktop B speaks the phone Yon Link protocol | No Rust Link client exists; folders flatten; 1 GB cap — a feature regression in every direction |
| Hand A's room secret R to B in the pairing | R never rotates, and presenting it on `/computer` takes A and all its phones down; a leaked pairing QR would be a permanent re-pair-everything event |
| iroh (native desktop ↔ desktop) | ADR-003 rejected iroh on phone/wasm evidence; for native desktops it would offload relay bandwidth, but it adds the dependency and needs a self-hosted iroh relay (~1 MiB/s on n0 public). Revisit if meox traffic grows |
| Raw TCP pipe without flow control | 16 MiB backpressure buffers × stalled peers OOM a 256 MiB container and kill every room on the relay |
| Loopback TCP bridge per tunnel | Passes `is_allowed_peer`, but every tunnel peer shares one decline cooldown with all local senders (`server.rs:269,432`) |
| Standing `/tunnel/<SHA-256(T)>` listener per pair | No R-room linkage, but one always-open socket per pair per machine (3 desktops fully meshed ≈ 6 permanent sockets) burns `perIp: 16` slots shared with phones behind one NAT/CGNAT address, and forces listeners on every paired machine even for LAN-only pairs |

## Implementation steps (one commit each, after approval)

1. ADR-003 gains a status note pointing here; `relay.ts` gets the `/tunnel`
   route behind `YON_TUNNEL` with the separate room map, plus tests for
   routing, limits, and the T/R route isolation.
2. Desktop pairing: paired-computer record holding T and the mutual
   fingerprints; the pair-a-computer sheet; forget/rotate flows.
3. Desktop transport: `serve_stream` + generic sender `Target` + the
   fingerprint allowlist gate before the dialog + device-code cooldown.
4. Tunnel transport on the desktop: ordered frame pipe with credit-window
   flow control, close propagation, pings independent of the TLS reader.
5. Tests: `transfer.rs` scenarios over a fake-relay transport; backpressure
   and close-propagation cases; a sustained relay benchmark in `check.ts`.
6. Docs: threat model, `security.md`, README, `yon-link.md` self-host section.

Related, out of scope here: the scrutiny surfaced a pre-existing phone bug —
flattened phone receives collide same-named files (`photos/a.jpg` and
`docs/a.jpg` both arrive as `a.jpg`, `link/mod.rs:604-612`). Logged for its
own fix.

## Addendum (2026-12-19): join credit

Decision 4 leaves the two tunnel sockets silent between "proved T" and
"joined", but the relay closes any socket that sends a *binary* frame before
both ends are joined (`peer` still unset) — and the sender speaks first
(TLS ClientHello). Wire amendment, implemented in `link/tunnel.rs`:

- **The joiner's first frame MUST be a credit granting the full window**
  (8 MiB), sent right after its proof — its proof is what made the relay
  join the two ends, so the frame can only be forwarded after the join.
- **The knocker MUST NOT send data until the first frame arrives** (≤5 s;
  the relay hangs an unanswered knock up after `authMs`, which surfaces as
  EOF), then grants the full window back. Initial credits are ordinary
  credits — the grant-per-1-MiB-consumed rule is unchanged — and flow both
  ways, because the joiner also writes protocol frames (accept/decline/
  done/cancel).

Decision 5's pseudo-IP range lands in 241.0.0.0/8 (first octet exactly 241,
low 24 bits of the fingerprint) — disjoint from the phone pseudo range in
240/4, so the shared decline-cooldown map never maps a tunnel peer onto a
phone.
