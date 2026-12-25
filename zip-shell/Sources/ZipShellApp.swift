import CZip
import Foundation
import SwiftUI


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
