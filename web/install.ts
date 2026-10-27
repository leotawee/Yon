// Pure decision for the phone page's "Put Yon on your Home Screen" card. No DOM access, so it is unit-tested (install.test.ts).

export type InstallMode = "prompt" | "ios-steps" | "android-steps" | "none";

/** localStorage key for "Later". A per-device convenience only. */
export const DISMISSED_KEY = "yon-install-dismissed";

/** Which card to show. Order matters: installed or dismissed hides everything, then a browser prompt beats the manual steps. */
export function installMode(s: { ios: boolean; standalone: boolean; hasPrompt: boolean; dismissed: boolean }): InstallMode {
  if (s.standalone || s.dismissed) return "none";
  if (s.hasPrompt) return "prompt";
  if (s.ios) return "ios-steps";
  return "android-steps";
}

/** True only when storage says the user tapped "Later". Missing or throwing storage (private mode, blocked site data) reads as not dismissed. */
export function isDismissed(storage: Pick<Storage, "getItem"> | null): boolean {
  if (storage === null) return false;
  try {
    return storage.getItem(DISMISSED_KEY) !== null;
  } catch {
    // WHY: the card must still work when storage is blocked; it just reappears next visit.
    return false;
  }
}

/** sessionStorage key for "Not now" on the Open in Safari prompt. */
export const SAFARI_DISMISSED_KEY = "yon-safari-dismissed";

const OTHER_APPS = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|Line\/|Instagram|FBAN|FBAV/;

/** True on an iPhone page that is not in Safari (Chrome, LINE, Instagram…): its storage can't become a Home Screen app and gets no push. */
export function needsSafari(ua: string, ios: boolean, standalone: boolean): boolean {
  if (standalone || !ios) return false;
  // WHY: only real Safari has both Version/ and Safari/; other apps add their own token or drop one of the two.
  return !(ua.includes("Version/") && ua.includes("Safari/") && !OTHER_APPS.test(ua));
}
