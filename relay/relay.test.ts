import { afterEach, expect, test } from "bun:test";
import { CLOSE, DEFAULT_LIMITS, type Limits, type RelayServer, dayOf, limitKey, roomOf, startRelay } from "./relay";

const SECRET = "ab".repeat(32);
const OTHER = "cd".repeat(32);
let server: RelayServer | null = null;

afterEach(() => {
  server?.stop(true);
  server = null;
});

function start(limits: Partial<Limits> = {}) {
  server = startRelay(0, { ...DEFAULT_LIMITS, ...limits });
  return `ws://127.0.0.1:${server.port}`;
}

/** A WebSocket with a queue of received messages and its close code. */
function client(url: string) {
  const ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";
  const inbox: (string | Uint8Array)[] = [];
  let waiting: (() => void) | null = null;
  let closed: number | null = null;
  ws.onmessage = (e) => {
    inbox.push(typeof e.data === "string" ? e.data : new Uint8Array(e.data));
    waiting?.();
  };
  ws.onclose = (e) => {
    closed = e.code;
    waiting?.();
  };
  const until = async (ok: () => boolean, ms = 3000) => {
    const deadline = Date.now() + ms;
    while (!ok()) {
      if (Date.now() > deadline) throw new Error("timed out");
      await new Promise<void>((r) => {
        waiting = r;
        setTimeout(r, 50);
      });
    }
  };
  return {
    ws,
    opened: () => new Promise<void>((r, j) => ((ws.onopen = () => r()), (ws.onerror = () => j(new Error("error"))))),
    next: async () => (await until(() => inbox.length > 0), inbox.shift()!),
    // `ms`: a client still draining a big local send queue learns of its
    // close late (the flood test) — give that case room.
    closedWith: async (ms = 3000) => (await until(() => closed !== null, ms), closed),
    closed: () => closed,
  };
}

async function computer(base: string, secret = SECRET, keepCaps = false) {
  const c = client(`${base}/computer`);
  await c.opened();
  c.ws.send(secret);
  expect(await c.next()).toBe(roomOf(secret)); // confirmation
  if (!keepCaps) await c.next(); // caps tunnels=… — consumed unless asserted
  return c;
}

async function phone(base: string, room = roomOf(SECRET)) {
  const p = client(`${base}/phone/${room}`);
  await p.opened();
  return p;
}

const bytes = (...b: number[]) => new Uint8Array(b);

test("forwards frames between phones and their computer, tagged by phone", async () => {
  const base = start();
  const c = await computer(base);
  const p1 = await phone(base);
  const p2 = await phone(base);

  p1.ws.send(bytes(1, 2, 3));
  p2.ws.send(bytes(9));
  const f1 = (await c.next()) as Uint8Array;
  const f2 = (await c.next()) as Uint8Array;
  const id1 = new DataView(f1.buffer).getUint32(0);
  const id2 = new DataView(f2.buffer).getUint32(0);
  expect([...f1.subarray(4)]).toEqual([1, 2, 3]);
  expect([...f2.subarray(4)]).toEqual([9]);
  expect(id1).not.toBe(id2);

  // Reply to phone 2 only.
  const reply = new Uint8Array(6);
  new DataView(reply.buffer).setUint32(0, id2);
  reply.set([7, 7], 4);
  c.ws.send(reply);
  expect([...((await p2.next()) as Uint8Array)]).toEqual([7, 7]);
});

test("rooms are separate and need the computer online", async () => {
  const base = start();
  const res = await fetch(`${base.replace("ws", "http")}/phone/${roomOf(SECRET)}`);
  expect(res.status).toBe(404); // no computer yet
  await computer(base, OTHER);
  const res2 = await fetch(`${base.replace("ws", "http")}/phone/${roomOf(SECRET)}`);
  expect(res2.status).toBe(404); // another computer's room doesn't help
});

test("computer must prove the room secret quickly", async () => {
  const base = start({ authMs: 200 });
  const silent = client(`${base}/computer`);
  await silent.opened();
  expect(await silent.closedWith()).toBe(CLOSE.badAuth);

  const bad = client(`${base}/computer`);
  await bad.opened();
  bad.ws.send("not-a-secret");
  expect(await bad.closedWith()).toBe(CLOSE.badAuth);
});

test("a reconnecting computer replaces the old one and its phones", async () => {
  const base = start();
  const old = await computer(base);
  const p = await phone(base);
  await computer(base); // same secret
  expect(await old.closedWith()).toBe(CLOSE.replaced);
  expect(await p.closedWith()).toBe(CLOSE.replaced);
});

test("phones are dropped when their computer leaves", async () => {
  const base = start();
  const c = await computer(base);
  const p = await phone(base);
  c.ws.close();
  expect(await p.closedWith()).toBe(CLOSE.noComputer);
});

test("limits: frame size, bandwidth, connections per IP", async () => {
  const base = start({ maxFrame: 1024, bytesPerSecond: 3000, perIp: 3 });
  const c = await computer(base);
  const big = await phone(base);
  big.ws.send(new Uint8Array(2048));
  expect([1006, 1009]).toContain((await big.closedWith())!); // Bun drops oversize frames hard

  const fast = await phone(base);
  for (let i = 0; i < 4; i++) fast.ws.send(new Uint8Array(1000));
  expect(await fast.closedWith()).toBe(CLOSE.tooFast);

  await phone(base);
  await phone(base); // c + 2 phones = 3 from this IP
  const res = await fetch(`${base.replace("ws", "http")}/phone/${roomOf(SECRET)}`);
  expect(res.status).toBe(429);
  c.ws.close();
});

test("per-address limits group IPv6 by /64", () => {
  expect(limitKey("203.0.113.9")).toBe("203.0.113.9");
  expect(limitKey("::ffff:203.0.113.9")).toBe("203.0.113.9");
  // Every address in one /64 is the same key, however it's written.
  const a = limitKey("2001:db8:0:1::1");
  expect(limitKey("2001:0db8:0000:0001:ffff:ffff:ffff:ffff")).toBe(a);
  expect(limitKey("2001:DB8:0:1:abcd::9")).toBe(a);
  expect(a).toBe("2001:db8:0:1::/64");
  expect(limitKey("2001:db8:0:2::1")).not.toBe(a);
  expect(limitKey("::1")).toBe("0:0:0:0::/64");
});

test("limits computer connections per address, before they authenticate", async () => {
  const base = start({ computersPerIp: 2 });
  const a = client(`${base}/computer`);
  const b = client(`${base}/computer`);
  await a.opened();
  await b.opened();
  // A third computer socket from the same address is refused at upgrade.
  const res = await fetch(`${base.replace("ws", "http")}/computer`, {
    headers: { Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version": "13" },
  });
  expect(res.status).toBe(429);
  // Closing one frees its slot.
  a.ws.close();
  await a.closedWith();
  const c = await computer(base, OTHER);
  c.ws.close();
  b.ws.close();
});
// --- Tunnels (ADR-006) ---

const T = "12".repeat(32);
const T_ROOM = roomOf(T);
const NONCE = "34".repeat(8);

async function registering(base: string) {
  const c = await computer(base);
  c.ws.send(`reg ${T}`);
  return c;
}

// Both ends of a pair hold T, so both the knock and the dial prove it.
// When `reg` is given, wait for its nudge: the nudge is sent only after the
// relay filed this knock, so the caller can dial (or fetch) race-free.
type Reg = { next: () => Promise<string | Uint8Array> };
async function knock(base: string, nonce = NONCE, reg?: Reg) {
  const s = client(`${base}/tunnel/${T_ROOM}/${nonce}`);
  await s.opened();
  s.ws.send(T);
  await reg?.next();
  return s;
}

async function dial(base: string, nonce = NONCE) {
  const d = client(`${base}/tunnel/${T_ROOM}/${nonce}`);
  await d.opened();
  d.ws.send(T);
  return d;
}

const tunnelFetch = (base: string, nonce = NONCE) =>
  fetch(`${base.replace("ws", "http")}/tunnel/${T_ROOM}/${nonce}`);

test("tunnels off: /tunnel answers 501 instead of a lying offline", async () => {
  const base = start();
  await computer(base);
  expect((await tunnelFetch(base)).status).toBe(501);
});

test("computers learn tunnel capability on connect", async () => {
  const off = await computer(start(), SECRET, true);
  expect(await off.next()).toBe("caps tunnels=0");
  const on = await computer(start({ tunnels: true }), SECRET, true);
  expect(await on.next()).toBe("caps tunnels=1");
});

const MIB = 1 << 20;

test("a well-behaved slow receiver may fill its whole window uncut", async () => {
  const base = start({ tunnels: true });
  const c = await registering(base);
  const s = await knock(base, NONCE, c);
  const d = await dial(base);

  // ~9 MiB — inside the desktops' 8 MiB credit window plus the relay's 10 MiB
  // ceiling — pushed while the receiver reads nothing: the credit window, not
  // the relay's serve-level cap, is the flow-control bound (ADR-006 Decision
  // 5). No close may happen; the transfer proceeds once the receiver reads.
  const frame = new Uint8Array(MIB);
  for (let i = 0; i < 9; i++) s.ws.send(frame);
  await new Promise((r) => setTimeout(r, 400));
  expect(s.closed()).toBeNull();
  for (let i = 0; i < 9; i++) {
    const f = (await d.next()) as Uint8Array;
    expect(f.length).toBe(MIB);
  }
  expect(s.closed()).toBeNull();
  expect(d.closed()).toBeNull();
  s.ws.close();
  d.ws.close();
});

test("a relay-wide cap refuses new tunnels and spares running ones", async () => {
  const base = start({ tunnels: true, maxTunnels: 2 });
  const c = await registering(base);

  // Two live tunnels fill the cap; a third knock can't even upgrade.
  const s1 = await knock(base, "aa".repeat(8), c);
  const d1 = await dial(base, "aa".repeat(8));
  const s2 = await knock(base, "bb".repeat(8), c);
  const d2 = await dial(base, "bb".repeat(8));
  expect((await tunnelFetch(base, "cc".repeat(8))).status).toBe(503);

  // Capacity refusal must not disturb the running tunnels.
  s1.ws.send(bytes(7));
  expect([...((await d1.next()) as Uint8Array)]).toEqual([7]);
  s2.ws.send(bytes(8));
  expect([...((await d2.next()) as Uint8Array)]).toEqual([8]);

  // Tearing one down frees its slot: half-open knock and joined pair both
  // count, and a fresh knock fits again.
  s1.ws.close();
  expect(await d1.closedWith()).not.toBeNull();
  const s3 = await knock(base, "cc".repeat(8), c);
  const d3 = await dial(base, "cc".repeat(8));
  s3.ws.send(bytes(9));
  expect([...((await d3.next()) as Uint8Array)]).toEqual([9]);
  s3.ws.close();
  d2.ws.close();
  d3.ws.close();
});

test("when one end hangs up the other learns it", async () => {
  const base = start({ tunnels: true });
  const c = await registering(base);
  const s = await knock(base, NONCE, c);
  const d = await dial(base);

  // Decision 5: cancel and "sender gone" detection ride close propagation —
  // the far end must observe a close, promptly, whatever code the platform
  // delivers (Bun's ServerWebSocket.close() here does not always carry the
  // peerGone code to the peer's client; the desktop treats any close as end
  // of stream).
  s.ws.close();
  expect(await d.closedWith()).not.toBeNull();
  d.ws.close();
  expect(await s.closedWith()).not.toBeNull();
});

// NOTE (2026-12-19): a loopback "flood past backpressureLimit" test is not
// possible with Bun clients — their sockets drain into kernel/client buffers
// eagerly, so the relay's outgoing buffer never crosses the 10 MiB ceiling
// (verified: 24 MiB pushed, no cut, everything buffered in the client). The
// ceiling is a production safety net for non-loopback stalls; on loopback
// the bound that holds is the credit window (the test above).

test("a knock without registration answers like an offline computer", async () => {
  const base = start({ tunnels: true });
  expect((await tunnelFetch(base)).status).toBe(404);
});

test("registration must present the secret, not just the room id", async () => {
  const base = start({ tunnels: true });
  const c = await computer(base);
  c.ws.send(`reg ${T_ROOM}`); // the id — hashing it again can't reach the room
  expect((await tunnelFetch(base)).status).toBe(404);
  c.ws.send(`reg ${T}`);
  const s = await knock(base);
  expect(await c.next()).toBe(`tunnel ${T_ROOM} ${NONCE}`);
  s.ws.close();
});

test("a knock with the wrong secret never nudges", async () => {
  const base = start({ tunnels: true });
  const c = await registering(base);
  const bad = client(`${base}/tunnel/${T_ROOM}/${"ff".repeat(8)}`);
  await bad.opened();
  bad.ws.send("ff".repeat(32));
  expect(await bad.closedWith()).toBe(CLOSE.badAuth);
  const s = await knock(base);
  // The first nudge c sees is the real knock's; a hash-only knock stays mute.
  expect(await c.next()).toBe(`tunnel ${T_ROOM} ${NONCE}`);
  s.ws.close();
});

test("a joined tunnel forwards raw bytes both ways, untouched by phone rooms", async () => {
  const base = start({ tunnels: true });
  const c = await registering(base);
  const p = await phone(base); // noise in the phone room
  const s = await knock(base, NONCE, c); // the nudge is consumed by knock()
  const d = await dial(base);

  s.ws.send(bytes(1, 2, 3));
  d.ws.send(bytes(9, 9));
  expect([...((await d.next()) as Uint8Array)]).toEqual([1, 2, 3]); // raw, no phone-id prefix
  expect([...((await s.next()) as Uint8Array)]).toEqual([9, 9]);

  p.ws.send(bytes(5));
  const f = (await c.next()) as Uint8Array; // phone frames stay tagged
  expect(f.length).toBe(5);
  expect(new DataView(f.buffer).getUint32(0)).not.toBe(0);
});

test("a reconnecting computer keeps tunnels but loses registrations", async () => {
  const base = start({ tunnels: true });
  const c1 = await registering(base);
  const s = await knock(base, NONCE, c1);
  const d = await dial(base);

  await computer(base); // replaces the phone room, closes c1
  expect(await c1.closedWith()).toBe(CLOSE.replaced);

  // The established tunnel runs on its own sockets and keeps flowing.
  s.ws.send(bytes(7));
  expect([...((await d.next()) as Uint8Array)]).toEqual([7]);

  // Signalling went with c1: a fresh knock finds no registration.
  expect((await tunnelFetch(base)).status).toBe(404);
});

test("half-open tunnels are capped and expire", async () => {
  const base = start({ tunnels: true, pendingTunnels: 2, authMs: 200 });
  const c = await registering(base);
  const a = await knock(base, "aa".repeat(8), c);
  await knock(base, "bb".repeat(8), c);
  expect((await tunnelFetch(base, "cc".repeat(8))).status).toBe(503);
  expect(await a.closedWith()).toBe(CLOSE.badAuth); // nobody dialed in time
});

test("relay-wide tunnel capacity refuses new knocks, running tunnels keep flowing", async () => {
  const base = start({ tunnels: true, maxTunnels: 1 });
  const c = await registering(base);
  const a = await knock(base, "aa".repeat(8), c);
  const d = await dial(base, "aa".repeat(8));
  // One joined pair (1) fills a cap of 1; the next knock is refused 503.
  expect((await tunnelFetch(base, "bb".repeat(8))).status).toBe(503);
  // The refusal must not disturb the joined pair.
  a.ws.send(bytes(5));
  expect([...((await d.next()) as Uint8Array)]).toEqual([5]);
  d.ws.close();
  await a.closedWith();
});

test("a dial with the wrong secret is refused and the knock expires", async () => {
  const base = start({ tunnels: true, authMs: 300 });
  const c = await registering(base);
  const s = await knock(base, NONCE, c);
  const d = client(`${base}/tunnel/${T_ROOM}/${NONCE}`);
  await d.opened();
  d.ws.send("ff".repeat(32));
  expect(await d.closedWith()).toBe(CLOSE.badAuth);
  // The un-joined knock retires itself when nobody dials in time.
  expect(await s.closedWith()).toBe(CLOSE.badAuth);
});

test("closing one end closes the other", async () => {
  const base = start({ tunnels: true });
  const c = await registering(base);
  const s = await knock(base, NONCE, c);
  const d = await dial(base);
  d.ws.close();
  expect(await s.closedWith()).toBe(CLOSE.peerGone);
});
test("a tunnel that blows its quota closes both ends", async () => {
  const base = start({ tunnels: true, tunnelQuotaBytes: 5, bytesPerSecond: 1 << 20 });
  const c = await registering(base);
  const s = await knock(base, NONCE, c);
  const d = await dial(base);
  s.ws.send(bytes(1, 2, 3)); // 3 bytes, under the quota
  expect([...((await d.next()) as Uint8Array)]).toEqual([1, 2, 3]);
  s.ws.send(bytes(4, 5, 6)); // 6 bytes total, over it
  expect(await s.closedWith()).toBe(CLOSE.quota);
  expect(await d.closedWith()).toBe(CLOSE.quota);
  // The room's counters went with it: a fresh knock is admitted again.
  expect((await tunnelFetch(base, "aa".repeat(8))).status).not.toBe(429);
});

test("daily budget refuses new tunnels but existing ones keep running", async () => {
  const base = start({ tunnels: true, dailyBytesPerIp: 4 });
  const c = await registering(base);
  const s = await knock(base, NONCE, c);
  const d = await dial(base);
  s.ws.send(bytes(1, 2, 3, 4, 5)); // pushes this IP over the daily budget
  expect([...((await d.next()) as Uint8Array)]).toEqual([1, 2, 3, 4, 5]);
  // The established tunnel is not cut — refusal is upgrade-time only.
  s.ws.send(bytes(9));
  expect([...((await d.next()) as Uint8Array)]).toEqual([9]);
  // New tunnels from the same address wait for the next UTC day.
  expect((await tunnelFetch(base, "aa".repeat(8))).status).toBe(429);
});

test("the daily budget rolls over on UTC midnight", () => {
  expect(dayOf(Date.UTC(2026, 11, 31, 23, 59, 59))).toBe("2026-12-31");
  expect(dayOf(Date.UTC(2027, 0, 1, 0, 0, 0))).toBe("2027-01-01");
  expect(dayOf(0)).toBe("1970-01-01");
});
