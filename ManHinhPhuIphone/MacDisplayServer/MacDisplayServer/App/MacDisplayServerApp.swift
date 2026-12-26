//
//  MacDisplayServerApp.swift
//  MacDisplayServer
//

import SwiftUI

@main
struct MacDisplayServerApp: App {
    @StateObject private var coordinator = StreamCoordinator()

    var body: some Scene {
        MenuBarExtra {
            MenuBarView(
                coordinator: coordinator,
                displayManager: coordinator.displayManager,
                captureManager: coordinator.captureManager,
                usbMonitor: coordinator.usbMonitor,
                usbTransport: coordinator.usbTransport
            )
        } label: {
            Image(systemName: coordinator.displayManager.isDisplayActive ? "display.2" : "display")
        }
        .menuBarExtraStyle(.window)
    }
}
