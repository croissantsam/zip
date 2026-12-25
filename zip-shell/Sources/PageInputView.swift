import AppKit
import CoreGraphics
import SwiftUI

/// The page canvas: it draws the rendered page at CSS pixel size and sends
/// pointer and key events to the browser model.
final class PageCanvasView: NSView {
    var image: CGImage? {
        didSet { needsDisplay = true }
    }
    var onPointer: ((String, CGFloat, CGFloat, Int) -> Void)?
    var onKey: ((Bool, String, String, Bool) -> Void)?

    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }

    override func draw(_ dirtyRect: NSRect) {
        guard let image, let context = NSGraphicsContext.current?.cgContext else { return }
        context.setShouldAntialias(false)
        context.interpolationQuality = .none
        let rect = bounds
        context.translateBy(x: 0, y: rect.height)
        context.scaleBy(x: 1, y: -1)
        context.draw(image, in: CGRect(x: 0, y: 0, width: rect.width, height: rect.height))
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        window?.acceptsMouseMovedEvents = true
    }

    private func point(_ event: NSEvent) -> (CGFloat, CGFloat) {
        let location = convert(event.locationInWindow, from: nil)
        return (location.x, location.y)
    }

    override func mouseDown(with event: NSEvent) {
        window?.makeFirstResponder(self)
        let (x, y) = point(event)
        onPointer?("press", x, y, event.buttonNumber == 0 ? 0 : 2)
    }

    override func mouseUp(with event: NSEvent) {
        let (x, y) = point(event)
        onPointer?("release", x, y, event.buttonNumber == 0 ? 0 : 2)
    }

    override func mouseMoved(with event: NSEvent) {
        let (x, y) = point(event)
        onPointer?("move", x, y, 0)
    }

    override func mouseDragged(with event: NSEvent) {
        let (x, y) = point(event)
        onPointer?("move", x, y, 0)
    }

    override func keyDown(with event: NSEvent) {
        if event.modifierFlags.contains(.command) || event.modifierFlags.contains(.control) {
            super.keyDown(with: event)
            return
        }
        onKey?(true, Self.keyName(event), Self.keyCode(event), event.isARepeat)
    }

    override func keyUp(with event: NSEvent) {
        if event.modifierFlags.contains(.command) || event.modifierFlags.contains(.control) {
            super.keyUp(with: event)
            return
        }
        onKey?(false, Self.keyName(event), Self.keyCode(event), false)
    }

    private static func keyName(_ event: NSEvent) -> String {
        switch event.keyCode {
        case 36, 76: return "Enter"
        case 48: return "Tab"
        case 51: return "Backspace"
        case 53: return "Escape"
        case 123: return "ArrowLeft"
        case 124: return "ArrowRight"
        case 125: return "ArrowDown"
        case 126: return "ArrowUp"
        default:
            let text = event.characters ?? event.charactersIgnoringModifiers ?? ""
            if text.isEmpty {
                return event.charactersIgnoringModifiers ?? "Unidentified"
            }
            return text.count == 1 ? text : String(text.prefix(1))
        }
    }

    private static func keyCode(_ event: NSEvent) -> String {
        switch event.keyCode {
        case 36, 76: return "Enter"
        case 48: return "Tab"
        case 51: return "Backspace"
        case 53: return "Escape"
        case 123: return "ArrowLeft"
        case 124: return "ArrowRight"
        case 125: return "ArrowDown"
        case 126: return "ArrowUp"
        default:
            let text = event.charactersIgnoringModifiers ?? ""
            guard text.count == 1, let scalar = text.unicodeScalars.first else { return "" }
            if scalar.value >= 97 && scalar.value <= 122 {
                return "Key" + String(Character(scalar)).uppercased()
            }
            if scalar.value >= 65 && scalar.value <= 90 {
                return "Key" + String(Character(scalar))
            }
            if scalar.value >= 48 && scalar.value <= 57 {
                return "Digit" + String(Character(scalar))
            }
            return ""
        }
    }
}

/// A scroll view over one page canvas. The document view is sized in CSS
/// pixels, so mouse coordinates reach the engine without a scale step.
struct PageInputView: NSViewRepresentable {
    let frame: CGImage
    let scale: CGFloat
    let onPointer: (String, CGFloat, CGFloat, Int) -> Void
    let onKey: (Bool, String, String, Bool) -> Void

    final class Coordinator {
        var parent: PageInputView
        weak var canvas: PageCanvasView?

        init(_ parent: PageInputView) {
            self.parent = parent
        }
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.hasHorizontalScroller = false
        scroll.drawsBackground = true
        scroll.backgroundColor = .textBackgroundColor
        scroll.autohidesScrollers = true
        let canvas = PageCanvasView()
        canvas.onPointer = { [weak coordinator = context.coordinator] kind, x, y, button in
            coordinator?.parent.onPointer(kind, x, y, button)
        }
        canvas.onKey = { [weak coordinator = context.coordinator] down, key, code, repeatKey in
            coordinator?.parent.onKey(down, key, code, repeatKey)
        }
        scroll.documentView = canvas
        context.coordinator.canvas = canvas
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        context.coordinator.parent = self
        guard let canvas = context.coordinator.canvas else { return }
        canvas.image = frame
        let ratio = max(scale, 1)
        let size = NSSize(width: CGFloat(frame.width) / ratio, height: CGFloat(frame.height) / ratio)
        if canvas.frame.size != size {
            canvas.setFrameSize(size)
        }
    }
}
