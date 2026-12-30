# "A year at sea", filmed in Blender

Status: IN PROGRESS
Plan Depth: STANDARD
Spec: "Blender + angka harian", chosen by Andino in chat on 2026-12-30 after the research report.
Last Updated: 2026-12-30

## Goal
A film that gives people goosebumps: path-traced lanterns, water and sky. Blender films it on Andino's laptop; GitHub lays the new count over it every night.

## Requirements
- R1 Story, 15 s: dark sea, one candlelit paper boat, count at 0; lanterns light from the horizon toward the boat, faster and faster, while the count climbs; every flame draws one breath; all lanterns rise past the lens; dissolve into the start.
- R2 Night film for the dark theme, sunset film for the light theme, a phone crop of each, a still of each wide film.
- R3 One lantern per active day of the real calendar on the day of filming. The count and month are tonight's.
- R4 Each desktop film about 5 MB at most.
- R5 A failed night keeps the last good files.
- R6 The portfolio repository is private and this one is public. Taken from it: the fold plan of the paper boat and the sky pictures (Poly Haven CC0, NASA public domain). Nothing else.
- R7 Commit, push and anything on GitHub wait for Andino.

## Decisions
- `story.js` holds layout and timing for both sides: `storyboard()` writes every number per frame for Blender, `wordsAt()` counts for the nightly script.
- `sea.py` builds the whole scene from code, so no .blend file is kept. `shoot.mjs` runs it, resumes after a stop and encodes the plates.
- Plates are AV1 10-bit files in `scripts/year-at-sea/plates`, without words, so the nightly encode is the only second generation.
- three.js is gone. Chrome still draws the words, so type and layout stay the same.

## Board
| Task | Status |
| --- | --- |
| T1 story.js, storyboard, tests | DONE |
| T2 sea.py: look of night, sunset, wide, tall | DONE |
| T3 half-size preview of the whole film: motion, loop, size | DONE |
| T4 nightly script | DONE |
| T5 render and encode four plates | DONE: 1,544 frames checked, none damaged |
| T6 README, workflow, verification | Checked on the laptop: 3.7 to 5.1 MB per film, 12 tests pass. The first run on GitHub is the last proof. |

## Delivery order
The README points at files on `output` that keep their names, so pushing `main` is enough: the workflow replaces all six files.
