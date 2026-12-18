import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Backup, type BackupLimits, DEFAULT_BACKUP_LIMITS, RECORD_BYTES, openBackup } from "./backup";
import { DEFAULT_LIMITS, type RelayServer, startRelay } from "./relay";

const ORIGIN = "https://yon.meo.in.th";
const T = "ab".repeat(32);
const OTHER = "cd".repeat(32);
let server: RelayServer | null = null;
let backup: Backup | null = null;

afterEach(() => {
  server?.stop(true);
  backup?.close();
  server = null;
  backup = null;
});

function start(limits: Partial<BackupLimits> = {}, path = ":memory:") {
  backup = openBackup(path, { ...DEFAULT_BACKUP_LIMITS, origin: ORIGIN, ...limits });
  server = startRelay(0, DEFAULT_LIMITS, backup);
  return `http://127.0.0.1:${server.port}/backup`;
}

const record = (fill: number) => new Uint8Array(RECORD_BYTES).fill(fill);

function call(url: string, method: string, headers: Record<string, string> = {}, body?: Uint8Array) {
  // Bun's fetch accepts a raw body; the DOM type just doesn't name the
  // ArrayBufferLike flavour.
  return fetch(url, { method, headers, body: body as BodyInit | undefined });
}
const auth = (token = T) => ({ Authorization: `Yon ${token}` });

test("create, read, update with ETag, delete", async () => {
  const url = start();
  expect((await call(url, "GET", auth())).status).toBe(404);

  const created = await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, record(1));
  expect(created.status).toBe(204);
  expect(created.headers.get("etag")).toBe('"1"');

  const got = await call(url, "GET", auth());
  expect(got.status).toBe(200);
  expect(got.headers.get("etag")).toBe('"1"');
  expect(got.headers.get("cache-control")).toBe("no-store");
  expect(new Uint8Array(await got.arrayBuffer())).toEqual(record(1));

  const updated = await call(url, "PUT", { ...auth(), "If-Match": '"1"' }, record(2));
  expect(updated.status).toBe(204);
  expect(updated.headers.get("etag")).toBe('"2"');
  expect(new Uint8Array(await (await call(url, "GET", auth())).arrayBuffer())).toEqual(record(2));

  expect((await call(url, "DELETE", auth())).status).toBe(204);
  expect((await call(url, "GET", auth())).status).toBe(404);
});

test("a token only reaches its own record", async () => {
  const url = start();
  await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, record(1));
  expect((await call(url, "GET", auth(OTHER))).status).toBe(404);
  expect((await call(url, "PUT", { ...auth(OTHER), "If-Match": '"1"' }, record(9))).status).toBe(412);
});

test("version conflicts give 412: stale If-Match, second create", async () => {
  const url = start();
  await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, record(1));
  await call(url, "PUT", { ...auth(), "If-Match": '"1"' }, record(2));
  // Another device still holds version 1.
  expect((await call(url, "PUT", { ...auth(), "If-Match": '"1"' }, record(3))).status).toBe(412);
  expect((await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, record(3))).status).toBe(412);
  expect(new Uint8Array(await (await call(url, "GET", auth())).arrayBuffer())).toEqual(record(2));
});

test("two writers racing on the same version: exactly one wins", async () => {
  const url = start();
  await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, record(1));
  const [a, b] = await Promise.all([
    call(url, "PUT", { ...auth(), "If-Match": '"1"' }, record(2)),
    call(url, "PUT", { ...auth(), "If-Match": '"1"' }, record(3)),
  ]);
  expect([a.status, b.status].sort()).toEqual([204, 412]);
});

test("bad or missing token is 401", async () => {
  const url = start();
  expect((await call(url, "GET")).status).toBe(401);
  expect((await call(url, "GET", { Authorization: `Yon ${"AB".repeat(32)}` })).status).toBe(401);
  expect((await call(url, "GET", { Authorization: `Bearer ${T}` })).status).toBe(401);
  expect((await call(url, "GET", { Authorization: `Yon ${T}0` })).status).toBe(401);
});

test("PUT needs a precondition and an exact record size", async () => {
  const url = start();
  expect((await call(url, "PUT", auth(), record(1))).status).toBe(428);
  const short = new Uint8Array(RECORD_BYTES - 1);
  expect((await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, short)).status).toBe(400);
  const long = new Uint8Array(RECORD_BYTES + 1);
  expect((await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, long)).status).toBe(413);
  // Past the server's body cap entirely.
  const huge = new Uint8Array(64 * 1024);
  expect((await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, huge)).status).toBe(413);
  expect((await call(url, "GET", auth())).status).toBe(404);
});

test("other methods are 405", async () => {
  const url = start();
  expect((await call(url, "POST", auth(), record(1))).status).toBe(405);
});

test("global cap: new records get 507, existing ones still update", async () => {
  const url = start({ records: 1 });
  expect((await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, record(1))).status).toBe(204);
  expect((await call(url, "PUT", { ...auth(OTHER), "If-None-Match": "*" }, record(1))).status).toBe(507);
  expect((await call(url, "PUT", { ...auth(), "If-Match": '"1"' }, record(2))).status).toBe(204);
});

test("per-IP limit: 429 with Retry-After", async () => {
  const url = start({ perIpPerMinute: 3 });
  for (let i = 0; i < 3; i++) expect((await call(url, "GET", auth())).status).toBe(404);
  const limited = await call(url, "GET", auth());
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
});

test("per-token write limit: 429 for that token only", async () => {
  const url = start({ writesPerTokenPerHour: 2 });
  await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, record(1));
  await call(url, "PUT", { ...auth(), "If-Match": '"1"' }, record(2));
  const limited = await call(url, "PUT", { ...auth(), "If-Match": '"2"' }, record(3));
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  expect((await call(url, "DELETE", auth())).status).toBe(429);
  // Reads and other tokens are not affected.
  expect((await call(url, "GET", auth())).status).toBe(200);
  expect((await call(url, "PUT", { ...auth(OTHER), "If-None-Match": "*" }, record(1))).status).toBe(204);
});

test("CORS: preflight and responses for the page origin only", async () => {
  const url = start();
  const pre = await call(url, "OPTIONS", {
    Origin: ORIGIN,
    "Access-Control-Request-Method": "PUT",
    "Access-Control-Request-Headers": "authorization, if-match",
  });
  expect(pre.status).toBe(204);
  expect(pre.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  expect(pre.headers.get("access-control-allow-methods")).toContain("PUT");
  expect(pre.headers.get("access-control-allow-headers")).toContain("If-Match");

  const got = await call(url, "GET", { ...auth(), Origin: ORIGIN });
  expect(got.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  expect(got.headers.get("access-control-expose-headers")).toBe("ETag");

  for (const origin of ["https://evil.example", "null", `${ORIGIN}.evil.example`]) {
    const bad = await call(url, "OPTIONS", { Origin: origin, "Access-Control-Request-Method": "GET" });
    expect(bad.status).toBe(403);
    expect(bad.headers.get("access-control-allow-origin")).toBeNull();
    expect((await call(url, "GET", { ...auth(), Origin: origin })).status).toBe(403);
  }
});

test("idle records are dropped; reads keep a record alive", async () => {
  const url = start();
  await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, record(1));
  await call(url, "PUT", { ...auth(OTHER), "If-None-Match": "*" }, record(1));
  const day = 86_400_000;
  expect(backup!.sweep(Date.now() + 399 * day)).toBe(0);
  expect(backup!.sweep(Date.now() + 401 * day)).toBe(2);
  expect((await call(url, "GET", auth())).status).toBe(404);
});

test("relay without a store answers 404 on /backup", async () => {
  server = startRelay(0, DEFAULT_LIMITS);
  const res = await call(`http://127.0.0.1:${server.port}/backup`, "GET", auth());
  expect(res.status).toBe(404);
  expect(await res.text()).toBe("Not found");
});

// Windows: chmod is a no-op beyond the read bit, so a 0600 file can never be
// observed there — the privacy guarantee is a POSIX one.
const testOnPosix = process.platform === "win32" ? test.skip : test;

testOnPosix("store file is private (0600)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yon-backup-"));
  try {
    const path = join(dir, "backup.sqlite");
    const url = start({}, path);
    await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, record(7));
    expect(statSync(path).mode & 0o777).toBe(0o600);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("store survives a restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yon-backup-"));
  try {
    const path = join(dir, "backup.sqlite");
    let url = start({}, path);
    await call(url, "PUT", { ...auth(), "If-None-Match": "*" }, record(7));
    server!.stop(true);
    backup!.close();
    url = start({}, path);
    const got = await call(url, "GET", auth());
    expect(got.headers.get("etag")).toBe('"1"');
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(record(7));
  } finally {
    // WHY: Windows can report EBUSY while the stopped server's sqlite handle
    // is still released; the temp dir is the OS's to clean, so cleanup must
    // never fail the test.
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // leave the temp dir behind rather than flake
    }
  }
});

test("origin must be an exact https origin", () => {
  for (const origin of ["*", "https://a.example/", "yon.meo.in.th", "http://yon.meo.in.th"]) {
    expect(() => openBackup(":memory:", { ...DEFAULT_BACKUP_LIMITS, origin })).toThrow();
  }
});
