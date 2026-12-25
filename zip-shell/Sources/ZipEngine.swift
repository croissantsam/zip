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

    /// Sends one pointer move in CSS pixels of the page viewport.
    func pointerMove(page: UInt64, x: Float, y: Float) throws -> Bool {
        var work: UInt8 = 0
        let status = zip_engine_pointer_move(handle, page, x, y, &work)
        guard status == ZIP_STATUS_OK else { throw failure(status) }
        return work != 0
    }

    /// Sends one pointer press in CSS pixels of the page viewport.
    func pointerPress(page: UInt64, x: Float, y: Float, button: Int32) throws -> Bool {
        var work: UInt8 = 0
        let status = zip_engine_pointer_press(handle, page, x, y, button, &work)
        guard status == ZIP_STATUS_OK else { throw failure(status) }
        return work != 0
    }

    /// Sends one pointer release in CSS pixels of the page viewport.
    func pointerRelease(page: UInt64, x: Float, y: Float, button: Int32) throws -> Bool {
        var work: UInt8 = 0
        let status = zip_engine_pointer_release(handle, page, x, y, button, &work)
        guard status == ZIP_STATUS_OK else { throw failure(status) }
        return work != 0
    }

    /// Sends one key press with a DOM key name and code.
    func keyPress(page: UInt64, key: String, code: String, repeatKey: Bool) throws -> Bool {
        var work: UInt8 = 0
        let status = key.withCString { keyPtr in
            code.withCString { codePtr in
                zip_engine_key_press(handle, page, keyPtr, codePtr, repeatKey ? 1 : 0, &work)
            }
        }
        guard status == ZIP_STATUS_OK else { throw failure(status) }
        return work != 0
    }

    /// Sends one key release with a DOM key name and code.
    func keyRelease(page: UInt64, key: String, code: String) throws -> Bool {
        var work: UInt8 = 0
        let status = key.withCString { keyPtr in
            code.withCString { codePtr in
                zip_engine_key_release(handle, page, keyPtr, codePtr, &work)
            }
        }
        guard status == ZIP_STATUS_OK else { throw failure(status) }
        return work != 0
    }

    /// Runs one bounded turn of the page script realm. Returns true when the
    /// turn did work, so the page should be copied again.
    func tickPage(page: UInt64) -> Bool {
        var work: UInt8 = 0
        guard zip_engine_tick_page(handle, page, &work) == ZIP_STATUS_OK else { return false }
        return work != 0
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

    /// Stores the screen list of the host for the engine.
    func setScreens(_ screens: [ZipScreen]) throws {
        let status = screens.withUnsafeBufferPointer { buffer in
            zip_engine_set_screens(handle, buffer.baseAddress, buffer.count)
        }
        guard status == ZIP_STATUS_OK else { throw failure(status) }
    }

    /// Reads the window bounds that a page's scripts asked for, or nil.
    func pageWindowGeometry(page: UInt64) -> ZipWindowGeometry? {
        var geometry = ZipWindowGeometry()
        guard zip_engine_page_window_geometry(handle, page, &geometry) == ZIP_STATUS_OK,
            geometry.present != 0
        else { return nil }
        return geometry
    }

    /// Reports the real window bounds of a page to the engine.
    func setPageWindowGeometry(page: UInt64, geometry: ZipWindowGeometry) throws {
        var value = geometry
        let status = zip_engine_set_page_window_geometry(handle, page, &value)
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
