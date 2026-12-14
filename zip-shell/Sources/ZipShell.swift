import CZip
import CoreGraphics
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

    func navigate(page: UInt64, to url: String) throws {
        var navigation: UInt64 = 0
        let status = zip_engine_navigate(handle, page, url, &navigation)
        guard status == ZIP_STATUS_OK else { throw failure(status) }
    }

    func setViewport(page: UInt64, width: UInt32, height: UInt32) throws {
        let status = zip_engine_set_viewport(handle, page, width, height)
        guard status == ZIP_STATUS_OK else { throw failure(status) }
    }

    /// Returns the next event, or nil when the queue is empty.
    func poll() -> ZipEvent? {
        var event = ZipEvent()
        guard zip_engine_poll_event(handle, &event) == ZIP_STATUS_OK else { return nil }
        return event.kind == ZIP_EVENT_NONE ? nil : event
    }

    func state(page: UInt64) -> ZipPageState? {
        var state = ZipPageState()
        guard zip_engine_page_state(handle, page, &state) == ZIP_STATUS_OK else { return nil }
        return state
    }

    func pageURL(page: UInt64) -> String {
        var length = 0
        guard zip_engine_copy_page_url(handle, page, nil, 0, &length) == ZIP_STATUS_BUFFER_TOO_SMALL
        else { return "" }
        var buffer = [CChar](repeating: 0, count: length + 1)
        guard zip_engine_copy_page_url(handle, page, &buffer, buffer.count, &length) == ZIP_STATUS_OK
        else { return "" }
        return String(cString: buffer)
    }

    func pageTitle(page: UInt64) -> String {
        var length = 0
        guard zip_engine_copy_page_title(handle, page, nil, 0, &length) == ZIP_STATUS_BUFFER_TOO_SMALL
        else { return "" }
        var buffer = [CChar](repeating: 0, count: length + 1)
        guard zip_engine_copy_page_title(handle, page, &buffer, buffer.count, &length) == ZIP_STATUS_OK
        else { return "" }
        return String(cString: buffer)
    }

    /// Returns the rendered page at the page viewport size, or nil.
    func pageFrame(page: UInt64) -> ZipFrame? {
        var width: UInt32 = 0
        var height: UInt32 = 0
        var length = 0
        guard zip_engine_copy_page_pixels(
            handle, page, nil, 0, &width, &height, &length) == ZIP_STATUS_BUFFER_TOO_SMALL,
            length > 0
        else { return nil }
        var pixels = [UInt8](repeating: 0, count: length)
        guard zip_engine_copy_page_pixels(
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

/// The only object that calls the engine. Window state maps to a context and
/// a page; the engine keeps no browser UI state.
@MainActor
final class BrowserModel: ObservableObject {
    /// The first pass of the WPT reftest suite, as a data URL. The engine
    /// paints the 100 by 100 black box and the page has no text.
    static let startURL =
        "data:text/html,<title>animation-duration-infinite</title>"
        + "<style>div{width:100px;height:100px;background-color:black;"
        + "animation-name:slide;animation-duration:calc(infinity*1s)}"
        + "@keyframes slide{to{margin-left:100px}}</style><div></div>"

    @Published var addressText = BrowserModel.startURL
    @Published private(set) var committedURL = ""
    @Published private(set) var pageTitle = ""
    @Published private(set) var lifecycle: ZipDocumentLifecycle = ZIP_LIFECYCLE_EMPTY
    @Published private(set) var viewportWidth: UInt32 = 0
    @Published private(set) var viewportHeight: UInt32 = 0
    @Published private(set) var eventCount = 0
    @Published private(set) var error: ZipError?
    @Published private(set) var frame: CGImage?
    @Published private(set) var frameInfo = "none"

    private var engine: ZipEngine?
    private var context: UInt64 = 0
    private var page: UInt64 = 0
    private var timer: Timer?

    var lifecycleLabel: String {
        if lifecycle == ZIP_LIFECYCLE_EMPTY { return "empty" }
        if lifecycle == ZIP_LIFECYCLE_LOADING { return "loading" }
        if lifecycle == ZIP_LIFECYCLE_INTERACTIVE { return "interactive" }
        if lifecycle == ZIP_LIFECYCLE_COMPLETE { return "complete" }
        return "unknown"
    }

    func start() {
        guard engine == nil else { return }
        do {
            let engine = try ZipEngine()
            context = try engine.createContext()
            page = try engine.createPage(context: context, width: 900, height: 560)
            self.engine = engine
            trySelf(Self.startURL)
            startPolling()
        } catch let error as ZipError {
            self.error = error
        } catch {
            self.error = ZipError(status: ZIP_STATUS_INTERNAL_ERROR, message: "\(error)")
        }
    }

    func navigateToAddress() {
        trySelf(addressText)
    }

    func setViewport(size: CGSize) {
        guard let engine, page != 0 else { return }
        let width = UInt32(max(size.width.rounded(), 1))
        let height = UInt32(max(size.height.rounded(), 1))
        guard width != viewportWidth || height != viewportHeight else { return }
        do {
            try engine.setViewport(page: page, width: width, height: height)
            error = nil
            refreshFrame()
        } catch let error as ZipError {
            self.error = error
        } catch {
            self.error = ZipError(status: ZIP_STATUS_INTERNAL_ERROR, message: "\(error)")
        }
    }

    private func trySelf(_ url: String) {
        guard let engine, page != 0 else { return }
        addressText = url
        do {
            try engine.navigate(page: page, to: url)
            error = nil
        } catch let error as ZipError {
            self.error = error
        } catch {
            self.error = ZipError(status: ZIP_STATUS_INTERNAL_ERROR, message: "\(error)")
        }
        refresh()
        refreshFrame()
    }

    /// Copies the rendered page and turns it into an image for the window.
    private func refreshFrame() {
        guard let engine, page != 0, let snapshot = engine.pageFrame(page: page) else {
            frame = nil
            frameInfo = "none"
            return
        }
        self.frame = Self.makeImage(snapshot)
        var painted = 0
        for index in stride(from: 0, to: snapshot.pixels.count - 3, by: 4)
        where snapshot.pixels[index] != 255 || snapshot.pixels[index + 1] != 255
            || snapshot.pixels[index + 2] != 255 {
            painted += 1
        }
        frameInfo = "\(snapshot.width)x\(snapshot.height) painted \(painted)"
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
            if event.kind == ZIP_EVENT_NAVIGATION_COMMITTED {
                committedURL = engine.pageURL(page: page)
                pageTitle = engine.pageTitle(page: page)
            }
            if event.kind == ZIP_EVENT_VIEWPORT_CHANGED {
                viewportWidth = event.viewport_width
                viewportHeight = event.viewport_height
            }
            if event.kind == ZIP_EVENT_NAVIGATION_FINISHED {
                refreshFrame()
            }
        }
        refresh()
    }

    private func refresh() {
        guard let engine, let state = engine.state(page: page) else { return }
        lifecycle = state.lifecycle
        viewportWidth = state.viewport_width
        viewportHeight = state.viewport_height
        if committedURL.isEmpty {
            committedURL = engine.pageURL(page: page)
        }
        let title = engine.pageTitle(page: page)
        if title != pageTitle {
            pageTitle = title
        }
    }
}

struct BrowserWindowView: View {
    @ObservedObject var model: BrowserModel

    var body: some View {
        VStack(spacing: 0) {
            addressBar
            Divider()
            pageArea
            Divider()
            statusBar
        }
        .frame(minWidth: 720, minHeight: 480)
    }

    private var addressBar: some View {
        HStack(spacing: 8) {
            Image(systemName: "globe")
            TextField("URL", text: $model.addressText)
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
            if let frame = model.frame {
                Image(decorative: frame, scale: 1)
                    .resizable()
                    .interpolation(.none)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            } else {
                placeholder
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(
            GeometryReader { proxy in
                Color.clear
                    .onAppear { model.setViewport(size: proxy.size) }
                    .onChange(of: proxy.size) { _, size in model.setViewport(size: size) }
            }
        )
    }

    private var placeholder: some View {
        VStack(spacing: 10) {
                Image(systemName: "doc.richtext")
                    .font(.system(size: 44))
                    .foregroundStyle(.secondary)
                Text(model.pageTitle.isEmpty ? "Untitled page" : model.pageTitle)
                    .font(.largeTitle.weight(.semibold))
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .textSelection(.enabled)
                    .padding(.horizontal, 40)
                Text("Page title read from the engine.")
                    .font(.callout)
                    .foregroundStyle(.secondary)
                Text(model.committedURL)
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
        HStack(spacing: 16) {
            Text("lifecycle: \(model.lifecycleLabel)")
            Text("viewport: \(model.viewportWidth)x\(model.viewportHeight)")
            Text("events: \(model.eventCount)")
            Spacer()
            if let error = model.error {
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

    /// Headless check for the build script. Starts the browser model, lets the
    /// event poll run, prints the engine state and exits.
    @MainActor
    private static func runCheck() {
        let model = BrowserModel()
        model.start()
        RunLoop.main.run(until: Date().addingTimeInterval(0.6))
        print("lifecycle \(model.lifecycleLabel)")
        print("title \(model.pageTitle)")
        print("viewport \(model.viewportWidth)x\(model.viewportHeight)")
        print("events \(model.eventCount)")
        print("url \(model.committedURL)")
        print("frame \(model.frameInfo)")
        if let error = model.error {
            print("error \(error.message)")
        }
        let ok = model.error == nil && model.lifecycle == ZIP_LIFECYCLE_COMPLETE
        exit(ok ? 0 : 2)
    }
}
