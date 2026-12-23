# The CSS speed plan

This plan makes CSS reftest work faster without lowering the bar. The rules of
[`07-testing.md`](../07-testing.md) (§16) stay: the suite is the test, no case is
edited, and counts come from a run. The state and history stay in
[`first-paint-plan.md`](first-paint-plan.md) and `docs/conformance/README.md`.
The multi-agent plan to fix all remaining CSS cases is in
[`css-fix-plan.md`](css-fix-plan.md).

## Where CSS stands

From the runs of 2026-12-17 at pin `3d7a5a5`, the last full `css/` reftest run:

- 18,990 case files: 5,668 pass, 9,858 fail, 3,464 skip. 29.8 % pass.
- The 9,858 failures are concentrated. The top 20 directories hold about 6,900
  of them: `css-break` 1,132, `css-grid` 956, `css-text` 744, `css-flexbox`
  572, `css-overflow` 511, `css-transforms` 459, `css-gaps` 353,
  `css-counter-styles` 320, `css-writing-modes` 270, `css-view-transitions`
  263, `css-multicol` 263, `css-contain` 223, `css-anchor-position` 217,
  `css-backgrounds` 197, `css-sizing` 188, `css-shapes` 185, `css-text-decor`
  172, `css-fonts` 163, `CSS2` 160, `filter-effects` 157.
- The 3,464 skips are not measured at all. The large reasons: `color` 977,
  `url()` resource 898, `script` 615, `<canvas>` 306, `<img>` 193, `<iframe>`
  133, `<video>` 43, `<object>` 35, `<embed>` 18.

## Why it is slow

1. **The run is serial.** `run_suite` in `zip-wpt-reftest` walks the files one
   by one. `--jobs` only splits the Chromium pass of `--verify-passes` and the
   downloads of `--fail-causes`. One full `css/` run is a long wait, so each
   change gets few runs, and each run covers too much.
2. **Work is picked by property, not by failure cluster.** A lot often fixes
   two or three pages in a directory and moves a few in others. `css-text`
   took many lots to move from 185 to 644 passes. The failures left in the big
   directories usually share one cause (for example line clamp, fragmentation,
   grid-lanes), and one fix there returns tens of pages.
3. **A quarter of the cases never reach the comparison.** Every skipped case
   is a feature the score cannot see. Unlocking one skip reason (an `img`, an
   `iframe`, a local `url()` resource) turns hundreds of unknown cases into
   passes or clear failures at once.
4. **The oracle is weak.** Engine against engine passes when both pages are
   wrong in the same way. Running Chromium over 1,206 passes took 709 s on 4
   jobs and disproved 951, mostly because Chromium draws page text with a real
   font where the engine draws Ahem squares. So a lot can gain pages that are
   not right and lose them later.
5. **Big files and one layout crate.** `grid.rs` (2,152 lines),
   `svg/mod.rs` (2,602), `color.rs` (1,612), `cascade.rs` (1,492) and
   `flow.rs` (1,200) all live in the crates that every CSS change rebuilds.
   Every edit recompiles a large unit, and a failure is hard to pin to one
   cause.

## The plan

Reftests run only in CI, never locally.

### Phase 1: cut the cost of one iteration

1. **Parallel reftest runs. Done.** `zip-wpt-reftest --jobs N` (default one
   per core) renders the cases in parallel. Each worker takes files from one
   shared queue and has its own page and Chromium profile, and the results are
   written in the serial path order, so the results file matches a serial run.
   Measured on 2026-12-18 at pin `3d7a5a5`: `css/css-grid` (1,835 files) fell
   from 52.5 s with `--jobs 1` to 16.1 s with 10 workers, and its results file
   is byte-identical to the serial run. `css/css-color` fell from 1.7 s to
   0.5 s, also identical. The full `css/` run took 6 min 28 s with 10 workers
   under shared machine load. That run found 26,600 case files, because the
   current tree also runs the `CSS2` `.xht` pages (6,312 files in `CSS2`); the
   18,990 count above is from the older scope.
2. **Make the triage command cheap. Done.** `--fail-causes` now prints only
   the five most common causes of each directory and a `+N more` count, so the
   table is a triage input and not a dump of every coordinate.
3. **Gate each change with two runs. Done.** `tests/tools/wpt-reftest/smoke.txt`
   lists 300 fixed cases across the 15 largest `css/` directories (104 pass,
   173 fail, 23 skip at the pin). `zip-wpt-reftest --cases FILE` runs an
   explicit case list. The 300-case smoke gate takes 8.1 s with 10 workers and
   matched the full run on every case. Run the full `css/` only at the end of
   a phase, in CI.
4. **Parallel agents on separate files.** Split independent causes across
   subagents (the rules in `AGENTS.md` already allow this), one crate and one
   file area each. Merge only after the directory runs of each agent.

Gate: one full `css/` run finishes in a time that allows several runs a day on
the development machine, and one directory run finishes in under a minute.

### Phase 2: unlock the skips that hide the most cases

Do these in this order, because each one turns a skip reason into measured
cases. Each item lands with its filtered run and its skip count from the run.

1. **`<img>` and `url()` resources (193 + 898 skips).** The engine already
   decodes PNG, JPEG and ICO and paints `img` content; find why these cases
   still skip (missing file, missing format, or a resource the loader rejects)
   and close the gap. The `url()` group is mostly local files and WPT
   server placeholders (`{{hosts}}`, `{{ports}}`); the local part is real work,
   the templated part stays a skip with a named reason.
2. **`<canvas>` (306 skips).** A small software canvas that draws fills and
   text is enough to compare the many canvas reftests.
3. **`<iframe>`, `<object>`, `<embed>` (186 skips).** Nested documents exist
   in the engine; render the frame's document into its box.
4. **`script` (615 skips).** Find the three causes: module scripts, scripts
   that do not finish, and pages that never release `reftest-wait`. Fix the
   ones the engine can run (timers, animation frames) and record the rest.
5. **`color` (977 skips).** These are pairs that paint one uniform color. Some
   are honest blanks, some mean layout painted no box. Sample them with
   `--fail-causes` and split them into "blank" and "missing paint", so the
   second group becomes work.

Gate: measured cases rise from about 15,500 to about 17,500, and every skip
still carries a reason from the list of remaining limits.

### Phase 3: attack the failure clusters by count

Take one cluster at a time, in descending count, with one owner. For each
cluster:

- Read the directory with `--fail-causes` and write down the top three first
  differences in this plan.
- Find the shared cause in the engine. One fix, one behavior, no case edits.
- Run the directory and the smoke set. Record the net change, including any
  loss.
- Update the expectations and the record in the same change.

Order of the first clusters:

| Order | Directory | Failing | First cause to check |
|---|---|---:|---|
| 1 | `css/css-grid/grid-lanes` | 611 | lane placement and track sizing |
| 2 | `css/css-overflow/line-clamp` | 310 | line-clamp block layout |
| 3 | `css/css-break/grid`, `flexbox` | 558 | fragmentation of grid and flex |
| 4 | `css/css-text/white-space` | 215 | line breaking and preserved space |
| 5 | `css/css-text/i18n` | 158 | bidi and vertical text |
| 6 | `css/css-counter-styles/ready-made` | 134 | counter style ranges and symbols |
| 7 | `css/css-grid` remaining | ~300 | subgrid, alignment, items |
| 8 | `css/css-shapes/shape-outside` | 179 | float shape refs |
| 9 | `css/css-transforms` | 459 | matrix, origin, 3D |
| 10 | `css/css-gaps` | 353 | grid and multicol gaps |

Gate: each cluster moves by at least 25 net pages, or the cause is written
down as a gap and the next cluster starts.

### Phase 4: keep the score honest

- Run `--verify-passes` on a sample of one directory before and after each
  cluster, with `--chromium`, not on the whole suite. Count the confirmed
  share, not the disproved total, because of the font difference.
- Keep the expectation diff in every change so a loss is visible and recorded.
- Write the skip reasons that remain (templated URLs, WebDriver-only,
  animations, workers) as limits in `conformance/README.md`, not as work.

### Phase 5: keep the code fast to build

- Split the largest files by responsibility when a change touches them:
  `grid.rs`, `color.rs`, `cascade.rs`, `flow.rs`. Do not split without a
  change that needs it.
- Check the build time of `zip-layout` and `zip-engine` before and after a
  split and keep the result in this plan.

## Order of work

1. `--jobs` for the normal reftest run, measured. Start here: it speeds up
   every later step.
2. Phase 2, items 1 to 3 (skips that hide the most cases).
3. Phase 3, clusters 1 to 4.
4. Phase 2, items 4 and 5 (script and color skips).
5. Phase 3, clusters 5 to 10.
6. Phase 4 and Phase 5 at the end of each phase.

## Risks

- **Parallelism changes no result.** The results file must be identical to a
  serial run at the same pin. Compare with `zip-conformance compare --complete`.
- **A skip unlock can grow failures.** A newly rendered page can fail. That is
  a gain in measured cases, not a regression; the expectation file records it.
- **Speed must not hide loss.** A fast run is only useful with the smoke set
  and the expectation diff.
- **Counts move.** Take every number in this plan from a run before you use it.
