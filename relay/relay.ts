// Yon Link relay (ADR-003): forwards sealed Yon Link frames between phones and
// the computer that serves a room. It can't read them (AEAD with the phone's
// session key) and stores nothing.
//
// - Computer: WebSocket to /computer, first message = room secret R (64 hex).
//   It then serves room SHA-256(R). A new connection with the same R replaces
//   the old one (reconnects after sleep/network changes).
// - Phone: WebSocket to /phone/<room id>. Binary frames only.
// - Frames to/from the computer carry a 4-byte big-endian phone connection id
//   in front, so one computer socket serves many phones.
// - Optional: /backup keeps one sealed phone keyring per passkey (ADR-005,
//   backup.ts). The relay keeps nothing it can read. Off unless YON_BACKUP_DB is set.
import type { Server, ServerWebSocket } from "bun";
import { type Backup, DEFAULT_BACKUP_LIMITS, openBackup } from "./backup";

export interface Limits {
  maxFrame: number; // bytes per WebSocket message
  bytesPerSecond: number; // per connection, averaged over one second
  perIp: number; // open connections per client IP (IPv6: per /64)
  /** Computer connections per client IP (IPv6: per /64), authenticated or
   *  not. Rooms are capped globally; this keeps one host from filling them. */
  computersPerIp: number;
  phonesPerRoom: number;
  rooms: number;
  authMs: number; // computer must send its secret within this
  idleSeconds: number;
  /** Behind Cloudflare: take the client IP from CF-Connecting-IP. */
  trustCloudflare: boolean;
  /** Desktop↔desktop tunnels (ADR-006). Off unless YON_TUNNEL=1. */
  tunnels: boolean;
  /** Half-open knocks waiting for their receiver, per tunnel room. */
  pendingTunnels: number;
}

export const DEFAULT_LIMITS: Limits = {
  maxFrame: (1 << 20) + 4096, // one 1 MiB Yon Link chunk + headers + id
  bytesPerSecond: 64 << 20,
  perIp: 16,
  computersPerIp: 4,
  phonesPerRoom: 32,
  rooms: 2000,
  authMs: 5000,
  idleSeconds: 60,
  trustCloudflare: false,
  tunnels: false,
  pendingTunnels: 4,
};

type Data = {
  role: "computer" | "phone" | "tunnel";
  ip: string;
  room: string | null;
  id: number;
  windowStart: number;
  windowBytes: number;
  authTimer?: ReturnType<typeof setTimeout>;
  /** Tunnel sockets: the nonce from the knock URL. */
  nonce?: string;
  /** Tunnel sockets, once joined: the far end. */
  peer?: Socket;
  /** Computer sockets: tunnel rooms registered through this socket (ADR-006). */
  tunnelRooms?: Set<string>;
  /** Tunnel sockets, before they join: the knock expiry. */
  timer?: ReturnType<typeof setTimeout>;
};
type Socket = ServerWebSocket<Data>;
type Room = { computer: Socket; phones: Map<number, Socket> };

export const CLOSE = {
  badAuth: 4000,
  replaced: 4001,
  /** The far end of an established tunnel went away. */
  peerGone: 4002,
  noComputer: 4004,
  tooFast: 4008,
  full: 4009,
} as const;

const HEX64 = /^[0-9a-f]{64}$/;

/** Key for per-address limits. IPv6 is grouped by /64: one home or VPS
 *  gets a whole /64, so per-address counting would be no limit at all. */
export function limitKey(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** Room id = SHA-256 of the 32 secret bytes, hex. */
export function roomOf(secretHex: string): string {
  return new Bun.CryptoHasher("sha256").update(Buffer.from(secretHex, "hex")).digest("hex");
}

export type RelayServer = Server<Data>;

export function startRelay(port: number, limits: Limits = DEFAULT_LIMITS, backup?: Backup): RelayServer {
  const rooms = new Map<string, Room>();
  const perIp = new Map<string, number>();
  const computersPerIp = new Map<string, number>();
  let nextPhone = 1;
  // WHY: tunnels live in their own maps, so closeRoom (a phone-room computer
  // reconnecting) can never touch them; registration cleanup is guarded by
  // socket identity so a replacement socket that re-registered first wins.
  // Both ends of a pair hold T and either may initiate a transfer, so a room
  // maps to every registered desktop, and each nudge reaches them all — the
  // desktop that knocked ignores its own nonce.
  const tunnelRegs = new Map<string, Set<Socket>>();
  const tunnels = new Map<string, Map<string, { sender: Socket; timer: ReturnType<typeof setTimeout> }>>();
  const regAdd = (room: string, ws: Socket) => {
    let set = tunnelRegs.get(room);
    if (!set) tunnelRegs.set(room, (set = new Set()));
    set.add(ws);
  };
  const regDrop = (room: string, ws: Socket) => {
    const set = tunnelRegs.get(room);
    if (!set) return;
    set.delete(ws);
    if (!set.size) tunnelRegs.delete(room);
  };

  const overLimit = (ws: Socket, n: number): boolean => {
    const now = Date.now();
    if (now - ws.data.windowStart >= 1000) {
      ws.data.windowStart = now;
      ws.data.windowBytes = 0;
    }
    ws.data.windowBytes += n;
    return ws.data.windowBytes > limits.bytesPerSecond;
  };

  const closeRoom = (room: string, code: number, reason: string) => {
    const r = rooms.get(room);
    if (!r) return;
    rooms.delete(room);
    for (const p of r.phones.values()) p.close(code, reason);
  };

  return Bun.serve<Data, never>({
    port,
    // WHY: the only request bodies are backup records (backup.ts RECORD_BYTES).
    maxRequestBodySize: 8192,
    fetch(req, server) {
      const url = new URL(req.url);
      const ip = limitKey(
        (limits.trustCloudflare && req.headers.get("cf-connecting-ip")) ||
          server.requestIP(req)?.address ||
          "?",
      );
      // WHY: before the WebSocket per-IP check; backup has its own limits.
      if (url.pathname === "/backup") return backup ? backup.handle(req, ip) : new Response("Not found", { status: 404 });
      if ((perIp.get(ip) ?? 0) >= limits.perIp) return new Response("Too many connections", { status: 429 });
      const base = { ip, room: null, id: 0, windowStart: Date.now(), windowBytes: 0 };

      if (url.pathname === "/computer") {
        if (rooms.size >= limits.rooms) return new Response("Full", { status: 503 });
        if ((computersPerIp.get(ip) ?? 0) >= limits.computersPerIp) {
          return new Response("Too many computers", { status: 429 });
        }
        if (server.upgrade(req, { data: { ...base, role: "computer" } })) return;
        return new Response("WebSocket only", { status: 426 });
      }
      if (limits.tunnels) {
        const t = /^\/tunnel\/([0-9a-f]{64})\/([0-9a-f]{16})$/.exec(url.pathname);
        if (t) {
          // WHY: same answer for "no such pair" and "receiver offline".
          if (!tunnelRegs.get(t[1])?.size) return new Response("Computer offline", { status: 404 });
          if ((tunnels.get(t[1])?.size ?? 0) >= limits.pendingTunnels) return new Response("Full", { status: 503 });
          if (server.upgrade(req, { data: { ...base, role: "tunnel", room: t[1], nonce: t[2], id: 0 } })) return;
          return new Response("WebSocket only", { status: 426 });
        }
      }
      const m = /^\/phone\/([0-9a-f]{64})$/.exec(url.pathname);
      if (m) {
        const room = rooms.get(m[1]);
        // WHY: same answer for "no such room" and "computer offline".
        if (!room) return new Response("Computer offline", { status: 404 });
        if (room.phones.size >= limits.phonesPerRoom) return new Response("Full", { status: 503 });
        if (server.upgrade(req, { data: { ...base, role: "phone", room: m[1], id: nextPhone++ } })) return;
        return new Response("WebSocket only", { status: 426 });
      }
      return new Response("Not found", { status: 404 });
    },
    websocket: {
      maxPayloadLength: limits.maxFrame,
      idleTimeout: limits.idleSeconds,
      closeOnBackpressureLimit: true,
      open(ws) {
        perIp.set(ws.data.ip, (perIp.get(ws.data.ip) ?? 0) + 1);
        if (ws.data.role === "computer") {
          computersPerIp.set(ws.data.ip, (computersPerIp.get(ws.data.ip) ?? 0) + 1);
          ws.data.authTimer = setTimeout(() => ws.close(CLOSE.badAuth, "no secret"), limits.authMs);
          return;
        }
        if (ws.data.role === "tunnel") {
          // WHY: a socket that never proves T still holds a slot and reads
          // frames; retire it on the same clock as the phone-room secret.
          ws.data.timer = setTimeout(() => ws.close(CLOSE.badAuth, "no secret"), limits.authMs);
          return;
        }
        const room = rooms.get(ws.data.room!);
        if (!room) return ws.close(CLOSE.noComputer, "computer offline");
        room.phones.set(ws.data.id, ws);
      },
      message(ws, msg) {
        const size = typeof msg === "string" ? msg.length : msg.byteLength;
        if (overLimit(ws, size)) return ws.close(CLOSE.tooFast, "slow down");

        if (ws.data.role === "computer" && ws.data.room === null) {
          clearTimeout(ws.data.authTimer);
          if (typeof msg !== "string" || !HEX64.test(msg)) return ws.close(CLOSE.badAuth, "bad secret");
          const room = roomOf(msg);
          const old = rooms.get(room);
          if (old) {
            // WHY: room first — Bun runs the old socket's close handler inside
            // close(), which would otherwise report "computer offline".
            closeRoom(room, CLOSE.replaced, "computer reconnected");
            old.computer.close(CLOSE.replaced, "replaced");
          }
          ws.data.room = room;
          rooms.set(room, { computer: ws, phones: new Map() });
          ws.send(room); // confirms the room id the computer serves
          return;
        }
        if (ws.data.role === "tunnel") {
          if (ws.data.peer) {
            // WHY: 1:1 and raw — the two ends run their own TLS inside.
            if (typeof msg !== "string") {
              try {
                ws.data.peer.send(msg);
              } catch {
                /* peer just closed; its close handler ends this side too */
              }
            }
            return;
          }
          clearTimeout(ws.data.timer); // the proof-or-nothing clock above
          // Both ends prove T; the room id names the pair, the nonce the knock.
          if (typeof msg !== "string" || !HEX64.test(msg) || roomOf(msg) !== ws.data.room) {
            return ws.close(CLOSE.badAuth, "bad tunnel secret");
          }
          const pend = tunnels.get(ws.data.room!)?.get(ws.data.nonce!);
          if (pend) {
            // The second T-holder with this nonce: join the two ends.
            clearTimeout(pend.timer);
            tunnels.get(ws.data.room!)!.delete(ws.data.nonce!);
            pend.sender.data.peer = ws;
            ws.data.peer = pend.sender;
            return;
          }
          // The first T-holder: the knock. Prove first, then nudge — a client
          // holding only the room id can't even open a half-open tunnel.
          let knock = tunnels.get(ws.data.room!);
          if (!knock) tunnels.set(ws.data.room!, (knock = new Map()));
          const timer = setTimeout(() => {
            const p = knock!.get(ws.data.nonce!);
            if (p?.sender === ws) {
              knock!.delete(ws.data.nonce!);
              ws.close(CLOSE.badAuth, "no answer");
            }
          }, limits.authMs);
          knock.set(ws.data.nonce!, { sender: ws, timer });
          ws.data.timer = timer;
          for (const reg of tunnelRegs.get(ws.data.room!) ?? []) {
            try {
              reg.send(`tunnel ${ws.data.room!} ${ws.data.nonce!}`);
            } catch {
              /* registered desktop mid-close; the knock expires on its own */
            }
          }
          return;
        }
        if (ws.data.role === "computer" && typeof msg === "string" && limits.tunnels) {
          const t = /^reg ([0-9a-f]{64})$/.exec(msg);
          if (t) {
            // WHY: presenting T is the proof — the relay derives the room id
            // itself, so knowing only the id registers nothing. T is dropped
            // after the check; the relay stores the mapping only.
            const room = roomOf(t[1]);
            regAdd(room, ws);
            (ws.data.tunnelRooms ??= new Set()).add(room);
            return;
          }
        }
        if (typeof msg === "string") return; // only binary frames are forwarded

        const room = rooms.get(ws.data.room!);
        if (!room) return ws.close(CLOSE.noComputer, "computer offline");
        if (ws.data.role === "phone") {
          const frame = new Uint8Array(4 + msg.byteLength);
          new DataView(frame.buffer).setUint32(0, ws.data.id);
          frame.set(msg, 4);
          room.computer.send(frame);
        } else if (msg.byteLength >= 4) {
          const id = new DataView(msg.buffer, msg.byteOffset).getUint32(0);
          room.phones.get(id)?.send(msg.subarray(4));
        }
      },
      close(ws) {
        clearTimeout(ws.data.authTimer);
        const left = (perIp.get(ws.data.ip) ?? 1) - 1;
        if (left > 0) perIp.set(ws.data.ip, left);
        else perIp.delete(ws.data.ip);
        if (ws.data.role === "computer") {
          const c = (computersPerIp.get(ws.data.ip) ?? 1) - 1;
          if (c > 0) computersPerIp.set(ws.data.ip, c);
          else computersPerIp.delete(ws.data.ip);
          for (const room of ws.data.tunnelRooms ?? []) {
            regDrop(room, ws);
          }
        }
        if (ws.data.role === "tunnel") {
          clearTimeout(ws.data.timer);
          const pend = tunnels.get(ws.data.room!)?.get(ws.data.nonce!);
          if (pend && pend.sender === ws) {
            clearTimeout(pend.timer);
            tunnels.get(ws.data.room!)!.delete(ws.data.nonce!);
          } else if (ws.data.peer) {
            const peer = ws.data.peer;
            peer.data.peer = undefined;
            peer.close(CLOSE.peerGone, "peer left");
          }
        }
        // A knock that proved T but never got its peer expires on its timer;
        // nothing else to clean for tunnels here.
        const room = ws.data.room && rooms.get(ws.data.room);
        if (!room) return;
        if (ws.data.role === "phone") room.phones.delete(ws.data.id);
        else if (room.computer === ws) closeRoom(ws.data.room!, CLOSE.noComputer, "computer offline");
      },
    },
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 8787);
  const db = process.env.YON_BACKUP_DB;
  // WHY: fail loud: a store without a page origin would answer no browser.
  if (db && !process.env.YON_BACKUP_ORIGIN) throw new Error("YON_BACKUP_DB is set but YON_BACKUP_ORIGIN is not");
  const backup = db ? openBackup(db, { ...DEFAULT_BACKUP_LIMITS, origin: process.env.YON_BACKUP_ORIGIN! }) : undefined;
  const tunnels = process.env.YON_TUNNEL === "1";
  const server = startRelay(
    port,
    { ...DEFAULT_LIMITS, trustCloudflare: process.env.TRUST_CLOUDFLARE === "1", tunnels },
    backup,
  );
  console.log(`Yon relay listening on :${server.port}${backup ? ", backup on" : ""}${tunnels ? ", tunnels on" : ""}`);
}
