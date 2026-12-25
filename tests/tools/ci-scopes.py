#!/usr/bin/env python3
"""Plans the WPT subfolder scopes for CI.

Usage: tests/tools/ci-scopes.py [--input SCOPES] [--chunks N] [--ref REF]

Prints one `cN=JSON` line per matrix chunk, ready for `$GITHUB_OUTPUT`.
With `--input` empty, the run is complete and only allowed on main
(`refs/heads/main`). With `--input`, the value is a space- or comma-separated
list of WPT subfolder scopes, such as `html/semantics css/css-grid`.
"""

import argparse
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WPT = os.path.join(ROOT, "tests/wpt")
TOOLS = os.path.join(ROOT, "tests/tools")
LONGTAIL_FILE = os.path.join(TOOLS, "longtail-areas.txt")
SCOPES_SCRIPT = os.path.join(TOOLS, "wpt-scopes.py")

# Areas with a dedicated runner or expectation file. The rest of the top-level
# areas are listed in longtail-areas.txt.
DEDICATED = [
    "apng",
    "avif",
    "conformance-checkers",
    "content-security-policy",
    "css",
    "dom",
    "domparsing",
    "fetch",
    "gif",
    "html",
    "mathml",
    "mixed-content",
    "navigation-api",
    "png",
    "referrer-policy",
    "service-workers",
    "shadow-dom",
    "svg",
    "url",
    "wasm",
    "webaudio",
    "webvtt",
]


def all_scopes():
    zones = list(DEDICATED)
    with open(LONGTAIL_FILE, encoding="utf-8") as f:
        for line in f:
            zone = line.strip()
            if zone and zone not in zones:
                zones.append(zone)
    result = subprocess.run(
        [sys.executable, SCOPES_SCRIPT, *zones, "--json"],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def selected_scopes(text):
    scopes = []
    for token in re.split(r"[\s,]+", text.strip()):
        if not token:
            continue
        if not token.endswith("/"):
            token = token.rstrip("/")
        path = os.path.join(WPT, token.rstrip("/"))
        if token.startswith("/") or ".." in token.split("/") or not os.path.isdir(path):
            raise SystemExit(f"ci-scopes: not a WPT subfolder scope: {token}")
        if "/" not in token:
            raise SystemExit(f"ci-scopes: name a subfolder scope, not the top-level area: {token}")
        if token not in scopes:
            scopes.append(token)
    if not scopes:
        raise SystemExit("ci-scopes: no scope given")
    return scopes


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default="")
    parser.add_argument("--chunks", type=int, default=5)
    parser.add_argument("--ref", default=os.environ.get("GITHUB_REF", ""))
    args = parser.parse_args()
    if args.chunks < 1:
        raise SystemExit("ci-scopes: --chunks must be at least 1")
    if args.input.strip():
        scopes = selected_scopes(args.input)
    else:
        if args.ref and args.ref != "refs/heads/main":
            raise SystemExit(
                "ci-scopes: a complete WPT run is allowed only on main; "
                "pass a space- or comma-separated list of scopes"
            )
        scopes = all_scopes()
    count = len(scopes)
    per_chunk = max(1, (count + args.chunks - 1) // args.chunks)
    for index in range(args.chunks):
        chunk = scopes[index * per_chunk : (index + 1) * per_chunk]
        print(f"c{index}={json.dumps(chunk)}")
    print(f"count={count}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
