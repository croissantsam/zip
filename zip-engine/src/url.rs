//! Navigation targets for the current milestone.

use crate::error::EngineError;
use std::sync::Arc;
use zip_net::{DataUrl, DataUrlError, Url, decode_html_with_charset};

/// A validated navigation target.
pub(crate) struct NavigationTarget {
    pub(crate) url: Arc<str>,
    pub(crate) html: Option<String>,
}

/// Validates a URL and prepares the document source for the navigation.
///
/// `about:blank` loads an empty document. Non-base64 `data:text/html` URLs are
/// decoded and loaded directly. Network schemes and other data media types
/// return explicit unsupported errors.
pub(crate) fn prepare_navigation(raw: &str) -> Result<NavigationTarget, EngineError> {
    let url = Url::parse(raw).map_err(|_| EngineError::InvalidUrl {
        url: raw.to_owned(),
    })?;

    match url.scheme() {
        "about" => {
            if url.host().is_some()
                || !url.path().eq_ignore_ascii_case("blank")
                || url.query().is_some()
                || url.fragment().is_some()
            {
                return Err(EngineError::UnsupportedUrl {
                    url: raw.trim().to_owned(),
                });
            }
            Ok(NavigationTarget {
                url: Arc::from("about:blank"),
                html: None,
            })
        }
        "data" => {
            let data = match DataUrl::parse(&url) {
                Ok(Some(data)) => data,
                Err(DataUrlError::Base64Unsupported) => {
                    return Err(EngineError::UnsupportedUrl {
                        url: raw.trim().to_owned(),
                    });
                }
                Ok(None) | Err(_) => {
                    return Err(EngineError::InvalidUrl {
                        url: raw.to_owned(),
                    });
                }
            };
            if !data.is_html() {
                return Err(EngineError::UnsupportedUrl {
                    url: raw.trim().to_owned(),
                });
            }
            let decoded = decode_html_with_charset(data.bytes(), data.charset()).map_err(|_| {
                EngineError::UnsupportedUrl {
                    url: raw.trim().to_owned(),
                }
            })?;
            Ok(NavigationTarget {
                url: Arc::from(url.as_str()),
                html: Some(decoded.text),
            })
        }
        scheme => Err(EngineError::UnsupportedScheme {
            scheme: scheme.to_owned(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::prepare_navigation;
    use crate::EngineError;

    #[test]
    fn accepts_about_blank() {
        let target = prepare_navigation(" ABOUT:BLANK ").unwrap();
        assert_eq!(&*target.url, "about:blank");
        assert!(target.html.is_none());
    }

    #[test]
    fn prepares_data_html() {
        let target = prepare_navigation("data:text/html,%3Ctitle%3EHi%3C%2Ftitle%3E").unwrap();
        assert_eq!(target.html.as_deref(), Some("<title>Hi</title>"));

        let with_charset =
            prepare_navigation("data:text/html;charset=utf-8,%3Ctitle%3ECaf%C3%A9%3C%2Ftitle%3E")
                .unwrap();
        assert_eq!(with_charset.html.as_deref(), Some("<title>Café</title>"));
    }

    #[test]
    fn rejects_missing_or_bad_scheme() {
        for url in ["", "   ", "about", "://", "1about:blank", "ab out:blank"] {
            assert!(
                matches!(prepare_navigation(url), Err(EngineError::InvalidUrl { .. })),
                "URL should be invalid: {url:?}"
            );
        }
    }

    #[test]
    fn rejects_unsupported_schemes() {
        match prepare_navigation("https://example.test/") {
            Err(EngineError::UnsupportedScheme { scheme }) => assert_eq!(scheme, "https"),
            _ => panic!("expected an unsupported scheme"),
        }
    }

    #[test]
    fn rejects_other_about_pages_and_parameters() {
        for url in ["about:config", "about:blank?x", "about:blank#x"] {
            assert!(
                matches!(
                    prepare_navigation(url),
                    Err(EngineError::UnsupportedUrl { .. })
                ),
                "URL should be unsupported: {url:?}"
            );
        }
    }

    #[test]
    fn rejects_non_html_or_invalid_data_urls() {
        for url in [
            "data:text/plain,hello",
            "data:text/html;base64,PGgxPg==",
            "data:text/html",
            "data:text/html,%ZZ",
        ] {
            assert!(
                matches!(
                    prepare_navigation(url),
                    Err(EngineError::InvalidUrl { .. } | EngineError::UnsupportedUrl { .. })
                ),
                "data URL should be rejected: {url:?}"
            );
        }
    }
}
