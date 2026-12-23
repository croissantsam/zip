#!/usr/bin/env bash
# Merges the scope results of one WPT area and compares the whole area.
#
# Usage: tests/tools/merge-scoped.sh AREA RESULTS_DIR [OUT_DIR]
#
# The results files come from run-subdir.sh, which names a scope result
# `wpt.<scope-slug>.<runner>.results`. A scope slug starts with the lowercase
# area and joins deeper path parts with `.`, so an area `webrtc` owns
# `wpt.webrtc.*` and not `wpt.webrtc-stats.*`. One merged file per runner is
# written to OUT_DIR (default target) and compared with its expectation file
# in full (`compare --complete`).
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

if [ "$#" -lt 2 ]; then
  echo "usage: $0 AREA RESULTS_DIR [OUT_DIR]" >&2
  exit 2
fi

area="$1"
parts="$2"
out_dir="${3:-target}"
shopt -s nullglob

base=$(printf '%s' "$area" | tr 'A-Z' 'a-z')

merge_and_compare() {
  local runner="$1"
  local expectations="$2"
  local files=()
  for path in "$parts/wpt.${base}.${runner}.results" "$parts/wpt.${base}".*.${runner}.results; do
    [ -f "$path" ] && files+=("$path")
  done
  if [ "${#files[@]}" -eq 0 ]; then
    return 1
  fi
  local merged="${out_dir}/wpt.${base}.${runner}.results"
  echo "== merge ${area} (${runner}, ${#files[@]} scopes)"
  cargo run -q -p zip-conformance -- merge --out "$merged" "${files[@]}"
  echo "== compare ${area} (${runner}) with ${expectations}"
  cargo run -q -p zip-conformance -- compare \
    --expectations "$expectations" \
    --results "$merged" --complete
  return 0
}

ran=0
if [ "$area" != "conformance-checkers" ]; then
  case "$area" in
    url) harness_expectations="tests/zip-expectations/wpt.url-harness.expectations" ;;
    *) harness_expectations="tests/zip-expectations/wpt.${base}.expectations" ;;
  esac
  if [ -f "$harness_expectations" ]; then
    if merge_and_compare harness "$harness_expectations"; then
      ran=$((ran + 1))
    fi
  fi
fi

case "$area" in
  apng)
    merge_and_compare reftest "tests/zip-expectations/wpt.apng-reftest.expectations" &&
      ran=$((ran + 1)) ;;
  avif)
    merge_and_compare reftest "tests/zip-expectations/wpt.avif-reftest.expectations" &&
      ran=$((ran + 1)) ;;
  css)
    merge_and_compare reftest "tests/zip-expectations/wpt.reftest.expectations" &&
      ran=$((ran + 1)) ;;
  gif)
    merge_and_compare reftest "tests/zip-expectations/wpt.gif-reftest.expectations" &&
      ran=$((ran + 1)) ;;
  mathml)
    merge_and_compare reftest "tests/zip-expectations/wpt.mathml-reftest.expectations" &&
      ran=$((ran + 1)) ;;
  png)
    merge_and_compare reftest "tests/zip-expectations/wpt.png-reftest.expectations" &&
      ran=$((ran + 1)) ;;
  svg)
    merge_and_compare reftest "tests/zip-expectations/wpt.svg-reftest.expectations" &&
      ran=$((ran + 1)) ;;
  webvtt)
    merge_and_compare reftest "tests/zip-expectations/wpt.webvtt-reftest.expectations" &&
      ran=$((ran + 1)) ;;
esac

if [ "$area" = "conformance-checkers" ]; then
  merge_and_compare validator "tests/zip-expectations/wpt.conformance-checkers.expectations" &&
    ran=$((ran + 1))
fi
if [ "$area" = "url" ]; then
  merge_and_compare url "tests/zip-expectations/wpt.url.expectations" &&
    ran=$((ran + 1))
fi

if [ "$ran" -eq 0 ]; then
  # An area with no test file has no scope and no result; its expectation file
  # is empty or absent. Anything else is a missing shard.
  expectations=( "tests/zip-expectations/wpt.${base}.expectations" )
  case "$area" in
    url) expectations+=( "tests/zip-expectations/wpt.url.expectations" "tests/zip-expectations/wpt.url-harness.expectations" ) ;;
    apng) expectations+=( "tests/zip-expectations/wpt.apng-reftest.expectations" ) ;;
    avif) expectations+=( "tests/zip-expectations/wpt.avif-reftest.expectations" ) ;;
    css) expectations+=( "tests/zip-expectations/wpt.reftest.expectations" ) ;;
    gif) expectations+=( "tests/zip-expectations/wpt.gif-reftest.expectations" ) ;;
    mathml) expectations+=( "tests/zip-expectations/wpt.mathml-reftest.expectations" ) ;;
    png) expectations+=( "tests/zip-expectations/wpt.png-reftest.expectations" ) ;;
    svg) expectations+=( "tests/zip-expectations/wpt.svg-reftest.expectations" ) ;;
    webvtt) expectations+=( "tests/zip-expectations/wpt.webvtt-reftest.expectations" ) ;;
  esac
  for exp in "${expectations[@]}"; do
    if [ -f "$exp" ] && grep -qE '^(fail|skip) ' "$exp"; then
      echo "merge-scoped: no results for ${area} in ${parts}" >&2
      exit 1
    fi
  done
  echo "== ${area}: no test files, nothing to compare"
fi
