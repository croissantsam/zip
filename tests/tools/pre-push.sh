#!/usr/bin/env bash
# Small local control before a push: format, clippy, then each WPT scope.
#
# Usage:
#   tests/tools/pre-push.sh SCOPE [SCOPE...]
#
# Example:
#   tests/tools/pre-push.sh html/semantics css/css-grid
#
# Reftests are skipped locally by run-subdir.sh and still run only in CI.
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "usage: $0 SCOPE [SCOPE...]" >&2
  echo "example: $0 html/semantics css/css-grid" >&2
  exit 2
fi

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

echo "== cargo fmt --all -- --check"
cargo fmt --all -- --check

echo "== cargo clippy --workspace --all-targets -- -D warnings"
cargo clippy --workspace --all-targets -- -D warnings

for scope in "$@"; do
  echo "== local scope ${scope}"
  tests/tools/run-subdir.sh "$scope"
done
