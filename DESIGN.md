# PulsePoll Design System — Research Notes & Decisions

## Styles researched (2026 sources) and verdicts for this product

| Movement | What research says | Verdict for PulsePoll |
|---|---|---|
| **Neumorphism** | Faded mainly due to low-contrast shadow-only states; fails WCAG floors, dissolves in sunlight | ❌ Rejected — audiences vote outdoors/on projectors; contrast is non-negotiable |
| **Glassmorphism** | Revived by Apple's Liquid Glass (2025); readability depends entirely on background contrast behind the blur | ⚠️ Functional use only — sticky header + sticky mobile vote bar, always over solid-enough tints with dark text |
| **Brutalism / Neo-brutalism** | Thick ink outlines, hard offset shadows (zero blur), flat fills, chunky type. Works only with disciplined spacing/type; press translation should exactly match shadow offset; focus must stay explicit | ✅ Adopted tactically — ink borders, hard hero shadow, `.btn-press` tactile press (3px translate = 3px shadow) |
| **Maximalism (2026)** | Oversized display type juxtaposed with tiny support text; type does the heavy lifting | ✅ Adopted as moments, not wallpaper — clamp-scaled hero headline, oversized tabular vote numerals |
| **Minimalism (2026 evolution)** | Purposeful whitespace, 2–3 colours, ≤2 typefaces, rich-but-purposeful micro-interactions, accessibility-first | ✅ Baseline — one family (Libre Franklin), restraint everywhere except the two maximalist moments |

**Synthesis ("refined broadcast brutalism"):** minimal paper surfaces + maximal numerals + brutalist tactile edges, grounded in the subject matter — election-night broadcast graphics and ballot paper, not generic SaaS chrome.

## Tokens (single source in `frontend/src/index.css` `@theme`)

| Token | Light | Dark (`presenter`) | Role |
|---|---|---|---|
| `--color-surface` | `#EEEEE9` | `#121210` | Page background |
| `--color-ink` | `#171717` | `#F2EFE6` | Text, headings, borders (inverts in dark) |
| `--color-cta` / `--color-on-cta` | `#171717` / `#fff` | `#F2EFE6` / `#171717` | Primary buttons (always high-contrast pair) |
| `--color-accent` | `#D92B1F` | same | **Reserved:** LIVE indicators only (plus amber for "Leading", emerald for Open/success, red-600 family for errors) |
| `--color-paper-dim` | `#E3E1D5` | `#262621` | Input fills, bar tracks |
| `--color-line` / `--color-line-strong` | `#D8D5C9` / `#A8A294` | `#3A3A34` / `#57534A` | Borders |
| `--color-body` / `--color-body-soft` | `#44403C` / `#57534E` | `#D6D0C2` / `#A8A29E` | Secondary text |

Components MUST use token classes (`bg-ink`, `text-body`, `border-line`, `bg-cta`…), never raw hex — rethemes are then token edits, not find-and-replace sweeps. Dark mode: `@custom-variant dark` + `.dark` token overrides + `.bg-white` surface remap; persisted toggle in the header, respects `prefers-color-scheme` initially.

## Principles

1. **Data is typography.** Percentages and totals are the loudest elements on a poll page (`text-xl font-extrabold tabular-nums`); option labels stay quiet. Boldness is spent in one place.
2. **Tactile, not decorative motion.** Bar width transitions, vote flash, and button press (translate = shadow offset) answer user actions; no scroll-triggered animation. All motion respects `prefers-reduced-motion`.
3. **Sentence case, plain verbs.** No tracked uppercase micro-labels, no mono labels; numbers keep tabular figures. CTAs name their outcome ("Create a live poll", "Submit vote" → "Your vote is in").
4. **Live means announced politely.** Screen-reader announcements are throttled/summarized (≤1 per 8s), pausable via the Pause-live toggle; results are never conveyed by colour alone (labels + sr-only suffixes).
5. **Touch first for voters.** ≥44px targets, 16px inputs (no iOS zoom), sticky bottom vote button on mobile — audience joins by QR on phones, often one-handed.
6. **Focus is always visible.** Global `:focus-visible` ink outline plus per-control rings; modals trap and restore focus.
