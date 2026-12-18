// End-to-end check of a deployed relay, through whatever proxy/tunnel sits in
// front of it: WebSocket upgrade on /computer and /phone/<room>, room proof,
// and a 1 MiB frame each way (the size Yon Link chunks use).
//
//   bun relay/check.ts wss://relay.example.com
//   bun relay/check.ts wss://relay.example.com --sustained   (+ tunnel benchmark)
//
// The benchmark is measurement only — it reports MiB/s and makes no promise
// about it; the relay's own 64 MiB/s per-connection cap is an upper bound.
import { roomOf } from "./relay";

const sustained = process.argv.includes("--sustained");
const base = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^wss?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(base)) {
  console.error("usage: bun relay/check.ts wss://relay.example.com [--sustained]");
  process.exit(2);
}

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const open = (url: string) =>
  new Promise<WebSocket>((ok, fail) => {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    const t = setTimeout(() => fail(new Error(`no upgrade within 10 s: ${url}`)), 10_000);
    ws.onopen = () => (clearTimeout(t), ok(ws));
    ws.onerror = () => (clearTimeout(t), fail(new Error(`upgrade failed: ${url}`)));
  });
const next = (ws: WebSocket) =>
  new Promise<string | ArrayBuffer>((ok, fail) => {
    const t = setTimeout(() => fail(new Error("no message within 10 s")), 10_000);
    ws.onmessage = (e) => (clearTimeout(t), ok(e.data));
    ws.onclose = (e) => (clearTimeout(t), fail(new Error(`closed ${e.code} ${e.reason}`)));
  });
const step = async <T>(name: string, f: () => Promise<T>): Promise<T> => {
  const t0 = performance.now();
  try {
    const r = await f();
    console.log(`ok   ${name} (${Math.round(performance.now() - t0)} ms)`);
    return r;
  } catch (e) {
    console.log(`FAIL ${name}: ${(e as Error).message}`);
    process.exit(1);
  }
};

const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
const room = roomOf(secret);
const payload = crypto.getRandomValues(new Uint8Array(1024 * 1024));

const computer = await step("upgrade /computer", () => open(`${base}/computer`));
await step("room confirmed", async () => {
  computer.send(secret);
  if ((await next(computer)) !== room) throw new Error("relay confirmed a different room");
});
const phone = await step("upgrade /phone/<room>", () => open(`${base}/phone/${room}`));
await step("1 MiB phone → computer → phone", async () => {
  const got = next(computer);
  phone.send(payload);
  const f = new Uint8Array((await got) as ArrayBuffer);
  if (f.length !== 4 + payload.length || hex(f.subarray(4)) !== hex(payload)) throw new Error("frame changed");
  // Echo back with the phone id the relay added.
  const reply = next(phone);
  computer.send(f);
  const r = new Uint8Array((await reply) as ArrayBuffer);
  if (hex(r) !== hex(payload)) throw new Error("reply changed");
});
await step("unknown room refused", async () => {
  const other = roomOf(hex(crypto.getRandomValues(new Uint8Array(32))));
  const ws = await open(`${base}/phone/${other}`).catch(() => null);
  if (ws) throw new Error("relay accepted a phone for a room with no computer");
});
phone.close();
computer.close();

// --- Sustained benchmark (ADR-006 Decision 7): push 64 MiB through a tunnel
// pair, one 1 MiB chunk in flight, echo-confirmed. Needs YON_TUNNEL=1 on the
// relay; otherwise it reports the skip and the check still passes.
if (sustained) {
  const MIB = 1024 * 1024;
  const TOTAL_MIB = 64;
  await step("sustained 64 MiB through a tunnel pair", async () => {
    const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
    const t = hex(crypto.getRandomValues(new Uint8Array(32)));
    const nonce = hex(crypto.getRandomValues(new Uint8Array(8)));
    const comp = await open(`${base}/computer`);
    try {
      comp.send(secret);
      if ((await next(comp)) !== roomOf(secret)) throw new Error("relay confirmed a different room");
      comp.send(`reg ${t}`);
      const sender = await open(`${base}/tunnel/${roomOf(t)}/${nonce}`);
      try {
        sender.send(t); // prove, then the relay files the knock and nudges
        await next(comp); // the nudge proves the knock was filed
        const receiver = await open(`${base}/tunnel/${roomOf(t)}/${nonce}`);
        try {
          receiver.send(t); // join
          const chunk = crypto.getRandomValues(new Uint8Array(MIB));
          // Pace under the relay's 64 MiB/s per-connection cap so a fast
          // link measures the pipe, not the cap's close.
          let wStart = performance.now();
          let wBytes = 0;
          const pace = async (n: number) => {
            const now = performance.now();
            if (now - wStart >= 1000) {
              wStart = now;
              wBytes = 0;
            }
            wBytes += n;
            if (wBytes > 48 * MIB) {
              const wait = 1000 - (now - wStart);
              if (wait > 0) await new Promise((r) => setTimeout(r, wait));
              wStart = performance.now();
              wBytes = n;
            }
          };
          let echoed = 0;
          receiver.onmessage = () => echoed++;
          const t0 = performance.now();
          for (let i = 0; i < TOTAL_MIB; i++) {
            await pace(MIB);
            sender.send(chunk);
            const { promise, reject, resolve } = Promise.withResolvers<void>();
            const fail = setTimeout(() => reject(new Error("echo stalled")), 30_000);
            const tick = () =>
              echoed > i ? (clearTimeout(fail), resolve()) : setTimeout(tick, 5);
            tick();
            await promise;
          }
          const secs = (performance.now() - t0) / 1000;
          console.log(`     ${TOTAL_MIB} MiB each way in ${secs.toFixed(2)} s (${Math.round(TOTAL_MIB / secs)} MiB/s)`);
        } finally {
          receiver.close();
        }
      } finally {
        sender.close();
      }
    } finally {
      comp.close();
    }
  });
}
console.log("relay OK");
