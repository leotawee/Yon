import { expect, test } from "bun:test";
import { DISMISSED_KEY, installMode, isDismissed, needsSafari } from "./install";

test("installed or dismissed: nothing", () => {
  expect(installMode({ ios: false, standalone: true, hasPrompt: true, dismissed: false })).toBe("none");
  expect(installMode({ ios: true, standalone: false, hasPrompt: false, dismissed: true })).toBe("none");
});
test("browser prompt wins", () => {
  expect(installMode({ ios: false, standalone: false, hasPrompt: true, dismissed: false })).toBe("prompt");
});
test("iPhone without a prompt: pictures", () => {
  expect(installMode({ ios: true, standalone: false, hasPrompt: false, dismissed: false })).toBe("ios-steps");
});
test("other browsers without a prompt: text steps", () => {
  expect(installMode({ ios: false, standalone: false, hasPrompt: false, dismissed: false })).toBe("android-steps");
});
test("late prompt upgrades the card", () => {
  const s = { ios: false, standalone: false, dismissed: false };
  expect(installMode({ ...s, hasPrompt: false })).toBe("android-steps");
  expect(installMode({ ...s, hasPrompt: true })).toBe("prompt");
});
test("isDismissed: storage missing or throwing reads as not dismissed", () => {
  expect(isDismissed(null)).toBe(false);
  expect(isDismissed({ getItem: () => { throw new Error("blocked"); } })).toBe(false);
  expect(isDismissed({ getItem: (k) => (k === DISMISSED_KEY ? "1" : null) })).toBe(true);
});

const UA = {
  safari: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  chrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1",
  line: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1 Line/14.9.0",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.20.109 (iPhone14,5)",
  facebook: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/460.0.0.40.108;FBDV/iPhone14,5]",
  google: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/320.0.641786552 Mobile/15E148 Safari/604.1",
  webview: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
};
test("needsSafari: real iPhone Safari does not", () => {
  expect(needsSafari(UA.safari, true, false)).toBe(false);
});
test("needsSafari: other iPhone apps do", () => {
  for (const ua of [UA.chrome, UA.line, UA.instagram, UA.facebook, UA.google, UA.webview]) {
    expect(needsSafari(ua, true, false)).toBe(true);
  }
});
test("needsSafari: installed app or non-iPhone never", () => {
  expect(needsSafari(UA.safari, true, true)).toBe(false);
  expect(needsSafari(UA.chrome, true, true)).toBe(false);
  expect(needsSafari(UA.android, false, false)).toBe(false);
});
test("needsSafari: iPadOS desktop-mode Safari is Safari", () => {
  const ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
  expect(needsSafari(ua, true, false)).toBe(false);
});
