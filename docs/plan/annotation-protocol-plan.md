# The annotation-protocol work plan

This plan brings the `annotation-protocol/` area to its honest final state in
Zip's record: no failed file, each file either passing or carrying an explained
skip. It is not an engine feature plan, because the area tests no browser
behavior. The suite is a manual conformance kit for Web Annotation **servers**
and **clients**; Zip is only the browser that loads the test page. The test
rules stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test,
no upstream case changes, and every count comes from a run. The engine
boundary stays in [`03-architecture.md`](../03-architecture.md): no page API,
engine crate, `zip-ffi` surface or shell code is involved.

## Status

Done on 2026-12-23 at pin `3d7a5a5`: phases 0 to 2, Phase 3 and Phase 5 on
the same day. Phase 3 committed the record sync on the working branch with a
record-only commit (the annotation expectation, area page, plan and gaps
entry). The global table in `docs/conformance/README.md` was left to the
combined record sync of the other pending areas, because its diff mixes their
counts with this one. A fresh
`annotation-protocol/` run reports `files/index.html` as `skip ... not a testharness test` and
`server/server-manual.html` as `skip ... manual test: needs a user` (0 tests). The expectation file has no `fail` line, the area
compare with `--complete` is green, the area page shows 0 pass, 0 fail, 1
manual skip as the score, and `gaps.md` records the manual limit.

Phase 5 was accepted by the user and added the opt-in diagnostic tool
`zip-wpt-annotation` plus one public harness entry point,
`run_diagnostic_page`. Against a local bounded annotation server the tool
reports **45 tests, 45 passed, 0 failed, 0 timed out**; the WPT area record
does not change (the page stays a manual skip, 0 pass, 0 fail, 1 skip). The
suite path of the harness keeps the manual skip; the diagnostic entry is a
separate explicit call. No engine, `zip-js`, `zip-ffi` or shell code changed.

## Where annotation-protocol stands

Taken from `target/wpt.annotation-protocol.results` (run of 2026-12-21 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`), the area page
[`conformance/annotation-protocol.md`](../conformance/annotation-protocol.md)
and `tests/zip-expectations/wpt.annotation-protocol.expectations`:

- **1 in-scope test file: 0 pass, 1 fail, 0 skip, 1 remaining** (0.0 % of all
  remaining). The area table also shows one support skip.
- `annotation-protocol/files/index.html`: **skip** (`not a testharness test`).
  It is a static fixture page with no testharness and no assertion. Its
  response headers come from the sibling `files/index.html.headers`:
  `Link: </annotations/>; rel="http://www.w3.org/ns/oa#annotationService"`.
  An external annotation client starts on this page and discovers the
  annotation collection served next to it. The page is not a scored WPT test
  file (it carries neither a testharness script nor a reftest link) but the
  `--complete` comparison still expects its skip line.
- `annotation-protocol/server/server-manual.html`: **fail**
  (`the file declared no tests`, 0 tests). The page loads `testharness.js`,
  `testharnessreport.js` and `common/utils.js`, calls
  `setup({ explicit_timeout: true, explicit_done: true })`, and declares no
  test at load. On `DOMContentLoaded` it reads the form fields `#uri`
  (container URL) and `#annotation` (annotation URL) and binds a click on
  `#endpoint-submit-button`. The click runs 45 tests over
  `XMLHttpRequest` against the external server whose URLs the user typed:
  container `Allow`/`Content-Type`/`Link`/`ETag`/`Vary`/`Content-Location`
  headers and `BasicContainer`/`AnnotationCollection` types, `HEAD` and
  `OPTIONS`, `first`/`last`/`prev`/`next` and `partOf`, annotation
  `Allow`/`Content-Type`/`Link`/`ETag`/`Vary`, the `POST`/`PUT`/`DELETE`
  lifecycle, the `Prefer` minimal-container behavior and HTTPS. The server
  must send the CORS headers listed in the page. Without a server URL and a
  click, the file ends with zero tests.
- `annotation-protocol/files/annotations/*.json`, `*.jsonld` and `*.headers`
  are fixture annotations and header files. `annotation-protocol/tools/
  protocol-server.py` is the upstream Python 2 reference server (old bundled
  `wptserve`). It is not ours to edit and Zip does not run it.
- `annotation-protocol/` runs through `tests/tools/run-longtail.sh`
  (`tests/tools/longtail-areas.txt`); `tests/tools/run-subdir.sh
  annotation-protocol/<scope>` works with the two scopes `files` and `server`.

### The stale failure

The recorded run predates `manual_reason` in
`tests/tools/wpt-harness/src/runner/document.rs` (commit `fd9d939`,
2026-12-22 02:58, "test: skip manual HTML tests"). That rule skips any file
whose path ends with `-manual.html` or `-manual.htm` with the reason
`manual test: needs a user`. `server-manual.html` matches, so a fresh run
should report **skip** with that reason, not `fail`. The expectation file,
area page and global table still carry the old `fail` line.

What the engine already has:

- The harness loads the page, serves the fixture directory over loopback HTTP
  and skips the manual file through the generic `manual_reason` rule. No
  annotation-specific code exists or is needed.
- `zip-js` already has the XHR, JSON and CORS path the page uses if a person
  ever runs it against a server.
- `tests/tools/conformance-pages.py` regenerates the area page and global
  table from the results files, and `zip-conformance compare --complete`
  checks the area against its expectation file.

What is missing:

- A fresh `annotation-protocol/` run after the manual-skip commit.
- The expectation file still records the old `fail` for
  `server/server-manual.html`.
- The area page and the global table still show 1 fail, 0 skip.
- `docs/conformance/gaps.md` has no entry for this area, nor for the same
  manual-only family (`annotation-model/`, `annotation-vocab/`).
- No WebDriver bridge exists, so no runner can type a server URL and click
  the form's button.

## Decisions, before any code

1. **No engine or feature work.** The W3C Web Annotation Protocol has no
   browser UI requirement. Its test page exercises an external annotation
   server (and a human-supplied endpoint), not a page API of Zip. A `pass`
   would certify the server the tester typed in, not Zip. Do not implement an
   annotation server, a protocol client or an annotation API.
2. **Target record state: 0 pass, 0 fail, 1 manual skip.** The server manual
   file carries `skip ... manual test: needs a user`; `files/index.html`
   keeps its `not a testharness test` skip. Never turn a manual file into a
   pass with a harness shortcut, a fake endpoint or an auto-filled form.
3. **Use the generic manual rule.** Rename or special-case nothing: the
   `-manual.html` suffix already triggers `manual_reason`. If the fresh run
   still reports `fail`, find why the generic rule did not apply on the
   harness path of this area and fix that generic path (with a check that
   other `-manual.html` skips do not move), never the upstream page.
4. **No upstream edit.** `tests/wpt` stays read-only; fixture files,
   `.headers` and `tools/protocol-server.py` stay as pinned. The record
   change lives in `tests/zip-expectations/` and `docs/conformance/`.
5. **One area per change.** Do not fold the sibling manual-only areas
   `annotation-model/` (7 `-manual.html` files) and `annotation-vocab/` (6
   `-manual.html` files) into this change. Their stale `fail` lines come from
   the same missing manual skip; list them as a follow-up under "Not this
   plan" and apply the same Phase 1 pattern there later.
6. **A WebDriver bridge is a separate plan.** If Zip ever gains one, this
   page could be driven against a real annotation server. Until then, the
   area is honestly a manual skip, like the other `-manual.html` cases.
7. **Keep the runtime unchanged.** No new dependency, no new runner flag, no
   server process started by the harness.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the current runner reason.

- Check that the worktree's uncommitted files do not touch this area's
  record files (`tests/zip-expectations/wpt.annotation-protocol.expectations`,
  `docs/conformance/annotation-protocol.md`, `docs/conformance/gaps.md`,
  `docs/conformance/README.md`); do not overwrite another agent's lines.
- Run the area through the harness with the long-tail timeout, or both scopes:
  - `tests/tools/run-subdir.sh --list annotation-protocol` to confirm the two
    scopes `files` and `server`;
  - `tests/tools/run-subdir.sh annotation-protocol` (or `cargo run -p
    zip-wpt-harness -- annotation-protocol --out
    target/wpt.annotation-protocol.results --details --timeout 20`).
- Record the per-file outcome and verify: `files/index.html` is
  `skip ... not a testharness test`; `server/server-manual.html` is
  `skip ... manual test: needs a user` with 0 tests, 0 passed, 0 failed.
- If `server/server-manual.html` still reports `fail`, stop and capture the
  log: the generic manual rule was bypassed for this path. Fix the bypass in
  `tests/tools/wpt-harness` as its own small change, then re-run the area and
  a second `-manual.html` area to confirm no skip changes.
- Gate: the fresh results file exists and the two fast suites (`url/`,
  html5lib) stay green. The area compare is expected to be red against the
  stale expectation file until Phase 1.

## Phase 1: sync the expectation and the record

- Update `tests/zip-expectations/wpt.annotation-protocol.expectations`:
  - keep the header lines (`suite wpt`, `revision 3d7a5a5...`);
  - keep the `skip annotation-protocol/files/index.html ...` line if the area
    run emits it (match the fresh runner text exactly);
  - replace the `fail annotation-protocol/server/server-manual.html ...` line
    with the fresh `skip annotation-protocol/server/server-manual.html
    @wpt.annotation-protocol 0 tests, 0 passed, 0 failed, 0 timed out, ...s`
    line and its reason `manual test: needs a user`.
- Run `cargo run -p zip-conformance -- check` and the area compare with
  `--complete`; it must be green.
- Regenerate the area page with `tests/tools/conformance-pages.py` from the
  fresh `target/wpt.annotation-protocol.results`, and update the global
  table in `docs/conformance/README.md` from the same run: one file moves
  from Fail to Skip; the pass count, the pass percentage and the remaining
  count do not move. Take every number from the run, never from this plan.
- Add an entry to `docs/conformance/gaps.md` under the manual/WebDriver
  limits:
  - `annotation-protocol/` is a manual conformance kit for Web Annotation
    servers and clients, not a browser feature: `files/index.html` is a
    fixture page whose `Link` header advertises the annotation service for
    external clients, and `server/server-manual.html` needs a person to enter
    a container and annotation URL and click Go against a CORS-enabled
    server. The upstream reference server is Python 2 and is not run by Zip;
    there is no WebDriver bridge to fill the form. `annotation-model/` and
    `annotation-vocab/` are the same kind of manual files and keep the same
    limit.
- Do not write a Zip-specific note into the generated page; `gaps.md` owns
  the prose.

## Phase 2: verify and close

- Re-run the area with the harness and compare `--complete` one more time if
  anything in the expectation file changed; check `zip-conformance check`.
- Confirm no crate, `zip-js`, `zip-ffi` or `zip-shell` file changed. If a
  generic manual-rule fix was needed in Phase 0, run `cargo fmt --all --
  --check`, `cargo clippy -p zip-wpt-harness --all-targets -- -D warnings`
  and the affected manual areas (for example one `-manual.html` file in
  `annotation-model/`, `dpub-aam/` and `graphics-aam/`) to confirm their
  skips stay unchanged.
- Keep the two fast suites green: `url/` and the html5lib tree construction
  cases.
- Review the diff: only the expectation line, the generated area page, the
  global table row and the `gaps.md` entry (plus a generic harness fix if
  Phase 0 proved one is needed). Commit with a Conventional Commit such as
  `test(conformance): record annotation-protocol as a manual skip`, and push
  only that change. Do not stage the pre-existing uncommitted changes of
  other agents.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Fresh baseline | `run-subdir.sh annotation-protocol` or harness `--details --timeout 20` | `files/index.html` skip, `server/server-manual.html` skip `manual test: needs a user`; fast suites green |
| 1. Expectation sync | `zip-conformance compare --complete`, `zip-conformance check` | compare green; the stale `fail` line is gone |
| 2. Record sync | regenerate area page, global table, `gaps.md` entry | 0 pass, 0 fail, 1 skip; numbers from the run; limit recorded |
| 3. Close | fast suites, diff review, commit and push | only the record/expectation diff committed; no upstream edit |

## Risks

- **A stale baseline hides the manual skip.** The recorded results are from
  before `manual_reason`; copying the old `fail` line forward keeps the
  failure in the record. Always run the area first and copy the runner's
  actual line.
- **A fresh run still failing.** If the file reports `fail`, the generic
  manual rule did not fire on this path. Fix the rule, not the file, and
  re-check other `-manual.html` areas so their skips do not regress.
- **Faking a pass.** Starting `protocol-server.py`, filling the form in the
  harness or returning a canned endpoint would turn the area green while
  proving nothing about Zip (and the script is Python 2). Do not do it.
- **Overlapping work.** The workspace may hold uncommitted changes from
  other agents in the same record files (`docs/conformance/README.md`,
  `gaps.md`, `tests/tools/wpt-harness/`). Re-read them before editing and
  stage only this change's lines.
- **Sibling areas.** `annotation-model/` and `annotation-vocab/` have the same
  stale `fail` lines for `-manual.html` files. Leaving them out keeps this
  change focused; record them as follow-up, not as passed.
- **Counting the fixture page.** `files/index.html` is a support fixture and
  not in the whole-suite denominator; do not report it as a test file pass or
  fail, only as the runner's skip line in the area table.

## Done when

- The `annotation-protocol/` run reports both files as skips: `files/index.html`
  as `not a testharness test`, `server/server-manual.html` as `manual test:
  needs a user` with 0 tests, 0 failed.
- `tests/zip-expectations/wpt.annotation-protocol.expectations` matches the
  fresh run and `zip-conformance compare --complete` is green; no `fail` line
  remains in the area.
- `docs/conformance/annotation-protocol.md` and the global table in
  `docs/conformance/README.md` carry counts from the fresh run, and
  `docs/conformance/gaps.md` records why the area is manual only.
- No engine, `zip-js`, `zip-ffi`, shell or upstream WPT file changed; the two
  fast suites are green; the change is committed and pushed alone.

## Not this plan

- An annotation server, an annotation client API, `document.annotation`, a
  Web Annotation Data Model or Protocol implementation: Zip is a browser
  engine and the suite tests annotation tooling, not browser behavior.
- A WebDriver harness or any automation that types into the manual form and
  clicks Go; that is a runner feature of its own, and it would exercise the
  external server, not Zip.
- Starting or repairing `tools/protocol-server.py` (Python 2, upstream) or
  porting it: the suite stays read-only.
- The sibling manual-only areas `annotation-model/` and `annotation-vocab/`
  (13 `-manual.html` files): their expectation and record sync was done on
  2026-12-23 after a fresh run; all 13 files are now `manual test: needs a
  user` skips (0 pass, 0 fail). No further work is planned for them.
- The annotation-related reftests in `css/` (image fallback and ruby
  annotations) and MathML `annotation`/`annotation-xml` parser cases: other
  areas and other plans.

## Continuation plan

Phases 0 to 2 are done. These phases continue the work on the area. Phase 3
closes the open record sync in the worktree. Phase 4 keeps the area honest when
the WPT pin moves. Phase 5 is a decision gate for optional automation and is
not started without a written decision. The rules of §16 and the decisions
above still hold: no upstream edit, no fake endpoint, and no manual file turned
into a pass.

### Phase 3: land the open record sync

The record sync exists in the worktree but is not committed. The current
branch is `agent/eyedropper-api`, and the worktree also holds uncommitted work
from other agents (`gif/`, `eyedropper/`, `dpub-aria/` and others).

- Re-read the state before staging: `git branch --show-current`, `git status
  --short`, and `git log --oneline main..HEAD`.
- Check that the annotation-protocol files still hold the fresh outcome:
  `tests/tools/run-subdir.sh --list annotation-protocol`
  (scopes `files` and `server`),
  `tests/tools/run-longtail.sh annotation-protocol`
  (or `tests/tools/run-subdir.sh annotation-protocol`), then
  `cargo run -p zip-conformance -- check`. Compare `--complete` must be green.
- If the fresh run differs from the file, copy the runner's actual lines,
  regenerate the area page with `tests/tools/conformance-pages.py`, and take
  the global table numbers from the same run before staging.
- Stage only this change: the expectation file,
  `docs/conformance/annotation-protocol.md`,
  `docs/plan/annotation-protocol-plan.md`, and the annotation-protocol hunks of
  `docs/conformance/README.md` (area link) and `docs/conformance/gaps.md`
  (the area entry). Use `git add -p` for the two shared files: their diffs also
  carry the `gif/` record from another agent. Leave all other files alone.
- Commit with `test(conformance): record annotation-protocol as manual skips`
  and push the branch. Do not switch branches while other agents hold
  uncommitted files that differ from `main`: checkout refuses and would risk
  their work. Leave the mixed global table hunk of `docs/conformance/README.md`
  to the combined record sync. Run the branch CI job for the area if needed,
  per "CI on a branch".
- Gate: `git status` shows no annotation-protocol record file left unstaged,
  the compare is green, and the two fast suites (`url/`, html5lib) stay green.

### Phase 4: keep the area honest over pin changes

No code change unless a fresh run shows a drift.

- After every WPT pin bump, run `tests/tools/run-longtail.sh
  annotation-protocol` first, then `cargo run -p zip-conformance -- check`.
- If upstream adds automated files or edits the scaffold, record the fresh
  outcome: update `tests/zip-expectations/wpt.annotation-protocol.expectations`,
  regenerate `docs/conformance/annotation-protocol.md`, and take the global
  table numbers from the new results file with
  `tests/tools/conformance-pages.py`. Never copy old lines forward.
- Confirm that `files/index.html` stays a support skip (not a scored test
  file) and `server/server-manual.html` stays a skip with reason `manual test:
  needs a user`. The area score stays 0 pass, 0 fail, 1 manual skip.
- If a change in the harness `manual_reason` rule alters this skip, re-run this
  area and one sibling manual area (`annotation-model/` or
  `annotation-vocab/`) and update their expectation lines from the runs.
- Add the single-area command to `docs/conformance/reproduce.md` if the page
  still sends readers only to the whole long-tail script.
- Gate: area compare green, `zip-conformance check` green, area page and
  global table match the same results file.

### Phase 5: optional diagnostic automation (accepted and done)

The project accepted the decision: an opt-in tool may fill the page's `#uri`
and `#annotation` fields and click `#endpoint-submit-button` outside the
scored area run. This is a diagnostic, not a conformance pass: the WPT file
stays a manual skip in the record and its outcome never enters the area score.

- `tests/tools/wpt-annotation` (`zip-wpt-annotation`): starts a local server,
  loads the page through `zip_wpt_harness::run_diagnostic_page`, fills the two
  fields, clicks Go and prints the report. `run_diagnostic_page` is the one
  harness entry point added for it; it runs a post-load script and skips the
  generic manual skip only for this explicit call, never on a suite path.
- The local annotation server runs HTTPS over loopback with the WPT test
  certificate (`tools/certs/web-platform.test.pem`), so the page's SHOULD case
  for HTTPS passes and the engine client trusts it through the suite CA. It
  answers the container, the two pages and the annotation paths with the CORS
  fields the page lists, `GET`/`HEAD`/`OPTIONS`/`POST`/`PUT`/`DELETE` and the
  minimal-container response. It does not use or repair the upstream Python 2
  `protocol-server.py`, which stays read-only. The store is bounded to 256
  annotations, the request head to 64 KiB and the body to 256 KiB, and it
  answers only on loopback.
- Result of `cargo run -p zip-wpt-annotation`: **45 tests, 45 passed, 0
  failed, 0 timed out**, exit 0. No engine or page-API bug showed up, so no
  gap or expectation changed. `gaps.md` records that the tool is a diagnostic
  only.
- Limits: the tool is not a scored runner, writes no results file, and does
  not change `tests/zip-expectations/wpt.annotation-protocol.expectations`.
  The server is a fixed fixture: it does not validate annotation JSON-LD or
  serve the `files/annotations/` fixtures, and it is not a Web Annotation
  implementation.
- If a later change makes a test fail, the finding follows the normal rule: a
  generic WPT case if one owns the behavior, else a gap in
  `docs/conformance/gaps.md` and the expectation record of the owning area.
