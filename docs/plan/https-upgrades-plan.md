# The https-upgrades work plan

This plan brings the `https-upgrades/` area from its current record to 100 %
of its in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The state belongs in the HTTP
client of `zip-net`, beside HSTS; the page, engine and shell only pass the
request context the client reads. No `zip-ffi` or `zip-shell` change is needed,
and no brick under `third-party/` is involved.

## Status

Done on 2026-12-23 at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`:
`https-upgrades/` is **6 pass, 0 fail, 0 skip, 0 remaining**. The rule and its
fallback live in `zip-net/src/http/https_upgrade.rs` and the redirect loop of
`zip-net/src/http/send.rs`. `fallback.sub.html` now takes about 10 s because
the failed TLS attempt against the plain HTTP listener waits for the server to
close the connection; it still passes under the 20 s per-file limit.

## Where https-upgrades stands

From the last full run (`target/wpt.https-upgrades.results`, 2026-12-23, WPT
pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`):

- 6 test files: **1 pass, 5 fail, 0 skip, 5 remaining**.
- Passing: `tentative/fallback.sub.html` (1 file).
- Failing, all with the same record `0 tests, 0 passed, 0 failed, 0 timed out,
  25.0s`:
  - `tentative/upgrade.https.sub.html`
  - `tentative/referrer.https.sub.html`
  - `tentative/http-redirecting-to-http.https.sub.html`
  - `tentative/http-redirecting-to-https.https.sub.html`
  - `tentative/http-redirecting-to-http-redirecting-to-http.https.sub.html`

Every case has the same shape:

1. The test document is served from the **HTTPS** port (`.https.` in the file
   name).
2. It runs `window.open("http://{{host}}:{{ports[https][0]}}/...")` — or an
   `http:` URL on the HTTPS port that redirects one or two times.
3. The opened page (`resources/pass.html` or `pass-with-referrer.html`) posts
   `"pass"` (or a referrer object) to `window.opener`.
4. The test calls `done()` only if it gets that message. No message means a
   25 s timeout with 0 tests, which is exactly what the record shows.

The WPT `README` in the area explains the trick: the upgrade must **keep the
port**. `http://host:<https-port>` is only reachable after an upgrade to
`https://host:<https-port>`. HTTPS upgrades apply to main-frame `http:`
navigations and fall back to the original HTTP URL if the HTTPS URL cannot be
loaded.

The one passing file, `fallback.sub.html`, opens
`http://host:<http-port>/...`. It passes today because no upgrade happens and
the plain HTTP load works. It proves that `window.open`, the opener link,
`postMessage` and `testharness.js` already work over HTTP. It does **not**
prove an upgrade: once the upgrade exists, the HTTPS attempt on the HTTP port
will fail (TLS against a plain listener) and the fallback must return to HTTP
so this file stays green.

What the engine already has:

- `zip-net`'s `Client` uses `rustls` for `https:`, trusts the suite CA through
  `with_root_certificate`, maps suite hosts to loopback through
  `with_host_suffix`, follows redirects hop by hop, and already holds the
  scheme-rewrite precedent in `Client::upgrade_hsts`
  (`zip-net/src/http/exchange.rs`), applied before the cache lookup and on every
  redirect hop.
- The harness serves two HTTP and two HTTPS loopback ports with the WPT
  certificate and maps the suite hosts. Script-driven clients in the harness
  trust the suite root (`tests/tools/wpt-harness/src/runner/scripts.rs`).
- `window.open` popups, the `opener` object, `postMessage` and the
  `load` handler work, as `fallback.sub.html` shows.

What is missing:

- **No HTTPS-upgrade rule.** No `http:` main-frame navigation is rewritten to
  `https:`. The URL on the HTTPS port therefore never loads.
- **No fallback after a failed upgrade.** Nothing retries the original HTTP
  URL when the upgraded HTTPS request fails.
- **No upgrade on redirect hops.** A redirect target that is `http:` must be
  upgraded before the next hop leaves, and the same fallback rule must apply.
- **Unknown popup navigation path.** The five failing files time out with no
  test at all; Phase 1 must confirm that the `window.open` target actually
  reaches the shared `Client` with the navigation metadata and the CA root,
  and is not dropped earlier by the harness popup driver.

## Decisions, before any code

1. **The rule lives in `zip-net`'s `Client`.** It is request state like HSTS
   and the cache. No engine, JS realm, shell or FFI type is added. If the
   popup navigation reaches the client through `fetch_frame_navigation`, the
   metadata it already carries is enough to recognize a main-frame navigation.
2. **Only main-frame `http:` navigations upgrade.** The Fetch standard calls
   this a navigation request whose destination is `document` and whose mode is
   `navigate`, started by a top-level window. Subresource requests, `fetch()`,
   XHR, workers and child-frame navigations are out of scope; the pinned cases
   test only top-level navigation. Do not upgrade `https:` or non-HTTP
   schemes.
3. **Keep the port as written.** `http://host:<https-port>` becomes
   `https://host:<https-port>`. A default HTTP port (`:80` or absent) becomes
   the default HTTPS port (`:443` or absent), the way `upgrade_hsts` already
   rewrites a URL. Never invent a port.
4. **Fall back only on a transport failure.** If the upgraded HTTPS request
   fails before a response arrives — connection refused, TLS error, timeout —
   retry the original `http:` URL. An HTTP error response (`4xx`, `5xx`) is a
   response, not a failure: do not fall back. This is what makes
   `fallback.sub.html` pass (TLS against the plain HTTP listener fails) and
   keeps a real upgrade from being silently undone by a server error.
5. **Upgrade before every hop and remember the original hop.** The upgrade is
   applied before the cache lookup and the connection, and again to each
   `http:` redirect target. When a hop fails over HTTPS, the retry uses that
   hop's original `http:` URL, then continues its redirect chain with the same
   rule. Do not loop: one fallback per hop.
6. **Order with HSTS.** HSTS already rewrites known hosts to `https:`. Run HSTS
   first; the HTTPS-upgrade rule only acts on a request that is still `http:`.
   The fallback must never undo an HSTS rewrite (an HSTS host never falls back
   to HTTP).
7. **The page sees the effective URL.** The final URL, `Host`, origin, cache
   key, progress URL and `document.referrer` must describe the upgraded
   request when it succeeds. Do not create a redirect response or expose the
   upgrade to the page.
8. **The referrer is computed against the effective URL.** For
   `no-referrer-when-downgrade`, the navigation leaves over `https:`, so the
   referrer from the HTTPS test document is kept. Compute the `Referer` field
   after the upgrade decision, not from the pre-upgrade `http:` URL.
9. **The harness stays honest.** No test-only flag, no hard-coded port swap
   and no driver command. State comes from the real requests the client sends.
10. **No cache entry for a failed upgrade.** A failed HTTPS attempt must not
    store anything, and the HTTP fallback response must be cached under the
    HTTP URL only.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Branch and fresh baseline | branch from `main`, `tests/tools/run-subdir.sh https-upgrades` | counts match the record; wall time and first failure recorded |
| 1. Diagnose the timeout path | filtered run with `--details`, debug logs | confirm the popup target reaches the client with navigation metadata and the CA root |
| 2. HTTPS upgrade rule | `https-upgrades` scope, `upgrade.https.sub.html` | `upgrade.https.sub.html` passes whole |
| 3. Fallback | same scope | `fallback.sub.html` stays green, `upgrade.https.sub.html` stays green |
| 4. Redirect hops | same scope | `http-redirecting-to-http`, `http-redirecting-to-https`, `http-redirecting-to-http-redirecting-to-http` pass |
| 5. Referrer | same scope | `referrer.https.sub.html` passes; 6/6 files |
| 6. Full area record sync | full area run + compare `--complete`, `conformance-pages.py` | 6 pass, 0 fail, 0 skip, 0 remaining |
| 7. Checks, commit, push | workspace checks, fast suites, regression subsets | branch CI green; one `feat:` commit pushed |

### Step 0: branch and baseline

Start a branch from `main`. Inspect `git status` first; the working tree may
carry another agent's work, and shared network files (`zip-net/src/http/`,
`zip-engine/src/net*`, harness files) are often busy. Do not touch or commit
unrelated changes. Run the area once and confirm the counts and wall time.

Command:

```sh
tests/tools/run-subdir.sh --list https-upgrades
tests/tools/run-subdir.sh https-upgrades/tentative
```

### Step 1: diagnose the timeout

No behavior change. Find out why the failing files report 0 tests after 25 s.
Check, in this order:

1. Does `window.open(url)` start a network navigation for a cross-scheme URL
   (HTTP document opened from an HTTPS document)? Read the popup path in
   `tests/tools/wpt-harness/src/harness.js` and the frame/navigation loader in
   `zip-js` and `zip-engine`. The popup for `fallback.sub.html` loads over
   HTTP, so the path exists; confirm the URL is not rewritten or dropped for
   the HTTPS-port host.
2. Does the navigation reach `zip-net`'s `Client` with the suite CA root and
   the host mapping? Check the client used for `Page` navigation in the
   harness runner.
3. Does the frame navigation carry fetch metadata with destination `document`
   and site `none` (top-level), so the rule can recognize it?
4. Does the opened document's `onload` run and reach `window.opener.postMessage`?
   `fallback.sub.html` proves it for HTTP; confirm nothing differs for the
   HTTPS-port host.

Fix only real defects in the layer that owns them. Gate: the failing files
still time out or fail with a real assertion, and the diagnosis for the upgrade
rule is written in the task notes.

### Step 2: the HTTPS upgrade rule

Add a small module or helper in `zip-net` (for example
`zip-net/src/https_upgrade.rs` with the pure rewrite rule, wired into
`Client::upgrade_hsts`'s call site in `zip-net/src/http/exchange.rs`) that:

- recognizes a main-frame navigation request from its existing destination and
  metadata (`document` destination, top-level / no embedder, navigation flag);
- rewrites a remaining `http:` URL to `https:` keeping the written port and
  dropping/adding default ports only;
- runs before the cache lookup and before the connection, after the HSTS
  rewrite;
- updates the request URL and its redirect metadata the same way
  `upgrade_hsts` does, so `Host`, origin, cache key and progress URL agree.

Put the module in the layout table of `zip-net/AGENTS.md`.

Gate: `upgrade.https.sub.html` passes whole (the opener receives `"pass"`), and
the scope compare shows no new fail line.

### Step 3: fallback to HTTP

Extend the send path in `zip-net` so that a navigation request rewritten by the
HTTPS-upgrade rule that fails with a transport error (not an HTTP response) is
retried once with its original `http:` URL, then its redirect chain continues
with the same rule. Keep the one-fallback-per-hop limit. Do not fall back for
an HSTS rewrite.

Gate: `https-upgrades/tentative` shows `fallback.sub.html` and
`upgrade.https.sub.html` both passing.

### Step 4: redirect hops

Apply the upgrade rule to each redirect hop's target when the request is a
main-frame navigation, and the fallback rule per hop. Check that relative
`Location` values resolve against the effective upgraded URL, and that the
redirect chain reports the final URL.

Gate: the three `http-redirecting-to-*` files pass.

### Step 5: referrer

Verify that the `Referer` field is computed from the referrer policy against
the effective URL after the upgrade. For `no-referrer-when-downgrade`, the
`https:` upgrade keeps the referrer; a failed upgrade that falls back to HTTP
is a downgrade and must strip it. Fix the order if the referrer is computed
before the upgrade decision.

Gate: `referrer.https.sub.html` passes and the scope is 6/6.

### Step 6: full area and record sync

- Run the full area with
  `tests/tools/run-subdir.sh https-upgrades` (or
  `cargo run -p zip-wpt-harness -- https-upgrades --out target/wpt.https-upgrades.results --timeout 20`),
  then
  `cargo run -p zip-conformance -- compare --expectations tests/zip-expectations/wpt.https-upgrades.expectations --results target/wpt.https-upgrades.results --complete`.
- Remove the five `fail` lines from
  `tests/zip-expectations/wpt.https-upgrades.expectations` when they pass;
  leave the header lines. Keep a line only for a documented remaining failure.
- Run `tests/tools/conformance-pages.py` to regenerate
  `docs/conformance/https-upgrades.md` and the global table in
  `docs/conformance/README.md`; never edit numbers by hand.
- Update `zip-net/AGENTS.md` with the upgrade and fallback invariants.
- Record real limits in `docs/conformance/gaps.md`: top-level navigations only,
  no child-frame upgrade, port kept as written, no preload list, no persisted
  state.

### Step 7: checks, commit, push

- `cargo fmt --all -- --check`
- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace` (workspace suite, no new unit tests per §16)
- two fast suites green: `url/`, html5lib tree construction
- regression subsets for the shared client paths:
  `fetch/api/redirect/`, `fetch/h1-parsing/`, `fetch/api/headers/`,
  `mixed-content/`, `hsts/`, `upgrade-insecure-requests/`, and the `https`
  files of `html/` if the navigation path was touched
- one commit (`feat:` for the upgrade rule, or split `feat:` + `test:`/`docs:`
  if preferred) with the source, expectations and regenerated pages; push to
  the work branch, no force push, no `main` push.

## Risks

- **The popup path may not use `zip-net`'s `Client` directly.** If the opened
  window is simulated inside the harness page realm rather than loaded as a
  real frame/navigation, no client-side rule can fire. Fix the harness popup
  driver, not the test, and do not inject a pass message.
- **The fallback can hide a broken upgrade.** `fallback.sub.html` passes today
  without any upgrade. After step 3, both the upgrade test and the fallback
  test must pass together; check the run log that the upgrade file actually
  opened `https://host:<https-port>` and got `200`.
- **Looping between upgrade and fallback.** Limit the retry to one per hop and
  never retry a hop that was already reached by a fallback.
- **HSTS and fallback interaction.** An HSTS host must never fall back to HTTP.
  Keep the two rewrites ordered and the fallback gate tied to the HTTPS-upgrade
  rewrite only.
- **Referrer regressions.** Any reorder in the redirect/referrer path can move
  `referrer-policy/`. Check the `referrer-policy/` area or its redirect subset
  if the shared head path changes.
- **`https-upgrades` runs with a 20 s per-file limit in `run-longtail.sh`.**
  A case that still waits on a message shows as a timeout with 0 tests. Do not
  raise the limit to make a case pass; find the missing message.
- **Shared network files are busy.** Stage only this change's lines and do not
  overwrite other agents' work.

## Done when

- `zip-conformance compare --complete` is green for `https-upgrades/` with
  **6 pass, 0 fail, 0 skip, 0 remaining**.
- `tests/zip-expectations/wpt.https-upgrades.expectations` has no `fail` line
  for a passing file.
- `docs/conformance/https-upgrades.md` and the global table carry the counts
  of the fresh run, and `docs/conformance/gaps.md` and `zip-net/AGENTS.md`
  state the limits and invariants.
- Formatting, clippy, the workspace checks, the two fast suites and the
  regression subsets pass, and no upstream case was edited.

## Not this plan

- Child-frame or subresource HTTPS upgrades, `upgrade-insecure-requests/`
  beyond the shared client paths it already uses, and mixed-content autoupgrades
  (those areas have their own records).
- HSTS preload lists, persisted upgrade state or profile sharing.
- Bricks under `third-party/`, the engine embedding API, `zip-ffi` or the
  Swift shell.
