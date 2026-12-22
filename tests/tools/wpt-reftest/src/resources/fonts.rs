//! Decodes a WOFF2 font to the TrueType or OpenType form the engine reads.

use std::cell::Cell;
use std::fs;
use std::io::Cursor;
use std::panic::{self, AssertUnwindSafe};
use std::path::Path;
use std::sync::{Once, OnceLock};

thread_local! {
    /// True while one WOFF2 file is unpacked on this thread.
    static DECODING: Cell<bool> = const { Cell::new(false) };
}

/// Installs the panic hook once.
///
/// The WOFF2 unpacker can panic on a malformed file. The test suite holds such
/// files on purpose, and a malformed font is ignored by a browser, so the
/// panic is caught and the hook stays quiet while one file is unpacked.
fn install_hook() {
    static HOOK: Once = Once::new();
    HOOK.call_once(|| {
        let previous = panic::take_hook();
        panic::set_hook(Box::new(move |info| {
            if !DECODING.with(Cell::get) {
                previous(info);
            }
        }));
    });
}

/// Clears the decoding flag when it leaves scope, even on a panic.
struct Decoding;

impl Drop for Decoding {
    fn drop(&mut self) {
        DECODING.with(|flag| flag.set(false));
    }
}

/// The monospaced face the suite ships, read once from the pinned checkout.
///
/// WPT ships Hasubi Mono as a WOFF2 file for its tests. Unpacking it once and
/// registering it under `monospace` gives the pages that name the generic
/// monospaced family its real advance, instead of the default face.
pub(crate) fn mono_font(suite: &Path) -> Option<&'static [u8]> {
    static FONT: OnceLock<Option<Vec<u8>>> = OnceLock::new();
    FONT.get_or_init(|| {
        let bytes = fs::read(suite.join("fonts/hasubi-mono/HasubiMono-Regular.woff2")).ok()?;
        decode_font(bytes)
    })
    .as_deref()
}

/// Returns the font bytes the engine reads.
///
/// A WOFF2 web font is unpacked to TrueType or OpenType, so the engine loads
/// it with its own font parser. Other bytes pass through unchanged. Returns
/// `None` when a WOFF2 font cannot be unpacked, which a browser treats as a
/// font that failed to load, so the page uses its fallback.
pub(crate) fn decode_font(bytes: Vec<u8>) -> Option<Vec<u8>> {
    if !is_woff2(&bytes) {
        return Some(bytes);
    }
    install_hook();
    DECODING.with(|flag| flag.set(true));
    let _guard = Decoding;
    let mut cursor = Cursor::new(bytes);
    panic::catch_unwind(AssertUnwindSafe(|| {
        woff2_patched::decode::convert_woff2_to_ttf(&mut cursor)
    }))
    .ok()
    .and_then(Result::ok)
}

/// Reports whether `bytes` start with the WOFF2 signature.
fn is_woff2(bytes: &[u8]) -> bool {
    bytes.starts_with(b"wOF2")
}
