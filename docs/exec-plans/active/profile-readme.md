# Profile README "Night Crossing" implementation plan

Status: DONE
Plan Depth: STANDARD
Spec: the design approved in chat on 2026-12-29 ("Paket lengkap", open decisions on the recommended defaults); its requirements are R1-R9 below
Last Updated: 2026-12-29

## Executive Snapshot
All tasks are READY and run inline, in order. Commit, push, pins and bio wait for Andino.

## Goal
Turn the profile README into a continuation of Andino's Night Crossing portfolio, so a visitor sees his craft at once and can reach his work in one click.

## Requirements
- R1 Moving hero from real Night Crossing footage: night in dark theme, sunset in light theme, at most about 4 MB per file, with a phone version and stills for reduced motion.
- R2 Short opening: what he builds, then portfolio, classic site, CV and email links.
- R3 Six project cards: MyListTrip, Kerupuk Besuki, Gass Nyalip, Lumiroom, Heliora, Andino Skills, each with his real role.
- R4 "A year at sea": one lantern per active contribution day, refreshed daily by a GitHub Action.
- R5 A short list of main technologies replaces the 35 badges; contact closes the page.
- R6 Role is Front-End Developer; language is English.
- R7 View counter, typing text and streak widget are gone; no third-party image host remains.
- R8 Gokandara is not shown while its site does not answer.
- R9 Works in dark, light, and phone width; every image has useful alt text.

## Global Constraints
- Logo: use the brand files unchanged; ink `#100f0e`, paper `#f4f2ee`; no effects on the mark; lockup at least 200 px wide on screen.
- Facts come only from `andinoferdi-portfolio/src/classic/content/*` and the public repositories.
- Do not write to `andinoferdi-portfolio`. No new dependencies in this repository.
- No AI attribution in commits.

## Decisions the spec leaves open
- "A day I committed" in the prototype becomes "contributed": the calendar also counts pull requests and issues.
- The lantern sea gets a sunset version for light theme, so both images follow the theme.
- Cards are images 411 px wide, not `width="49%"`: they sit in pairs on desktop and stack at full width on a phone.
- The action publishes to an `output` branch that is overwritten each time, as Platane/snk does, so `main` gets no daily image commits.

## Baseline and traps
- BASE `33bf569`; the tree was clean. No test suite exists; Node 26 has `node --test`.
- GitHub rewrites `<source media>` when a user forces a theme: width and motion conditions are dropped and the first source of that theme wins (observed on github.com/GrahamTheDevRel). So the animated desktop sources come first.
- An SVG shown through `<img>` cannot load fonts, images or scripts from outside.
- The README column is 831 px wide on desktop (measured), so art is drawn 1664 px wide.
- The lighthouse turns at 0.42 rad/s with two beams, so its picture repeats every pi/0.42 = 7.48 s; the night loop uses that length.

## Review Focus
- A forced theme on desktop shows the desktop animation, not the phone crop or the still (T5).
- A year with zero contributions, or 54 weeks, still draws a valid sea (T3).
- The API answers with an error: the script exits non-zero and the old image stays (T3).
- A title with `&` or `<` cannot break the SVG (T3).

## File map
- `README.md`: the page.
- `assets/hero/{night,evening}{,-mobile}.webp`, `assets/hero/{night,evening}-still.webp`: hero.
- `assets/cards/<slug>-{dark,light}.webp`: cards.
- `scripts/year-at-sea.mjs`, `scripts/year-at-sea.test.mjs`: contribution sea and its tests.
- `.github/workflows/year-at-sea.yml`: daily run.

## Execution Board
| Task | Status | Readiness | Lane | Executor | Depends on | Files |
| --- | --- | --- | --- | --- | --- | --- |
| T1 Hero | DONE | READY | L1 | parent | none | `assets/hero/*` |
| T2 Cards | DONE | READY | L1 | parent | none | `assets/cards/*` |
| T3 Year at sea | DONE | READY | L1 | parent | none | `scripts/*` |
| T4 Workflow | DONE | READY | L1 | parent | T3 | `.github/workflows/year-at-sea.yml` |
| T5 README | DONE | READY | L1 | parent | T1-T4 | `README.md` |

Executor choice: inline. The tasks are short and depend on visual judgement; no subagent was approved.

## Coverage
| Requirement | Task | Check |
| --- | --- | --- |
| R1 | T1, T5 | file sizes, frame count, screenshots per theme and width |
| R2, R5, R6, R7, R8 | T5 | text and host scan of README, link check |
| R3 | T2, T5 | screenshots, role text compared with `projects.ts` |
| R4 | T3, T4 | `node --test`, one run on real data, workflow parse |
| R9 | T5 | GitHub-rendered HTML at 1280 and 390 px, dark, light and forced theme |

## Tasks

### T1 - Hero
Acceptance: six files; night loop 7.48 s and sunset loop 6 s without a visible jump; each at most 4.2 MB; logo from `andino-horizontal-dark.svg`; "Front-End Developer / Surabaya, Indonesia" legible at 831 px.
Change: record the live site's canvas at 1900x820 in the harbour view, crop away the object at the right edge, overlay lockup and role, cross-fade the last second into the first, encode animated WebP.
Result / Evidence: Not run.

### T2 - Cards
Acceptance: twelve files 822 px wide, both themes; picture above, caption bar below with name, role and stack; no logo cut through by the crop.
Result / Evidence: Not run.

### T3 - Year at sea
Produces: `renderSea(calendar, theme) -> string` with theme `night | evening`; CLI `node scripts/year-at-sea.mjs <login> <outDir>` writes `year-at-sea-night.svg` and `year-at-sea-evening.svg`, reading `GITHUB_TOKEN`.
Tests: one lantern per active day; zero-contribution year; 54 weeks; total shown as `2,035`; no `<script`, `<foreignObject`, `http` reference other than the SVG namespace; reduced motion rule present; unknown theme throws; API error rejects.
RED: `node --test scripts/` with a stub that returns an empty string fails on the lantern count.
Result / Evidence: Not run.

### T4 - Workflow
Acceptance: runs daily at an off-peak minute, by hand, and when the script changes; `contents: write` only; runs tests, renders, force-pushes one commit to `output` only.
Result / Evidence: Not run.

### T5 - README
Acceptance: R2, R5-R9; sources ordered as in Baseline and traps; every link answers.
Result / Evidence: Not run.

## Risks
| Risk | Effect | Covered by |
| --- | --- | --- |
| README is pushed before the `output` branch exists | broken image for some minutes | delivery order: `output` first, then `main` |
| GitHub stops the schedule after 60 days without repository activity | the sea stops updating | noted in the report |

## Execution record
Executor: inline (short, coupled tasks). BASE 33bf569, tree clean at start. 
Preflight: T5 consumes the file names of T1-T4; all match.

- T1: `info.py` on `assets/hero`: night 90 frames 7.5 s 4.07 MB, evening 72 frames 6 s 4.00 MB, night-mobile 3.36 MB,
  evening-mobile 2.62 MB, loop 0. Seam difference of the desktop loops (2.28, 2.18) lies inside their normal frame step (max 3.76, 2.69).
- T2: 12 cards, 21-81 KB each. Roles compared with `projects.ts`.
- T3: RED 7 failed with a stub, GREEN 7 passed. Real run: 2,040 contributions, same as the public profile page.
- T4: file read back; see Delivery.
- T5: GitHub-rendered HTML placed in the live profile page at 1280 and 390 px, dark, light, forced dark, forced light,
  reduced motion: right file each time, no overflow. Links 200; LinkedIn answers 999 to scripts.

Rulings
- Months are hidden and the total enlarged when the sea is under 500 px wide: month labels would be about 4 px. Cost if wrong: one CSS line.
- The sea has no user-supplied text, so the `&` / `<` escape test in Review Focus has nothing to test. Cost if wrong: none today.
- Checkout action v7, the latest release on 2026-12-29. Cost if wrong: change one line.
- Images are cropped and rounded in the file, because GitHub strips CSS. Cost if wrong: re-encode.

- Delivery (2026-12-29): user approved. `output` pushed, then `main` f53fe70. First workflow run 52500234450 succeeded:
  7 tests passed, 2,041 contributions drawn, `output` replaced by a single bot commit. Live profile checked in dark, light and phone.
  Not observed yet: a run started by the daily schedule.

## NEXT ACTION
User sets bio and pins on GitHub.
