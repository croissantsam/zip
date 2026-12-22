//! The `SharedNetwork` handle and its trait forwarding.

use super::{HttpNetwork, SharedNetwork};
use std::sync::Arc;
use zip_js::{
    CookieBridge, NetError, Network, Request, RequestId, Response, ResponsePart,
    WebTransportCommand, WebTransportEvent, WebTransportRequest,
};

impl SharedNetwork {
    /// Returns the cookies a page reads through `document.cookie` for `url`.
    #[must_use]
    pub fn cookies_for(&self, url: &str) -> String {
        self.0.cookies_for(url)
    }

    /// Stores one `Set-Cookie` field against `url`, as `document.cookie` does.
    pub fn store_cookie(&self, url: &str, field: &str) {
        self.0.store_cookie(url, field);
    }

    /// Fetches one frame document with the client of the page.
    #[must_use]
    pub fn fetch_frame(&self, url: &str) -> Option<Response> {
        self.0.fetch_frame(url)
    }

    /// Fetches one frame document with a referrer and its policy.
    #[must_use]
    pub fn fetch_frame_referring(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
    ) -> Option<Response> {
        self.0.fetch_frame_referring(url, referrer, referrer_policy)
    }

    /// Fetches one script with a referrer, its policy and a credentials mode.
    #[must_use]
    #[allow(clippy::too_many_arguments)]
    pub fn fetch_script_referring(
        &self,
        url: &str,
        client: Option<&str>,
        referrer: Option<&str>,
        referrer_policy: &str,
        credentials: &str,
        destination: &str,
        mode: &str,
    ) -> Option<Response> {
        self.0.fetch_script_referring(
            url,
            client,
            referrer,
            referrer_policy,
            credentials,
            destination,
            mode,
        )
    }

    /// Fetches one navigable frame resource for an element named by
    /// `destination`, such as `iframe`, `frame`, `object` or `embed`.
    #[must_use]
    pub fn fetch_frame_navigation(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        required_csp: Option<&str>,
        destination: &str,
        user_activated: bool,
    ) -> Option<Response> {
        self.0.fetch_frame_navigation(
            url,
            referrer,
            referrer_policy,
            required_csp,
            destination,
            user_activated,
        )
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
        self.0
            .fetch_frame_required_csp(url, referrer, referrer_policy, required_csp)
    }

    /// Fetches one frame document with a `POST` body and content type.
    #[must_use]
    pub fn fetch_frame_submission(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        content_type: Option<&str>,
        body: &[u8],
    ) -> Option<Response> {
        self.0
            .fetch_frame_submission(url, referrer, referrer_policy, content_type, body)
    }
}

impl SharedNetwork {
    /// Wraps a network that several pages will share.
    #[must_use]
    pub fn new(network: HttpNetwork) -> Self {
        Self(Arc::new(network))
    }

    /// Reports whether a request has no response yet.
    #[must_use]
    pub fn pending(&self) -> bool {
        self.0.pending()
    }
}

impl Network for SharedNetwork {
    fn start(&self, request: Request) -> RequestId {
        self.0.start(request)
    }

    fn take_finished(&self, into: &mut Vec<(RequestId, Result<Response, NetError>)>) {
        self.0.take_finished(into);
    }

    fn take_parts(&self, into: &mut Vec<(RequestId, ResponsePart)>) {
        self.0.take_parts(into);
    }

    fn cancel(&self, id: RequestId) {
        self.0.cancel(id);
    }

    fn send_blocking(&self, request: Request) -> Result<Response, NetError> {
        self.0.send_blocking(request)
    }

    fn websocket_echo(&self, url: &str, message: &str) -> Option<String> {
        self.0.websocket_echo(url, message)
    }

    fn advance_time(&self, millis: u64) {
        self.0.advance_time(millis);
    }

    fn cookie_bridge(&self) -> Option<std::sync::Arc<dyn zip_js::CookieBridge>> {
        let bridge: std::sync::Arc<dyn zip_js::CookieBridge> = self.0.clone();
        Some(bridge)
    }

    fn webtransport_start(&self, request: WebTransportRequest) -> Result<u64, NetError> {
        self.0.webtransport_start(request)
    }

    fn webtransport_command(&self, id: u64, command: WebTransportCommand) -> Result<(), NetError> {
        self.0.webtransport_command(id, command)
    }

    fn take_webtransport_events(&self, into: &mut Vec<(u64, WebTransportEvent)>) {
        self.0.take_webtransport_events(into);
    }
}

impl CookieBridge for SharedNetwork {
    fn cookies_for(&self, url: &str) -> String {
        self.0.cookies_for(url)
    }

    fn store_cookie(&self, url: &str, field: &str) {
        self.0.store_cookie(url, field);
    }
}
