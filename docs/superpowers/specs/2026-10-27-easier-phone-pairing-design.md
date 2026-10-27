# Easier phone pairing: relay first, one code, guided install

**Status:** Approved in chat (2026-10-27), spec under review
**Builds on:** 2026-09-28-anywhere-default-relay, 2026-10-09-pair-phone-tutorial,
ADR-003 (relay), ADR-005 (passkey backup)
**Supersedes:** decision 1 of 2026-10-09-pair-phone-tutorial (ask before the code)

## Problem

Pairing a phone is the hardest part of Yon on mobile. The maintainer named
three pains:

1. **Add to Home Screen by hand.** After the scan the phone shows one line of
   text ("Tap Share, then Add to Home Screen") and nothing that helps.
2. **Same Wi-Fi, and the link dies when the IP changes.** `remote` defaults to
   `false` (`src-tauri/src/settings.rs:104`), so a new install's main QR is a
   LAN link to the computer's current address.
3. **Every extra computer is another walk and scan**, and deleting the icon
   loses them all.

Pain 3's "deleted the icon" case is ADR-005 (passkey backup, steps 4–5). This
spec fixes pains 1 and 2 and removes a question that makes pairing feel
harder than it is. Adding a brand-new computer still takes one scan.

## Goals

- A new phone pairs with **one scan and at most two taps** on the computer,
  on any network.
- The pairing keeps working when the phone or the computer changes Wi-Fi or
  IP.
- No app to install, no new dependency, and the QR scanned in person stays
  the root of trust.

## Decisions

1. **Relay first.** On a fresh install of a build with a built-in relay
   (`settings::default_relay()` is `Some`), "Reach from anywhere" starts on.
   Existing settings files keep their value. Builds without a relay keep
   `remote: false` and LAN codes.
2. **Accept slower transfers at home.** With the relay on, every transfer
   goes through it, at home too: the HTTPS page can't reach the computer's
   `http://` LAN address (ADR-003 addendum). Speed is capped by the internet
   connection and the relay (64 MiB/s per connection) instead of Wi-Fi.
   A direct LAN path from the HTTPS page is a follow-up (see Out of scope).
3. **One code, no question.** The name form's two buttons ("Yon is already on
   this phone" / "First time on this phone") become one **Show code**. The
   relay code works for both the Camera scan and **Add computer** inside the
   Yon icon, so the user doesn't have to choose before seeing it.
4. **Guided install on the phone.** After the first connection, the page
   shows a card: an **Install Yon** button on Android (`beforeinstallprompt`),
   three literal pictures of the Share → Add to Home Screen → Add steps on
   iPhone.
5. "Pair again" (`replace`) is unchanged.

## Section 1: relay on by default (Rust)

- `Settings::default()` sets `remote: default_relay().is_some()` instead of
  `false`. `relay_url` stays empty (the built-in relay is used through
  `effective_relay`).
- Room secret: today it is made only in `set_remote` (`src-tauri/src/app.rs`,
  `if enabled && next.room_secret.is_empty()`). With `remote: true` from
  defaults and no secret, `pair_phone` would silently fall back to a LAN code
  (its `match (unhex(room_secret), anywhere_relay)`). Move the generation into
  `settings::new_room_secret() -> Result<String, String>` (ring
  `SystemRandom`, 32 bytes, hex), call it from `set_remote` as today, and in
  `Settings::load` when `remote` is on and the secret is empty or invalid
  (fresh defaults included), then save. A failure leaves `remote` on with no
  secret, which `pair_phone` already handles by showing the LAN code.
- `Settings::load` otherwise keeps a file's values: a settings file that
  exists has `remote` set, so existing users are not switched silently.
- Settings → Reach from anywhere stays a switch; turning it off goes back to
  LAN codes.
- ADR-003 gets an addendum: "stays off by default" is replaced by "on by
  default in builds with a built-in relay", with the speed and privacy
  trade-off (the relay and Cloudflare see IPs, timing and sizes from the
  first pairing; content stays end-to-end encrypted).

Tests (Rust): defaults with and without a built-in relay (`default_relay_from`
is already a pure function: add a `defaults_with(relay: Option<&str>)` seam
if `Default` can't be tested directly); a loaded file with `remote: false`
stays `false`; loading defaults with a relay gives a valid 32-byte room
secret, and loading again keeps the same one.

## Section 2: Pair a phone sheet (desktop)

`src/pairFlow.ts`:

```ts
export type PairStep = "pair" | "needs_remote";
/** WHY: one code serves both Camera and Add computer only when it goes through
 * the relay; with a relay available but off, turn it on first (one click, once). */
export function nextPairStep(s: { remote: boolean; effective_relay: string | null }): PairStep {
  return s.effective_relay && !s.remote ? "needs_remote" : "pair";
}
```

`PairPath` stays as the tutorial variant type, not a pairing input.

| State | After **Show code** |
| ----- | ------------------- |
| `remote` on | Relay QR |
| `remote` off, relay available | Existing "Turn on Reach from anywhere" step, then relay QR |
| No relay (dev or self-built) | LAN QR, "First time" instructions only (Add computer accepts relay codes only) |

`src/components/PairPhoneSheet.tsx`:

- Name form: **Phone name** (kept; there is no rename API) and one primary
  **Show code** submit. The `pair-choice` fieldset goes away.
- QR step: one QR, then a two-option switch (`role="radiogroup"`):
  **First time on this phone** (default) and **Yon icon already on this
  phone**. It switches the existing `PhoneTutorial` variant and step list
  only; the QR does not change. With a LAN QR the switch is hidden.
- "First time" step 3 becomes: "On the phone, tap **Install** (Android) or
  follow the pictures (iPhone)."
- "Already" keeps "Don't scan with the Camera app: that adds a second Yon
  icon", now prefixed "On iPhone:". Android shares storage between Chrome
  and the installed app, so a Camera scan there lands in the same keyring.
- "Link doesn't open? Try this code instead" (IP fallback) shows only with a
  LAN QR.
- `needs_remote` with no relay (`no_relay` today) can no longer happen from
  this sheet; the "Set a relay address in Settings → Advanced first" text is
  removed with it.

Tests: `src/pairFlow.test.ts` covers the three states. The sheet is checked
in the browser pane in all three states.

## Section 3: install card (phone page)

`web/install.ts` (new, pure):

```ts
export type InstallMode = "prompt" | "ios-steps" | "android-steps" | "none";
export function installMode(s: { ios: boolean; standalone: boolean; hasPrompt: boolean; dismissed: boolean }): InstallMode;
```

- `standalone` or `dismissed` → `"none"`.
- `hasPrompt` → `"prompt"`.
- `ios` → `"ios-steps"`.
- Otherwise → `"android-steps"` (menu ⋮ → Install app / Add to Home screen).

`web/link.ts`:

- Listens for `beforeinstallprompt` (calls `preventDefault`, keeps the
  event) and `appinstalled` (hides the card).
- Shows the card after the first successful connection to a computer, under
  "Connected to <name>", in a browser tab only (`standalone` is false).
- **Install Yon** calls the kept event's `prompt()`; the outcome hides the
  card or leaves it.
- **Later** hides the card and stores `yon-install-dismissed` in
  `localStorage` (a per-device convenience; read and write in `try`/`catch`,
  and a lost value only means the card shows again). The one-line
  `#add-home` tip stays as the fallback.
- If Chrome doesn't fire `beforeinstallprompt` without a registered service
  worker, register `sw.js` on load in a browser tab. It has no fetch handler,
  so it can't intercept requests. Verify on a real Android phone first;
  register only if needed.

`web/link.html` / `web/link.css`: the card markup. iPhone pictures are three
inline SVGs, literal: Safari's bottom bar with the Share button ringed; the
share sheet with **Add to Home Screen** highlighted; the **Add** button.
Before drawing, take screenshots on the current iOS: if the compact tab bar
puts Share under ⋯, picture 1 shows ⋯ → Share. No images are loaded, so the
phone CSP (`img-src`) doesn't change.

Constraint: installing must keep the pairing. Android shares storage with
Chrome. iPhone uses today's path (the page reads `location.hash` and stores
it, `web/link.ts` `init`); this change must not clear or rewrite the hash.

Tests: `web/install.test.ts` covers every mode. The card is checked in the
browser pane with a dispatched `beforeinstallprompt` and with an iPhone user
agent. On real devices (maintainer): Android **Install** gives a working
icon; iPhone, following the pictures, gives an icon that is still paired.

## Security

- Relay by default widens what the relay sees by default (IPs, timing,
  sizes); content stays sealed (ADR-003). Documented in the ADR-003 addendum
  and the Settings switch.
- No new trust: the QR stays the only way to pair. The install card adds no
  network calls.
- `localStorage` holds only the dismissed flag.

## Out of scope / follow-ups

- Direct LAN transfers from the HTTPS page (needs a certificate for the
  computer or WebRTC).
- Adding a second computer without walking to it ("computer introduces
  computer", approach B).
- Renaming a phone after pairing.
- In-app browsers (LINE, Instagram): a Camera scan opens Safari or Chrome.

## Files

| File | Change |
| ---- | ------ |
| `src-tauri/src/settings.rs` | `remote` default from `default_relay()`; `new_room_secret()`; secret on load; tests |
| `src-tauri/src/app.rs` | `set_remote` calls `settings::new_room_secret()` |
| `docs/adr/ADR-003-yon-link-anywhere-relay.md` | Addendum: relay on by default |
| `src/pairFlow.ts`, `src/pairFlow.test.ts` | `nextPairStep(settings)`, two steps |
| `src/components/PairPhoneSheet.tsx` | One Show code; QR-step switch; copy |
| `web/install.ts`, `web/install.test.ts` | `installMode` |
| `web/link.ts`, `web/link.html`, `web/link.css` | Install card |
| `CHANGELOG.md` | Unreleased: easier pairing, relay on by default for new installs |
