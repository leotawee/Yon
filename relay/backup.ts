// Phone keyring backup store (ADR-005). One opaque, fixed-size record per
// passkey, named by SHA-256 of the token T the phone derives from its PRF
// output. The relay never sees the record key E, so it can't read a record.
//
// - GET    /backup  Authorization: Yon <T hex>  -> 200 record + ETag, or 404
// - PUT    /backup  + If-None-Match: * (create) or If-Match: "<ver>" (update)
//                    -> 204 + ETag, 412 on a version mismatch, 507 when full
// - DELETE /backup  -> 204
//
// WHY: the version in ETag is the relay's own counter. The record's inner
// `ver` is encrypted, so the relay can't compare it.
import { Database } from "bun:sqlite";
import { chmodSync } from "node:fs";

/** 24-byte nonce + 4096-byte padded plaintext + 16-byte tag. */
export const RECORD_BYTES = 24 + 4096 + 16;

export interface BackupLimits {
  /** Allowed page origin for CORS, exact (e.g. https://yon.meo.in.th). */
  origin: string;
  perIpPerMinute: number; // every /backup request, preflights included
  writesPerTokenPerHour: number; // PUT and DELETE
  records: number; // global cap; new records get 507 past it
  idleDays: number; // records nobody reads or writes for this long are dropped
}

export const DEFAULT_BACKUP_LIMITS: Omit<BackupLimits, "origin"> = {
  perIpPerMinute: 30,
  writesPerTokenPerHour: 20,
  records: 50_000,
  idleDays: 400,
};

export interface Backup {
  handle(req: Request, ip: string): Promise<Response>;
  /** Drops idle records. Runs at open and once a day. */
  sweep(now?: number): number;
  close(): void;
}

const TOKEN = /^Yon ([0-9a-f]{64})$/;
const IF_MATCH = /^"(\d{1,15})"$/;
const DAY = 86_400_000;

/** Fixed-window counter per key, pruned every minute.
 *  TECH DEBT: in-process; move to Redis if the relay ever runs >1 instance. */
function windowLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { start: number; n: number }>();
  return {
    /** Seconds to wait, or 0 if this hit is allowed. */
    hit(key: string, now = Date.now()): number {
      const w = hits.get(key);
      if (!w || now - w.start >= windowMs) {
        hits.set(key, { start: now, n: 1 });
        return 0;
      }
      if (w.n >= max) return Math.max(1, Math.ceil((w.start + windowMs - now) / 1000));
      w.n++;
      return 0;
    },
    prune(now = Date.now()) {
      for (const [k, w] of hits) if (now - w.start >= windowMs) hits.delete(k);
    },
  };
}

export function openBackup(path: string, limits: BackupLimits): Backup {
  if (!/^https:\/\/[a-z0-9.-]+(:\d{1,5})?$|^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(limits.origin)) {
    throw new Error("Backup origin must be an exact https:// origin");
  }
  const db = new Database(path, { create: true, strict: true });
  // WHY: records are ciphertext, but the store must not be world-readable
  // (ADR-005). WAL files inherit the mode from the database file.
  if (path !== ":memory:") chmodSync(path, 0o600);
  db.run("PRAGMA journal_mode = WAL");
  db.run(`CREATE TABLE IF NOT EXISTS backup (
    key BLOB PRIMARY KEY,
    record BLOB NOT NULL,
    ver INTEGER NOT NULL,
    last_seen INTEGER NOT NULL
  ) WITHOUT ROWID`);

  const q = {
    get: db.query<{ record: Uint8Array; ver: number }, [Uint8Array]>("SELECT record, ver FROM backup WHERE key = ?"),
    touch: db.query("UPDATE backup SET last_seen = ? WHERE key = ?"),
    count: db.query<{ n: number }, []>("SELECT count(*) AS n FROM backup"),
    insert: db.query<{ ver: number }, [Uint8Array, Uint8Array, number]>(
      "INSERT INTO backup (key, record, ver, last_seen) VALUES (?, ?, 1, ?) ON CONFLICT DO NOTHING RETURNING ver",
    ),
    update: db.query<{ ver: number }, [Uint8Array, number, Uint8Array, number]>(
      "UPDATE backup SET record = ?, ver = ver + 1, last_seen = ? WHERE key = ? AND ver = ? RETURNING ver",
    ),
    remove: db.query("DELETE FROM backup WHERE key = ?"),
    sweep: db.query("DELETE FROM backup WHERE last_seen < ?"),
  };

  const perIp = windowLimiter(limits.perIpPerMinute, 60_000);
  const perToken = windowLimiter(limits.writesPerTokenPerHour, 3_600_000);

  const sweep = (now = Date.now()) => q.sweep.run(now - limits.idleDays * DAY).changes;
  sweep();
  const timers = [
    setInterval(() => sweep(), DAY),
    setInterval(() => {
      perIp.prune();
      perToken.prune();
    }, 60_000),
  ];
  for (const t of timers) t.unref();

  const cors = (origin: string | null): Record<string, string> =>
    origin === limits.origin
      ? { "Access-Control-Allow-Origin": origin, "Access-Control-Expose-Headers": "ETag", Vary: "Origin" }
      : { Vary: "Origin" };

  return {
    async handle(req, ip) {
      const origin = req.headers.get("origin");
      const base = cors(origin);
      // Uint8Array record bodies are Response-legal; the DOM BodyInit type just
      // doesn't name the ArrayBufferLike flavour.
      const reply = (
        status: number,
        body: BodyInit | Uint8Array | null = null,
        headers: Record<string, string> = {},
      ) => new Response(body as BodyInit | null, { status, headers: { ...base, "Cache-Control": "no-store", ...headers } });

      const wait = perIp.hit(ip);
      if (wait) return reply(429, "Too many requests", { "Retry-After": String(wait) });
      // WHY: a browser on another origin is refused here and by the missing
      // CORS headers; requests without Origin (curl, the deploy check) pass.
      if (origin !== null && origin !== limits.origin) return reply(403, "Forbidden");

      if (req.method === "OPTIONS") {
        return reply(204, null, {
          "Access-Control-Allow-Methods": "GET, PUT, DELETE",
          "Access-Control-Allow-Headers": "Authorization, If-Match, If-None-Match, Content-Type",
          "Access-Control-Max-Age": "600",
        });
      }

      const m = TOKEN.exec(req.headers.get("authorization") ?? "");
      if (!m) return reply(401, "Unauthorized");
      // WHY: store and look up only SHA-256(T); a leaked store gives no tokens.
      const key = new Uint8Array(new Bun.CryptoHasher("sha256").update(Buffer.from(m[1], "hex")).digest());
      const now = Date.now();

      if (req.method === "GET") {
        const row = q.get.get(key);
        if (!row) return reply(404, "No backup");
        q.touch.run(now, key);
        return reply(200, row.record, { ETag: `"${row.ver}"`, "Content-Type": "application/octet-stream" });
      }
      if (req.method !== "PUT" && req.method !== "DELETE") return reply(405, "Method not allowed", { Allow: "GET, PUT, DELETE, OPTIONS" });

      const tokenWait = perToken.hit(Buffer.from(key).toString("hex"));
      if (tokenWait) return reply(429, "Too many writes", { "Retry-After": String(tokenWait) });

      if (req.method === "DELETE") {
        q.remove.run(key);
        return reply(204);
      }

      const declared = Number(req.headers.get("content-length") ?? NaN);
      if (declared > RECORD_BYTES) return reply(413, "Too large");
      const ifNoneMatch = req.headers.get("if-none-match");
      const ifMatch = IF_MATCH.exec(req.headers.get("if-match") ?? "");
      if (ifNoneMatch !== "*" && !ifMatch) return reply(428, "If-Match or If-None-Match required");
      const body = new Uint8Array(await req.arrayBuffer());
      if (body.byteLength !== RECORD_BYTES) return reply(400, "Bad record size");

      // WHY: no await between the checks and the write below, so the cap and
      // the version check can't race another request (SQLite calls are sync).
      if (ifNoneMatch === "*") {
        if (q.count.get()!.n >= limits.records) return reply(507, "Full");
        const row = q.insert.get(key, body, now);
        return row ? reply(204, null, { ETag: `"${row.ver}"` }) : reply(412, "Exists");
      }
      const row = q.update.get(body, now, key, Number(ifMatch![1]));
      return row ? reply(204, null, { ETag: `"${row.ver}"` }) : reply(412, "Version mismatch");
    },
    sweep,
    close() {
      for (const t of timers) clearInterval(t);
      db.close();
    },
  };
}
