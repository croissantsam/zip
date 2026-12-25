import AppKit
import CZip
import CoreGraphics
import CoreText
import Foundation
import SwiftUI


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
    /// The window bounds last applied or reported for the selected tab.
    private var syncedWindowGeometry: ZipWindowGeometry?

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
            publishScreens()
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

    /// Sends one page pointer event in CSS pixels of the page view.
    func pointerEvent(kind: String, x: CGFloat, y: CGFloat, button: Int) {
        guard let engine, let index = selectedIndex else { return }
        do {
            let page = tabs[index].id
            let work: Bool
            switch kind {
            case "press":
                work = try engine.pointerPress(
                    page: page, x: Float(x), y: Float(y), button: Int32(button))
            case "release":
                work = try engine.pointerRelease(
                    page: page, x: Float(x), y: Float(y), button: Int32(button))
            default:
                work = try engine.pointerMove(page: page, x: Float(x), y: Float(y))
            }
            error = nil
            if work { refreshFrame(page: page) }
            refreshTab(page: page)
        } catch let error as ZipError {
            self.error = error
        } catch {
            self.error = ZipError(status: ZIP_STATUS_INTERNAL_ERROR, message: "\(error)")
        }
    }

    /// Sends one page key event from the focused page canvas.
    func keyEvent(down: Bool, key: String, code: String, repeatKey: Bool) {
        guard let engine, let index = selectedIndex else { return }
        do {
            let page = tabs[index].id
            let work = down
                ? try engine.keyPress(page: page, key: key, code: code, repeatKey: repeatKey)
                : try engine.keyRelease(page: page, key: key, code: code)
            error = nil
            if work { refreshFrame(page: page) }
            refreshTab(page: page)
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
        // Run the live realm of every tab: timers and network responses of a
        // page run on its own turn, and a turn that changed anything asks for
        // a fresh frame.
        for id in tabs.map(\.id) where engine.tickPage(page: id) {
            refreshFrame(page: id)
        }
        if let id = selectedTabID {
            refreshTab(page: id)
        }
        updateDockBadge()
        if let id = selectedTabID {
            syncWindow(page: id)
        }
    }

    /// Sends the macOS screen list to the engine, so pages read real screens.
    private func publishScreens() {
        guard let engine else { return }
        let nsScreens = NSScreen.screens
        guard let primary = nsScreens.first else { return }
        let mainHeight = primary.frame.maxY
        var screens: [ZipScreen] = []
        var labels: [UnsafeMutablePointer<CChar>] = []
        defer { for label in labels { free(label) } }
        for (index, screen) in nsScreens.enumerated() {
            var record = ZipScreen()
            record.id = UInt64(index + 1)
            record.left = Int32(screen.frame.origin.x)
            record.top = Int32(mainHeight - screen.frame.maxY)
            record.width = UInt32(max(screen.frame.width, 0))
            record.height = UInt32(max(screen.frame.height, 0))
            record.avail_left = Int32(screen.visibleFrame.origin.x)
            record.avail_top = Int32(mainHeight - screen.visibleFrame.maxY)
            record.avail_width = UInt32(max(screen.visibleFrame.width, 0))
            record.avail_height = UInt32(max(screen.visibleFrame.height, 0))
            record.is_primary = screen == primary ? 1 : 0
            record.device_pixel_ratio = Float(screen.backingScaleFactor)
            if let copied = screen.localizedName.withCString({ strdup($0) }) {
                labels.append(copied)
                record.label = UnsafePointer(copied)
            }
            screens.append(record)
        }
        do {
            try engine.setScreens(screens)
        } catch {
            // A rejected screen list leaves the page-side default screen.
        }
    }

    /// Applies the bounds a page asked for to the window, and reports the real
    /// window frame back to the engine.
    private func syncWindow(page: UInt64) {
        guard let engine, let window = mainWindow() else { return }
        if let requested = engine.pageWindowGeometry(page: page),
            !Self.sameGeometry(requested, syncedWindowGeometry)
        {
            applyWindowGeometry(requested, to: window)
            syncedWindowGeometry = requested
        }
        let actual = Self.windowGeometry(of: window)
        if !Self.sameGeometry(actual, syncedWindowGeometry) {
            syncedWindowGeometry = actual
            do {
                try engine.setPageWindowGeometry(page: page, geometry: actual)
            } catch {
                // The page keeps its last bounds when the host cannot report.
            }
        }
    }

    /// Returns the main browser window.
    private func mainWindow() -> NSWindow? {
        NSApp.windows.first { $0.isVisible && $0.styleMask.contains(.titled) && !$0.isSheet }
    }

    /// Applies bounds in desktop pixels (top-left origin) to an AppKit window.
    private func applyWindowGeometry(_ geometry: ZipWindowGeometry, to window: NSWindow) {
        let mainHeight = NSScreen.screens.first?.frame.maxY ?? 0
        if geometry.outer_width > 0 && geometry.outer_height > 0 {
            let height = CGFloat(geometry.outer_height)
            let frame = NSRect(
                x: CGFloat(geometry.left),
                y: mainHeight - CGFloat(geometry.top) - height,
                width: CGFloat(geometry.outer_width),
                height: height)
            window.setFrame(frame, display: true)
        }
        window.level = geometry.always_on_top != 0 ? .floating : .normal
    }

    /// Reads the real bounds of a window in desktop pixels (top-left origin).
    private static func windowGeometry(of window: NSWindow) -> ZipWindowGeometry {
        let frame = window.frame
        let mainHeight = NSScreen.screens.first?.frame.maxY ?? 0
        let left = frame.minX
        let top = mainHeight - frame.maxY
        let centerX = left + frame.width / 2
        let centerY = top + frame.height / 2
        var screenId: UInt64 = 1
        for (index, screen) in NSScreen.screens.enumerated() {
            let screenLeft = screen.frame.minX
            let screenTop = mainHeight - screen.frame.maxY
            if centerX >= screenLeft && centerX < screenLeft + screen.frame.width
                && centerY >= screenTop && centerY < screenTop + screen.frame.height
            {
                screenId = UInt64(index + 1)
                break
            }
        }
        let content = window.contentRect(forFrameRect: frame)
        var geometry = ZipWindowGeometry()
        geometry.screen_id = screenId
        geometry.left = Int32(left)
        geometry.top = Int32(top)
        geometry.outer_width = UInt32(max(frame.width, 0))
        geometry.outer_height = UInt32(max(frame.height, 0))
        geometry.inner_width = UInt32(max(content.width, 0))
        geometry.inner_height = UInt32(max(content.height, 0))
        geometry.always_on_top = window.level == .floating ? 1 : 0
        geometry.present = 1
        return geometry
    }

    /// Compares two window geometries field by field.
    private static func sameGeometry(_ left: ZipWindowGeometry, _ right: ZipWindowGeometry?) -> Bool {
        guard let right else { return false }
        return left.screen_id == right.screen_id
            && left.left == right.left && left.top == right.top
            && left.outer_width == right.outer_width && left.outer_height == right.outer_height
            && left.inner_width == right.inner_width && left.inner_height == right.inner_height
            && left.always_on_top == right.always_on_top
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
