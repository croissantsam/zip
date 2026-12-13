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
