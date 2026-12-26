//
//  StreamCoordinator.swift
//  MacDisplayServer
//

import Combine
import CoreMedia
import Foundation

@MainActor
final class StreamCoordinator: ObservableObject {
    let displayManager = VirtualDisplayManager()
    let captureManager = ScreenCaptureManager()
    let usbMonitor = USBConnectionMonitor()
    let usbTransport = USBMuxTransport()

    private let encoder = H264HardwareEncoder()
    private let mouseInjector = MouseInputInjector()
    private nonisolated(unsafe) var activeDisplayIDForInput: CGDirectDisplayID = kCGNullDirectDisplay

    init() {
        wirePipeline()
        usbTransport.start()
    }

    func toggleVirtualDisplayAndStream() {
        if displayManager.isDisplayActive {
            stopAll()
        } else {
            startAll()
        }
    }

    func startAll() {
        displayManager.startDisplay()
        guard displayManager.isDisplayActive else { return }

        let preset = displayManager.selectedPreset
        let displayID = displayManager.activeDisplayID
        activeDisplayIDForInput = displayID
        Task {
            // Brief delay so WindowServer registers the new CGVirtualDisplay in SCShareableContent
            try? await Task.sleep(nanoseconds: 250_000_000)
            await captureManager.startCapture(
                displayID: displayID,
                width: preset.width,
                height: preset.height
            )
        }
    }

    func stopAll() {
        activeDisplayIDForInput = kCGNullDirectDisplay
        mouseInjector.reset()
        Task {
            await captureManager.stopCapture()
            encoder.invalidate()
            displayManager.stopDisplay()
        }
    }

    func updateResolution(preset: DisplayPreset) {
        let wasActive = displayManager.isDisplayActive
        displayManager.updateResolution(preset: preset)
        guard wasActive else { return }

        let displayID = displayManager.activeDisplayID
        activeDisplayIDForInput = displayID
        Task {
            await captureManager.stopCapture()
            encoder.invalidate()
            try? await Task.sleep(nanoseconds: 250_000_000)
            await captureManager.startCapture(
                displayID: displayID,
                width: preset.width,
                height: preset.height
            )
        }
    }

    private func wirePipeline() {
        captureManager.onPixelBuffer = { [weak self] pixelBuffer, pts in
            self?.encoder.encode(pixelBuffer: pixelBuffer, presentationTime: pts)
        }

        encoder.onConfigReady = { [weak self] sps, pps, width, height in
            self?.usbTransport.sendVideoConfig(sps: sps, pps: pps, width: width, height: height)
        }

        encoder.onFrameEncoded = { [weak self] frame in
            self?.usbTransport.sendVideoFrame(frame)
        }

        usbTransport.onTouchEvent = { [weak self] touch in
            guard let self else { return }
            self.mouseInjector.injectTouch(touch, on: self.activeDisplayIDForInput)
        }
    }
}
