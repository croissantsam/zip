import AppKit
import CZip
import CoreGraphics
import CoreText
import Foundation
import SwiftUI

/// One rendered page: RGBA bytes, row-major from the top row, four per pixel.
struct ZipFrame {
    let width: Int
    let height: Int
    let pixels: [UInt8]
}

/// An error returned by the C ABI, with the engine message copied at once.
struct ZipError: Error {
    let status: ZipStatus
    let message: String
}

/// Owns one engine handle. The ABI is not thread-safe, so the type is main
/// actor only.
@MainActor
final class ZipEngine {
    private var handle: OpaquePointer?

    init() throws {
        guard let handle = zip_engine_create() else {
            throw ZipError(
                status: ZIP_STATUS_INTERNAL_ERROR,
                message: "engine allocation failed")
        }
        let version = zip_abi_version()
        guard version == UInt32(ZIP_ABI_VERSION) else {
            zip_engine_destroy(handle)
            throw ZipError(
                status: ZIP_STATUS_INVALID_ARGUMENT,
                message: "ABI version \(version), expected \(ZIP_ABI_VERSION)")
        }
        self.handle = handle
    }

    deinit {
        if let handle {
            zip_engine_destroy(handle)
        }
    }

    func createContext() throws -> UInt64 {
        var context: UInt64 = 0
        let status = zip_engine_create_context(handle, &context)
        guard status == ZIP_STATUS_OK else { throw failure(status) }
        return context
    }

    func createPage(context: UInt64, width: UInt32, height: UInt32) throws -> UInt64 {
        var page: UInt64 = 0
        let status = zip_engine_create_page(handle, context, width, height, &page)
        guard status == ZIP_STATUS_OK else { throw failure(status) }
        return page
    }

    func closePage(page: UInt64) throws {
        let status = zip_engine_close_page(handle, page)
        guard status == ZIP_STATUS_OK else { throw failure(status) }
    }

    func navigate(page: UInt64, to url: String) throws {
        var navigation: UInt64 = 0
        let status = zip_engine_navigate(handle, page, url, &navigation)
        guard status == ZIP_STATUS_OK else { throw failure(status) }
    }

    func setViewport(page: UInt64, width: UInt32, height: UInt32) throws {
        let status = zip_engine_set_viewport(handle, page, width, height)
        guard status == ZIP_STATUS_OK else { throw failure(status) }
    }

    /// Sets the device pixel ratio the engine paints the page at, so a Retina
    /// window gets an image with two pixels per point.
    func setDeviceScale(page: UInt64, scale: CGFloat) throws {
        let status = zip_engine_set_page_device_scale(handle, page, Float(scale))
        guard status == ZIP_STATUS_OK else { throw failure(status) }
    }

    /// Registers a system font on one page for one role, so text draws with
    /// real glyphs instead of the synthetic Ahem squares.
    func setFont(page: UInt64, kind: ZipFontKind, data: Data) throws {
        let status = data.withUnsafeBytes { raw in
            zip_engine_set_page_font(
                handle, page, kind, raw.bindMemory(to: UInt8.self).baseAddress, raw.count)
        }
        guard status == ZIP_STATUS_OK else { throw failure(status) }
    }

    /// Registers a font file on one page under a family name. The family name
    /// is read from the font when `family` is empty, so a collection registers
    /// every face it holds.
    func setFontFamily(page: UInt64, family: String, data: Data) throws {
        let status = family.withCString { familyPtr in
            data.withUnsafeBytes { raw in
                zip_engine_set_page_font_family(
                    handle, page, familyPtr,
                    raw.bindMemory(to: UInt8.self).baseAddress, raw.count)
            }
        }
        guard status == ZIP_STATUS_OK else { throw failure(status) }
    }

    /// Returns the next event, or nil when the queue is empty.
    func poll() -> ZipEvent? {
        var event = ZipEvent()
        guard zip_engine_poll_event(handle, &event) == ZIP_STATUS_OK else { return nil }
        return event.kind == ZIP_EVENT_NONE ? nil : event
    }

    /// Takes the next open color picker request of a page, or nil.
    func nextColorPickerRequest(page: UInt64) -> UInt64? {
        var request: UInt64 = 0
        guard zip_engine_next_color_picker_request(handle, page, &request) == ZIP_STATUS_OK,
            request != 0
        else { return nil }
        return request
    }

    /// Takes the next color picker dismissal of a page, or nil.
    func nextColorPickerDismissal(page: UInt64) -> UInt64? {
        var request: UInt64 = 0
        guard zip_engine_next_color_picker_dismissal(handle, page, &request) == ZIP_STATUS_OK,
            request != 0
        else { return nil }
        return request
    }

    /// Answers one color picker request: `hex` is `#rrggbb`, or nil on a dismissal.
    func completeColorPicker(page: UInt64, request: UInt64, hex: String?) throws {
        let status: ZipStatus
        if let hex {
            status = hex.withCString { pointer in
                zip_engine_complete_color_picker(handle, page, request, pointer)
            }
        } else {
            status = zip_engine_complete_color_picker(handle, page, request, nil)
        }
        guard status == ZIP_STATUS_OK else { throw failure(status) }
    }

    /// Reads the app badge of a page: the flag mode and the numeric count.
    func pageBadge(page: UInt64) -> (flag: Bool, count: UInt64) {
        var flag: UInt8 = 0
        var count: UInt64 = 0
        guard zip_engine_page_badge(handle, page, &flag, &count) == ZIP_STATUS_OK
        else { return (false, 0) }
        return (flag != 0, count)
    }

    func state(page: UInt64) -> ZipPageState? {
        var state = ZipPageState()
        guard zip_engine_page_state(handle, page, &state) == ZIP_STATUS_OK else { return nil }
        return state
    }

    func pageURL(page: UInt64) -> String {
        copyPageText(page: page, select: zip_engine_copy_page_url)
    }

    func pageTitle(page: UInt64) -> String {
        copyPageText(page: page, select: zip_engine_copy_page_title)
    }

    func pageError(page: UInt64) -> String {
        copyPageText(page: page, select: zip_engine_copy_page_error)
    }

    /// Copies one page string with the two-pass rule of the C ABI.
    private func copyPageText(
        page: UInt64,
        select: (OpaquePointer?, UInt64, UnsafeMutablePointer<CChar>?, Int, UnsafeMutablePointer<Int>?) -> ZipStatus
    ) -> String {
        var length = 0
        guard select(handle, page, nil, 0, &length) == ZIP_STATUS_BUFFER_TOO_SMALL
        else { return "" }
        var buffer = [CChar](repeating: 0, count: length + 1)
        guard select(handle, page, &buffer, buffer.count, &length) == ZIP_STATUS_OK
        else { return "" }
        return String(cString: buffer)
    }

    /// Returns the rendered page at the page viewport width and the whole
    /// content height, so the shell can scroll the image, or nil.
    func pageFrame(page: UInt64) -> ZipFrame? {
        var width: UInt32 = 0
        var height: UInt32 = 0
        var length = 0
        guard zip_engine_copy_page_full_pixels(
            handle, page, nil, 0, &width, &height, &length) == ZIP_STATUS_BUFFER_TOO_SMALL,
            length > 0
        else { return nil }
        var pixels = [UInt8](repeating: 0, count: length)
        guard zip_engine_copy_page_full_pixels(
            handle, page, &pixels, pixels.count, &width, &height, &length) == ZIP_STATUS_OK
        else { return nil }
        return ZipFrame(width: Int(width), height: Int(height), pixels: pixels)
    }

    private func failure(_ status: ZipStatus) -> ZipError {
        guard let handle, let raw = zip_engine_last_error(handle) else {
            return ZipError(status: status, message: "status \(status.rawValue)")
        }
        return ZipError(status: status, message: String(cString: raw))
    }
}

/// The view state of one tab. The page identifier is the tab identity, and the
/// engine stays the source of truth for the URL, title and lifecycle.
struct BrowserTab: Identifiable {
    let id: UInt64
    var addressText: String
    var committedURL = ""
    var pageTitle = ""
    var lifecycle: ZipDocumentLifecycle = ZIP_LIFECYCLE_EMPTY
    var viewportWidth: UInt32 = 0
    var viewportHeight: UInt32 = 0
    var deviceScale: CGFloat = 1
    var error: ZipError?
    var frame: CGImage?
    var frameInfo = "none"

    var displayTitle: String {
        if !pageTitle.isEmpty { return pageTitle }
        if !committedURL.isEmpty { return committedURL }
        return "New Tab"
    }

    var lifecycleLabel: String {
        if lifecycle == ZIP_LIFECYCLE_EMPTY { return "empty" }
        if lifecycle == ZIP_LIFECYCLE_LOADING { return "loading" }
        if lifecycle == ZIP_LIFECYCLE_INTERACTIVE { return "interactive" }
        if lifecycle == ZIP_LIFECYCLE_COMPLETE { return "complete" }
        return "unknown"
    }
}

/// The only object that calls the engine. It owns the tab list; each tab maps
/// to one page of the shared context.
@MainActor
final class BrowserModel: ObservableObject {
    /// The home page the shell opens for a new tab.
    static let startURL = "https://www.google.com/"

    @Published private(set) var tabs: [BrowserTab] = []
    @Published private(set) var selectedTabID: UInt64?
    @Published private(set) var eventCount = 0
    @Published private(set) var error: ZipError?

    private var engine: ZipEngine?
    private var roleFonts: [(kind: ZipFontKind, data: Data)] = []
    private var familyFonts: [(family: String, data: Data)] = []
    private var context: UInt64 = 0
    private var timer: Timer?
    /// The screen color samplers of open `EyeDropper` requests, by request key.
    private var samplers: [String: NSColorSampler] = [:]
    /// The badge text last shown on the Dock tile.
    private var shownBadge: String?

    var selectedTab: BrowserTab? {
        tabs.first { $0.id == selectedTabID }
    }

    /// The error shown in the status row: the tab error wins.
    var statusError: ZipError? {
        selectedTab?.error ?? error
    }

    func start() {
        guard engine == nil else { return }
        do {
            let engine = try ZipEngine()
            let (roles, families) = Self.loadSystemFonts()
            roleFonts = roles
            familyFonts = families
            context = try engine.createContext()
            self.engine = engine
            openTab(url: Self.startURL)
            startPolling()
        } catch let error as ZipError {
            self.error = error
        } catch {
            self.error = ZipError(status: ZIP_STATUS_INTERNAL_ERROR, message: "\(error)")
        }
    }

    /// Opens a new tab at the home page and selects it.
    func newTab() {
        openTab(url: Self.startURL)
    }

    /// Selects one tab.
    ///
    /// The frame of the tab is kept between switches, so selecting does not
    /// call the engine to render the page again.
    func selectTab(id: UInt64) {
        guard let index = tabs.firstIndex(where: { $0.id == id }) else { return }
        selectedTabID = id
        if tabs[index].frame == nil {
            refreshFrame(page: id)
        }
    }

    /// Closes one tab. Closing the last tab opens a fresh home tab.
    func closeTab(id: UInt64) {
        guard let engine else { return }
        guard let index = tabs.firstIndex(where: { $0.id == id }) else { return }
        do {
            try engine.closePage(page: id)
            error = nil
        } catch let error as ZipError {
            self.error = error
        } catch {
            self.error = ZipError(status: ZIP_STATUS_INTERNAL_ERROR, message: "\(error)")
        }
        let wasSelected = selectedTabID == id
        tabs.remove(at: index)
        if wasSelected {
            if tabs.isEmpty {
                selectedTabID = nil
                openTab(url: Self.startURL)
            } else {
                let next = tabs[min(index, tabs.count - 1)]
                selectedTabID = next.id
                refreshTab(page: next.id)
                if next.frame == nil {
                    refreshFrame(page: next.id)
                }
            }
        }
    }

    /// Updates the address text of the selected tab as the user types.
    func setAddress(_ text: String) {
        guard let index = selectedIndex else { return }
        tabs[index].addressText = text
    }

    func navigateToAddress() {
        guard let index = selectedIndex else { return }
        navigate(page: tabs[index].id, to: tabs[index].addressText)
    }

    func setViewport(size: CGSize, scale: CGFloat) {
        guard let engine, let index = selectedIndex else { return }
        let tab = tabs[index]
        let width = UInt32(max(size.width.rounded(), 1))
        let height = UInt32(max(size.height.rounded(), 1))
        let ratio = max(scale, 1)
        guard width != tab.viewportWidth || height != tab.viewportHeight
            || ratio != tab.deviceScale
        else { return }
        do {
            try engine.setViewport(page: tab.id, width: width, height: height)
            try engine.setDeviceScale(page: tab.id, scale: ratio)
            error = nil
            tabs[index].viewportWidth = width
            tabs[index].viewportHeight = height
            tabs[index].deviceScale = ratio
            refreshFrame(page: tab.id)
        } catch let error as ZipError {
            self.error = error
        } catch {
            self.error = ZipError(status: ZIP_STATUS_INTERNAL_ERROR, message: "\(error)")
        }
    }

    private var selectedIndex: Int? {
        guard let id = selectedTabID else { return nil }
        return tabs.firstIndex { $0.id == id }
    }

    private func openTab(url: String) {
        guard let engine else { return }
        do {
            let page = try engine.createPage(context: context, width: 900, height: 560)
            for font in roleFonts {
                do {
                    try engine.setFont(page: page, kind: font.kind, data: font.data)
                } catch {
                    // A missing or bad system font leaves the Ahem fallback.
                }
            }
            for font in familyFonts {
                do {
                    try engine.setFontFamily(page: page, family: font.family, data: font.data)
                } catch {
                    // A missing or bad system font leaves the Ahem fallback.
                }
            }
            var tab = BrowserTab(id: page, addressText: url)
            if let state = engine.state(page: page) {
                tab.lifecycle = state.lifecycle
                tab.viewportWidth = state.viewport_width
                tab.viewportHeight = state.viewport_height
            }
            tabs.append(tab)
            selectedTabID = page
            error = nil
            navigate(page: page, to: url)
            refreshTab(page: page)
            refreshFrame(page: page)
        } catch let error as ZipError {
            self.error = error
        } catch {
            self.error = ZipError(status: ZIP_STATUS_INTERNAL_ERROR, message: "\(error)")
        }
    }

    private func navigate(page: UInt64, to url: String) {
        guard let engine, let index = tabs.firstIndex(where: { $0.id == page }) else { return }
        tabs[index].addressText = url
        do {
            try engine.navigate(page: page, to: url)
            tabs[index].error = nil
            error = nil
        } catch let error as ZipError {
            tabs[index].error = error
        } catch {
            tabs[index].error = ZipError(status: ZIP_STATUS_INTERNAL_ERROR, message: "\(error)")
        }
        refreshTab(page: page)
    }

    /// Copies the rendered page of one tab and turns it into an image.
    private func refreshFrame(page: UInt64) {
        guard let engine,
            let index = tabs.firstIndex(where: { $0.id == page })
        else { return }
        if tabs[index].deviceScale > 0 {
            do {
                try engine.setDeviceScale(page: page, scale: tabs[index].deviceScale)
            } catch {
                // An unsupported scale leaves the last painted frame in place.
            }
        }
        guard let snapshot = engine.pageFrame(page: page) else {
            tabs[index].frame = nil
            tabs[index].frameInfo = "none"
            return
        }
        tabs[index].frame = Self.makeImage(snapshot)
        var painted = 0
        for pixel in stride(from: 0, to: snapshot.pixels.count - 3, by: 4)
        where snapshot.pixels[pixel] != 255 || snapshot.pixels[pixel + 1] != 255
            || snapshot.pixels[pixel + 2] != 255 {
            painted += 1
        }
        tabs[index].frameInfo = "\(snapshot.width)x\(snapshot.height) painted \(painted)"
    }

    /// Builds an image from RGBA bytes. The engine writes opaque alpha, so the
    /// premultiplied colour space copies the bytes unchanged.
    private static func makeImage(_ frame: ZipFrame) -> CGImage? {
        guard let provider = CGDataProvider(data: Data(frame.pixels) as CFData) else {
            return nil
        }
        return CGImage(
            width: frame.width,
            height: frame.height,
            bitsPerComponent: 8,
            bitsPerPixel: 32,
            bytesPerRow: frame.width * 4,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
            provider: provider,
            decode: nil,
            shouldInterpolate: false,
            intent: .defaultIntent)
    }

    /// Reads the system fonts once, so pages draw real glyphs at every weight
    /// and style and fall back to other scripts when the default font lacks a
    /// character.
    ///
    /// The default roles use the Arial faces, and the families below add
    /// Helvetica Neue, Menlo, Times New Roman and the other common system
    /// families so CSS generic names and named families find a real face.
    private static func loadSystemFonts() -> (roles: [(kind: ZipFontKind, data: Data)], families: [(family: String, data: Data)]) {
        var roles: [(kind: ZipFontKind, data: Data)] = []
        let regular = firstFont(at: [
            "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/System/Library/Fonts/Geneva.ttf",
            "/System/Library/Fonts/Helvetica.ttc",
        ])
        let italic = firstFont(at: [
            "/System/Library/Fonts/Supplemental/Arial Italic.ttf",
        ])
        if let regular {
            roles.append((ZIP_FONT_REGULAR, regular))
        }
        if let data = firstFont(at: ["/System/Library/Fonts/Supplemental/Arial Bold.ttf"]) {
            roles.append((ZIP_FONT_BOLD, data))
        }
        if let italic {
            roles.append((ZIP_FONT_ITALIC, italic))
        }
        if let data = firstFont(at: ["/System/Library/Fonts/Supplemental/Arial Bold Italic.ttf"]) {
            roles.append((ZIP_FONT_BOLD_ITALIC, data))
        }
        let fallbackPaths = [
            "/System/Library/Fonts/Apple Symbols.ttf",
            "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
        ]
        for path in fallbackPaths {
            if let data = FileManager.default.contents(atPath: path), !data.isEmpty {
                roles.append((ZIP_FONT_FALLBACK, data))
            }
        }
        // Register the common system font families so CSS `font-family`
        // resolves to a real face at every weight and style. Each family is
        // matched to all of its faces, because a family's regular face alone
        // cannot draw bold or italic text. Each unique font file is loaded
        // once; with an empty family name the engine reads the family, weight
        // and style of every face from the font tables.
        var families: [(family: String, data: Data)] = []
        var seen = Set<String>()
        let commonFamilies: Set<String> = [
            "Arial", "Helvetica", "Times", "Times New Roman", "Georgia",
            "Courier", "Courier New", "Verdana", "Trebuchet MS", "Comic Sans MS",
            "Impact", "Palatino", "Garamond", "Tahoma", "Lucida Grande",
            "Monaco", "Menlo", "Consolas", "PingFang SC", "PingFang TC",
            "Hiragino Sans", "Hiragino Mincho", "Yu Gothic", "Meiryo",
            "Malgun Gothic", "Apple SD Gothic Neo", "Baskerville", "Cochin",
            "Didot", "Futura", "Gill Sans", "Optima", "Avenir", "Avenir Next",
            "Helvetica Neue", "New York", "SF Pro", "SF Pro Text", "SF Mono",
        ]
        for family in NSFontManager.shared.availableFontFamilies {
            guard commonFamilies.contains(family) else { continue }
            let descriptor = CTFontDescriptorCreateWithNameAndSize(family as CFString, 12.0)
            let matches = CTFontDescriptorCreateMatchingFontDescriptors(descriptor, nil)
                as? [CTFontDescriptor] ?? []
            for match in matches {
                guard let url = CTFontDescriptorCopyAttribute(match, kCTFontURLAttribute) as? URL
                else { continue }
                let path = url.path
                guard !seen.contains(path) else { continue }
                seen.insert(path)
                guard let data = try? Data(contentsOf: url), !data.isEmpty else { continue }
                families.append(("", data))
            }
        }
        return (roles, families)
    }

    /// Returns the bytes of the first readable font file in `paths`.
    private static func firstFont(at paths: [String]) -> Data? {
        for path in paths {
            if let data = FileManager.default.contents(atPath: path), !data.isEmpty {
                return data
            }
        }
        return nil
    }

    private func startPolling() {
        let timer = Timer(timeInterval: 0.1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    private func tick() {
        guard let engine else { return }
        while let event = engine.poll() {
            eventCount += 1
            let page = event.page_id
            guard let index = tabs.firstIndex(where: { $0.id == page }) else { continue }
            switch event.kind {
            case ZIP_EVENT_NAVIGATION_COMMITTED:
                tabs[index].committedURL = engine.pageURL(page: page)
                tabs[index].pageTitle = engine.pageTitle(page: page)
                tabs[index].error = nil
            case ZIP_EVENT_NAVIGATION_FAILED:
                let message = engine.pageError(page: page)
                tabs[index].error = ZipError(
                    status: ZIP_STATUS_NETWORK_ERROR,
                    message: message.isEmpty ? "navigation failed" : message)
            case ZIP_EVENT_VIEWPORT_CHANGED:
                tabs[index].viewportWidth = event.viewport_width
                tabs[index].viewportHeight = event.viewport_height
            case ZIP_EVENT_NAVIGATION_FINISHED:
                refreshFrame(page: page)
            default:
                break
            }
        }
        for tab in tabs {
            pollColorPickers(page: tab.id)
        }
        if let id = selectedTabID {
            refreshTab(page: id)
        }
        updateDockBadge()
    }

    /// Shows the app badge of the selected tab on the Dock tile.
    private func updateDockBadge() {
        guard let engine, let id = selectedTabID else { return }
        let badge = engine.pageBadge(page: id)
        let label: String? =
            badge.count > 0 ? "\(badge.count)" : (badge.flag ? "•" : nil)
        guard label != shownBadge else { return }
        shownBadge = label
        NSApp.dockTile.badgeLabel = label
    }

    /// Serves the `EyeDropper` requests of one tab with the system color
    /// sampler, and answers a dismissed request.
    private func pollColorPickers(page: UInt64) {
        guard let engine else { return }
        while let request = engine.nextColorPickerDismissal(page: page) {
            samplers.removeValue(forKey: "\(page):\(request)")
        }
        while let request = engine.nextColorPickerRequest(page: page) {
            let key = "\(page):\(request)"
            let sampler = NSColorSampler()
            samplers[key] = sampler
            sampler.show { [weak self] color in
                Task { @MainActor in
                    let hex = color.flatMap { Self.sRGBHex($0) }
                    self?.finishColorPicker(key: key, page: page, request: request, hex: hex)
                }
            }
        }
    }

    @MainActor
    private func finishColorPicker(key: String, page: UInt64, request: UInt64, hex: String?) {
        samplers.removeValue(forKey: key)
        guard let engine else { return }
        do {
            try engine.completeColorPicker(page: page, request: request, hex: hex)
        } catch {
            // A request that the page already dismissed ignores the answer.
        }
    }

    /// Formats a sampled color in sRGB as `#rrggbb`.
    private static func sRGBHex(_ color: NSColor) -> String? {
        guard let rgb = color.usingColorSpace(.sRGB) else { return nil }
        let red = Int((rgb.redComponent * 255).rounded())
        let green = Int((rgb.greenComponent * 255).rounded())
        let blue = Int((rgb.blueComponent * 255).rounded())
        return String(format: "#%02x%02x%02x", red, green, blue)
    }

    private func refreshTab(page: UInt64) {
        guard let engine,
            let index = tabs.firstIndex(where: { $0.id == page }),
            let state = engine.state(page: page)
        else { return }
        let old = tabs[index]
        var tab = old
        tab.lifecycle = state.lifecycle
        tab.viewportWidth = state.viewport_width
        tab.viewportHeight = state.viewport_height
        if tab.committedURL.isEmpty {
            tab.committedURL = engine.pageURL(page: page)
        }
        let title = engine.pageTitle(page: page)
        if title != tab.pageTitle {
            tab.pageTitle = title
        }
        // Assign only when something changed, so the 100 ms poll does not
        // publish a new value and redraw the window on every tick.
        if tab.lifecycle != old.lifecycle
            || tab.viewportWidth != old.viewportWidth
            || tab.viewportHeight != old.viewportHeight
            || tab.committedURL != old.committedURL
            || tab.pageTitle != old.pageTitle
        {
            tabs[index] = tab
        }
    }
}

struct BrowserWindowView: View {
    @ObservedObject var model: BrowserModel
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        VStack(spacing: 0) {
            tabStrip
            Divider()
            addressBar
            Divider()
            pageArea
            Divider()
            statusBar
        }
        .frame(minWidth: 720, minHeight: 480)
    }

    private var tabStrip: some View {
        HStack(spacing: 4) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(model.tabs) { tab in
                        tabItem(tab)
                    }
                }
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
            }
            Button {
                model.newTab()
            } label: {
                Image(systemName: "plus")
                    .frame(width: 24, height: 24)
            }
            .buttonStyle(.plain)
            .help("New tab")
            .padding(.trailing, 6)
        }
        .frame(height: 36)
    }

    private func tabItem(_ tab: BrowserTab) -> some View {
        let selected = tab.id == model.selectedTabID
        return HStack(spacing: 6) {
            Text(tab.displayTitle)
                .font(.callout)
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(maxWidth: 180, alignment: .leading)
            Button {
                model.closeTab(id: tab.id)
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 9, weight: .semibold))
                    .frame(width: 16, height: 16)
            }
            .buttonStyle(.plain)
            .help("Close tab")
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(
            selected ? Color.accentColor.opacity(0.22) : Color.clear,
            in: RoundedRectangle(cornerRadius: 6))
        .contentShape(Rectangle())
        .onTapGesture {
            model.selectTab(id: tab.id)
        }
    }

    private var addressBar: some View {
        HStack(spacing: 8) {
            Image(systemName: "globe")
            TextField(
                "URL",
                text: Binding(
                    get: { model.selectedTab?.addressText ?? "" },
                    set: { model.setAddress($0) })
            )
            .textFieldStyle(.roundedBorder)
            .onSubmit { model.navigateToAddress() }
            Button("Go") { model.navigateToAddress() }
                .keyboardShortcut(.return, modifiers: [])
        }
        .padding(10)
    }

    private var pageArea: some View {
        ZStack(alignment: .topLeading) {
            Color(nsColor: .textBackgroundColor)
            if let frame = model.selectedTab?.frame {
                let ratio = max(model.selectedTab?.deviceScale ?? 1, 1)
                ScrollView(.vertical) {
                    Image(decorative: frame, scale: ratio)
                        .resizable()
                        .interpolation(.none)
                        .frame(
                            width: CGFloat(frame.width) / ratio,
                            height: CGFloat(frame.height) / ratio,
                            alignment: .topLeading)
                }
            } else {
                placeholder
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(
            GeometryReader { proxy in
                Color.clear
                    .onAppear {
                        model.setViewport(size: proxy.size, scale: displayScale)
                    }
                    .onChange(of: proxy.size) { _, size in
                        model.setViewport(size: size, scale: displayScale)
                    }
                    .onChange(of: displayScale) { _, scale in
                        model.setViewport(size: proxy.size, scale: scale)
                    }
            }
        )
        .id(model.selectedTabID)
    }

    private var placeholder: some View {
        let tab = model.selectedTab
        return VStack(spacing: 10) {
            Image(systemName: "doc.richtext")
                .font(.system(size: 44))
                .foregroundStyle(.secondary)
            Text(tab?.pageTitle.isEmpty == false ? tab!.pageTitle : "Untitled page")
                .font(.largeTitle.weight(.semibold))
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .textSelection(.enabled)
                .padding(.horizontal, 40)
            Text("Page title read from the engine.")
                .font(.callout)
                .foregroundStyle(.secondary)
            Text(tab?.committedURL ?? "")
                .font(.caption.monospaced())
                .foregroundStyle(.tertiary)
                .multilineTextAlignment(.center)
                .lineLimit(3)
                .textSelection(.enabled)
                .padding(.horizontal, 40)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var statusBar: some View {
        let tab = model.selectedTab
        return HStack(spacing: 16) {
            Text("lifecycle: \(tab?.lifecycleLabel ?? "empty")")
            Text("viewport: \(tab?.viewportWidth ?? 0)x\(tab?.viewportHeight ?? 0)")
            Text("tabs: \(model.tabs.count)")
            Text("events: \(model.eventCount)")
            Spacer()
            if let error = model.statusError {
                Text(error.message)
                    .foregroundStyle(.red)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
        }
        .font(.caption)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
    }
}

@main
struct ZipShellApp: App {
    @StateObject private var model = BrowserModel()

    init() {
        if CommandLine.arguments.contains("--check") {
            Self.runCheck()
        }
    }

    var body: some Scene {
        WindowGroup("Zip") {
            BrowserWindowView(model: model)
                .onAppear { model.start() }
        }
    }

    /// Headless check for the build script. Starts the browser model, waits
    /// for the home page and exits.
    @MainActor
    private static func runCheck() {
        let model = BrowserModel()
        model.start()
        let deadline = Date().addingTimeInterval(10)
        while Date() < deadline {
            if let tab = model.selectedTab, tab.lifecycle == ZIP_LIFECYCLE_COMPLETE {
                break
            }
            if model.statusError != nil {
                break
            }
            RunLoop.main.run(until: Date().addingTimeInterval(0.1))
        }
        let firstID = model.selectedTab?.id
        let homeOK = model.statusError == nil && model.selectedTab?.lifecycle == ZIP_LIFECYCLE_COMPLETE
        model.newTab()
        let secondDeadline = Date().addingTimeInterval(10)
        while Date() < secondDeadline {
            if model.selectedTab?.lifecycle == ZIP_LIFECYCLE_COMPLETE || model.statusError != nil {
                break
            }
            RunLoop.main.run(until: Date().addingTimeInterval(0.1))
        }
        let secondID = model.selectedTab?.id
        let twoTabs = model.tabs.count == 2 && secondID != nil && secondID != firstID
        if let firstID { model.selectTab(id: firstID) }
        let switched = model.selectedTabID == firstID
        if let secondID { model.closeTab(id: secondID) }
        let closed = model.tabs.count == 1 && model.selectedTabID == firstID
        let tab = model.selectedTab
        print("tabs \(model.tabs.count)")
        print("two tabs \(twoTabs)")
        print("tab switch \(switched)")
        print("tab close \(closed)")
        print("lifecycle \(tab?.lifecycleLabel ?? "none")")
        print("title \(tab?.pageTitle ?? "")")
        print("viewport \(tab?.viewportWidth ?? 0)x\(tab?.viewportHeight ?? 0)")
        print("events \(model.eventCount)")
        print("url \(tab?.committedURL ?? "")")
        print("frame \(tab?.frameInfo ?? "none")")
        if let error = model.statusError {
            print("error \(error.message)")
        }
        let ok =
            model.statusError == nil && homeOK && twoTabs && switched && closed
            && model.tabs.count == 1
        exit(ok ? 0 : 2)
    }
}
