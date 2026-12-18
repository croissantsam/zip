//! Runs one document, script or XML test file against the server.

use super::*;
use crate::runner::decode::decode_document;
use crate::runner::scripts::run_scripts;
use crate::runner::support::combined_header;
use crate::runner::variants::html_variants;

/// The response fields of one test file that its page inherits.
#[derive(Clone, Copy)]
pub(super) struct PageFields<'a> {
    /// The `Referrer-Policy` value of the response.
    pub(super) referrer_policy: Option<&'a str>,
    /// True when the response asks for insecure requests to be upgraded.
    pub(super) upgrade_insecure: bool,
    /// The joined `Content-Security-Policy` value.
    pub(super) csp_header: Option<&'a str>,
    /// The `Set-Cookie` values of the response.
    pub(super) set_cookies: &'a [String],
    /// The `Content-Language` value of the response.
    pub(super) content_language: Option<&'a str>,
    /// The `Reporting-Endpoints` value of the response.
    pub(super) reporting_endpoints: Option<&'a str>,
    /// The `Report-To` value of the response.
    pub(super) report_to: Option<&'a str>,
}

/// One test file running in a script realm.
pub(super) struct RealmJob<'a> {
    /// The path of the test file, relative to the suite root.
    pub(super) path: &'a str,
    /// The origin the harness serves the test file from.
    pub(super) origin: &'a str,
    /// The source text of `testharness.js`.
    pub(super) harness: &'a str,
    /// The source text of the driver scripts.
    pub(super) drivers: &'a [String],
    /// The parsed markup of the test document.
    pub(super) input: &'a LiveInput,
    /// The network that serves the requests of the page.
    pub(super) network: &'a SharedNetwork,
    /// The preloaded image resources of the test file.
    pub(super) images: &'a [(String, Option<Vec<u8>>)],
    /// The time after which the watchdog stops the file.
    pub(super) deadline: Instant,
}

/// Loads one test file over the server, runs its scripts and records it.
///
/// A frame inside the file asks for its `src` through the host loader, which
/// requests it from the server, as a browser does.
pub(super) fn run_document(server: &Server, path: &str) -> FileOutcome {
    let (bytes, headers) = match server.get_with_headers(path) {
        Ok(response) => response,
        Err(error) => return failure(path, format!("cannot load the test file: {error}")),
    };
    let html = decode_document(&bytes, &headers);
    // Every `Referrer-Policy` field joins the list, as the WPT server sends
    // each duplicate field line and the standard reads the combined value.
    let policies: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("referrer-policy"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_policy = policies.join(", ");
    let referrer_policy = (!combined_policy.is_empty()).then_some(combined_policy.as_str());
    let csp_values: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_csp = csp_values.join(", ");
    let report_only_values: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy-report-only"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_report_only = report_only_values.join(", ");
    let upgrade_insecure = combined_csp
        .to_ascii_lowercase()
        .contains("upgrade-insecure-requests");
    let mut csp_joined = combined_csp.clone();
    if !combined_report_only.is_empty() {
        csp_joined.push('\u{1f}');
        csp_joined.push_str(&combined_report_only);
    }
    let csp_header = (!csp_joined.is_empty()).then_some(csp_joined.as_str());
    let set_cookie_values: Vec<String> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("set-cookie"))
        .map(|(_, value)| value.clone())
        .collect();
    let content_language = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-language"))
        .map(|(_, value)| value.trim())
        .filter(|value| !value.is_empty());
    let reporting_endpoints = combined_header(&headers, "reporting-endpoints");
    let report_to = combined_header(&headers, "report-to");
    let fields = PageFields {
        referrer_policy,
        upgrade_insecure,
        csp_header,
        set_cookies: &set_cookie_values,
        content_language,
        reporting_endpoints: reporting_endpoints.as_deref(),
        report_to: report_to.as_deref(),
    };
    let variants = html_variants(&html);
    if variants.is_empty() {
        return run_html(server, path, &html, &fields);
    }
    let mut combined = FileOutcome {
        path: path.to_owned(),
        status: ObservedStatus::Pass,
        tests: 0,
        passed: 0,
        failed: 0,
        timeouts: 0,
        detail: None,
        first_failure: None,
    };
    let mut all_skipped = true;
    let mut skip_detail = None;
    for variant in variants {
        let variant_path = format!("{path}{variant}");
        let outcome = run_html(server, &variant_path, &html, &fields);
        combined.tests += outcome.tests;
        combined.passed += outcome.passed;
        combined.failed += outcome.failed;
        combined.timeouts += outcome.timeouts;
        if outcome.status != ObservedStatus::Skip {
            all_skipped = false;
        } else if skip_detail.is_none() {
            skip_detail = outcome.detail.clone();
        }
        if outcome.status == ObservedStatus::Fail {
            combined.status = ObservedStatus::Fail;
            if combined.detail.is_none() {
                combined.detail = outcome.detail;
            }
            if combined.first_failure.is_none() {
                combined.first_failure = outcome.first_failure;
            }
        } else if outcome.status == ObservedStatus::Skip && combined.status != ObservedStatus::Fail
        {
            combined.detail = skip_detail.clone();
        }
    }
    if all_skipped {
        combined.status = ObservedStatus::Skip;
        combined.detail = skip_detail;
    }
    combined
}

/// Runs one `.any.js` or `.window.js` test as the document the WPT server
/// builds for it.
///
/// The wrapper loads `testharness.js`, the scripts the `META: script=` lines
/// name and then the test itself, so a skipped script-only file becomes a real
/// result with its own test count.
pub(super) fn run_script_test(server: &Server, path: &str) -> FileOutcome {
    let (bytes, headers) = match server.get_with_headers(path) {
        Ok(response) => response,
        Err(error) => return failure(path, format!("cannot load the test script: {error}")),
    };
    let source = String::from_utf8_lossy(&bytes).into_owned();
    let wrapper = wrap_script_test(path, &source);
    if let Some(reason) = wrapper.skip {
        return skipped(path, reason);
    }
    let policies: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("referrer-policy"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_policy = policies.join(", ");
    let referrer_policy = (!combined_policy.is_empty()).then_some(combined_policy.as_str());
    let csp_values: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_csp = csp_values.join(", ");
    let report_only_values: Vec<&str> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("content-security-policy-report-only"))
        .map(|(_, value)| value.as_str())
        .collect();
    let combined_report_only = report_only_values.join(", ");
    let upgrade_insecure = combined_csp
        .to_ascii_lowercase()
        .contains("upgrade-insecure-requests");
    let mut csp_joined = combined_csp.clone();
    if !combined_report_only.is_empty() {
        csp_joined.push('\u{1f}');
        csp_joined.push_str(&combined_report_only);
    }
    let csp_header = (!csp_joined.is_empty()).then_some(csp_joined.as_str());
    let set_cookie_values: Vec<String> = headers
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("set-cookie"))
        .map(|(_, value)| value.clone())
        .collect();
    let content_language = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-language"))
        .map(|(_, value)| value.trim())
        .filter(|value| !value.is_empty());
    let reporting_endpoints = combined_header(&headers, "reporting-endpoints");
    let report_to = combined_header(&headers, "report-to");
    let fields = PageFields {
        referrer_policy,
        upgrade_insecure,
        csp_header,
        set_cookies: &set_cookie_values,
        content_language,
        reporting_endpoints: reporting_endpoints.as_deref(),
        report_to: report_to.as_deref(),
    };
    run_html(server, path, &wrapper.html, &fields)
}

/// The markup that a live parse reads into the document of the page.
pub(super) enum LiveInput {
    /// HTML source.
    Html(String),
    /// XML source of an XHTML, SVG or XML document.
    Xml(String),
}

/// Loads one XML test file, parses it with the XML entry point and records it.
///
/// An `.xhtml`, `.svg` or `.xml` test is a document in its own namespace, so it
/// needs the XML parser and not the HTML one: a prefixed `script` element and a
/// CDATA body only read as the test intends after an XML parse.
pub(super) fn run_xml_document(server: &Server, path: &str) -> FileOutcome {
    let text = match server.get(path) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(error) => return failure(path, format!("cannot load the test file: {error}")),
    };
    // A support document of a test has no harness, and it may be intentionally
    // malformed, so the harness asks for the harness before it parses anything.
    if !text.contains("testharness") {
        return skipped(path, "not a testharness test");
    }
    let Some(document) = zip_dom::xml::parse_xml(&text) else {
        return failure(path, "the test document is not well-formed XML".to_owned());
    };
    let extraction = extract_xml(&document, path);
    let page = Page::from_document(zip_dom::Document::new_xml(), ViewportSize::new(1024, 768));
    run_scripts(
        server,
        path,
        page,
        extraction,
        LiveInput::Xml(text),
        &PageFields {
            referrer_policy: None,
            upgrade_insecure: false,
            csp_header: None,
            set_cookies: &[],
            content_language: None,
            reporting_endpoints: None,
            report_to: None,
        },
    )
}

/// Runs the scripts of one HTML test document and records the result.
///
/// The page carries the address of its test file, because a form action, a
/// relative `fetch` and `document.URL` resolve against it, as they do in a
/// browser. A page without that address reads an empty document URL, and a
/// relative action becomes an invalid URL.
pub(super) fn run_html(
    server: &Server,
    path: &str,
    html: &str,
    fields: &PageFields<'_>,
) -> FileOutcome {
    let url = format!("{}/{path}", page_origin(server, path));
    let viewport = ViewportSize::new(1024, 768);
    let page = Page::from_html_at_url("", viewport, &url)
        .unwrap_or_else(|_| Page::from_html("", viewport));
    run_scripts(
        server,
        path,
        page,
        extract(html, path),
        LiveInput::Html(html.to_owned()),
        fields,
    )
}

/// Returns the origin the harness serves one test file from.
///
/// A file whose name carries `.https.` runs from the HTTPS listener, with the
/// secure scheme that its tests read from `self.location.protocol` and from
/// `get_host_info()`.
pub(super) fn page_origin(server: &Server, path: &str) -> String {
    if path.contains(".https.") {
        server.https_origin()
    } else {
        server.origin()
    }
}
