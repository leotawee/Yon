// Pair a phone: which step comes next, and short labels for the phone animation.
// Spec: docs/superpowers/specs/2026-10-09-pair-phone-tutorial-design.md

/** "add": the phone already has the Yon icon; "new": first time on this phone. */
export type PairPath = "add" | "new";
export type PairStep = "pair" | "needs_remote";

/** WHY: one code serves both Camera and Add computer only when it goes through
 * the relay; with a relay available but off, turn it on first (one click, once). */
export function nextPairStep(s: { remote: boolean; effective_relay: string | null }): PairStep {
  return s.effective_relay && !s.remote ? "needs_remote" : "pair";
}

/** Fits a name into the phone mock's narrow label. */
export function shortName(name: string, max = 18): string {
  const t = name.trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}
