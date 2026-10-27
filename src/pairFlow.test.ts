import { expect, test } from "bun:test";
import { nextPairStep, shortName } from "./pairFlow";

test("relay on: pair straight away", () => {
  expect(nextPairStep({ remote: true, effective_relay: "wss://r" })).toBe("pair");
});

test("relay available but off: turn it on first", () => {
  expect(nextPairStep({ remote: false, effective_relay: "wss://r" })).toBe("needs_remote");
});

test("no relay: pair with a LAN code", () => {
  expect(nextPairStep({ remote: false, effective_relay: null })).toBe("pair");
  expect(nextPairStep({ remote: true, effective_relay: null })).toBe("pair");
});

test("shortName keeps short names and trims long ones with an ellipsis", () => {
  expect(shortName("Leo's MacBook")).toBe("Leo's MacBook");
  expect(shortName("A very long computer name here")).toBe("A very long comput…");
  expect(shortName("  padded  ")).toBe("padded");
  expect(shortName("abcdef", 3)).toBe("abc…");
});
