---
name: Yon
description: Toss files to nearby devices — calm, precise, flat marigold accents on a quiet stage.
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
  sheet: "0"
  drop-zone: "0"
  menu: "0"
  control: "0"
  phone-control: "0"
  pill: "0"
  circle: "0"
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
    backgroundColor: "{colors.marigold}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 20px 10px 16px"
    height: "48px"
  sheet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sheet}"
    padding: "{spacing.sheet-padding}"
---

# Design System: Yon

## Overview

**Creative North Star: "The Open Palm" (มือที่โยน)**

Yon looks like an open palm held out: relaxed, always ready to give, asking nothing back. The stage declares its one idea and obeys it — devices are square tiles carrying their initials, progress is a flat marigold strip along the tile you tossed to, and everything else stays quiet (styles.css:1-3). The marigold (ดาวเรือง) appears only on the one live thing: the device under your files, the strip filling on a send, the single primary button. Its rarity is the message.

**Flat, not glossy.** Since 0.2.9 the system is deliberately flat: solid surfaces, 1px hairlines, no shadows, no blur, no glows, no rounded corners anywhere. Depth is expressed by stacking order and hairline separation, never by shadow or blur. Every control answers every state (hover, focus, disabled, busy, error) with the same calm voice: nothing jumps, nothing shouts, nothing lies.

**The New Marigold.** The brand yellow is #FEDD00 — a much lighter marigold than the original #e8a317 it replaced. One yellow serves both color schemes (~12.8:1 against dark ink, ~12:1 against light ink). Its lightness means it can never be the contrast carrier on light surfaces: every accent *indicator* (progress strip, drop target, badge) pairs the yellow with an ink edge, and accent *surfaces* always carry ink text. That pairing rule is the price of the brand color and it is not negotiable.

**Key Characteristics:**
- One accent voice, spent on exactly one element per screen
- Solid surfaces with hairline edges; separation by lines and spacing, not shadows
- Squares are the silhouette — tiles, buttons, sheets, chips all sharp
- The flat progress strip is the only progress indicator
- Every motion has a reduced-motion answer

## Colors

A warm paper neutral field with a single marigold voice and two functional tones (ok/bad) that only ever report outcomes. Light and dark are equal citizens — every token has a dark twin, defined together in `src/styles.css` `:root` and the `prefers-color-scheme` block.

### Primary
- **Marigold** (#FEDD00, both color schemes): the accent. The progress strip on the sending device, the drag target's rings, the primary button, the pair button. Used on ≤ one live element per screen — rarity is the point. Never as bare indicator on a light surface without its ink edge.

### Neutral
- **Paper** (#f5f6f8, dark #181b21): the page behind everything.
- **Surface** (#ffffff, dark #22262e): raised cards, sheets' solid fallback.
- **Ink** (#1e222b, dark #eceef2): all primary text and the focus-indicator ink ring.
- **Muted** (#676d7c, dark #8e95a5): hints, secondary states, quiet buttons. Held at ≥4.5:1 on Paper and Surface (WCAG AA).
- **Line** (#e3e6eb, dark #323741): hairline borders and the dashed search square.
- **Avatar** (#e9ecf1, dark #2b3039): resting device tiles before interaction tints them.

### Functional
- **Ok** (#1f7d55, dark #5cc596): success status text and paired confirmations, ≥4.5:1 at 13px (AA).
- **Bad** (#c13a3a, dark #f07878): errors and destructive labels. Dark mode pairs it with **Bad Ink** (#181b21) — white text on the lighter dark red would drop to ~2.6:1 (styles.css:39).
- **Glass vocabulary** (`rgb(255 255 255 / 0.56)` tint, `0.74` thick, `0.45` hover; dark twins in styles.css:1187-1192): the floating surfaces' material. Carried in the sidecar.

### Named Rules
**The One Voice Rule.** The marigold accent is spent on at most one live element per screen. If two things glow, neither does.

**The Ink-Edge Rule.** #FEDD00 never acts as a bare indicator on a light surface — a progress arc, drop outline, badge, or bar edge always gets its ink under-stroke or outline. Accent surfaces (buttons, fab, avatar hover) always carry ink text.

**The AA Floor Rule.** Muted, Ok, and Bad tokens are chosen for ≥4.5:1 on their surfaces at their real sizes; changing a color value means re-checking every pair it touches.

**The No-Blob Rule.** A drop target is an outline + lift, never a filled accent disc — a filled disc plus an outline reads as a glowing blob and hides the icon (styles.css:296-310).

## Typography

**Body/Display Font:** system UI stack — `system-ui, -apple-system, "Segoe UI Variable", "Segoe UI", sans-serif` (no webfont; the platform voice, deliberately)

**Character:** Neutral, native, unbranded — type stays out of the way so the tiles and the marigold carry identity. Hierarchy comes from weight and size steps only; there is no display face, no uppercase tracking, no letterforms of our own.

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

Flat system: nothing casts a shadow and nothing blurs. Stacking order (sheet > tray > stage) is expressed by position, solid fills and hairline edges; a surface that sits "above" another simply draws a 1px `--line` edge against it. The dim behind a modal is the one depth effect: `::backdrop` ink at 36%, no blur.

### Edge Vocabulary
- **Hairline** (`1px var(--line)`): every panel, list row, tray item, sheet and button edge. Hover raises a row by tinting its fill (`--avatar`), never by lifting it.
- **Sheet**: solid `--surface`, hairline border, radius 0.
- **Pair button**: solid marigold, hairline ink edge at 18%, radius 0.
- **Drag target**: `0 0 0 3px var(--accent)` + `0 0 0 5px var(--ink)` rings and a slight scale — rings are outlines, not shadows, so no glow is involved.

### Named Rules
**The Flat-Material Rule.** No `box-shadow` with a blur radius, no `backdrop-filter`, no gradients-as-glow anywhere. Depth = order + hairlines; the two exceptions are the ink focus halo and the drag rings, both hard-edged outlines.

**The Escape Hatch Rule.** Every motion answers `prefers-reduced-motion`; the glass token aliases remain so the reduced-transparency collapse keeps working if translucency ever returns (styles.css:1339+, 1425+).

## Shapes

Sharp everywhere: radius is 0 on every surface — sheets, buttons, inputs, menus, chips, tray items, avatars. Device tiles are squares carrying initials; the progress strip runs along a tile's bottom edge. Borders are `1px` hairlines (`--line`); the only dashed border in the system means *searching* (the breathing square) or *a place files may land* (drop zone, ghost chip). Drag feedback changes the border color and adds the ring outline — never a fill.

## Components

Buttons are calm and precise: they hold their shape across states, answer hover with a brightness or tint shift (never a jump), and carry focus as a two-layer ink halo (`0 0 0 2px var(--bg), 0 0 0 4px var(--ink)` — the ink ring carries WCAG 2.2 §2.4.11 contrast, not the accent).

### Buttons
- **Shape:** radius 0 everywhere; icon buttons are 36px squares.
- **Primary** (`.primary`, phone `.big`): marigold background, ink text, 600 weight, ~48px height.
- **Quiet** (`.quiet`, phone `.quiet`): transparent, muted text, hairline border, centered.
- **Icon** (`.icon`): 36px, svg-only, always with an `aria-label`; 28px `.icon.small` inside rows.
- **Danger text** (`.danger-text`, `.forget`): `--bad` text, never a filled red button.
- **Hover / Focus:** hover tints (`filter: brightness(1.05)`, `var(--avatar)` takeover on avatars); focus is the ink halo, no outline-color exceptions.

### Sheets (signature surface)
- **Style:** native `<dialog>` + popover, solid `--surface`, 1px hairline, radius 0.
- **Behavior:** `::backdrop` dims only (36% ink, no blur); the safe action is auto-focused (`AskSheet` focuses Keep, `IncomingDialog` focuses Decline so Enter can never accept); Esc cancels via `onCancel`.

### Device Tile + Progress Strip
- **Shape:** 96px square (40px small in tray/list; 28px in the tray); initials 26px.
- **States:** dashed border while searching; marigold background on hover (enabled); disabled at 45% opacity unless the progress strip is running (busy ≠ unavailable); drop target adds the accent + ink ring outlines and a slight scale.
- **Progress:** `.busy-bar` — a 3px flat strip along the tile's bottom edge (2px in the tray), accent fill over an ink 15% track with an ink under-edge, 120ms width linear; indeterminate sweeps, reduced motion keeps it still. The only progress indicator in the product.

### Device Menu
- **Style:** native `popover="auto"` — light dismiss and Esc for free — solid surface panel, hairline edge, radius 0, 200px min width, items 36px tall, plain buttons (no menu ARIA pattern without menu keys).
- **Placement:** right-aligned under the "⋯" button, flips up near the bottom.

### Tray
- **Style:** fixed incoming-files list; per-row solid surface with hairline; live text ("Receiving from X, 1.2 MB of 40 MB"); Cancel while running, Show-in-finder + Dismiss when finished; toasts fade on a timer but Activity keeps the record.

### Inputs / Fields
- **Style:** hairline border, radius 0, page-background field.
- **Save model:** save on blur ("nothing typed is ever lost by closing" — SettingsSheet header comment); invalid values revert to the last good value with an inline `hint bad` beside the field; port is validated at the field (1024–65535) before reaching the backend.
- **Error / Disabled:** errors are inline, `--bad`, adjacent to their field; busy controls disable with `cursor: default`.

### Pair Button
- **Style:** solid marigold, hairline ink edge at 18%, radius 0, phone-plus icon, always in reach at `right: 24px / bottom: 24px`.
- **States:** hover brightens, active scales 0.97 (motion-safe), focus is the standard ink halo.

## Do's and Don'ts

### Do:
- **Do** spend marigold on one live element per screen — the progress strip, the drop halo, or the primary button, never two at once.
- **Do** give every new color a dark twin in the same `:root` blocks, and re-check contrast pairs at the real font size (muted/ok/bad are AA commitments).
- **Do** put WHY comments on non-obvious decisions — the codebase's mini-ADRs (the flat-material conversion, rtl save path, no-preflight Tailwind) are how the system defends itself.
- **Do** scope new utilities through `@theme inline` (tailwind.css) so `bg-accent` and friends follow the app's tokens — one source of truth.
- **Do** answer every motion in the reduced-motion media query.

### Don't:
- **Don't** fill a drop target with accent — outline + rings only (The No-Blob Rule).
- **Don't** add blur, shadows, gradients or glow — depth is hairlines and stacking order (The Flat-Material Rule).
- **Don't** round a corner — radius is 0 on every surface, tiles included.
- **Don't** style a new component in raw Tailwind utilities when a token class exists — the drop zone lives in `.drop-zone`/`.drop-zone-chip`; don't grow a second one.
- **Don't** claim an ARIA pattern (menu, dialog) without its keyboard semantics — plain buttons in a popover beat a half-applied `role="menu"`.
- **Don't** animate without a reduced-motion answer, and never animate layout properties casually — transforms, opacity, and the strip's width are the palette.
