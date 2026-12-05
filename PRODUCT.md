# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Thai users first, then international expansion. Primary situation: a person with several personal devices (Mac and/or Windows PC plus an iPhone or Android phone) who wants to move files between them without cables, accounts, or app-store installs. The job: "get this file/photo/folder onto my other device now." Secondary audiences (confirmed by README): any user on the same Wi-Fi, reached through yon.meo.in.th and GitHub Releases.

## Product Purpose

Yon (โยน, Thai for "to toss") sends files and folders between Macs, Windows PCs, and phones. No account, no cloud: files go straight from one device to the other, encrypted. Phones need no app — the Yon Link phone page (a PWA the computer serves) pairs by QR code. Success means a first-time user goes from "never heard of Yon" to "file arrived on my other device" in minutes, and keeps using it because it stays out of the way (background/tray, auto-discovery, no setup beyond pairing).

## Positioning

A neighboring product could not truthfully claim this combination: zero-account, zero-own-cloud local-network transfer with mutual-TLS device verification (receiver sees the sender's device code, not a faking-able name), streamed multi-GB transfers with SHA-256 verification, phones served as a PWA with nothing to install, and an optional self-hosted relay ("Reach from anywhere") whose source the user can read and run. OS integrations (macOS Share, Windows Send to, Dock drop) let users send without opening Yon at all.

## Operating Context

- Devices discover each other over one Wi-Fi / hotspot via mDNS (`_yon._tcp`); transfers are mutual TLS 1.3 over the LAN.
- "Reach from anywhere" extends this through the user-deployed relay (Bun, Docker in `relay/`) — Yon ships no cloud of its own.
- Distribution: yon.meo.in.th downloads, GitHub Releases with `SHA256SUMS.txt`, in-app signed self-updater. Builds are not notarized/signed yet, so first-open OS warnings are part of the onboarding reality.
- Pairing: computer shows a QR (Settings → Phones → Pair a phone); phone scans with the Camera app, taps the link, adds Yon to the Home Screen.
- Install/run: Bun ≥ 1.3 + Rust + Tauri prerequisites; `bun tauri dev`; `bun run build:link` before any cargo run on a fresh checkout.

## Capabilities and Constraints

- Finds devices automatically; sends files and folders (folders arrive intact, phones receive them flattened); receiver always sees sender name, file list, and size before accepting; either side can cancel mid-transfer.
- Streaming sends keep memory flat (1 GB transfer, few MB RAM); SHA-256 verified on arrival; nothing overwrites — collisions become `photo (1).jpg`; received files go to `Downloads/Yon` (configurable).
- Optional per-device "Always accept" (trust), per-device "Ask before stop", and per-device "Send without asking" (frontend-only preference).
- One phone can keep up to 4 computers; phones receive up to 1 GB per transfer; the phone page can be relayed for away-from-home use.
- Technical constraints: IPv4 only; identity key is a file, not the system keychain; builds unsigned today; Yon Link's first page load is plain HTTP on the LAN (requests after load are pairing-key encrypted) — the QR is treated like a password; Yon accepts connections only from private addresses.
- Deliberately undecided (roadmap): send text/clipboard, transfer history, cross-network via iroh, optional LocalSend compatibility, native mobile apps.

## Brand Commitments

- **Canon craft bar (2026-12-06):** Yon plays the category standard straight — no decorative world, the "Open Palm" system executed impeccably. Quality bar: as obvious as **AirDrop**, as familiar as **LINE**, as complete as **LocalSend**.

- The toss metaphor (โยน) is binding: product naming, copy, and motion may lean on tossing, never replace it.
- Primary brand color is **#FEDD00** (user-declared binding) — the marigold, new generation. It ships as the `--accent` token on both app surfaces (desktop and Yon Link) and in all app/phone icons (reconciled 2026-11-28; the marketing site pages keep the old accent until a site pass). Its lightness requires ink edges on accent indicators (DESIGN.md, The Ink-Edge Rule).
- The product reads in English (UI) and Thai (docs, README); bilingual presence is a fact of the project, though bilingual UI copy is not committed.

## Evidence on Hand

- A 90-second WebGL film with algorithmic soundtrack built from this repo (`docs/yon-film.jpg`, yon.meo.in.th/film) — real, linked from the README; do not fabricate additional marketing claims around it.
- Live website (yon.meo.in.th), real public releases with per-release changelogs since 0.2.3, a bilingual README, and four threat models (`docs/threat-model-*.md`) plus `docs/security.md` — security claims in any surface must match these documents.
- `docs/yon-link.md` documents the phone-page flows end to end.

## Product Principles

1. **Easier than the alternative at every step** — QR scan to first file, then discover-and-drop; every screen protects that speed.
2. **Safety by design, not by dialog** — the receiver decides, identities are cryptographic, nothing is written or overwritten without consent.
3. **No account, no cloud of ours** — P2P first; anything cloud-shaped is user-owned infrastructure they can read.
4. **Thai-first plainness** — the simplest Thai phrasing and the simplest English phrasing point at the same design; neither reads like a translation.
5. **The UI never lies** — every async path has a visible, truthful state; silent partial success is a bug.

## Accessibility & Inclusion

WCAG 2.2 AA is the required standard for all surfaces (desktop app, phone page, website): contrast, focus visibility, keyboard paths, screen-reader semantics, and reduced-motion/transparency alternatives are build requirements, not polish.
