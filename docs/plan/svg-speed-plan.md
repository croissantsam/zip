# The SVG speed plan

This plan makes SVG work faster without lowering the bar. The rules of
[`07-testing.md`](../07-testing.md) (§16) stay: the suite is the test, no case is
edited, and counts come from a run. The state and history stay in
[`svg-plan.md`](svg-plan.md) and [`conformance/README.md`](../conformance/README.md).

## Where SVG stands

From the `svg/` harness run and the filtered `svg/` reftest run of 2026-12-18
at pin `3d7a5a5`, the results in `target/reftest.svg5.results` and
`target/svg-harness.log`:

- The harness runs the `testharness.js` files. Almost all pass. The last full
  log has three failures: `svg/historical.html` (1 test of 68) and two files
  that hit the 300 s time-out, `pointer-events-fill-stroke-hittest.html`
  (311.7 s) and `stroke-dasharray-composition.html` (311.2 s). Both timed out
  under load and passed alone in earlier runs.
- The filtered `svg/` reftest scope has 743 case files: 390 pass, 110 fail,
  243 skip. The reftest half is where the score can move.
- The 243 reftest skips: 81 "both pages paint the same color", 46 "a page
  runs a script", 27 `<img>`, 24 "stylesheet link", 17 `<image>`, 12
  `<iframe>`, 12 text, 7 `url()`, 4 `<object>`, 3 templated HTTPS resources,
  2 `<embed>`, 2 `<canvas>` and one missing reference.
- The 110 reftest failures are concentrated. `svg/styling/css-linked-parameters`
  holds 20; `svg/extensibility/foreignObject` 13; `svg/render/reftests` 12;
  `svg/painting/reftests` 10; animations 12 (most differ first at pixel
  (8, 8)); `svg/layout` 4; `svg/linking/reftests` 5; `svg/struct/reftests` 3;
  `svg/pservers/reftests` 3. The rest are single files in `svg/painting` and
  `svg/styling`, many about masks, clip paths and `use` transitions.
- The full `svg/` reftest run still does not own the 748 skips of the harness
  run: `wpt.svg.expectations` still records them as harness skips.

## Why it is slow

1. **The tree is not settled.** The working tree holds about 5,400 added lines
   in 78 files across the engine, the harness and the reftest runner, plus
   dirty submodules. A result cannot be tied to a commit, a rollback is hard,
   and every edit rebuilds a large set of crates. The 2026-12-18 progress
   (390 passes, 110 failures) is not in one commit.
2. **One change costs several full runs.** The rhythm in `svg-plan.md` runs the
   filtered case, then all of `svg/`, then the workspace checks. The full
   harness run is serial by default (`--jobs` defaults to 1 in
   `zip-wpt-harness`). Two time-out files cost 300 s each in every full run.
   The full reftest run was serial until the uncommitted `--jobs` work.
3. **Work is picked by file, not by cluster.** The 20 `css-linked-parameters`
   failures share one cause (parameters passed to an SVG used as an image or
   CSS `url()`). The 13 `foreignObject` failures share one cause. The 12
   animation failures share a first difference. Fixing one file at a time
   pays the same loop cost for one page instead of ten or twenty.
4. **A third of the reftest scope never reaches the comparison.** The 243
   skips hide unknown cases. The largest groups are blank/blank pairs (81),
   scripted pages (46), images (44) and external stylesheets (24).
5. **Big units.** `zip-layout/src/svg/mod.rs` is 2,769 lines;
   `zip-js/src/style/` is 4,961; `zip-js/src/smil/` is 2,943;
   `zip-js/src/svg/types/` and `elements/` are about 1,600 each. Every
   edit recompiles a large unit, and a failure is hard to pin to one cause.
6. **Umbrella commits.** The last commits ("Refactor SVG rendering and layout
   to support stroke styles", 52 files and 6,000 lines) mix many changes. A
   regression is hard to bisect and the expectation diff is hard to read.
7. **The two time-out files are timing-sensitive.** They cost the most wall
   time in every full harness run and often pass alone.

## The plan

### Phase 0: settle the tree and measure

Do this first, before any new slice.

Baseline commit: `1b4622f`, which records the 2026-12-18 work as one state.

1. Commit the 2026-12-18 work in small, coherent commits, or park it on a
   branch. State which commit the numbers belong to.
2. Run one baseline of the `svg/` harness with `--jobs` equal to the core
   count, and one filtered `svg/` reftest run with `--jobs` equal to the core
   count. Record the wall time of each and check the reftest results file is
   identical to `target/reftest.svg5.results`.
3. Move the `svg/` reftests out of `wpt.svg.expectations` into their own
   expectation file, so the harness run stops listing 748 skips that belong to
   the reftest runner. Do it only with the full reftest baseline, so the
   paths agree.
4. Write the time of one full harness run and one full reftest run in this
   plan.

### Phase 1: cut the cost of one iteration

1. **Parallel harness runs by default.** Done: `zip-wpt-harness` now defaults
   `--jobs` to the core count, like `zip-wpt-reftest` does, and keeps the
   output in path order. A 4-file serial and parallel run wrote the same
   results file (1.3 s serial, 0.5 s parallel, under load).
2. **Commit the reftest `--jobs` work.** It is in the baseline commit. On
   `--filter svg/struct/reftests` (56 case files), 1 job took 9.2 s and 10
   jobs took 1.3 s, with identical results files.
3. **Gate each change with two runs.** The directory that holds the fix, and
   a fixed SVG smoke set of about 100 cases from the large directories, to
   catch a loss outside the directory. Reftests run only in CI, never locally:
   run the full `svg/` harness in CI and the full `svg/` reftest only in CI at
   the end of a phase.
4. **Gate the harness with a filter, not a short time limit.** A full harness
   run with `--timeout 30` took 4 m 33 s and 15 m 19 s of CPU at 10 jobs, and
   14 files hit the 30 s limit, including files that pass alone. Run the
   affected directory or filter while iterating, and keep the 300 s limit for
   the end-of-phase full run. Record the time-out files as timing-sensitive,
   not as work.
5. **Triage with `--fail-causes` and `--summary`.** Use them on one directory
   to list failures by first difference. Keep a per-directory note of counts
   and the top difference bucket.
6. **Split the largest files only when a change touches them.** Do not split
   without a change that needs it. Measure the build time of `zip-layout` and
   `zip-js` before and after a split and keep the result here.
7. **One cause per commit.** Never mix a refactor with a behavior change.
   Each commit names the behavior and the files it moves.

Gate: one filtered directory reftest run finishes in under a minute, one full
`svg/` reftest run fits in a work session, and one full harness run stops
being dominated by the two time-outs.

### Phase 2: unlock the reftest skips that hide the most cases

Each item turns skipped cases into measured cases. Land each with its filtered
run and its skip count from the run.

1. **Images (44 skips: `<img>` 27, `<image>` 17).** The engine already decodes
   PNG, JPEG and ICO and paints `img` content; the working tree has an SVG
   resource loader. Find why these cases still skip: the resource path, the
   media fragment or the loader. Close the gap.
2. **External stylesheets (24 skips).** The reftest runner inlines local
   stylesheets for HTML pages. Do the same for SVG pages and for CSS `url()`
   references to SVG.
3. **Scripted reftests (46 skips).** Find the causes: a module script, a script
   that never finishes, or a page that never releases `reftest-wait`. Fix the
   ones the engine can run and record the rest.
4. **Frames and objects (18 skips: `<iframe>` 12, `<object>` 4, `<embed>` 2).**
   Nested documents exist in the engine. Render the frame's document into its
   box.
5. **Blank/blank pairs (81 skips).** Sample them with `--fail-causes` and split
   them into "honest blank" and "layout painted no box". The second group
   becomes work; the first stays a skip with a reason.

Gate: measured reftest cases rise from 743 to about 950, and every remaining
skip carries a named reason.

### Phase 3: attack the failure clusters by count

Take one cluster at a time, in descending count, with one owner. For each
cluster: read the directory with `--fail-causes`, write the top three first
differences in this plan, find the shared cause, run the directory and the
smoke set, record the net change, and update the expectations and the record
in the same commit.

| Order | Cluster | Failing | First cause to check |
|---|---|---:|---|
| 1 | `svg/styling/css-linked-parameters` | 20 | parameters from CSS `url()` and `img` to SVG |
| 2 | `svg/animations` | 12 | first difference at (8, 8): animated attribute or paint not applied |
| 3 | `svg/extensibility/foreignObject` | 13 | HTML layout and paint inside `foreignObject` |
| 4 | `svg/render/reftests` | 12 | masks and clip paths |
| 5 | `svg/painting/reftests` | 10 | paint order, text shadow, dash arrays |
| 6 | `svg/linking/reftests` | 5 | `use`, `template`, media fragments |
| 7 | `svg/layout` | 4 | intrinsic size, `use` and `symbol` |
| 8 | `svg/struct/reftests`, `svg/pservers/reftests` | 6 | conditional processing, paint servers |
| 9 | single files in `svg/painting` and `svg/styling` | ~18 | masks, clip paths, `use` transitions |

Gate: each cluster moves by at least 5 net pages, or the cause is written down
as a gap and the next cluster starts. This rule fits the smaller SVG area; the
CSS plan uses 25 pages for its larger clusters.

### Phase 4: keep the score honest

- Run `--verify-passes` on a sample of one directory before and after each
  cluster, with `--chromium`. Count the confirmed share.
- Keep the expectation diff in every change so a loss is visible and recorded.
- Write the skip reasons that remain as limits in `conformance/README.md`, not
  as work.
- The two time-out files in `svg/animations` and `svg/painting` are separate,
  small fixes. Do them when the machine is quiet, and do not rerun the full
  area to check them.

## Measured so far

- The harness default is now one worker per core. It writes the same results
  file as a serial run.
- The reftest worker pool gives about seven times the speed on a small SVG
  directory (56 cases: 9.2 s serial, 1.3 s parallel).
- A full `svg/` reftest run at 10 jobs takes 13.0 s for 743 cases. The run
  gave 407 pass, 93 fail and 243 skip, but other uncommitted engine changes
  were in the tree at that time, so take the official counts from a quiet
  tree. The wall time is the useful number: a full reftest run is cheap
  enough to run after every change.
- A full `svg/` harness run at 10 jobs with `--timeout 30` took 4 m 33 s of
  wall time and 15 m 19 s of CPU, over 2,449 files. Fourteen files hit the
  30 s limit. The harness loop must use a filter; the full run is for the end
  of a phase only.
- **Do not measure under load.** The machine had a load average of 56 on 10
  cores from other runs at the same time. Under that load a file that
  normally takes about 1 s hit a 20 s time limit. Two more files in
  `svg/types/scripted` ran for more than 30 s with `0 tests`:
  `SVGGraphicsElement-padding.svg` and `SVGGraphicsElement.getBBox-05.html`.
  Check `uptime` before a baseline run, and keep one suite run at a time.

## Order of work

1. Phase 0: commit the tree, measure both baselines.
2. Phase 1: parallel defaults, short time-out gate, smoke set, split when
   touched.
3. Phase 2, items 1 to 3 (images, stylesheets, scripts).
4. Phase 3, clusters 1 to 4.
5. Phase 2, items 4 and 5 (frames, blank pairs).
6. Phase 3, clusters 5 to 9.
7. Phase 4 at the end of each phase.

## Risks

- **Parallelism changes no result.** The results file must be identical to a
  serial run at the same pin. Compare with `zip-conformance compare
  --complete`.
- **A skip unlock can grow failures.** A newly rendered page can fail. That is
  a gain in measured cases, not a regression; the expectation file records it.
- **Speed must not hide loss.** A fast run is only useful with the smoke set
  and the expectation diff.
- **Counts move.** Take every number in this plan from a run before you use
  it.
