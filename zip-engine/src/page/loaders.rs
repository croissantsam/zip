//! The loaders and network a host lends to a page.

use super::{Page, ResourceLoader};
use std::cell::RefCell;
use std::rc::Rc;
use zip_js::{FrameLoader, Network, ScriptLoader};

impl Page {
    /// Sets the default font of the page from a font file.
    ///
    /// The bytes must be a TrueType or OpenType file. Text of the page that
    /// names no font, and any generic family, draws with this font instead of
    /// the synthetic Ahem squares. Returns false when the bytes do not parse,
    /// which leaves the page unchanged.
    pub fn set_default_font(&mut self, data: &[u8]) -> bool {
        self.fonts.borrow_mut().set_default(data)
    }

    /// Sets the loader of local resources of the page.
    ///
    /// The engine calls the closure with each image URL that the document
    /// names: an `img` `src` attribute and a CSS `url()` in a `style` block or
    /// attribute. The closure returns the file bytes, or `None` when the
    /// resource cannot be read. The engine decodes PNG, JPEG and ICO bytes and
    /// ignores the others. `None` removes the loader.
    #[allow(clippy::type_complexity)]
    pub fn set_resource_loader(
        &mut self,
        loader: Option<Box<dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync + 'static>>,
    ) {
        self.resource_loader = loader.map(ResourceLoader);
    }

    /// Sets the function that loads the source of a frame.
    ///
    /// A frame with a `src` gives the URL to this function and parses the text
    /// it returns; `None` means that the resource does not exist, and the frame
    /// keeps an empty document. The engine never reads a file or a socket
    /// itself, so the host keeps that power. The loader belongs to the page and
    /// reaches its realm when the realm opens.
    pub fn set_frame_loader(&mut self, loader: Option<FrameLoader>) {
        self.frame_loader = loader.map(|loader| Rc::new(RefCell::new(loader)));
    }

    /// Sets the function that loads the text and type of an external script.
    ///
    /// A classic script with a `src` gives the URL to this function and runs
    /// the text it returns, unless the MIME type blocks the response or it is
    /// not JavaScript with `nosniff`. `None` means that no external script
    /// loads. The loader belongs to the page and reaches its realm when the
    /// realm opens.
    pub fn set_script_loader(&mut self, loader: Option<ScriptLoader>) {
        self.script_loader = loader.map(|loader| Rc::new(RefCell::new(loader)));
    }

    /// Sets the function that loads the script and `importScripts` of a worker.
    ///
    /// Without a worker loader, a worker uses the script loader. The loader
    /// belongs to the page and reaches its realm when the realm opens.
    pub fn set_worker_script_loader(&mut self, loader: Option<ScriptLoader>) {
        self.worker_script_loader = loader.map(|loader| Rc::new(RefCell::new(loader)));
    }

    /// Sets the network that page requests use.
    ///
    /// A page script reaches the network through `fetch`. The network belongs
    /// to the page and reaches its realm when the realm opens. `None` makes
    /// every request fail, which is the state of a page that a host renders
    /// with no network at all.
    pub fn set_network(&mut self, network: Option<Box<dyn Network>>) {
        // `document.cookie` reads and writes the same pot as the transport, so
        // the page keeps the cookie bridge of the network the host gives.
        self.cookie_bridge = network
            .as_deref()
            .and_then(|network| network.cookie_bridge());
        self.network = network.map(|network| {
            let shared: Rc<dyn Network> = Rc::new(network);
            shared
        });
    }
}
