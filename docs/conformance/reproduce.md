# Reproduce every number

[Back to README.md](README.md)

Reftests run only in CI. The `zip-wpt-reftest` commands below run only in CI
jobs; the binary refuses to run outside CI, and `run-subdir.sh` skips reftest
branches locally. Never run them on a local machine.


## One subfolder first

```sh
# List the scopes of a zone, then run one scope with every runner that owns
# it and compare that scope alone with --scope --complete.
tests/tools/run-subdir.sh --list html
tests/tools/run-subdir.sh html/canvas

# A scope gives one harness result file, and a scoped comparison.
cargo run -p zip-wpt-harness -- html/canvas --out target/wpt.html.canvas.harness.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.html.expectations \
  --results target/wpt.html.canvas.harness.results \
  --scope html/canvas --complete
```

CI runs every WPT harness job as one shard per subfolder scope: a plan job
lists the scopes with `tests/tools/wpt-scopes.py ZONE... --json`, each shard
runs `tests/tools/run-subdir.sh SCOPE`, and the compare job merges the shard
results per runner with `tests/tools/merge-scoped.sh AREA PARTS_DIR` and
compares the whole area with `--complete`.

## Whole area and whole suite

```sh
# Validate the expectation files. Needs no suite checkout.
cargo run -p zip-conformance -- check

# Part 1: every parser case, then compare.
cargo run -p zip-wpt-html-parser -- --out target/wpt.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete

# Part 2: the dom cases, then compare.
cargo run -p zip-wpt-harness -- dom --out target/wpt.dom.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.dom.expectations \
  --results target/wpt.dom.results --complete

# Part 2b: the fetch cases, then compare.
cargo run -p zip-wpt-harness -- fetch --out target/wpt.fetch.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.fetch.expectations \
  --results target/wpt.fetch.results --complete

# Part 2c: the domparsing cases, then compare.
cargo run -p zip-wpt-harness -- domparsing --out target/wpt.domparsing.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.domparsing.expectations \
  --results target/wpt.domparsing.results --complete

# Part 2d: the MathML testharness cases and reftests, then compare.
# `zip-wpt-harness` owns the 217 testharness files; its skip lines for the 283
# reftests are not their final state. `zip-wpt-reftest` owns those 283 files.
cargo run -p zip-wpt-harness -- mathml --out target/wpt.mathml.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.mathml.expectations \
  --results target/wpt.mathml.results --complete
# CI only (never locally):
cargo run -p zip-wpt-reftest -- --filter mathml \
  --out target/wpt.mathml-reftest.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.mathml-reftest.expectations \
  --results target/wpt.mathml-reftest.results --complete

# Part 2d-bis: the gif reftest, then compare. `zip-wpt-reftest` owns the one
# file of the area; `tests/tools/run-subdir.sh gif/` runs it the same way.
# CI only (never locally):
cargo run -p zip-wpt-reftest -- --filter gif \
  --out target/wpt.gif.reftest.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.gif-reftest.expectations \
  --results target/wpt.gif.reftest.results --complete

# Part 2e: the eight area harnesses, then compare.
for area in svg referrer-policy content-security-policy mixed-content \
  service-workers shadow-dom navigation-api webvtt; do
  cargo run -p zip-wpt-harness -- "$area" --out "target/wpt.$area.results" --details
  cargo run -p zip-conformance -- compare \
    --expectations "tests/zip-expectations/wpt.$area.expectations" \
    --results "target/wpt.$area.results" --complete
done

# Part 2e-ter: the webvtt reftests, then compare. `zip-wpt-harness` owns the
# 74 non-reftest testharness files; its skip lines for the 254 rendering
# reftests are not their final state. `zip-wpt-reftest` owns those 254 files.
# CI only (never locally):
cargo run -p zip-wpt-reftest -- --filter webvtt \
  --out target/wpt.webvtt-reftest.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.webvtt-reftest.expectations \
  --results target/wpt.webvtt-reftest.results --complete

# Part 2e-bis: the svg reftests, then compare. `zip-wpt-harness` owns the 844
# non-reftest files; its skip lines for the 743 reftests are not their final
# state. `zip-wpt-reftest` owns those 743 files.
# CI only (never locally):
cargo run -p zip-wpt-reftest -- --filter svg \
  --out target/wpt.svg-reftest.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.svg-reftest.expectations \
  --results target/wpt.svg-reftest.results --complete

# Part 2f: the conformance-checkers documents, then compare. The runner checks
# markup directly and skips every rule family the brick does not implement yet.
cargo run -p zip-wpt-validator -- --out target/wpt.conformance-checkers.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.conformance-checkers.expectations \
  --results target/wpt.conformance-checkers.results --complete

# Part 2g: html and css, then compare. A missing baseline is created once, then
# the loop compares it.
for area in html css; do
  if [ ! -f "tests/zip-expectations/wpt.$area.expectations" ]; then
    tests/tools/baseline-areas.sh "$area"
  fi
  cargo run -p zip-wpt-harness -- "$area" --out "target/wpt.$area.results" --details
  cargo run -p zip-conformance -- compare \
    --expectations "tests/zip-expectations/wpt.$area.expectations" \
    --results "target/wpt.$area.results" --complete
done

# Part 2i: every top-level area without a dedicated runner, then compare.
# The area list is tests/tools/longtail-areas.txt; each run uses the 20 second
# per-file limit its baseline was recorded with. Give one or more areas to run
# only those, for example annotation-protocol/:
tests/tools/run-longtail.sh
tests/tools/run-longtail.sh annotation-protocol

# Part 2h: the wasm cases, then compare.
cargo run -p zip-wpt-harness -- wasm --out target/wpt.wasm.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.wasm.expectations \
  --results target/wpt.wasm.results --complete

# Part 3: the url cases, then compare.
cargo run -p zip-wpt-url -- --out target/wpt.url.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url.expectations \
  --results target/wpt.url.results --complete

# Part 3b: the url/ documents, then compare.
cargo run -p zip-wpt-harness -- url --out target/wpt.url-harness.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url-harness.expectations \
  --results target/wpt.url-harness.results --complete

# Part 4: the reftests, then compare. A skip names what paint lacks.
# CI only (never locally):
cargo run -p zip-wpt-reftest -- --out target/wpt.reftest.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.results --complete

# The same cases against a real browser, on a filtered subset: it names the
# color and the geometry that Zip paints differently. CI only (never locally):
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds --chromium auto \
  --references target/reftest-references \
  --out target/wpt.reftest.chromium.results --details

# The whole-suite scope: 64,648 test files, as defined in "The record".
python3 - <<'PY'
import os, re
files = []
for dp, dirs, names in os.walk("tests/wpt"):
    if dp == "tests/wpt/tools":
        dirs[:] = []
        continue
    for n in names:
        if not n.endswith((".html", ".htm", ".xhtml", ".xht", ".svg")):
            continue
        path = os.path.join(dp, n)
        f = os.path.relpath(path, "tests/wpt")
        if any(x in n for x in ("-ref.", "-notref.", "-expected.")):
            continue
        if any(x in f for x in ("/resources/", "/support/", "/reference/")):
            continue
        with open(path, "rb") as fh:
            data = fh.read()
        if (f.startswith("conformance-checkers/") or b"testharness" in data
                or re.search(rb"rel\s*=\s*[\"']?(match|mismatch)", data, re.I)):
            files.append(f)
print(len(files))
from collections import Counter
print(Counter(f.split("/")[0] for f in files).most_common())
PY
```

`--details` prints the file and test counts of every file, and the per-directory
breakdown of `dom/`. `--failures` prints the first failure of each failed file,
which names the missing API. Use `--filter NAME` on the parser runner to work on
one small case file.

The other checks of the project:

```sh
tests/tools/conformance-pages.py --check
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
clang -fsyntax-only -I zip-ffi/include zip-ffi/tests/header_smoke.c
```

