//! Native runner for the WPT reftest cases.
//!
//! A reftest is a document with a `<link rel="match">` or a
//! `<link rel="mismatch">` reference. This runner renders the case and its
//! reference through the engine and compares the pixels, as WPT does in a
//! browser.
//!
//! A `Chrome` reference replaces the engine's render of the reference page with
//! a screenshot of a real browser. A pass then says the engine paints what
//! Chromium paints, not that two engine renders agree.
//!
//! The HTML parser of the `html5lib-parser` brick reads the markup, so a tag
//! inside a comment or a script is not a link.
//!
//! A case is a skip, never a pass, when the comparison cannot mean anything:
//! a page has a module script or a script that does not finish, a page needs a
//! resource the harness cannot read, a page holds an element the engine cannot
//! paint, a page has text in a font the engine cannot draw, the engine produces
//! no image, or both pages paint one color. Ahem, the test font of WPT, is drawable: every glyph is a filled
//! square of the font size, so the engine needs no font file. The last rule
//! matters:
//! two blank images are equal, and counting them as a pass would inflate the
//! conformance number without testing anything.
//!
//! A `<link rel="stylesheet">` and an `@import` that name a local file of the
//! suite, or a `data:text/css` URL, are inlined as a `style` element before the
//! checks, so a page whose only resource is such a sheet renders. A media query
//! for `print` is dropped, because it never paints this render, and a query the
//! reader cannot evaluate leaves the tag as written. Local PNG, JPEG and ICO
//! images, and local TTF and OTF fonts named by `@font-face`, are loaded by the
//! runner. Other images, fonts, frames, canvas and missing files keep the
//! `resource` skip. An element whose file the suite has keeps a skip too, but
//! a different one: the file is there and the painter is what is missing, so
//! the reason says so.
//!
//! A `fuzzy` annotation relaxes the comparison for one case. WPT writes it in
//! a `<meta name="fuzzy">` element, and some tests put it on the link itself;
//! both carry `maxDifference;totalPixels`, with optional names and ranges.
//!
//! One result is written per case file, which is WPT's own granularity.

use html5lib_parser::{ParseOptions, parse_into};
use std::collections::BTreeMap;
use std::fmt;
use std::fmt::Write as _;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicUsize, Ordering};
use zip_engine::{Page, RgbaImage, ViewportSize};

mod chromium;
mod resources;
mod script;
mod tree;

pub use chromium::Chrome;

use resources::{css_urls, inline_stylesheets, supported_local};
use tree::{Fonts, Probe};

/// Directory under the suite root that holds the reftest scope.
pub const DEFAULT_SCOPE: &str = "css";

/// Width of the render viewport, in CSS pixels. WPT uses 800 by 600.
const VIEWPORT_WIDTH: u32 = 800;

/// Height of the render viewport, in CSS pixels.
const VIEWPORT_HEIGHT: u32 = 600;

/// Reason recorded when the engine produced no image.
pub const NO_RENDER: &str = "1 case not rendered: the engine produced no image";

/// Reason recorded when the reference file does not exist.
const NO_REFERENCE: &str = "1 case not rendered: the reference file is missing";

/// Reason recorded when both pages paint the same one color, so the comparison
/// is meaningless. A blank pair must never count as a pass.
const BLANK: &str = "1 case not rendered: both pages paint the same color";

/// Reason recorded when a page script cannot run or finish.
const SCRIPT: &str = "1 case not rendered: a page runs a script";

/// Reason recorded when either page names a file the harness cannot read: a
/// missing file, a remote URL, a sheet it cannot inline, or a `url()` it cannot
/// resolve. A local stylesheet is inlined before this check, so it never
/// reaches it.
const RESOURCE: &str = "1 case not rendered: a page needs a resource";

/// Reason recorded when either page holds an element the engine cannot paint:
/// an image the harness has on disk, an inline `<svg>` or `<canvas>`, a `data:`
/// image, a frame or a media element. The file is not the problem, the painter
/// is, so the skip says so instead of blaming a resource.
const UNPAINTED: &str = "1 case not rendered: a page holds an element the engine cannot paint";

/// Reason recorded when either page has text the engine cannot draw.
///
/// The text of a page is drawable when it is in Ahem, the test font; another
/// font, or no font at all, keeps the page out of the comparison.
const TEXT: &str = "1 case not rendered: a page has text";

/// Reason recorded when Chromium could not render the reference page.
const CHROMIUM: &str = "1 case not rendered: chromium wrote no reference image";

/// The outcome of one reftest file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Both pages rendered and the comparison matched.
    Pass,
    /// Both pages rendered and the comparison failed. The text names the
    /// first difference.
    Fail(String),
    /// The case did not run. The text names the reason.
    Skip(String),
}

/// One discovered reftest file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Case {
    /// Path relative to the suite root, with `/` separators.
    pub path: String,
    /// Reference path relative to the suite root, when the link resolves.
    pub reference: Option<String>,
    /// Outcome of this run.
    pub outcome: Outcome,
}

/// One completed run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Suite pin that the run belongs to.
    pub revision: String,
    /// Cases in path order.
    pub cases: Vec<Case>,
}

/// A run that cannot start or cannot read the suite.
#[derive(Debug)]
#[non_exhaustive]
pub enum RunError {
    /// The scope directory or file does not exist.
    MissingScope(PathBuf),
    /// A directory cannot be read.
    ReadDirectory {
        /// Directory that failed.
        path: PathBuf,
        /// Operating system error.
        source: io::Error,
    },
    /// A case file cannot be read.
    ReadFile {
        /// File that failed.
        path: PathBuf,
        /// Operating system error.
        source: io::Error,
    },
    /// A worker of a parallel run stopped without a result.
    WorkerPanicked,
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MissingScope(path) => {
                write!(formatter, "scope does not exist: {}", path.display())
            }
            Self::ReadDirectory { path, source } => {
                write!(formatter, "cannot read {}: {source}", path.display())
            }
            Self::ReadFile { path, source } => {
                write!(formatter, "cannot read {}: {source}", path.display())
            }
            Self::WorkerPanicked => write!(formatter, "a run worker panicked"),
        }
    }
}

impl std::error::Error for RunError {}

/// Finds the reftests under `filter` and records one result per case file.
///
/// `filter` is a path relative to the suite root, such as `css` or
/// `css/css-color`, and it may name one file. `revision` is copied into the
/// results file.
pub fn run_suite(
    suite: &Path,
    revision: &str,
    filter: &str,
    chrome: Option<&Chrome>,
) -> Result<RunSummary, RunError> {
    run_suite_with_jobs(suite, revision, filter, chrome, 1)
}

/// Like [`run_suite`], with `jobs` workers that render cases in parallel.
///
/// Each worker gets its own Chromium profile when a reference browser is set.
/// The cases are written in path order, the same as a serial run, so a run
/// with any number of workers writes the same results file.
pub fn run_suite_with_jobs(
    suite: &Path,
    revision: &str,
    filter: &str,
    chrome: Option<&Chrome>,
    jobs: usize,
) -> Result<RunSummary, RunError> {
    let scope = if filter.is_empty() {
        suite.to_path_buf()
    } else {
        suite.join(filter)
    };
    if !scope.exists() {
        return Err(RunError::MissingScope(scope));
    }

    let include_svg = filter == "svg" || filter.starts_with("svg/") || filter.ends_with(".svg");
    let mut files = Vec::new();
    if scope.is_dir() {
        collect(&scope, &mut files, include_svg)?;
    } else {
        files.push(scope);
    }
    files.sort();
    run_files(suite, revision, files, chrome, jobs)
}

/// Like [`run_suite_with_jobs`], for an explicit list of case paths relative
/// to the suite root.
///
/// This is the smoke gate: a small fixed set of cases from several
/// directories, run after every change to catch a loss outside the directory
/// that changed. A path that is not a reftest gives no result.
pub fn run_cases(
    suite: &Path,
    revision: &str,
    paths: &[String],
    chrome: Option<&Chrome>,
    jobs: usize,
) -> Result<RunSummary, RunError> {
    let mut files: Vec<PathBuf> = paths.iter().map(|path| suite.join(path)).collect();
    files.sort();
    files.dedup();
    run_files(suite, revision, files, chrome, jobs)
}

/// Runs one list of discovered files, in parallel when `jobs` is above one.
fn run_files(
    suite: &Path,
    revision: &str,
    files: Vec<PathBuf>,
    chrome: Option<&Chrome>,
    jobs: usize,
) -> Result<RunSummary, RunError> {
    let workers = jobs.max(1).min(files.len().max(1));
    let mut cases = Vec::new();
    if workers <= 1 {
        for file in &files {
            if let Some(case) = run_file(suite, file, chrome)? {
                cases.push(case);
            }
        }
    } else {
        // One shared queue of files, so a slow case does not hold up a share.
        // Each worker keeps the cases it finishes with the index of its file,
        // and the merge puts them back in the serial order.
        let next = AtomicUsize::new(0);
        let mut ordered: Vec<Option<Case>> = Vec::new();
        ordered.resize_with(files.len(), || None);
        std::thread::scope(|scope| -> Result<(), RunError> {
            let mut handles = Vec::new();
            for index in 0..workers {
                let worker = chrome.map(|chrome| chrome.worker(index));
                let files = &files;
                let next = &next;
                handles.push(
                    scope.spawn(move || -> Result<Vec<(usize, Case)>, RunError> {
                        let mut share = Vec::new();
                        loop {
                            let at = next.fetch_add(1, Ordering::Relaxed);
                            let Some(file) = files.get(at) else {
                                break;
                            };
                            if let Some(case) = run_file(suite, file, worker.as_ref())? {
                                share.push((at, case));
                            }
                        }
                        Ok(share)
                    }),
                );
            }
            for handle in handles {
                let share = handle.join().map_err(|_| RunError::WorkerPanicked)?;
                for (at, case) in share? {
                    ordered[at] = Some(case);
                }
            }
            Ok(())
        })?;
        cases.extend(ordered.into_iter().flatten());
    }

    Ok(RunSummary {
        revision: revision.to_owned(),
        cases,
    })
}

/// Runs one discovered file, or returns `None` when it is not a reftest.
fn run_file(suite: &Path, file: &Path, chrome: Option<&Chrome>) -> Result<Option<Case>, RunError> {
    let Some(path) = relative_path(suite, file) else {
        return Ok(None);
    };
    let bytes = fs::read(file).map_err(|source| RunError::ReadFile {
        path: file.to_path_buf(),
        source,
    })?;
    let text = String::from_utf8_lossy(&bytes);
    let text = resources::xhtml_self_closing(&path, &text);
    let is_svg = is_svg_path(&path);
    let probe = if is_svg {
        Probe::from_xml(text.as_ref()).unwrap_or_default()
    } else {
        parse_into(Probe::new(), text.as_ref(), ParseOptions::default())
    };
    let Some(link) = reftest_link(&probe) else {
        return Ok(None);
    };
    let Some(reference) =
        resolve(&path, &link.href).filter(|reference| suite.join(reference).is_file())
    else {
        return Ok(Some(Case {
            path,
            reference: None,
            outcome: Outcome::Skip(NO_REFERENCE.to_owned()),
        }));
    };
    // A local stylesheet becomes a `style` element, so a page whose only
    // resource is one of those reaches the comparison. A page without one
    // keeps the probe the parser already built.
    let rewritten = if is_svg {
        text.as_ref().to_owned()
    } else {
        inline_stylesheets(suite, &path, text.as_ref())
    };
    let (test, test_probe) = if rewritten.as_str() == text.as_ref() {
        (text.into_owned(), probe)
    } else {
        let probe = parse_into(Probe::new(), &rewritten, ParseOptions::default());
        (rewritten, probe)
    };
    let outcome = compare_case(suite, &path, &reference, &test, &test_probe, &link, chrome);
    Ok(Some(Case {
        path,
        reference: Some(reference),
        outcome,
    }))
}

impl RunSummary {
    /// Number of case files that rendered and passed.
    #[must_use]
    pub fn passed_files(&self) -> usize {
        self.cases
            .iter()
            .filter(|case| matches!(case.outcome, Outcome::Pass))
            .count()
    }

    /// Number of case files that rendered and failed.
    #[must_use]
    pub fn failed_files(&self) -> usize {
        self.cases
            .iter()
            .filter(|case| matches!(case.outcome, Outcome::Fail(_)))
            .count()
    }

    /// Number of case files that did not run.
    #[must_use]
    pub fn skipped_files(&self) -> usize {
        self.cases
            .iter()
            .filter(|case| matches!(case.outcome, Outcome::Skip(_)))
            .count()
    }

    /// One line per directory of the run, for `--summary`.
    ///
    /// A case belongs to the directory that holds its file, so the deepest
    /// directory of a path counts. A file at the scope root shows as `(root)`.
    #[must_use]
    pub fn per_directory(&self) -> String {
        let mut directories: BTreeMap<&str, [usize; 3]> = BTreeMap::new();
        for case in &self.cases {
            let directory = case
                .path
                .rsplit_once('/')
                .map_or("(root)", |(directory, _)| directory);
            let counts = directories.entry(directory).or_default();
            match &case.outcome {
                Outcome::Pass => counts[0] += 1,
                Outcome::Fail(_) => counts[1] += 1,
                Outcome::Skip(_) => counts[2] += 1,
            }
        }
        let mut text = String::new();
        for (directory, [passed, failed, skipped]) in directories {
            let total = passed + failed + skipped;
            let _ = writeln!(
                text,
                "{directory}: {total} case files, {passed} passed, {failed} failed, {skipped} skipped"
            );
        }
        text
    }

    /// Groups the failures of a run by directory and by first difference, for
    /// `--fail-causes`.
    ///
    /// A failure that is not a pixel difference, such as a mismatch pair whose
    /// pages are identical, keeps its own reason as the cause. Directories are
    /// ordered by failure count, then by path, and each shows its five most
    /// common causes.
    #[must_use]
    pub fn fail_causes(&self) -> String {
        let mut directories: BTreeMap<String, BTreeMap<String, usize>> = BTreeMap::new();
        for case in &self.cases {
            let Outcome::Fail(reason) = &case.outcome else {
                continue;
            };
            let directory = case
                .path
                .rsplit_once('/')
                .map_or(String::from("(root)"), |(directory, _)| {
                    directory.to_owned()
                });
            *directories
                .entry(directory)
                .or_default()
                .entry(fail_cause(reason))
                .or_default() += 1;
        }

        let mut entries: Vec<FailGroup> = directories
            .into_iter()
            .map(|(directory, causes)| {
                let total = causes.values().sum();
                let mut causes: Vec<(String, usize)> = causes.into_iter().collect();
                causes.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
                (directory, total, causes)
            })
            .collect();
        entries.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

        // Only the top causes of a directory are listed, so the table stays a
        // triage input and not a dump of every first-difference coordinate.
        const TOP_CAUSES: usize = 5;
        let mut text = String::new();
        for (directory, total, causes) in entries {
            let shown = causes.len().min(TOP_CAUSES);
            let hidden = causes.len() - shown;
            let mut list: Vec<String> = causes
                .into_iter()
                .take(shown)
                .map(|(cause, count)| format!("{count} {cause}"))
                .collect();
            if hidden > 0 {
                list.push(format!("+{hidden} more"));
            }
            let _ = writeln!(text, "{directory}: {total} fails: {}", list.join(", "));
        }
        text
    }

    /// One line per case, for `--details`.
    #[must_use]
    pub fn details(&self) -> String {
        let mut text = String::new();
        for case in &self.cases {
            let _ = match &case.outcome {
                Outcome::Pass => writeln!(text, "pass {}", case.path),
                Outcome::Fail(reason) => writeln!(text, "fail {}: {reason}", case.path),
                Outcome::Skip(reason) => {
                    let reference = case.reference.as_deref().unwrap_or("none");
                    writeln!(text, "skip {} -> {reference}: {reason}", case.path)
                }
            };
        }
        text
    }

    /// The results file in the `zip-conformance` format.
    #[must_use]
    pub fn results_file(&self) -> String {
        let mut text = String::from("# zip-conformance results v1\nsuite wpt\n");
        let _ = writeln!(text, "revision {}", self.revision);
        for case in &self.cases {
            let _ = match &case.outcome {
                Outcome::Pass => writeln!(text, "pass {}", case.path),
                Outcome::Fail(_) => writeln!(text, "fail {}", case.path),
                Outcome::Skip(reason) => writeln!(text, "skip {} {reason}", case.path),
            };
        }
        text
    }
}

/// One directory of the failure table: its path, its total and its causes.
type FailGroup = (String, usize, Vec<(String, usize)>);

/// Returns the cause of one failure, from the reason of its outcome.
///
/// A pixel difference keeps its coordinate, as `at (x, y)`; any other reason
/// stays as written.
fn fail_cause(reason: &str) -> String {
    reason
        .strip_prefix("first difference ")
        .map_or_else(|| reason.to_owned(), str::to_owned)
}

/// One `<link rel="match">` or `<link rel="mismatch">` of a case.
struct Link {
    href: String,
    mismatch: bool,
    fuzzy: Option<Fuzzy>,
}

/// How much a case may differ from its reference, from a `fuzzy` annotation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Fuzzy {
    /// Largest allowed difference of one channel, from 0 to 255.
    max_difference: u8,
    /// Largest allowed number of differing pixels.
    total_pixels: usize,
}

impl Fuzzy {
    /// The allowance of a bare `fuzzy` attribute.
    ///
    /// WPT requires both values, so it does not define this case. A bare
    /// attribute asks for a small tolerance, and this is that tolerance.
    const BARE: Self = Self {
        max_difference: 1,
        total_pixels: 100,
    };
}

/// Returns the first reftest link of a parsed case.
///
/// The brick's parser builds a tree, so only a real `link` element counts: a
/// tag inside a comment, a style or a script is text, and an unknown element
/// such as the `<line>` of one upstream file is not a link.
fn reftest_link(probe: &Probe) -> Option<Link> {
    for node in probe.elements() {
        if probe.name(node).map(local_name) != Some("link") {
            continue;
        }
        let Some(rel) = probe.attribute(node, "rel") else {
            continue;
        };
        let mismatch = rel
            .split_ascii_whitespace()
            .any(|token| token.eq_ignore_ascii_case("mismatch"));
        let is_match = rel
            .split_ascii_whitespace()
            .any(|token| token.eq_ignore_ascii_case("match"));
        if !is_match && !mismatch {
            continue;
        }
        let Some(href) = probe.attribute(node, "href") else {
            continue;
        };
        let fuzzy = probe
            .attribute(node, "fuzzy")
            .and_then(parse_fuzzy)
            .or_else(|| meta_fuzzy(probe));
        return Some(Link {
            href: href.to_owned(),
            mismatch,
            fuzzy,
        });
    }
    None
}

/// Returns the fuzzy allowance declared by a `<meta name="fuzzy">` element.
fn meta_fuzzy(probe: &Probe) -> Option<Fuzzy> {
    for node in probe.elements() {
        if probe.name(node).map(local_name) != Some("meta") {
            continue;
        }
        let Some(name) = probe.attribute(node, "name") else {
            continue;
        };
        if !name.eq_ignore_ascii_case("fuzzy") {
            continue;
        }
        let Some(content) = probe.attribute(node, "content") else {
            continue;
        };
        if let Some(fuzzy) = parse_fuzzy(content) {
            return Some(fuzzy);
        }
    }
    None
}

/// Reads a fuzzy value: `maxDifference;totalPixels`.
///
/// The names `maxDifference=` and `totalPixels=` are optional, and a range
/// such as `5-10;200-300` takes its upper bound. A value that names a reference
/// before the first colon keeps only the numbers after it. An empty value asks
/// for [`Fuzzy::BARE`].
fn parse_fuzzy(value: &str) -> Option<Fuzzy> {
    let value = value.trim();
    if value.is_empty() {
        return Some(Fuzzy::BARE);
    }
    let value = value.rsplit_once(':').map_or(value, |(_, numbers)| numbers);
    let mut parts = value.split(';');
    let max_difference = parse_range(parts.next()?, "maxDifference")?;
    let total_pixels = parse_range(parts.next()?, "totalPixels")?;
    Some(Fuzzy {
        max_difference: u8::try_from(max_difference).unwrap_or(u8::MAX),
        total_pixels,
    })
}

/// Reads one range of a fuzzy value, with an optional name and an upper bound.
fn parse_range(text: &str, name: &str) -> Option<usize> {
    let text = text.trim();
    let text = text
        .strip_prefix(name)
        .map_or(text, |rest| rest.trim_start_matches('='));
    text.rsplit('-').next()?.trim().parse().ok()
}

/// Renders the case and its reference and compares their pixels.
///
/// Every reason that makes the comparison meaningless gives a skip. A blank
/// pair is the important one: two equal blank images would otherwise count as
/// a pass.
fn compare_case(
    suite: &Path,
    case_path: &str,
    reference: &str,
    test: &str,
    test_probe: &Probe,
    link: &Link,
    chrome: Option<&Chrome>,
) -> Outcome {
    let reference_path = suite.join(reference);
    let reference_bytes = match fs::read(&reference_path) {
        Ok(bytes) => bytes,
        Err(_) => return Outcome::Skip(NO_REFERENCE.to_owned()),
    };
    let reference_text = String::from_utf8_lossy(&reference_bytes);
    let is_svg_reference = is_svg_path(reference);
    let reference_text = if is_svg_reference {
        resources::xhtml_self_closing(reference, &reference_text).into_owned()
    } else {
        inline_stylesheets(suite, reference, &reference_text)
    };
    let reference_probe = if is_svg_reference {
        Probe::from_xml(&reference_text).unwrap_or_default()
    } else {
        parse_into(Probe::new(), &reference_text, ParseOptions::default())
    };

    if test_probe.has_module_script() || reference_probe.has_module_script() {
        return Outcome::Skip(SCRIPT.to_owned());
    }
    let needs = [
        page_need(test_probe, suite, case_path),
        page_need(&reference_probe, suite, reference),
    ];
    // A file the harness cannot read is the stronger claim about the pair, so
    // it wins over a paint gap on the other page.
    let mut resource = None;
    let mut unpainted = None;
    for need in needs.into_iter().flatten() {
        match need {
            Need::Resource(detail) => {
                resource.get_or_insert(detail);
            }
            Need::Unpainted(tag) => {
                unpainted.get_or_insert(tag);
            }
        }
    }
    if let Some(detail) = resource {
        return Outcome::Skip(format!("{RESOURCE}: {detail}"));
    }
    if let Some(tag) = unpainted {
        return Outcome::Skip(format!("{UNPAINTED}: <{tag}>"));
    }
    // A page that declares Ahem keeps the synthetic test font for all of its
    // text, as it did before real fonts existed, so its passes stay exact. A
    // page that names no font draws its text with the default face of the
    // suite.
    let ahem = matches!(test_probe.fonts(), Fonts::AhemOnly)
        || matches!(reference_probe.fonts(), Fonts::AhemOnly);
    let default_font = if ahem { None } else { default_font(suite) };
    // With no default font the engine draws Ahem for every page, so a page
    // that names no family is drawable in the same pair as a page that names
    // Ahem. A named family the harness cannot load still keeps the skip.
    let allow_no_font = default_font.is_some() || ahem;
    if let Some(detail) = undrawable_text(test_probe, &reference_probe, allow_no_font) {
        return Outcome::Skip(format!("{TEXT} ({detail})"));
    }

    let viewport = ViewportSize::new(VIEWPORT_WIDTH, VIEWPORT_HEIGHT);
    let Some(test_image) = render_page(suite, case_path, test, test_probe, viewport, default_font)
    else {
        let reason = if test_probe.has_script() {
            SCRIPT
        } else {
            NO_RENDER
        };
        return Outcome::Skip(reason.to_owned());
    };

    // With Chromium as the reference, the reference page is painted by a real
    // browser. Without it, both pages go through the engine.
    let rendered = match chrome {
        Some(chrome) => match chrome.reference(suite, reference, VIEWPORT_WIDTH, VIEWPORT_HEIGHT) {
            Ok(frame) => Rendered::Chrome(frame),
            Err(_) => return Outcome::Skip(CHROMIUM.to_owned()),
        },
        None => {
            let Some(image) = render_page(
                suite,
                reference,
                &reference_text,
                &reference_probe,
                viewport,
                default_font,
            ) else {
                let reason = if reference_probe.has_script() {
                    SCRIPT
                } else {
                    NO_RENDER
                };
                return Outcome::Skip(reason.to_owned());
            };
            Rendered::Engine(image)
        }
    };

    let left = Pixels::of_image(&test_image);
    let right = match &rendered {
        Rendered::Engine(image) => Pixels::of_image(image),
        Rendered::Chrome(frame) => Pixels::of_frame(frame),
    };

    let difference = compare_pixels(&left, &right);
    // Two blank images of the same color are equal and prove nothing. Two blank
    // images of different colors do prove something: the engine paints a page
    // the reference does not, and the comparison must report it.
    if left.is_uniform() && right.is_uniform() && left.first_pixel() == right.first_pixel() {
        return Outcome::Skip(BLANK.to_owned());
    }

    let identical = difference.pixels == 0;
    let within = match link.fuzzy {
        Some(fuzzy) => {
            difference.max_channel <= fuzzy.max_difference
                && difference.pixels <= fuzzy.total_pixels
        }
        None => identical,
    };

    if link.mismatch {
        if identical {
            Outcome::Fail("the two pages are identical".to_owned())
        } else if within {
            Outcome::Fail("the difference is inside the fuzzy allowance".to_owned())
        } else {
            Outcome::Pass
        }
    } else if within {
        Outcome::Pass
    } else {
        let (x, y) = difference.first.unwrap_or((0, 0));
        Outcome::Fail(format!("first difference at ({x}, {y})"))
    }
}

/// A page rendered by the engine or by Chromium.
enum Rendered {
    Engine(RgbaImage),
    Chrome(chromium::Frame),
}

/// One image as width, height and RGBA bytes.
struct Pixels<'a> {
    width: u32,
    height: u32,
    bytes: &'a [u8],
}

impl<'a> Pixels<'a> {
    fn of_image(image: &'a RgbaImage) -> Self {
        Self {
            width: image.width(),
            height: image.height(),
            bytes: image.pixels(),
        }
    }

    fn of_frame(frame: &'a chromium::Frame) -> Self {
        Self {
            width: frame.width,
            height: frame.height,
            bytes: &frame.pixels,
        }
    }

    /// Returns the color of the first pixel of the image.
    fn first_pixel(&self) -> [u8; 4] {
        self.bytes
            .get(..4)
            .and_then(|pixel| <[u8; 4]>::try_from(pixel).ok())
            .unwrap_or([0, 0, 0, 255])
    }

    /// Reports whether every pixel of the image has the same color.
    fn is_uniform(&self) -> bool {
        let mut pixels = self.bytes.chunks_exact(4);
        let Some(first) = pixels.next() else {
            return true;
        };
        pixels.all(|pixel| pixel == first)
    }
}

/// Returns why the text of the two pages cannot be painted, when one page
/// keeps the pair out.
///
/// The engine draws Ahem, the test font of WPT: every glyph is a filled square
/// of the font size, so an exact Ahem layout is an exact image. A page with
/// text renders only when at least one `font` or `font-family` declaration it
/// carries names Ahem, and none names another family. Any other family keeps
/// the `text` skip: the engine has no metrics for it and would paint squares
/// for letters that are not squares. The detail names the family, or says that
/// the page names no font at all.
///
/// Both pages of a pair must pass the rule, even the descriptive paragraph the
/// two files share. Letting a page with no font declaration through was tried
/// and reverted: it painted that paragraph as squares and turned 30 of the 31
/// passes of `css-text/white-space` into passes that Chromium disproved. A
/// pair where one page names Ahem has no default font, so the engine draws
/// Ahem on both pages and a page with no declaration is allowed.
fn undrawable_text(test: &Probe, reference: &Probe, default_font: bool) -> Option<String> {
    for probe in [test, reference] {
        if !probe.has_text() {
            continue;
        }
        match probe.fonts() {
            Fonts::AhemOnly => {}
            Fonts::Other => {
                let font = probe.other_font().unwrap_or_else(|| "unknown".to_owned());
                return Some(format!("font: {font}"));
            }
            Fonts::None if default_font => {}
            Fonts::None => return Some("no font declaration".to_owned()),
        }
    }
    None
}

/// The default font of the suite, read once from the pinned checkout.
///
/// WPT ships Lato for its own tests, so a page that names no font draws with a
/// real face instead of the Ahem squares. A checkout without the file keeps
/// the `text` skip for those pages.
fn default_font(suite: &Path) -> Option<&'static [u8]> {
    static FONT: OnceLock<Option<Vec<u8>>> = OnceLock::new();
    FONT.get_or_init(|| fs::read(suite.join("fonts/Lato-Medium.ttf")).ok())
        .as_deref()
}

/// Renders one page with the default font of the suite, after running its
/// scripts when it has any.
fn render_page(
    suite: &Path,
    path: &str,
    html: &str,
    probe: &Probe,
    viewport: ViewportSize,
    font: Option<&[u8]>,
) -> Option<RgbaImage> {
    if is_svg_path(path) {
        if probe.has_script() {
            return None;
        }
        return render_svg(suite, path, html, viewport);
    }
    if probe.has_script() {
        return script::render(suite, path, html, viewport, font);
    }
    render(suite, path, html, viewport, font)
}

/// Renders one root SVG document with the XML parser of the engine.
fn render_svg(suite: &Path, path: &str, svg: &str, viewport: ViewportSize) -> Option<RgbaImage> {
    let mut page = Page::from_xml(svg, viewport)?;
    let suite_path = suite.to_path_buf();
    let page_path = path.to_owned();
    page.set_resource_loader(Some(Box::new(move |url| {
        resources::load_resource(&suite_path, &page_path, url)
    })));
    page.render()
}

/// Reports whether a path names an SVG document.
fn is_svg_path(path: &str) -> bool {
    path.rsplit_once('.')
        .is_some_and(|(_, extension)| extension.eq_ignore_ascii_case("svg"))
}

/// Returns the local part of a qualified element name.
fn local_name(name: &str) -> &str {
    name.rsplit_once(':').map_or(name, |(_, local)| local)
}

/// Renders one page with the default font of the suite.
fn render(
    suite: &Path,
    path: &str,
    html: &str,
    viewport: ViewportSize,
    font: Option<&[u8]>,
) -> Option<RgbaImage> {
    let mut page = Page::from_html(html, viewport);
    if let Some(data) = font {
        page.set_default_font(data);
    }
    let suite_path = suite.to_path_buf();
    let page_path = path.to_owned();
    page.set_resource_loader(Some(Box::new(move |url| {
        resources::load_resource(&suite_path, &page_path, url)
    })));
    page.render()
}

/// Why a page cannot be compared, when a resource keeps it out.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Need {
    /// A file the harness cannot read.
    Resource(String),
    /// A file it can read, or an element with no file, that the engine cannot
    /// paint.
    Unpainted(String),
}

/// Returns why a page cannot be compared, from a resource the runner cannot
/// use.
///
/// The page is the rewritten one, so a local sheet is already inlined and its
/// `link` is gone. An element comes first: a page that holds an `<img>` whose
/// file is on disk is a paint gap, not a missing file, and the two reasons must
/// stay apart in `docs/conformance-status.md`. A leftover `@import` or `url()`
/// names an image, a font or a sheet the runner could not read, so it stays a
/// resource. Only the CSS text is read, so the words `url()` or `<script` in a
/// comment or in visible prose do not turn a case into a skip.
fn page_need(probe: &Probe, suite: &Path, page: &str) -> Option<Need> {
    if let Some(need) = element_need(probe, suite, page) {
        return Some(need);
    }
    if probe.has_stylesheet_link() {
        return Some(Need::Resource("stylesheet link".to_owned()));
    }
    for css in probe.style_sources() {
        for url in css_urls(css) {
            if !url.starts_with('#') && !supported_local(suite, page, &url) {
                return Some(Need::Resource("url()".to_owned()));
            }
        }
        if contains_ci(css, "url(") && css_urls(css).is_empty() {
            return Some(Need::Resource("url()".to_owned()));
        }
        if contains_ci(css, "@import") {
            return Some(Need::Resource("@import".to_owned()));
        }
    }
    None
}

/// Returns why the resource elements of a page keep it out, when one does.
///
/// A `src` that names a file the suite has is [`Need::Unpainted`], and so is an
/// inline `<svg>` or `<canvas>`, which needs no file. A `src` that is missing,
/// remote or empty is [`Need::Resource`], because the runner cannot know what
/// the page would paint.
fn element_need(probe: &Probe, suite: &Path, page: &str) -> Option<Need> {
    let mut present = None;
    for (name, source) in probe.resource_sources() {
        // An `img` with no source paints no image, and one with a local or
        // `data:` source the engine can decode is painted, so neither keeps the
        // page out of the comparison.
        if name.eq_ignore_ascii_case("img")
            && source.as_deref().is_none_or(|source| {
                source.trim().is_empty() || supported_local(suite, page, source)
            })
        {
            continue;
        }
        if present.is_none() {
            present = Some(name.to_owned());
        }
        let Some(source) = source else {
            continue;
        };
        if source.starts_with("data:") {
            continue;
        }
        if source.contains("://") || source.starts_with("//") {
            return Some(Need::Resource(source));
        }
        match resolve(page, &source) {
            Some(path) if suite.join(&path).is_file() => {}
            _ => return Some(Need::Resource(source)),
        }
    }
    present.map(Need::Unpainted)
}

/// How far two images are apart.
struct Difference {
    /// First pixel that differs, if any.
    first: Option<(u32, u32)>,
    /// Number of pixels that differ.
    pixels: usize,
    /// Largest per-channel difference of any pixel, from 0 to 255.
    max_channel: u8,
}

/// Measures the difference of two images.
///
/// A size mismatch is the largest difference there is, so a fuzzy allowance
/// never hides it.
fn compare_pixels(left: &Pixels<'_>, right: &Pixels<'_>) -> Difference {
    if left.width != right.width || left.height != right.height {
        return Difference {
            first: Some((0, 0)),
            pixels: usize::MAX,
            max_channel: u8::MAX,
        };
    }
    let width = left.width.max(1) as usize;
    let mut difference = Difference {
        first: None,
        pixels: 0,
        max_channel: 0,
    };
    for (index, (a, b)) in left
        .bytes
        .chunks_exact(4)
        .zip(right.bytes.chunks_exact(4))
        .enumerate()
    {
        let channel = a
            .iter()
            .zip(b)
            .map(|(a, b)| a.abs_diff(*b))
            .max()
            .unwrap_or(0);
        if channel > 0 {
            difference
                .first
                .get_or_insert(((index % width) as u32, (index / width) as u32));
            difference.pixels += 1;
            difference.max_channel = difference.max_channel.max(channel);
        }
    }
    difference
}

/// Reports whether a text holds a needle, ignoring ASCII case.
fn contains_ci(haystack: &str, needle: &str) -> bool {
    let haystack = haystack.as_bytes();
    let needle = needle.as_bytes();
    if needle.is_empty() {
        return true;
    }
    haystack
        .windows(needle.len())
        .any(|window| window.eq_ignore_ascii_case(needle))
}

/// Resolves a reference href against a case path, without touching the disk.
fn resolve(case_path: &str, href: &str) -> Option<String> {
    let href = href.split(['#', '?']).next()?;
    if href.is_empty() || href.contains("://") {
        return None;
    }
    let joined = match href.strip_prefix('/') {
        Some(absolute) => PathBuf::from(absolute),
        None => Path::new(case_path).parent()?.join(href),
    };
    normalize(&joined)
}

/// Joins path components and removes `.` and `..` segments.
fn normalize(path: &Path) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_string_lossy().into_owned()),
            Component::CurDir => {}
            Component::ParentDir => {
                parts.pop()?;
            }
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if parts.is_empty() {
        return None;
    }
    Some(parts.join("/"))
}

/// Returns a path relative to the suite root, with `/` separators.
fn relative_path(root: &Path, path: &Path) -> Option<String> {
    let stripped = path.strip_prefix(root).ok()?;
    normalize(stripped)
}

/// Collects HTML files, and SVG files when asked, under a directory.
fn collect(dir: &Path, files: &mut Vec<PathBuf>, include_svg: bool) -> Result<(), RunError> {
    let entries = fs::read_dir(dir).map_err(|source| RunError::ReadDirectory {
        path: dir.to_path_buf(),
        source,
    })?;
    for entry in entries {
        let entry = entry.map_err(|source| RunError::ReadDirectory {
            path: dir.to_path_buf(),
            source,
        })?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let kind = entry
            .file_type()
            .map_err(|source| RunError::ReadDirectory {
                path: dir.to_path_buf(),
                source,
            })?;
        if kind.is_dir() {
            collect(&path, files, include_svg)?;
        } else if kind.is_file() && (is_html(&name) || (include_svg && is_svg_path(&name))) {
            files.push(path);
        }
    }
    Ok(())
}

/// Reports whether a file name has an HTML extension.
fn is_html(name: &str) -> bool {
    let Some(extension) = name.rsplit_once('.') else {
        return false;
    };
    extension.1.eq_ignore_ascii_case("html")
        || extension.1.eq_ignore_ascii_case("htm")
        || extension.1.eq_ignore_ascii_case("xhtml")
        || extension.1.eq_ignore_ascii_case("xht")
}
