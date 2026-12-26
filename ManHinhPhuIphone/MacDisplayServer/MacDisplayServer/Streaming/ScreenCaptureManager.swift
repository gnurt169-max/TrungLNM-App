//
//  ScreenCaptureManager.swift
//  MacDisplayServer
//

import Combine
import CoreGraphics
import CoreMedia
import Foundation
import ScreenCaptureKit

@MainActor
final class ScreenCaptureManager: NSObject, ObservableObject {
    @Published private(set) var isCapturing: Bool = false
    @Published private(set) var lastCaptureError: String?
    @Published var showsCursor: Bool = false

    private var stream: SCStream?
    private let videoOutputQueue = DispatchQueue(
        label: "com.trunglnm.MacDisplayServer.scVideoOutput",
        qos: .userInteractive
    )

    nonisolated(unsafe) var onPixelBuffer: ((_ pixelBuffer: CVPixelBuffer, _ pts: CMTime) -> Void)?

    func startCapture(displayID: CGDirectDisplayID, width: UInt32, height: UInt32) async {
        await stopCapture()
        lastCaptureError = nil

        guard displayID != kCGNullDirectDisplay else {
            lastCaptureError = "Chưa có màn hình ảo hoạt động."
            return
        }

        do {
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
            guard let targetDisplay = content.displays.first(where: { $0.displayID == displayID }) else {
                lastCaptureError = "Không tìm thấy CGVirtualDisplay (ID: \(displayID)) trong ScreenCaptureKit."
                return
            }

            let filter = SCContentFilter(display: targetDisplay, excludingWindows: [])
            let config = SCStreamConfiguration()
            config.width = Int(width)
            config.height = Int(height)
            config.minimumFrameInterval = CMTime(value: 1, timescale: 60)
            config.pixelFormat = kCVPixelFormatType_32BGRA
            config.queueDepth = 3
            config.showsCursor = showsCursor

            let newStream = SCStream(filter: filter, configuration: config, delegate: self)
            try newStream.addStreamOutput(self, type: .screen, sampleHandlerQueue: videoOutputQueue)
            try await newStream.startCapture()

            self.stream = newStream
            self.isCapturing = true
        } catch {
            lastCaptureError = "Lỗi ScreenCaptureKit: \(error.localizedDescription)"
            isCapturing = false
        }
    }

    func stopCapture() async {
        guard let existing = stream else {
            isCapturing = false
            return
        }
        stream = nil
        isCapturing = false
        try? await existing.stopCapture()
    }

    func updateCursorVisibility(_ show: Bool) async {
        showsCursor = show
        guard let stream else { return }
        let config = SCStreamConfiguration()
        config.showsCursor = show
        try? await stream.updateConfiguration(config)
    }
}

extension ScreenCaptureManager: SCStreamOutput {
    nonisolated func stream(
        _ stream: SCStream,
        didOutputSampleBuffer sampleBuffer: CMSampleBuffer,
        of type: SCStreamOutputType
    ) {
        guard type == .screen, CMSampleBufferDataIsReady(sampleBuffer) else { return }
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        onPixelBuffer?(pixelBuffer, pts)
    }
}

extension ScreenCaptureManager: SCStreamDelegate {
    nonisolated func stream(_ stream: SCStream, didStopWithError error: Error) {
        Task { @MainActor [weak self] in
            self?.stream = nil
            self?.isCapturing = false
            self?.lastCaptureError = "SCStream dừng: \(error.localizedDescription)"
        }
    }
}
