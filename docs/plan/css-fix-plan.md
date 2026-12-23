# CSS WPT fix plan

Status: plan only. This document changes no code and no expectation file.

Goal: every `css/` file in the WPT record passes through its runner. That means
the `css/` reftests and the `css/` testharness cases both reach zero remaining
files, including files that are now skipped or not run.

The record is [`conformance/README.md`](../conformance/README.md). Read the current
`css/` rows from a fresh run; do not copy counts into this plan. The pin is
`3d7a5a5`. A pin move starts a new baseline.

## Rules for the agent team

- One agent owns one lane and one set of paths. No two agents edit the same file
  at the same time.
- Workers may edit engine, runner and test-tool code in their lane. They never
  edit `tests/wpt`, `tests/zip-expectations/`, or `docs/conformance/README.md`.
  The integration agent owns those files and all merges.
- Use an exclusive branch or worktree per worker. If two workers share a
  worktree, they still use disjoint paths and the integration agent merges one
  lane at a time.
- Start each behavior change from a failing WPT case. The suite is the test; do
  not add unit tests.
- A worker runs a focused directory, the reftest smoke set when layout or paint
  changes, and the checks for its crates. It reports every pass that becomes a
  failure.
- A worker that needs a change in another lane's file sends a request to the
  integration agent. The owner makes the change; the worker does not cross the
  boundary.
- Use no more than five workers plus one integration agent at a time. Run no
  more than two heavy suite runs at once; the machine must stay usable.
- A cluster stays open only while it has a shared cause and a material net gain.
  Target at least 25 net files. If the cause is a missing feature, move it to a
  feature track instead of fixing one file at a time.

## Lanes

| Lane | Owns | First WPT targets |
|---|---|---|
| `parse-style` | `zip-css/**`, `zip-style/**`, `zip-layout/src/generated.rs` | `css/selectors`, `css/css-values`, `css/css-conditional`, `css/css-cascade`, `css/css-logical`, `css/css-counter-styles`, `css/css-fonts/parsing`, `css/css-borders`, `css/css-align/parsing`, generated content and lists |
| `grid-flex` | `zip-layout/src/grid*`, `grid/**`, `flex*`, `flex/**`, `grid_style*`, `flex_style*`, `aspect.rs` | `css/css-grid/grid-lanes`, `css/css-grid/subgrid`, `css/css-grid/alignment`, `css/css-flexbox`, `css/css-gaps`, `css/css-break/grid`, `css/css-break/flexbox` |
| `text-writing` | `zip-layout/src/text*`, `text/**`, `flow/inline_blocks.rs` | `css/css-writing-modes`, `css/css-text`, `css/css-inline`, `css/css-overflow/line-clamp`, `css/css-text/i18n`, `css/css-text/text-transform` |
| `layout-core` | `zip-layout/src/lib.rs`, `types*`, `style.rs`, `style/**`, `flow.rs`, `flow/**` except `inline_blocks.rs`, `margin*`, `float.rs`, `absolute*`, `page*`, `multicol*`, `table*`, `clip.rs`, `length*`, `shift.rs`, `corner.rs`, `offset*`, `transform*` | `css/CSS2`, `css/css-break`, `css/css-multicol`, `css/css-page`, `css/css-position`, `css/css-anchor-position`, `css/css-sizing`, `css/css-transforms`, `css/css-contain`, `css/css-display`, `css/css-pseudo`, `css/css-tables` |
| `paint-media` | `zip-paint/**`, `zip-layout/src/color*`, `color/**`, `image*`, `image/**`, `shadow.rs`, `clip/shape*`, `svg/**`, `font.rs`, `woff.rs` | `css/css-images`, `css/css-backgrounds`, `css/css-masking`, `css/filter-effects`, `css/css-text-decor`, `css/css-fonts`, `css/WOFF2`, `css/css-color`, inline SVG |
| `js-dom` | `zip-js/**`, `zip-engine/src/page.rs`, `zip-engine/src/page/**` except `loaders.rs`, `zip-engine/src/page/realm.rs`, `zip-engine/src/page/render.rs`, `zip-engine/src/page/construct.rs` | `css/css-typed-om`, `css/cssom`, `css/cssom-view`, `css/css-animations`, `css/css-transitions`, `css/css-view-transitions`, `css/css-properties-values-api`, `css/css-highlight-api`, `css/css-paint-api`, `css/css-layout-api`, `css/css-scroll-snap`, `css/css-scroll-anchoring` |
| `runtime-harness` | `tests/tools/wpt-reftest/**`, `tests/tools/wpt-harness/**`, `zip-engine/src/page/loaders.rs`, `zip-engine/src/frame.rs`, `zip-engine/src/net/frame.rs` | Skip causes in both runners, resource and script loading, nested documents, the `css/` testharness files the record marks not run, `--fail-causes` triage quality |

The remaining `css/` directories follow the same lanes: `layout-core` takes
`css-overflow` (outside `line-clamp`), `css-shapes`, `css-align` (outside
`parsing`), `css-viewport`, `motion`, `css-box`, `css-exclusions`, `printing`;
`paint-media` takes `css-ui`, `css-shadow`, `compositing`, `css-color-adjust`,
`css-will-change`, `css-scrollbars`, `css-font-loading`, `css-color-hdr`,
`css-image-animation`, `css-forms`, `fill-stroke`, `css-forced-color-adjust`;
`parse-style` takes `mediaqueries`, `css-variables`, `css-content`,
`css-mixins`, `css-syntax`, `css-nesting`, `css-navigation`, `css-env`,
`css-link-params`, `css-device-adapt`, `css-style-attr`; `text-writing` takes
`css-ruby`, `css-rhythm`, `css-size-adjust`; `js-dom` takes `geometry`,
`css-easing`, `css-overscroll-behavior`, `css-parser-api`; `runtime-harness`
takes `css/fetching` and `css/reference`. The Wave 0 queue applies this map; a
case with no lane goes to research.

`parse-style` owns all of `zip-style`, including `content/**` and the value and
cascade modules. `layout-core` owns the shared layout files that other lanes
read. A lane that needs a new field or entry point in those files asks the
integration agent to schedule the owner.

## Shared files

These files have one writer only:

| File or directory | Writer |
|---|---|
| `tests/wpt/**` | nobody; upstream is read-only |
| `tests/zip-expectations/**` | integration agent |
| `docs/conformance/README.md`, `docs/first-paint-log.md` | integration agent |
| `zip-layout/src/lib.rs`, `types*`, `style.rs`, `flow.rs` | `layout-core` |
| `tests/tools/**` | `runtime-harness` |

The integration agent does not write engine code. It resolves merge order,
runs full gates, and updates the record from the final run.

## Phases

### Phase 0: baseline and queue (one integration agent)

1. Take one fresh full reftest run and one fresh full testharness run with
   `--jobs` and per-case details.
2. Compare both runs with their expectation files using `--complete`.
3. Group every remaining case by lane, then by directory, then by first
   difference or first failed test. Use `--fail-causes` for reftests and
   `--details` or `--failures` for the harness.
4. Name the first shared cause for each directory. A case with no shared cause
   goes to a research bucket, not to a fix worker.
5. Write the working queue under `target/` so it is not committed. Keep the
   plan and the record free of duplicate counts.

Gate: both comparisons exit 0, every remaining CSS case has one lane and one
named cause, and no worker has started.

Start with these waves:

- Wave 0: the integration agent takes the baseline and writes the queue.
  Done for the 2026-12-22 baseline: `target/css-queue/queue.md` holds the
  grouped queue from commit `9efda51`. Start Wave 1 against it while a fresh
  baseline runs.
- Wave 1: `layout-core`, `grid-flex`, `text-writing` and `parse-style` work
  while the integration agent handles merges.
- Wave 2: `runtime-harness`, `paint-media` and `js-dom` start as soon as a
  wave 1 lane frees a slot. Never run more than five workers and one
  integrator at once; a lane keeps its path ownership when its agent is
  replaced.

The machine has 10 cores. Keep at most four workers at once and two heavy
suite runs at once so it stays usable.

### Wave 1 directory ownership (2026-12-23)

Workers in the same wave take disjoint WPT directories as their first target:

| Lane | First target directories |
|---|---|
| `layout-core` | `css/css-break` outside `flexbox` and `grid`, `css/css-multicol`, `css/CSS2/tables`, `css/CSS2/positioning`, `css/CSS2/floats-clear` |
| `grid-flex` | `css/css-flexbox`, `css/css-grid/subgrid`, `css/css-grid/alignment`, `css/css-gaps`, `css/css-break/flexbox` |
| `text-writing` | `css/css-writing-modes`, `css/css-text`, `css/css-inline`, `css/css-text-decor` |
| `parse-style` | `css/selectors`, `css/css-values`, `css/css-conditional`, `css/css-cascade` (harness row), `css/css-counter-styles` (reftest row) |

### Phase 1: unlock hidden cases

The `runtime-harness` lane leads this phase. Other lanes join when a skip needs
painting or layout.

- Classify every skip reason in both CSS rows. Separate local resources that
  the runner can serve from templated URLs, WebDriver-only features, and
  missing engine features.
- Make local `url()`, images, nested documents and scripts reach the comparison
  where the engine can support them. Keep a named reason for what still cannot
  run.
- Find the `css/` testharness files that the record marks not run and close the
  discovery or runner gap.
- Split uniform-color skips into honest blank pairs and pages that painted no
  box. The second group is a layout or paint failure.
- Check the largest skip groups first: page resources, scripts, images, canvas,
  frames, fonts, and generated widget cases.

Gate: every formerly hidden case becomes pass, fail, or a skip with a named
remaining feature. No skip has only "not triaged" as its reason.

### Phase 2: failure clusters by lane

Each lane works its queue from largest cluster to smallest:

1. Read the directory causes and name one shared engine behavior.
2. Run the directory before the change.
3. Fix that behavior in the lane's files. Do not edit cases.
4. Run the directory, the smoke set, and the affected crate checks.
5. Report the net change and every loss. The integration agent updates the
   expectation entries only after it reproduces the result.

Run the lanes in this order when machine slots are limited:

1. `runtime-harness` and `grid-flex`
2. `text-writing` and `parse-style`
3. `layout-core`
4. `paint-media`
5. `js-dom`

The order can change when the fresh queue shows a larger shared cause, but the
integration agent records why it changed.

### Phase 3: feature tracks

A feature track starts when a cluster cannot move without a missing subsystem.
Each track needs a short design note, one owner, and its own WPT subset.

| Track | Lead lane | Exit condition |
|---|---|---|
| Font loading and WOFF2 | `paint-media` | Font cases reach the comparison and text metrics match the oracle sample |
| Images, canvas and replaced content | `paint-media` | Image and canvas skips become measured cases |
| Nested documents and objects | `runtime-harness` | Frame, object and embed cases render into their boxes |
| Form widgets and `appearance` | `paint-media` | The generated widget reftests compare |
| Scripts, timers and `reftest-wait` | `runtime-harness` | Module, promise, timer and animation-frame waits settle or have a named limit |
| CSSOM and Typed OM | `js-dom` | CSSOM and Typed OM harness directories pass |
| Animations, transitions and view transitions | `js-dom` | Relevant harness and reftest directories pass |
| Worklets, Layout API and Paint API | `js-dom` | Worklet cases run, or the architecture limit is reported before the record claims completion |
| Legacy CSS2 layout and tables | `layout-core` | The CSS2 directories pass |

View transitions and scroll-driven work span more than one lane. Keep the file
ownership table; the lead lane asks owners for the layout, paint or script part.

### Phase 4: honesty and close-out

- Run `--verify-passes` with Chromium on a sample from each directory that
  gained passes. Judge the confirmed list, not the disproved total, because the
  browser uses real fonts where the engine uses Ahem.
- Never remove an expectation line until the integration run shows the pass.
- Replace a skip line when a case becomes measured; do not leave a stale skip.
- Update `tests/zip-expectations/`, `docs/conformance/README.md` and the log in
  `docs/first-paint-log.md` in the same integration change.
- Close the plan only when both CSS coverage rows have no remaining files and
  the full comparisons pass with `--complete`.

## Commands

Build the runners in release mode first. The debug runner is about 50 times
slower on cases that wait for a test timeout, so a full baseline takes hours
instead of minutes:

```sh
cargo build --release -p zip-wpt-reftest -p zip-wpt-harness -p zip-conformance
```

Baseline and final gates:

```sh
./target/release/zip-wpt-reftest --jobs 4 \
  --out target/css-full/wpt.reftest.results --summary --fail-causes \
  2>target/css-full/reftest.log
./target/release/zip-conformance compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/css-full/wpt.reftest.results --complete

./target/release/zip-wpt-harness css --jobs 4 \
  --out target/css-full/wpt.css.results --details \
  2>target/css-full/css-harness.log
./target/release/zip-conformance compare \
  --expectations tests/zip-expectations/wpt.css.expectations \
  --results target/css-full/wpt.css.results --complete
```

Worker gate for one reftest directory:

```sh
./target/release/zip-wpt-reftest --filter css/css-grid \
  --jobs 2 --out target/agents/grid-flex/grid.results
./target/release/zip-conformance compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/agents/grid-flex/grid.results

./target/release/zip-wpt-reftest \
  --cases tests/tools/wpt-reftest/smoke.txt --jobs 2 \
  --out target/agents/grid-flex/smoke.results
./target/release/zip-conformance compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/agents/grid-flex/smoke.results
```

Worker gate for one harness directory:

```sh
./target/release/zip-wpt-harness css --filter css/css-typed-om \
  --jobs 2 --out target/agents/js-dom/typed-om.results
./target/release/zip-conformance compare \
  --expectations tests/zip-expectations/wpt.css.expectations \
  --results target/agents/js-dom/typed-om.results
```

Do not use `--complete` on a filtered result. It fails when a result is missing.
The full baseline and final gate use `--complete`.

Rebuild the release binaries after an engine change before a runner gate;
`cargo run` builds the debug binary, which is correct but much slower.

Integration gate after each merge:

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-conformance -- check
```

Then run the two CSS comparisons with `--complete`. Before a commit, keep the
`url/` suite and the html5lib parser cases green as the two fast suites.

## Worker prompt

Give each worker this shape of brief:

```text
You own the <lane> lane. Edit only <paths>. Do not edit tests/wpt,
tests/zip-expectations, docs/conformance/README.md, or another lane's files.
Start from this failing WPT directory: <directory>. Run it before the change.
Name the shared cause, fix one behavior, then run the directory, the smoke set
when applicable, and the crate checks. Report the exact commands, files changed,
pass/fail/skip movement, every loss, and the next remaining cause. Stop and ask
the integration agent if the fix needs a file outside your lane.
```

## Risks

- **Parallel agents can collide.** Exclusive paths, one writer per shared file,
  and one merge at a time are mandatory.
- **A skip unlock can grow the failure count.** That is measured progress, not a
  regression. The expectation file records the new failure.
- **Engine-against-engine can pass the same wrong page twice.** Sample with
  Chromium after each phase.
- **Some CSS tests need a missing browser subsystem.** Do not mark them done by
  editing the case or by hiding the skip. Open a feature track and keep the
  record honest.
- **The full run is expensive.** Run focused directories while iterating, the
  smoke set on every merge, and the full CSS scope only at phase boundaries.
  On the current tree the full reftest baseline takes about 11 minutes at 4
  jobs, and the full harness baseline can take hours at 9 jobs: cases that
  earlier stopped at a script error now run every test to the quiet-turn
  limit. Start the harness baseline in the background, from a release build,
  and do not start Wave 1 until it finishes.
