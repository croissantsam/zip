import AppKit
import SwiftUI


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
                PageInputView(
                    frame: frame,
                    scale: ratio,
                    onPointer: { kind, x, y, button in
                        model.pointerEvent(kind: kind, x: x, y: y, button: button)
                    },
                    onKey: { down, key, code, repeatKey in
                        model.keyEvent(down: down, key: key, code: code, repeatKey: repeatKey)
                    })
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
