#!/usr/bin/env bash
# Runs every top-level WPT area that has no dedicated runner of its own, then
# compares each run with its expectation file.
#
# Usage: tests/tools/run-longtail.sh [AREA...]
#
# Without arguments it reads the area list from tests/tools/longtail-areas.txt.
# Each area runs through zip-wpt-harness with a 20 second per-file limit, the
# same limit the baselines were recorded with, so a test that waits on a worker,
# a device or the network cannot hold the run.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

run_area() {
  local area="$1"
  [ -z "$area" ] && return
  local slug results
  slug=$(printf '%s' "$area" | tr 'A-Z' 'a-z' | tr '/' '-')
  results="target/wpt.${slug}.results"
  echo "== ${area}"
  if [ "$area" = "webtransport" ] && [ -z "${ZIP_WEBTRANSPORT_PYTHON:-}" ]; then
    ZIP_WEBTRANSPORT_PYTHON=$(tests/tools/webtransport-python.sh)
    export ZIP_WEBTRANSPORT_PYTHON
  fi
  cargo run -q -p zip-wpt-harness -- "$area" --out "$results" --timeout 20
  cargo run -q -p zip-conformance -- compare \
    --expectations "tests/zip-expectations/wpt.${slug}.expectations" \
    --results "$results" --complete
}

if [ "$#" -eq 0 ]; then
  while read -r area; do
    run_area "$area"
  done < tests/tools/longtail-areas.txt
else
  for area in "$@"; do
    run_area "$area"
  done
fi
