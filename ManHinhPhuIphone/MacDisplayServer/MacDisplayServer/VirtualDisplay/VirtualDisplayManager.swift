//
//  VirtualDisplayManager.swift
//  MacDisplayServer
//

import Combine
import CoreGraphics
import Foundation

@MainActor
final class VirtualDisplayManager: ObservableObject {
    @Published private(set) var isDisplayActive: Bool = false
    @Published private(set) var activeDisplayID: CGDirectDisplayID = kCGNullDirectDisplay
    @Published private(set) var lastError: String?

    @Published var selectedPreset: DisplayPreset = .defaultPreset
    @Published var isHiDPIEnabled: Bool = true

    private var virtualDisplay: CGVirtualDisplay?
    private let displayQueue = DispatchQueue(
        label: "com.trunglnm.MacDisplayServer.virtualDisplay",
        qos: .userInteractive
    )

    func toggleDisplay() {
        if isDisplayActive {
            stopDisplay()
        } else {
            startDisplay()
        }
    }

    func startDisplay() {
        stopDisplay()
        lastError = nil

        let preset = selectedPreset
        let descriptor = CGVirtualDisplayDescriptor()
        descriptor.name = "iPhone Wired Display"
        descriptor.maxPixelsWide = preset.width
        descriptor.maxPixelsHigh = preset.height
        descriptor.sizeInMillimeters = preset.sizeInMillimeters
        descriptor.productID = 0x1001
        descriptor.vendorID = 0x1234
        descriptor.serialNum = 0x0001
        descriptor.queue = displayQueue

        // Standard sRGB / Rec.709 color primaries
        descriptor.redPrimary = CGPoint(x: 0.6400, y: 0.3300)
        descriptor.greenPrimary = CGPoint(x: 0.3000, y: 0.6000)
        descriptor.bluePrimary = CGPoint(x: 0.1500, y: 0.0600)
        descriptor.whitePoint = CGPoint(x: 0.3127, y: 0.3290)

        descriptor.terminationHandler = { [weak self] _, _ in
            Task { @MainActor [weak self] in
                self?.virtualDisplay = nil
                self?.isDisplayActive = false
                self?.activeDisplayID = kCGNullDirectDisplay
            }
        }

        guard let display = CGVirtualDisplay(descriptor: descriptor) else {
            lastError = "Không thể khởi tạo CGVirtualDisplay."
            return
        }

        let settings = buildSettings(for: preset, hiDPI: isHiDPIEnabled)
        guard display.apply(settings) else {
            lastError = "Không thể áp dụng cấu hình độ phân giải \(preset.resolutionLabel)."
            return
        }

        ensureExtendedDisplayMode(for: display.displayID)

        self.virtualDisplay = display
        self.activeDisplayID = display.displayID
        self.isDisplayActive = true
    }

    func stopDisplay() {
        virtualDisplay = nil
        isDisplayActive = false
        activeDisplayID = kCGNullDirectDisplay
    }

    func updateResolution(preset: DisplayPreset) {
        selectedPreset = preset
        guard isDisplayActive else { return }
        startDisplay()
    }

    func updateHiDPI(_ enabled: Bool) {
        isHiDPIEnabled = enabled
        guard isDisplayActive, let display = virtualDisplay else { return }

        let settings = buildSettings(for: selectedPreset, hiDPI: enabled)
        if !display.apply(settings) {
            lastError = "Không thể cập nhật chế độ HiDPI."
        } else {
            ensureExtendedDisplayMode(for: display.displayID)
        }
    }

    private func buildSettings(for preset: DisplayPreset, hiDPI: Bool) -> CGVirtualDisplaySettings {
        let settings = CGVirtualDisplaySettings()
        settings.hiDPI = hiDPI ? 1 : 0

        var modes: [CGVirtualDisplayMode] = []
        if hiDPI {
            // Logical 2x mode paired with full native resolution so macOS renders crisp HiDPI
            let logicalWidth = max(preset.width / 2, 640)
            let logicalHeight = max(preset.height / 2, 360)
            modes.append(
                CGVirtualDisplayMode(
                    width: logicalWidth,
                    height: logicalHeight,
                    refreshRate: preset.refreshRate
                )
            )
        }

        modes.append(
            CGVirtualDisplayMode(
                width: preset.width,
                height: preset.height,
                refreshRate: preset.refreshRate
            )
        )

        settings.modes = modes
        return settings
    }

    /// Explicitly ensure the virtual display runs in Extended Display mode (not mirrored).
    private func ensureExtendedDisplayMode(for displayID: CGDirectDisplayID) {
        guard displayID != kCGNullDirectDisplay else { return }
        guard CGDisplayIsInMirrorSet(displayID) != 0 else { return }

        var config: CGDisplayConfigRef?
        guard CGBeginDisplayConfiguration(&config) == .success, let config else { return }
        CGConfigureDisplayMirrorOfDisplay(config, displayID, kCGNullDirectDisplay)
        CGCompleteDisplayConfiguration(config, .forSession)
    }
}
