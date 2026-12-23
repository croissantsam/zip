#!/usr/bin/env python3
"""Writes one conformance stats page per WPT root directory under docs/conformance.

Usage: tests/tools/conformance-pages.py

The area totals come from the record tables of docs/conformance-status.md on the
first run (the page is then removed). The per-subfolder tables come from the
results files of the last runs in target/. Run the suites again to refresh the
tables; never edit a number by hand.
"""

import os
import re
import subprocess
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WPT = os.path.join(ROOT, "tests/wpt")
EXPECT = os.path.join(ROOT, "tests/zip-expectations")
OUT = os.path.join(ROOT, "docs/conformance")
OLD = os.path.join(ROOT, "docs/conformance-status.md")

PIN = "3d7a5a5"
RUN_DATE = "2026-12-23"

# The record rows: area -> (files, pass, fail, skip, not run, remaining, share).
# They are read from the summary line of each existing area page, so a run
# keeps the recorded totals and only refreshes the per-subfolder tables.
RECORD = {}
SUMMARY = re.compile(
    r"^([\d,]+) test files: ([\d,]+) pass, ([\d,]+) fail, ([\d,]+) skip, "
    r"([\d,]+) not run\. Remaining: ([\d,]+) \(([\d.]+ %) of all remaining\)\.$",
    re.M,
)
for _area in sorted(os.listdir(WPT)) if os.path.isdir(WPT) else []:
    _entry = _area.lower() + ".md"
    _path = os.path.join(OUT, _entry)
    if not os.path.exists(_path):
        continue
    _text = open(_path, encoding="utf-8").read()
    _match = SUMMARY.search(_text)
    if _match is None:
        continue
    RECORD[_area] = tuple(
        int(value.replace(",", "")) for value in _match.groups()[:6]
    ) + (_match.group(7),)


def read_global():
    """Reads the global record counts from README.md, if they are present."""
    path = os.path.join(OUT, "README.md")
    if not os.path.exists(path):
        return None
    text = open(path, encoding="utf-8").read()
    states = {}
    for state in ("Pass whole", "Fail", "Skip", "Not run"):
        m = re.search(rf"^\| {state} \| ([\d,]+) \|", text, re.M)
        if m is None:
            return None
        states[state] = int(m.group(1).replace(",", ""))
    m = re.search(r"^\| \*\*Total\*\* \| \*\*([\d,]+)\*\* \|", text, re.M)
    if m is None:
        return None
    states["Total"] = int(m.group(1).replace(",", ""))
    return states


GLOBAL = read_global()
if GLOBAL is None:
    files = sum(v[0] for v in RECORD.values())
    passed = sum(v[1] for v in RECORD.values())
    failed = sum(v[2] for v in RECORD.values())
    skipped = sum(v[3] for v in RECORD.values())
    notrun = sum(v[4] for v in RECORD.values())
    GLOBAL = {
        "Pass whole": passed,
        "Fail": failed,
        "Skip": skipped,
        "Not run": notrun,
        "Total": files,
    }
# Results files that hold the full area run, per area. An area may have several
# (the harness and the reftest runner own different files).
SOURCES = {
    "apng": [
        ("testharness", "wpt.apng.harness.results"),
        ("reftests", "wpt.apng.reftest.results"),
    ],
    "avif": [("reftests", "wpt.avif.reftest.results")],
    "css": [("reftests", "wpt.reftest.results"), ("testharness", "wpt.css.results")],
    "gif": [("reftests", "wpt.gif.reftest.results")],
    "html": [("testharness", "wpt.html.results")],
    "dom": [("testharness", "wpt.dom.results")],
    "domparsing": [("testharness", "wpt.domparsing.results")],
    "fetch": [("testharness", "wpt.fetch.results")],
    "png": [
        ("testharness", "wpt.png.harness.results"),
        ("reftests", "wpt.png.reftest.results"),
    ],
    "mathml": [
        ("testharness", "wpt.mathml.results"),
        ("reftests", "wpt.mathml-reftest.results"),
    ],
    "svg": [
        ("testharness", "wpt.svg.results"),
        ("reftests", "wpt.svg-reftest.results"),
    ],
    "webvtt": [
        ("testharness", "wpt.webvtt.results"),
        ("reftests", "wpt.webvtt-reftest.results"),
    ],
    "url": [("cases", "wpt.url.results"), ("documents", "wpt.url-harness.results")],
    "conformance-checkers": [("documents", "wpt.conformance-checkers.results")],
}

# Areas that the dedicated CI jobs own, so their pages name the job.
DEDICATED_JOBS = {
    "apng": "conformance-wpt-areas",
    "avif": "conformance-wpt-areas",
    "html": "conformance-wpt-html",
    "css": "conformance-wpt-css",
    "gif": "conformance-wpt-areas",
    "dom": "conformance-wpt-dom",
    "domparsing": "conformance-wpt-domparsing",
    "fetch": "conformance-wpt-fetch",
    "mathml": "conformance-wpt-mathml",
    "png": "conformance-wpt-areas",
    "svg": "conformance-wpt-areas",
    "webvtt": "conformance-wpt-areas",
    "url": "conformance-wpt-url",
    "conformance-checkers": "conformance-wpt-validator",
    "wasm": "conformance-wpt-wasm",
    "webaudio": "conformance-wpt-webaudio",
    "cookies": "conformance-wpt-cookies",
    "xhr": "conformance-wpt-xhr",
}

LONGTAIL = set()
longtail_path = os.path.join(ROOT, "tests/tools/longtail-areas.txt")
if os.path.exists(longtail_path):
    LONGTAIL = {
        line.strip() for line in open(longtail_path, encoding="utf-8") if line.strip()
    }


def slug(area):
    return area.lower()


def write_if_changed(path, text):
    """Write `text` to `path` only when it differs, atomically (temp file in
    the same directory + os.replace). Unchanged pages keep their mtime, so
    watchers (the observatory) see no spurious update, and no reader ever
    sees a half-truncated file while a regeneration is running."""
    try:
        with open(path, encoding="utf-8") as f:
            if f.read() == text:
                return False
    except OSError:
        pass
    tmp = f"{path}.tmp{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)
    return True


def result_files(area):
    entries = SOURCES.get(area)
    if entries is None:
        entries = [("testharness", f"wpt.{slug(area)}.results")]
    return entries


def read_results(path, area):
    counts = defaultdict(lambda: [0, 0, 0])
    prefix = area + "/"
    for line in open(path, encoding="utf-8", errors="replace"):
        parts = line.split(None, 2)
        if len(parts) < 2 or parts[0] not in ("pass", "fail", "skip"):
            continue
        test = parts[1]
        if not test.startswith(prefix):
            continue
        name = test.rsplit("/", 1)[-1]
        if not name.endswith((".html", ".htm", ".xhtml", ".xht", ".svg")):
            continue
        if any(part in name for part in ("-ref.", "-notref.", "-expected.")):
            continue
        if any(part in test.split("/")[1:] for part in ("resources", "support", "reference")):
            continue
        rest = test[len(prefix):]
        if "/" in rest:
            scope = prefix + rest.split("/", 1)[0]
        else:
            scope = prefix
        index = {"pass": 0, "fail": 1, "skip": 2}[parts[0]]
        counts[scope][index] += 1
    return counts


def number(value):
    return f"{value:,}".replace(",", ",")


def scope_table(lines, entries):
    wrote = False
    for label, filename in entries:
        path = os.path.join(ROOT, "target", filename)
        if not os.path.exists(path):
            continue
        counts = read_results(path, lines["area"])
        if not counts:
            continue
        if not wrote:
            lines["out"].append("## By subfolder")
            lines["out"].append("")
        wrote = True
        if len(entries) > 1:
            lines["out"].append(f"### {label}")
            lines["out"].append("")
        lines["out"].append(
            f"From `target/{filename}` (the last full area run). Each scope runs "
            "alone with `tests/tools/run-subdir.sh SCOPE`. The results file "
            "credits every file the runner saw, support files included, so the "
            "total can differ from the score above."
        )
        lines["out"].append("")
        lines["out"].append("| Scope | Test files | Pass | Fail | Skip |")
        lines["out"].append("|---|---:|---:|---:|---:|")
        total = [0, 0, 0]
        for scope in sorted(counts):
            p, f, s = counts[scope]
            total[0] += p
            total[1] += f
            total[2] += s
            lines["out"].append(f"| `{scope}` | {p + f + s} | {p} | {f} | {s} |")
        lines["out"].append(
            f"| **Total** | **{sum(total)}** | **{total[0]}** | **{total[1]}** | **{total[2]}** |"
        )
        lines["out"].append("")
    return wrote


def preserve_prose(area):
    if area not in ("dom", "url"):
        return ""
    try:
        text = subprocess.run(
            ["git", "show", f"HEAD:docs/conformance/{slug(area)}.md"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        ).stdout
    except Exception:
        return ""
    # Drop the old title and the old back link; keep the rest.
    lines = text.splitlines()
    kept = []
    skipped = 0
    for line in lines:
        if skipped < 2 and (
            line.startswith("# ") or line.startswith("[Back to")
        ):
            skipped += 1
            continue
        kept.append(line)
    body = "\n".join(kept).strip()
    body = body.replace("../conformance-status.md", "README.md")
    return body


def write_area(area, pages):
    lines = {"area": area, "out": []}
    out = lines["out"]
    out.append(f"# `{area}/` conformance")
    out.append("")
    out.append("[Back to the conformance index](README.md)")
    out.append("")
    record = RECORD.get(area)
    if record is not None:
        files, passed, failed, skipped, notrun, remaining, share = record
        out.append(
            f"{number(files)} test files: {number(passed)} pass, {number(failed)} fail, "
            f"{number(skipped)} skip, {number(notrun)} not run. "
            f"Remaining: {number(remaining)} ({share} of all remaining)."
        )
        out.append("")
        out.append(
            f"Run of {RUN_DATE} at WPT `{PIN}`. The scope and rules are in the "
            "[conformance index](README.md)."
        )
        out.append("")
        if area == "css":
            out.append(
                "The `css/` area has two runners: `zip-wpt-harness` runs the "
                "testharness files and `zip-wpt-reftest` renders the reftests."
            )
            out.append("")
        if area == "html":
            out.append(
                "The html5lib parser cases (`html/syntax/parsing/resources/*.dat`) "
                "run through `zip-wpt-html-parser`, not the harness; they are "
                "outside the test-file score. See [parser.md](parser.md)."
            )
            out.append("")
    else:
        out.append(
            "This directory has no test-file record yet. It may hold support "
            "content or an area without in-scope test files."
        )
        out.append("")

    wrote = scope_table(lines, result_files(area))
    if not wrote:
        out.append("## By subfolder")
        out.append("")
        out.append(
            "No results file in `target/` for this area yet. List its scopes with "
            f"`tests/tools/run-subdir.sh --list {area}` and run one with "
            f"`tests/tools/run-subdir.sh SCOPE`."
        )
        out.append("")

    if not wrote:
        pass
    prose = preserve_prose(area)
    if prose:
        out.append(prose)
        out.append("")

    out.append("## Commands")
    out.append("")
    out.append("```sh")
    out.append(f"tests/tools/run-subdir.sh --list {area}")
    out.append(f"tests/tools/run-subdir.sh {area}/SCOPE")
    out.append("```")
    out.append("")
    out.append("Expectation file: " + ", ".join(
        f"`tests/zip-expectations/{name}`"
        for name in expectation_files(area)
    ) + ".")
    out.append("")
    path = os.path.join(OUT, f"{slug(area)}.md")
    write_if_changed(path, "\n".join(out))
    pages[area] = f"{slug(area)}.md"


def expectation_files(area):
    names = sorted(
        name
        for name in os.listdir(EXPECT)
        if name.endswith(".expectations")
        and (
            name == f"wpt.{slug(area)}.expectations"
            or (area == "apng" and name == "wpt.apng-reftest.expectations")
            or (area == "css" and name == "wpt.reftest.expectations")
            or (area == "avif" and name == "wpt.avif-reftest.expectations")
            or (area == "gif" and name == "wpt.gif-reftest.expectations")
            or (area == "url" and name == "wpt.url-harness.expectations")
            or (area == "mathml" and name == "wpt.mathml-reftest.expectations")
            or (area == "png" and name == "wpt.png-reftest.expectations")
            or (area == "svg" and name == "wpt.svg-reftest.expectations")
            or (area == "webvtt" and name == "wpt.webvtt-reftest.expectations")
        )
    )
    return names


def main():
    os.makedirs(OUT, exist_ok=True)
    areas = sorted(
        name for name in os.listdir(WPT) if os.path.isdir(os.path.join(WPT, name))
    )
    pages = {}
    for area in areas:
        write_area(area, pages)

    # Update the links in the prose pages that stay.
    for name in ("parser.md", "gaps.md", "reproduce.md"):
        path = os.path.join(OUT, name)
        if not os.path.exists(path):
            continue
        text = open(path, encoding="utf-8").read()
        text = text.replace("../conformance-status.md", "README.md")
        text = text.replace("conformance-status.md", "README.md")
        write_if_changed(path, text)

    write_index(areas, pages)
    if os.path.exists(OLD):
        os.remove(OLD)
    print(f"wrote {len(areas)} area pages to docs/conformance/")


def write_index(areas, pages):
    old = ""
    if os.path.exists(OLD):
        pass  # already removed only after this point; read before removing
    out = []
    out.append("# Conformance status")
    out.append("")
    out.append(
        "Everything about Zip's tests: the suites, the runners, the result, and "
        "what does not run yet."
    )
    out.append("")
    out.append(
        "Counts live in one page per root WPT directory under this folder, and "
        "the global score lives here. Update a page in the same change that "
        "moves its numbers. The rules are in "
        "[`../07-testing.md`](../07-testing.md) (§16) and "
        "[`../../tests/README.md`](../../tests/README.md)."
    )
    out.append("")
    out.append("## The record")
    out.append("")
    out.append(
        f"Counts from runs up to {RUN_DATE} at pin `{PIN}`. Take new counts from "
        "a new run, never from this page."
    )
    out.append("")
    total = GLOBAL["Total"]
    remaining = GLOBAL["Fail"] + GLOBAL["Skip"] + GLOBAL["Not run"]
    progress = 100.0 * GLOBAL["Pass whole"] / total if total else 0.0
    out.append(
        f"**WPT progress: {GLOBAL['Pass whole']:,} of {total:,} test files pass whole = {progress:.1f} %.**"
    )
    out.append("")
    out.append(
        "The scope is every `.html`, `.htm`, `.xhtml`, `.xht` or `.svg` file "
        "under `tests/wpt` except `tools/`, excluding support and reference "
        "files (`-ref.`, `-notref.`, `-expected.`, paths under `resources/`, "
        "`support/` or `reference/`, `.mjs`) and files that carry neither a "
        "`testharness` script nor a `match` or `mismatch` reftest link. A file "
        "passes only when every test it declares passes."
    )
    out.append("")
    out.append("| State | Test files | Share of all | Share of remaining |")
    out.append("|---|---:|---:|---:|")

    def share_of(value, base):
        return f"{100.0 * value / base:.1f} %" if base else "0.0 %"

    out.append(
        f"| Pass whole | {GLOBAL['Pass whole']:,} | {share_of(GLOBAL['Pass whole'], total)} | — |"
    )
    for label in ("Fail", "Skip", "Not run"):
        value = GLOBAL[label]
        out.append(
            f"| {label} | {value:,} | {share_of(value, total)} | {share_of(value, remaining)} |"
        )
    out.append(f"| **Total** | **{total:,}** | **100 %** | **100 %** |")
    out.append("")
    out.append(
        "A skipped file ran in a runner that could not test it. A file that is "
        "not run has no runner yet."
    )
    out.append("")
    out.append("## Area pages")
    out.append("")
    out.append(
        "One page per root WPT directory, with its totals and its per-subfolder "
        "table:"
    )
    out.append("")
    dedicated = [
        a for a in areas if a in RECORD and a not in LONGTAIL
    ]
    longtail = [a for a in areas if a in RECORD and a in LONGTAIL]
    other = [a for a in areas if a not in RECORD]
    out.append("### Dedicated and large areas")
    out.append("")
    out.append(
        " · ".join(f"[`{a}/`]({pages[a]})" for a in dedicated)
    )
    out.append("")
    out.append("### Long-tail areas")
    out.append("")
    out.append(
        " · ".join(f"[`{a}/`]({pages[a]})" for a in longtail)
    )
    out.append("")
    out.append("### Other root directories")
    out.append("")
    out.append(
        " · ".join(f"[`{a}/`]({pages[a]})" for a in other)
    )
    out.append("")
    out.append("## The suites and tools")
    out.append("")
    out.append("| Tool | Job |")
    out.append("|---|---|")
    out.append("| `zip-conformance` | Validates expectation files and compares a run with them; `--scope DIR` compares one subfolder |")
    out.append("| `zip-wpt-html-parser` | Runs the html5lib tree construction cases natively |")
    out.append("| `zip-wpt-url` | Runs the `url/` cases against the URL brick |")
    out.append("| `zip-wpt-validator` | Runs the `conformance-checkers/` documents against the `markup-validator` brick |")
    out.append("| `zip-wpt-harness` | Runs the `testharness.js` cases over loopback HTTP and HTTPS; `--list` lists the scopes of one zone |")
    out.append("| `zip-wpt-reftest` | Renders and compares the reftests, and records the reason of every skip |")
    out.append("| `tests/tools/run-subdir.sh` | Runs one scope with every runner that owns it, then compares with `--scope --complete` |")
    out.append("| `tests/tools/merge-scoped.sh` | Merges the scope results of one area per runner and compares the whole area with `--complete` |")
    out.append("")
    out.append("## The suite parts")
    out.append("")
    out.append("- Parser cases: [`parser.md`](parser.md).")
    out.append("- `dom/` cases: [`dom.md`](dom.md).")
    out.append("- `url/` cases: [`url.md`](url.md).")
    out.append("- What does not run yet: [`gaps.md`](gaps.md).")
    out.append("- Commands that reproduce every number: [`reproduce.md`](reproduce.md).")
    out.append("")
    out.append("## The expectation files")
    out.append("")
    out.append(
        "`tests/zip-expectations/` holds one file per suite runner (for example "
        "`wpt.html.expectations`, `wpt.css.expectations`, "
        "`wpt.reftest.expectations` and `wpt.<area>.expectations`). A scope run "
        "compares against the file owned by its runner with `--scope SCOPE "
        "--complete`; a full area run merges the scope results with "
        "`zip-conformance merge` and compares with `--complete`. The format is "
        "in [`../../tests/zip-expectations/README.md`](../../tests/zip-expectations/README.md)."
    )
    out.append("")
    path = os.path.join(OUT, "README.md")
    write_if_changed(path, "\n".join(out))


if __name__ == "__main__":
    main()
