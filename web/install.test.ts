import { expect, test } from "bun:test";
import { DISMISSED_KEY, installMode, isDismissed } from "./install";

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
