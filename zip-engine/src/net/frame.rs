//! Fetching frame documents through the page client.

use super::HttpNetwork;
use zip_js::Response;
use zip_net::{HttpRequest, RedirectPolicy, Url};

impl HttpNetwork {
    /// Fetches one frame document with the client of the page.
    ///
    /// A frame navigation is a request of the page, so the jar of the page
    /// reads the cookies it sends and keeps the ones the reply sets. The chain
    /// of redirects is followed, as a browser does for a frame. `None` means
    /// the URL does not parse or the request failed.
    #[must_use]
    pub fn fetch_frame(&self, url: &str) -> Option<Response> {
        self.fetch_frame_referring(url, None, "")
    }

    /// Fetches one frame document with a referrer and its policy.
    ///
    /// `referrer` is the URL of the document that started the navigation and
    /// `referrer_policy` its policy; the client writes the `Referer` field of
    /// every hop from them, as for a page request.
    #[must_use]
    pub fn fetch_frame_referring(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
    ) -> Option<Response> {
        self.fetch_frame_required_csp(url, referrer, referrer_policy, None)
    }

    /// Fetches one frame document with an optional `Sec-Required-CSP` field.
    #[must_use]
    pub fn fetch_frame_required_csp(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        required_csp: Option<&str>,
    ) -> Option<Response> {
        let url = Url::parse(url).ok()?;
        let mut request = HttpRequest::get(url.as_str()).ok()?;
        if let Some(csp) = required_csp
            && !csp.is_empty()
        {
            request = request.with_header("Sec-Required-CSP", csp);
        }
        let fetched = self
            .client
            .send_referring_from(
                request,
                RedirectPolicy::Follow,
                None,
                referrer,
                referrer_policy,
            )
            .ok()?;
        Some(Response {
            status: fetched.response.status,
            status_text: fetched.response.status_text,
            headers: fetched.response.headers,
            body: fetched.response.body,
            url: fetched.url.as_str().to_owned(),
            redirected: fetched.redirected,
            url_list: fetched.url_list,
        })
    }

    /// Fetches one frame document with a `POST` body and content type.
    ///
    /// The body is sent to the URL after redirect rules run. `referrer` and
    /// `referrer_policy` affect the `Referer` field as for a `GET` frame.
    #[must_use]
    pub fn fetch_frame_submission(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        content_type: Option<&str>,
        body: &[u8],
    ) -> Option<Response> {
        let url = Url::parse(url).ok()?;
        let mut request = HttpRequest::post(url.as_str(), body.to_vec()).ok()?;
        if let Some(content_type) = content_type {
            request = request.with_header("Content-Type", content_type);
        }
        let fetched = self
            .client
            .send_referring_from(
                request,
                RedirectPolicy::Follow,
                None,
                referrer,
                referrer_policy,
            )
            .ok()?;
        Some(Response {
            status: fetched.response.status,
            status_text: fetched.response.status_text,
            headers: fetched.response.headers,
            body: fetched.response.body,
            url: fetched.url.as_str().to_owned(),
            redirected: fetched.redirected,
            url_list: fetched.url_list,
        })
    }
}
