---
name: Yon
description: Toss files to nearby devices — calm, precise, marigold-tinted glass over a quiet stage.
colors:
  marigold: "#FEDD00"
  ink: "#1e222b"
  ink-dark: "#eceef2"
  paper: "#f5f6f8"
  paper-dark: "#181b21"
  surface: "#ffffff"
  surface-dark: "#22262e"
  muted: "#676d7c"
  muted-dark: "#8e95a5"
  line: "#e3e6eb"
  line-dark: "#323741"
  ok: "#1f7d55"
  ok-dark: "#5cc596"
  bad: "#c13a3a"
  bad-dark: "#f07878"
  avatar: "#e9ecf1"
  avatar-dark: "#2b3039"
typography:
  headline:
    fontFamily: "system-ui, -apple-system, 'Segoe UI Variable', 'Segoe UI', Roboto, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI Variable', 'Segoe UI', Roboto, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI Variable', 'Segoe UI', Roboto, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI Variable', 'Segoe UI', Roboto, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  initials:
    fontFamily: "system-ui, -apple-system, 'Segoe UI Variable', 'Segoe UI', Roboto, sans-serif"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.02em"
rounded:
  sheet: "18px"
  drop-zone: "28px"
  menu: "12px"
  control: "10px"
  phone-control: "14px"
  pill: "999px"
  circle: "50%"
spacing:
  window-y: "18px"
  window-x: "24px"
  orbit-gap: "28px 40px"
  device-slot: "168px"
  sheet-padding: "1.25rem"
components:
  button-primary:
    backgroundColor: "{colors.marigold}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 20px"
    height: "48px"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
  button-icon:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    size: "36px"
  device-avatar:
    backgroundColor: "{colors.avatar}"
    textColor: "{colors.ink}"
    rounded: "{rounded.circle}"
    size: "96px"
  pair-fab:
    backgroundColor: "color-mix(in oklab, {colors.marigold} 85%, transparent)"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "10px 20px 10px 16px"
    height: "48px"
  sheet:
    backgroundColor: "rgb(255 255 255 / 0.74)"
    textColor: "{colors.ink}"
    rounded: "{rounded.sheet}"
    padding: "{spacing.sheet-padding}"
---

# Design System: Yon

## Overview

**Creative North Star: "The Open Palm" (มือที่โยน)**

Yon looks like an open palm held out: relaxed, always ready to give, asking nothing back. The stage declares its one idea and obeys it — devices are big friendly circles, progress is a marigold ring around the device you tossed to, and everything else stays quiet (styles.css:1-3). The marigold (ดาวเรือง) appears only on the one live thing: the device under your files, the ring filling around a send, the single primary button. Its rarity is the message.

Floating surfaces are made of real glass — translucent, blurred, lit from a top edge — because they genuinely hover over a softly lit backdrop; the glass is structural material that communicates what floats above the stage, not decoration. Every control answers every state (hover, focus, disabled, busy, error) with the same calm voice: nothing jumps, nothing shouts, nothing lies.

**The New Marigold.** The brand yellow is #FEDD00 — a much lighter marigold than the original #e8a317 it replaced. One yellow serves both color schemes (~12.8:1 against dark ink, ~12:1 against light ink). Its lightness means it can never be the contrast carrier on light surfaces: every accent *indicator* (progress ring, drop target, badge, progress bar) pairs the yellow with an ink edge, and accent *surfaces* always carry ink text. That pairing rule is the price of the brand color and it is not negotiable.

**Key Characteristics:**
- One accent voice, spent on exactly one element per screen
- Liquid glass reserved for the few large floating surfaces; small controls stay translucent without blur
- Depth = floating order (sheet > tray > stage), expressed through glass opacity + shadow scale
- Circles everywhere devices appear; the ring is the only progress indicator
- Every motion has a reduced-motion answer; every glass effect has a reduced-transparency answer

## Colors

A warm paper neutral field with a single marigold voice and two functional tones (ok/bad) that only ever report outcomes. Light and dark are equal citizens — every token has a dark twin, defined together in `src/styles.css` `:root` and the `prefers-color-scheme` block.

### Primary
- **Marigold** (#FEDD00, both color schemes): the accent. The ring around a sending device (over its ink halo), the drag target's halo, the primary button, the fab. Used on ≤ one live element per screen — rarity is the point. Never as bare indicator on a light surface without its ink edge.

### Neutral
- **Paper** (#f5f6f8, dark #181b21): the page behind everything.
- **Surface** (#ffffff, dark #22262e): raised cards, sheets' solid fallback.
- **Ink** (#1e222b, dark #eceef2): all primary text and the focus-indicator ink ring.
- **Muted** (#676d7c, dark #8e95a5): hints, secondary states, quiet buttons. Held at ≥4.5:1 on Paper and Surface (WCAG AA).
- **Line** (#e3e6eb, dark #323741): hairline borders and the dashed search circle.
- **Avatar** (#e9ecf1, dark #2b3039): resting device circles before interaction tints them.

### Functional
- **Ok** (#1f7d55, dark #5cc596): success status text and paired confirmations, ≥4.5:1 at 13px (AA).
- **Bad** (#c13a3a, dark #f07878): errors and destructive labels. Dark mode pairs it with **Bad Ink** (#181b21) — white text on the lighter dark red would drop to ~2.6:1 (styles.css:26-27).
- **Glass vocabulary** (`rgb(255 255 255 / 0.56)` tint, `0.74` thick, `0.45` hover; dark twins in styles.css:1140-1148): the floating surfaces' material. Carried in the sidecar.

### Named Rules
**The One Voice Rule.** The marigold accent is spent on at most one live element per screen. If two things glow, neither does.

**The Ink-Edge Rule.** #FEDD00 never acts as a bare indicator on a light surface — a progress arc, drop outline, badge, or bar edge always gets its ink under-stroke or outline. Accent surfaces (buttons, fab, avatar hover) always carry ink text.

**The AA Floor Rule.** Muted, Ok, and Bad tokens are chosen for ≥4.5:1 on their surfaces at their real sizes; changing a color value means re-checking every pair it touches.

**The No-Blob Rule.** A drop target is an outline + lift, never a filled accent disc — a filled disc plus an outline reads as a glowing blob and hides the icon (styles.css:264-267).

## Typography

**Body/Display Font:** system UI stack — `system-ui, -apple-system, "Segoe UI Variable", "Segoe UI", sans-serif` (no webfont; the platform voice, deliberately)

**Character:** Neutral, native, unbranded — type stays out of the way so the circles and the marigold carry identity. Hierarchy comes from weight and size steps only; there is no display face, no uppercase tracking, no letterforms of our own.

### Hierarchy
- **Headline** (600, 22px, 1.3, -0.01em): the one h1 on the stage ("Choose a device, or drop files on it"). Phone page: 1.5rem.
- **Title** (600, 17px): sheet titles, device names, button labels.
- **Body** (400, 15px desktop / 17px phone, 1.5): paragraphs, hints' parent size.
- **Label** (400, 13px): device status lines, file sizes, tray text; muted or functional tone.
- **Initials** (600, 26px, +0.02em): the two letters inside a device circle.

### Named Rules
**The Overflow-Wrap Rule.** Any user-controlled string gets `overflow-wrap: anywhere` (names, paths, file lists) — long content never breaks the layout, it breaks the line.

## Layout

Single-column stage, centered and calm. The desktop window pads `18px 24px` with `88px` reserved at the bottom for the floating pair fab; the stage maxes at `760px` content width. Devices sit in a wrapping orbit: `168px` slots, `28px × 40px` gaps, centered — circles first, a searchable glass list only from the 5th device onward. Sheets are dialogs capped to comfortable reading width; the phone page is a single `28rem` column with `max(safe-area)` insets. Spacing rhythm is generous around the stage (the periphery stays quiet) and tight inside components (6-10px).

## Elevation & Depth

Glass is structural material: opacity + blur + a lit top edge communicate *how far* a surface floats, and the shadow scale matches it — bigger surface, higher float, heavier shadow. Depth order, bottom to top: the stage (flat, no glass) → orbit avatars and tray (light glass, soft local shadow) → header (clear until content scrolls beneath, then a glass edge) → sheets (thickest glass, 70px falloff) → the always-present backdrop glows (`body::before`, two fixed radial gradients that give the glass something to bend).

### Shadow Vocabulary
- **Floating-small** (`--glass-shadow: 0 1px 1px rgb(20 24 32 / 0.04), 0 14px 34px -14px rgb(20 24 32 / 0.22)`; dark twin at styles.css:1178): orbit avatars, device-list rows, tray, update bar.
- **Sheet** (`inset 0 1px 0 var(--glass-edge), 0 30px 70px -24px rgb(0 0 0 / 0.45)`): modals — the only 70px shadow in the system.
- **Fab** (`inset 0 1px 0 var(--glass-edge), 0 12px 32px -10px accent/70%`): the pair button — its glow is the accent itself.
- **Drag lift** (`0 0 0 3px accent, 0 12px 30px -12px accent/60%`): the device under dragged files, with `translateY(-3px) scale(1.06)`.

### Named Rules
**The Blur-Budget Rule.** Backdrop blur (the expensive part) only on the few large floating surfaces; small controls get the translucent tint and bright edge without it (styles.css:1169-1175).

**The Escape Hatch Rule.** Every material effect answers `prefers-reduced-motion`, `prefers-reduced-transparency` (glass tokens collapse to `--surface`, blur to none), and `prefers-reduced-contrast` — the system must survive all three switched on (styles.css:1268+).

## Shapes

Circles are the product's silhouette: device avatars are `50%` discs, the fab is a `999px` pill, the progress ring follows the circle. Rectangles soften in proportion to their size — controls and menu items at `8-10px`, menus at `12px`, sheets at `18px`, the drop zone at `28px`. Borders are `1px` hairlines (`--line` on flat, `--glass-line` on glass); the only dashed border in the system means *searching* (the breathing circle) or *a place files may land* (drop zone, ghost chip). Drag feedback changes the border color and adds a ring — never a fill.

## Components

Buttons are calm and precise: they hold their shape across states, answer hover with a brightness or tint shift (never a jump), and carry focus as a two-layer ink halo (`0 0 0 2px var(--bg), 0 0 0 4px var(--ink)` — the ink ring carries WCAG 2.2 §2.4.11 contrast, not the accent).

### Buttons
- **Shape:** 10px radius controls; the fab is a 999px pill; icon buttons are 36px squares.
- **Primary** (`.primary`, phone `.big`): marigold background, ink text, 600 weight, ~48px height.
- **Quiet** (`.quiet`, phone `.quiet`): transparent, muted text, hairline border, centered.
- **Icon** (`.icon`): 36px, svg-only, always with an `aria-label`; 28px `.icon.small` inside rows.
- **Danger text** (`.danger-text`, `.forget`): `--bad` text, never a filled red button.
- **Hover / Focus:** hover tints (`filter: brightness(1.05)` on glass, `var(--accent)` takeover on avatars); focus is the ink halo, no outline-color exceptions.

### Sheets (signature surface)
- **Style:** native `<dialog>` + popover, thickest glass (`--glass-thick`, blur-thick), 18px radius, hairline edge.
- **Behavior:** `::backdrop` dims only (36% ink, no full-window blur — it costs more than it adds); the safe action is auto-focused (`AskSheet` focuses Keep, `IncomingDialog` focuses Decline so Enter can never accept); Esc cancels via `onCancel`.

### Device Avatar + Ring
- **Shape:** 96px circle (40px small in tray/list); initials 26px.
- **States:** dashed border while searching; marigold background on hover (enabled); disabled at 45% opacity unless a progress ring is running (busy ≠ unavailable); drop target adds the accent ring + lift.
- **Progress:** `--ring` SVG overlay, stroke-dashoffset driven, 120ms linear — the only progress indicator in the product.

### Device Menu
- **Style:** native `popover="auto"` — light dismiss and Esc for free — glass panel, 12px radius, 200px min width, items 36px tall, plain buttons (no menu ARIA pattern without menu keys).
- **Placement:** right-aligned under the "⋯" button, flips up near the bottom.

### Tray
- **Style:** fixed incoming-files list; per-row small glass surface with blur; live text ("Receiving from X, 1.2 MB of 40 MB"); Cancel while running, Show-in-finder + Dismiss when finished; toasts fade on a timer but Activity keeps the record.

### Inputs / Fields
- **Style:** hairline border, 10px radius, page-background field.
- **Save model:** save on blur ("nothing typed is ever lost by closing" — SettingsSheet header comment); invalid values revert to the last good value with an inline `hint bad` beside the field; port is validated at the field (1024–65535) before reaching the backend.
- **Error / Disabled:** errors are inline, `--bad`, adjacent to their field; busy controls disable with `cursor: default`.

### Pair Fab
- **Style:** pill, accent at 85% over glass, inset lit edge, accent-tinted glow, phone-plus icon, always in reach at `right: 24px / bottom: 24px`.
- **States:** hover brightens, active scales 0.97 (motion-safe), focus is the standard ink halo.

## Do's and Don'ts

### Do:
- **Do** spend marigold on one live element per screen — the ring, the drop halo, or the primary button, never two at once.
- **Do** give every new color a dark twin in the same `:root` blocks, and re-check contrast pairs at the real font size (muted/ok/bad are AA commitments).
- **Do** put WHY comments on non-obvious decisions — the codebase's mini-ADRs (`.progress-ring` renames, rtl save path, no-preflight Tailwind) are how the system defends itself.
- **Do** scope new utilities through `@theme inline` (tailwind.css) so `bg-accent` and friends follow the app's tokens — one source of truth.
- **Do** answer every motion and glass effect in the three escape-hatch media queries (motion, transparency, contrast).

### Don't:
- **Don't** fill a drop target with accent — outline + lift only (The No-Blob Rule).
- **Don't** add backdrop blur to a small control; tint + bright edge only (The Blur-Budget Rule).
- **Don't** style a new component in raw Tailwind utilities when a token class exists — the floating pair button was the one dialect split, and it now lives in `.pair-fab`; don't grow a second one.
- **Don't** claim an ARIA pattern (menu, dialog) without its keyboard semantics — plain buttons in a popover beat a half-applied `role="menu"`.
- **Don't** animate without a reduced-motion answer, and never animate layout properties casually — transforms, opacity, and the ring's stroke-dashoffset are the palette.
