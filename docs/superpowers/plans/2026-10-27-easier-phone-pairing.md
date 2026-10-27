# Easier Phone Pairing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new phone pairs with one scan on any network: relay on by default, one code with no new/add question, and a guided install card on the phone.

**Architecture:** Rust settings turn "Reach from anywhere" on for fresh installs of builds with a built-in relay and make sure a room secret exists. The desktop Pair a phone sheet drops the path question and shows one QR with a switch between two sets of instructions. The phone page gets a pure `installMode` function plus a card that uses `beforeinstallprompt` on Android and literal SVG pictures on iPhone.

**Tech Stack:** Rust (Tauri, serde, ring), React + TypeScript (desktop webview), plain TypeScript page (`web/`, built by `scripts/build-link.ts`), `bun test`, `cargo test`.

**Spec:** `docs/superpowers/specs/2026-10-27-easier-phone-pairing-design.md`

## Global Constraints

- No new dependency (Rust or JS).
- Relay on by default only when `settings::default_relay()` is `Some`; builds without a relay keep `remote: false`.
- An existing settings file keeps its `remote` value; never switch existing users silently.
- "Pair again" (`replace` prop) behaviour is unchanged.
- The QR scanned in person stays the only way to pair; the install card makes no network calls.
- The phone page must not clear or rewrite `location.hash` (iPhone install keeps the pairing through it).
- `localStorage` holds only `yon-install-dismissed`; every read and write is in `try`/`catch`.
- Copy, exact: button **Show code**; switch options **First time on this phone** / **Yon icon already on this phone**; card title **Put Yon on your Home Screen**; buttons **Install Yon** and **Later**; desktop step 3 "On the phone, tap **Install** (Android) or follow the pictures (iPhone)."; hint prefix "On iPhone: " before "Don't scan with the Camera app: that adds a second Yon icon."
- Repo checks after every task: `bun run typecheck`, `bun run lint`, `bun test`; Rust tasks also `cargo test` in `src-tauri/`.

## Review Focus

1. **Settings file that can't be written on first launch** (read-only or full disk): the app still starts with `remote` on and a secret in memory; nothing panics. Test in Task 1.
2. **A valid saved room secret is never replaced** on load, or every existing relay pairing would break. Test in Task 1.
3. **`localStorage` throws** (private mode, blocked storage): the card still renders and **Later** hides it for this visit. Test in Task 4 (`dismissed` read failure → `false`) and checked in Task 5.
4. **`beforeinstallprompt` arrives after the card is shown**: the card switches from text steps to the **Install Yon** button. Test in Task 4 (mode recomputed with `hasPrompt: true`), wired in Task 5.
5. **The user dismisses Chrome's install prompt**: the event is single-use, so the card falls back to the Android text steps instead of a dead button. Wired and checked in Task 5.

---

### Task 1: Relay on by default, room secret on load (Rust)

**Files:**
- Modify: `src-tauri/src/settings.rs:93-158` (`defaults`, `load`), tests in `mod tests` (from line 458)
- Modify: `src-tauri/src/app.rs:1499-1506` (`set_remote`)

**Interfaces:**
- Produces: `Settings::defaults_with(downloads: &Path, relay: Option<String>) -> Settings` (`defaults` calls it with `default_relay()`); `pub fn new_room_secret() -> Result<String, String>` (32 bytes from ring `SystemRandom`, hex); `Settings::ensure_room_secret(&mut self) -> Result<bool, String>` (when `remote` is on and `room_secret` doesn't unhex to 32 bytes, set a new one and return `Ok(true)`; otherwise `Ok(false)`).

- [ ] **Step 1: Write the failing tests** in `settings.rs` `mod tests`:

```rust
#[test]
fn remote_defaults_follow_built_in_relay() {
    let dl = Path::new("/d");
    assert!(Settings::defaults_with(dl, Some("wss://relay.example.com".into())).remote);
    assert!(!Settings::defaults_with(dl, None).remote);
}

#[test]
fn ensure_room_secret_only_when_remote_and_missing() {
    let mut s = Settings::defaults_with(Path::new("/d"), Some("wss://r.example.com".into()));
    assert_eq!(s.ensure_room_secret(), Ok(true));
    assert!(crate::protocol::unhex::<32>(&s.room_secret).is_some());
    let kept = s.room_secret.clone();
    assert_eq!(s.ensure_room_secret(), Ok(false));
    assert_eq!(s.room_secret, kept);
    let mut off = Settings::defaults_with(Path::new("/d"), None);
    assert_eq!(off.ensure_room_secret(), Ok(false));
    assert!(off.room_secret.is_empty());
}

#[test]
fn load_keeps_remote_off_and_valid_secret() {
    // existing file with remote: false stays off; file with remote: true and a
    // valid secret loads the same secret twice
}

#[test]
fn load_with_unwritable_dir_still_has_secret() {
    // remote on in the file, room_secret empty, data_dir made read-only (0o500):
    // load returns remote == true and a valid 32-byte secret, no panic
}
```

Fill the two commented tests with the same temp-dir helpers `load_normalizes_relay_url` uses; write the file with `serde_json` from `defaults_with(...)`.

- [ ] **Step 2: Run** `cd src-tauri && cargo test settings::tests` — Expected: FAIL (`defaults_with`, `ensure_room_secret` not found).

- [ ] **Step 3: Implement.** `defaults_with` holds today's `defaults` body with `remote: relay.is_some()`; `defaults(downloads)` becomes `Self::defaults_with(downloads, default_relay())`. `new_room_secret` moves the ring code out of `set_remote`. `load`: after building `s` (both the file branch and the missing-file branch), call `ensure_room_secret()`; on `Ok(true)` call `save(data_dir)` and on a save error `eprintln!("[yon] settings: couldn't save the new room secret: {e}")` and keep going; on `Err` log the same way and keep `remote` on (`pair_phone` already falls back to the LAN code). `set_remote` replaces its inline block with `next.ensure_room_secret()?;` after setting `next.remote`.

- [ ] **Step 4: Run** `cd src-tauri && cargo test` — Expected: PASS, including `roundtrip_and_defaults` (update it only if it asserted `remote == false` from `defaults`; then assert against `defaults_with(dl, None)`).

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/settings.rs src-tauri/src/app.rs
git commit -m "feat(settings): Reach from anywhere on by default with a built-in relay"
```

### Task 2: `nextPairStep` without a path

**Files:**
- Modify: `src/pairFlow.ts`
- Test: `src/pairFlow.test.ts`

**Interfaces:**
- Produces: `type PairStep = "pair" | "needs_remote"`; `nextPairStep(s: { remote: boolean; effective_relay: string | null }): PairStep`. `PairPath` stays exported (tutorial variant).

- [ ] **Step 1: Replace the three `nextPairStep` tests** with:

```ts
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
```

- [ ] **Step 2: Run** `bun test src/pairFlow.test.ts` — Expected: FAIL (type error / wrong results).
- [ ] **Step 3: Implement** the body from the spec (Section 2 code block), with its `WHY` comment.
- [ ] **Step 4: Run** `bun test src/pairFlow.test.ts` — Expected: PASS. (`bun run typecheck` fails until Task 3; run it there.)
- [ ] **Step 5: Commit** together with Task 3 (the sheet is the only caller; the tree must typecheck at each commit).

### Task 3: Pair a phone sheet: one code, instruction switch

**Files:**
- Modify: `src/components/PairPhoneSheet.tsx`
- Modify: `src/styles.css` — remove the `.pair-choice` rules, add `.pair-switch` (two equal segments, full width of the 460 px sheet)

**Interfaces:**
- Consumes: Task 2 `nextPairStep(settings)`, `PairStep`.

- [ ] **Step 1: Name form.** Remove the `pair-choice` fieldset; the form's `onSubmit` calls `pair()`; one `<button type="submit" className="primary">Show code</button>` in `.actions` for both normal and `replace` (replace keeps its own label "Show code" already). `pair()` takes no argument; for non-replace it calls `nextPairStep(settings)` and on `"needs_remote"` shows the existing Turn on step. Delete the `no_relay` hint and the `disabled={… needsRemote === "no_relay"}` term.
- [ ] **Step 2: QR step.** New state `tab: PairPath` (default `"new"`). Render a `role="radiogroup"` `.pair-switch` with two `role="radio"` buttons (`aria-checked`), labels from Global Constraints, only when `qr.anywhere && !replace`. `PhoneTutorial variant={tab}` with today's two step lists; "new" step 3 text from Global Constraints. The "Don't scan…" hint shows when `tab === "add"`, prefixed "On iPhone: ". The IP-fallback link shows only when `!qr.anywhere && qr.fallback`. Heading: `tab === "add" ? \`Add to Yon on ${name}\` : \`Scan with ${name}\``.
- [ ] **Step 3: Run** `bun run typecheck && bun run lint && bun test` — Expected: 0 errors, all pass.
- [ ] **Step 4: Check in the running app** (`bun run tauri dev`; the sheet calls Tauri commands, so the plain Vite page can't show it). A dev build has no built-in relay, so: (a) as started → Pair a phone → LAN QR, no switch, IP link present; (b) start a local relay (`PORT=8787 bun run relay/relay.ts`), set `ws://127.0.0.1:8787` in Settings → Advanced, leave Reach from anywhere off → Pair a phone → Turn on step, then QR with the switch; (c) Pair a phone again → QR straight away; both tabs change the animation and steps, not the QR. Keyboard: Tab reaches both radios, Space selects. Screenshot each state.
- [ ] **Step 5: Commit**

```bash
git add src/pairFlow.ts src/pairFlow.test.ts src/components/PairPhoneSheet.tsx src/styles.css
git commit -m "feat(pair): one code for every phone, instructions switch instead of a question"
```

### Task 4: `installMode`

**Files:**
- Create: `web/install.ts`, `web/install.test.ts`

**Interfaces:**
- Produces: `type InstallMode = "prompt" | "ios-steps" | "android-steps" | "none"`; `installMode(s: { ios: boolean; standalone: boolean; hasPrompt: boolean; dismissed: boolean }): InstallMode`; `isDismissed(storage: Pick<Storage, "getItem"> | null): boolean`; `DISMISSED_KEY = "yon-install-dismissed"`.

- [ ] **Step 1: Write the failing tests:**

```ts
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
```

- [ ] **Step 2: Run** `bun test web/install.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** in the order of the spec's rules (Section 3).
- [ ] **Step 4: Run** `bun test web/install.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `git add web/install.ts web/install.test.ts && git commit -m "feat(phone): installMode for the Home Screen card"`

### Task 5: Install card on the phone page

**Files:**
- Modify: `web/link.html` (card inside `<section id="pick">`, before `#add-home`), `web/link.css`, `web/link.ts` (`init`, near `ui.subtitle.textContent = "Paired with Yon"` at line 972)
- Possibly modify: `web/push.ts:184` area only if Step 1 shows Chrome needs a service worker

**Interfaces:**
- Consumes: Task 4 `installMode`, `isDismissed`, `DISMISSED_KEY`; existing `ios`, `standalone`, `storage()` in `link.ts`.

- [ ] **Step 1: Device checks first (maintainer, real phones).** Android Chrome: open `https://yon.meo.in.th/phonelink/` paired, in DevTools remote console run `addEventListener("beforeinstallprompt", () => console.log("bip"))` and reload; note whether `bip` logs without push on. iPhone (current iOS): screenshot Safari's bottom bar and the share sheet. Record both results in the task's commit message. If `bip` never logs, register `sw.js` on load in a browser tab (`navigator.serviceWorker.register("sw.js")` when `!standalone`), reusing the call in `push.ts`.
- [ ] **Step 2: Markup.** `<div id="install" class="card" hidden>` with `<h2>Put Yon on your Home Screen</h2>`, `#install-prompt` (button **Install Yon**), `#install-android` (`<ol>`: "Tap the menu ⋮", "Tap Install app or Add to Home screen"), `#install-ios` (three `<figure>`s with inline `<svg>` drawn from the Step 1 screenshots, captions "Tap Share", "Tap Add to Home Screen", "Tap Add"), and **Later**. SVGs use the page's CSS variables for colour; no external images.
- [ ] **Step 3: Wiring in `link.ts`.** Module state `let installEvent: (Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }) | null`. Listen for `beforeinstallprompt` (`preventDefault`, store, `renderInstall()`), `appinstalled` (hide card). `renderInstall()` computes `installMode({ ios, standalone, hasPrompt: installEvent !== null, dismissed })` where `dismissed` is a module `let` initialised from `isDismissed(storage())`, and shows exactly one of the three blocks or hides the card. Call it after "Paired with Yon". **Install Yon**: `await installEvent.prompt()`, then `installEvent = null` whatever `userChoice` says, then `renderInstall()` (dismissed prompt → text steps). **Later**: `dismissed = true`, `try { storage()?.setItem(DISMISSED_KEY, "1") } catch {}`, `renderInstall()`. Don't touch `location.hash`.
- [ ] **Step 4: Run** `bun run typecheck && bun run lint && bun test && bun run build:link` — Expected: all pass; `build:link` still passes its CSP/SRI guard.
- [ ] **Step 5: Check in the browser pane.** Run `bun run tauri dev` with Reach from anywhere off, Pair a phone, and in the app's DevTools read the LAN pairing URL from the `pair_phone` response (`qr.url`). Open that URL in the browser pane: the computer serves this page, and "Paired with Yon" shows once it connects. Then: dispatch `new Event("beforeinstallprompt")` with a stub `prompt` → **Install Yon** shows; stub resolves `dismissed` → text steps; iPhone UA (`resize_window` mobile + UA override) → three pictures; `localStorage` blocked (override `Storage.prototype.getItem` to throw) → card shows, **Later** hides it; reload in standalone emulation (`display-mode` media) → no card. Confirm `location.hash` unchanged after each. Screenshots.
- [ ] **Step 6: Commit**

```bash
git add web/link.html web/link.css web/link.ts   # plus web/push.ts if Step 1 required it
git commit -m "feat(phone): Home Screen card: Install button on Android, pictures on iPhone"
```

### Task 6: Docs

**Files:**
- Modify: `docs/adr/ADR-003-yon-link-anywhere-relay.md` (new addendum at the end), `CHANGELOG.md` (`## Unreleased`)

- [ ] **Step 1: ADR-003 addendum** "(2026-10-27): on by default": replaces "stays off by default" for builds with a built-in relay; existing settings keep their value; trade-off: transfers at home go through the relay (speed capped by the internet connection and 64 MiB/s per connection), and the relay and Cloudflare see IPs, timing and sizes from the first pairing; content stays sealed; direct LAN from the HTTPS page is a follow-up. Link the spec.
- [ ] **Step 2: CHANGELOG** under Unreleased: **New** — pairing a phone is one code for every phone, and the phone page helps you put Yon on the Home Screen (Install button on Android, pictures on iPhone). **Changed** — new installs turn on Reach from anywhere: works on any network, transfers at home go through the relay and can be slower than Wi-Fi; turn it off in Settings. Also the push-icon line from commit `8000948` (push notifications use the Yon icon without transparent edges).
- [ ] **Step 3: Commit** `git add docs/adr/ADR-003-yon-link-anywhere-relay.md CHANGELOG.md && git commit -m "docs: ADR-003 addendum and changelog for easier pairing"`
