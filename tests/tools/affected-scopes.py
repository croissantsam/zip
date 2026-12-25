#!/usr/bin/env python3
"""Maps changed files to the WPT scopes they can affect.

Usage: tests/tools/affected-scopes.py [--base REF] [--worktree] [--json]

The rules live in tests/tools/scope-map.json. A rule maps file patterns to
WPT scopes, a zone, `all`, or the special `parser` target. Without --base,
pull requests use GITHUB_BASE_SHA or the event base, and other CI runs use
origin/main. `--worktree` compares the local working tree with REF and adds
untracked files. An unknown source file is an error: add a rule instead of
silently running too few tests.
"""

import argparse
import fnmatch
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WPT = os.path.join(ROOT, "tests/wpt")
TOOLS = os.path.join(ROOT, "tests/tools")
MAP_FILE = os.path.join(TOOLS, "scope-map.json")
SCOPES_SCRIPT = os.path.join(TOOLS, "wpt-scopes.py")


def git(*args):
    return subprocess.run(
        ["git", *args],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.splitlines()


def changed_paths(base, worktree):
    if worktree:
        merge_base = git("merge-base", base, "HEAD")
        if not merge_base:
            raise SystemExit(f"affected-scopes: no merge base with {base}")
        paths = git("diff", "--name-only", merge_base[0])
        paths += git("ls-files", "--others", "--exclude-standard")
    else:
        paths = git("diff", "--name-only", f"{base}...HEAD")
    return sorted(set(path for path in paths if path))


def load_rules():
    with open(MAP_FILE, encoding="utf-8") as f:
        return json.load(f)["rules"]


def match_rule(path, rules):
    for rule in rules:
        if any(fnmatch.fnmatchcase(path, pattern) for pattern in rule["match"]):
            return rule
    return None


def top_zones():
    return {
        name.lower(): name
        for name in os.listdir(WPT)
        if os.path.isdir(os.path.join(WPT, name))
    }


def expectation_targets(path, zones):
    name = os.path.basename(path)
    if name == "README.md":
        return [], False
    if name == "wpt.expectations":
        return [], True
    if not (name.startswith("wpt.") and name.endswith(".expectations")):
        raise SystemExit(f"affected-scopes: unknown expectation file {path}")
    stem = name[len("wpt.") : -len(".expectations")]
    for suffix in ("-reftest", "-harness"):
        if stem.endswith(suffix):
            stem = stem[: -len(suffix)]
    if stem == "reftest":
        return ["css"], False
    zone = zones.get(stem.lower())
    if zone is None:
        raise SystemExit(f"affected-scopes: cannot map expectation file {path}")
    return [zone], False


def expand_target(target, zone_cache):
    if target == "parser":
        return [], True
    if target == "all":
        result = subprocess.run(
            [sys.executable, SCOPES_SCRIPT, *zone_cache["_all_zones"], "--json"],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        )
        return json.loads(result.stdout), False
    if "/" in target:
        path = os.path.join(WPT, target.rstrip("/"))
        if not os.path.isdir(path):
            raise SystemExit(f"affected-scopes: no such WPT scope {target}")
        return [target], False
    if target not in zone_cache:
        result = subprocess.run(
            [sys.executable, SCOPES_SCRIPT, target, "--json"],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        )
        zone_cache[target] = json.loads(result.stdout)
    return zone_cache[target], False


def all_zone_names():
    zones = []
    with open(os.path.join(TOOLS, "longtail-areas.txt"), encoding="utf-8") as f:
        zones = [line.strip() for line in f if line.strip()]
    with open(os.path.join(TOOLS, "ci-scopes.py"), encoding="utf-8") as f:
        text = f.read()
    start = text.index("DEDICATED = [")
    end = text.index("]", start)
    dedicated = []
    for line in text[start:end].splitlines():
        line = line.strip().strip(",")
        if line.startswith('"') and line.endswith('"'):
            dedicated.append(line.strip('"'))
    for zone in dedicated:
        if zone not in zones:
            zones.insert(0, zone)
    return zones


def resolve(paths, log=sys.stderr):
    rules = load_rules()
    zones = top_zones()
    zone_cache = {"_all_zones": all_zone_names()}
    scopes = []
    parser = False
    unknown = []
    for path in paths:
        is_parser = False
        if path == "tests/wpt" or path.startswith("tests/wpt/"):
            raise SystemExit(f"affected-scopes: upstream test changed: {path}")
        if path.startswith("tests/zip-expectations/"):
            targets, is_parser = expectation_targets(path, zones)
            rule_parser = False
        else:
            rule = match_rule(path, rules)
            if rule is None:
                unknown.append(path)
                continue
            if rule.get("none"):
                print(f"affected-scopes: {path} -> none", file=log)
                continue
            targets = rule.get("scopes", [])
            rule_parser = rule.get("parser", False)
        parser = parser or is_parser or rule_parser
        found = []
        for target in targets:
            expanded, is_parser = expand_target(target, zone_cache)
            found.extend(expanded)
            parser = parser or is_parser
        if found:
            for scope in found:
                if scope not in scopes:
                    scopes.append(scope)
            print(f"affected-scopes: {path} -> {len(found)} scope(s)", file=log)
        elif parser:
            print(f"affected-scopes: {path} -> parser", file=log)
        else:
            print(f"affected-scopes: {path} -> none", file=log)
    if unknown:
        names = ", ".join(unknown[:10])
        more = "" if len(unknown) <= 10 else f" (+{len(unknown) - 10} more)"
        raise SystemExit(
            f"affected-scopes: no rule for {names}{more}; add it to tests/tools/scope-map.json"
        )
    return scopes, parser


def default_base():
    event = os.environ.get("GITHUB_EVENT_NAME", "")
    if event == "pull_request":
        base = os.environ.get("GITHUB_BASE_SHA", "")
        if base:
            return base
    if event:
        return "origin/main"
    return "main"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="")
    parser.add_argument("--worktree", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    base = args.base or default_base()
    paths = changed_paths(base, args.worktree)
    scopes, parser_needed = resolve(paths)
    if args.json:
        print(json.dumps({"scopes": scopes, "parser": parser_needed}))
    else:
        for scope in scopes:
            print(scope)
        if parser_needed:
            print("parser")
    return 0


if __name__ == "__main__":
    sys.exit(main())
