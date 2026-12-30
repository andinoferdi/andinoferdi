# "A year at sea" as a 3D film

Status: SUPERSEDED by year-at-sea-blender.md
Plan Depth: STANDARD
Spec: "Film 3D penuh", approved in chat on 2026-12-30 after the research report.
Last Updated: 2026-12-30

## Goal
Replace the flat contribution SVG with a short, looping 3D film rendered from the real contribution calendar every night.

## Requirements
- R1 Story, 14 s: dark sea and boat, count at 0; each active day's lantern lights as the boat passes and the count climbs; the camera rises until the year is visible and the count is the real total; every lantern lifts into the sky, busier days higher; dissolve into the start.
- R2 Night film for dark theme, dusk film for light theme, a phone crop of each, a still of each for reduced motion and browsers without AVIF.
- R3 The month under the count follows the boat.
- R4 Each desktop film at most about 5 MB.
- R5 GitHub Action renders daily on ubuntu-latest without a GPU; when a render fails, the last good files stay.
- R6 New code only: the portfolio repository is private and this one is public.
- R7 Commit, push and anything on GitHub wait for Andino.

## Evidence that shaped it
- README keeps `<picture>` with AVIF sources and drops `autoplay` and `loop` from `<video>` (GitHub markdown API, 2026-12-30).
- raw.githubusercontent.com serves `.avif` as `image/avif`, and `.avifs` as octet-stream: use `.avif`.
- 280 frames at 1664x700: AVIF (SVT-AV1 crf 38) 3.9 MB, WebP q55 13.2 MB.
- SwiftShader on 4 cores: 0.7 s a frame. Chrome starts the film when it is scrolled into view.
- ubuntu-24.04 image has Chrome and Node 22 but no ffmpeg; Ubuntu's ffmpeg 6.1 links libsvtav1.

## Decisions
- `scripts/year-at-sea/story.js` holds layout and timing without three.js, so Node tests cover it and the browser scene imports it.
- Two npm packages, `three` and `playwright-core`; Chrome comes with the runner. Fonts (Archivo, Geist Mono, SIL OFL) are committed because the runner has neither.
- The old SVG drawing is removed.
- Moon and camera direction are equal at both ends, so the loop is a dissolve in place.

## Board
| Task | Status | Evidence |
| --- | --- | --- |
| T1 story.js and tests | DONE | `npm test`: 9 passed |
| T2 scene.js | DONE | stills of every phase, night and dusk, wide and phone |
| T3 year-at-sea.mjs: fetch, render, encode | DONE | real CLI run on live data |
| T4 dusk, phone, stills | DONE | `dist/` |
| T5 workflow, README, package.json | DONE | YAML parses; GitHub's markdown API keeps all six sources |
| T6 verification | DONE | see Execution record |

## Execution record
- Software rendering on 4 pinned cores: wide 0.5 s a frame alone, about 1 s with the encoder on the same cores. Same picture as on the GPU (SSIM 0.989).
- Chrome shows the film at 1664x700, with matching colours, and starts it when it is scrolled into view.
- crf 30, not 38: the finished film compresses far better than the prototype.

## Delivery order
The README points at files that the first workflow run creates. Publish `dist/` to `output` first, then push `main`.

## NEXT ACTION
Ask Andino for commit and push. Not checked yet: Safari, Firefox, a run on GitHub (Ubuntu ffmpeg 6.1).
