import CZip
import Foundation
import SwiftUI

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
    static let startURL =
        "data:text/html,<title>Hello from Zip</title><h1>Hello from Zip</h1>"
        + "<p>This page came from a data URL.</p>"

    @Published var addressText = BrowserModel.startURL
    @Published private(set) var committedURL = ""
    @Published private(set) var pageTitle = ""
    @Published private(set) var lifecycle: ZipDocumentLifecycle = ZIP_LIFECYCLE_EMPTY
    @Published private(set) var viewportWidth: UInt32 = 0
    @Published private(set) var viewportHeight: UInt32 = 0
    @Published private(set) var eventCount = 0
    @Published private(set) var error: ZipError?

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
        ZStack {
            Color(nsColor: .textBackgroundColor)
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
                Text("Page title read from the engine. No paint yet.")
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
        if let error = model.error {
            print("error \(error.message)")
        }
        let ok = model.error == nil && model.lifecycle == ZIP_LIFECYCLE_COMPLETE
        exit(ok ? 0 : 2)
    }
}
