---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: []
---

Yon desktop stage — canon refinement (0.2.9)

Scope and mode: Operate. The desktop app main surface (src/) stays in the established "Open Palm" world; the craft bar is AirDrop (obvious), LINE (familiar), LocalSend (complete). Canon chosen 2026-12-06 through the decision page (canon card).

Audience and job: a person with several personal devices; the task is "get this file onto my other device now"; sends happen dozens of times a day, pairing rarely.

Direction contract:
THESIS: the category standard played straight — discover, drop, done — with zero ceremony between the intent and the toss; it refuses decorative invention, not craft.
OWN-WORLD: incumbent tokens unchanged (paper/ink/marigold + glass); circles are the silhouette; marigold spent on one live element per screen.
STORY: the visitor reads the room in one glance — who is here, who can take files right now, what is moving — and never meets a dialog they did not cause.
FIRST VIEWPORT: incumbent arrangement kept: top bar (wordmark, Activity, Settings), centered heading, device orbit with initials in circles, marigold progress ring on the sending device, footer identity line anchored, pair fab bottom-right. All states real: searching (dashed breathing), idle, drag-over (outline + lift), receiving.
FORM: refinement preserves markup and behavior; every fix is token-and-state craft inside src/styles.css and the existing components — initials restore, Activity sheet empty-state and footer fix, sheet rhythm (6–10px inside, generous between), themed selection/scrollbars/focus, menu flip, responsive hold at 640×480.
QUALITY BAR: AirDrop/LINE/LocalSend — as obvious as AirDrop, as familiar as LINE, as complete as LocalSend; every state answers (hover, disabled, busy, empty, error) with the same calm voice.

Unresolved: Local Network block detection (macOS) stays out of this pass pending a confirmed mechanism; CHANGELOG known-problem entry covers it for 0.2.9.
