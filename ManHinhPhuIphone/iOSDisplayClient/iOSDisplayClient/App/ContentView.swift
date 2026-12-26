//
//  ContentView.swift
//  iOSDisplayClient
//

import SwiftUI
import UIKit

struct ContentView: View {
    @StateObject private var receiver = USBStreamReceiver()
    @State private var displayController = H264DisplayLayerController()
    @State private var hasReceivedFrame = false
    @State private var isTouchActive = false

    var body: some View {
        GeometryReader { geometry in
            ZStack {
                Color.black.ignoresSafeArea()

                SampleBufferDisplayView(controller: displayController)
                    .ignoresSafeArea()
                    .contentShape(Rectangle())
                    .gesture(
                        DragGesture(minimumDistance: 0, coordinateSpace: .local)
                            .onChanged { value in
                                let norm = normalizePoint(value.location, in: geometry.size)
                                if !isTouchActive {
                                    isTouchActive = true
                                    receiver.sendTouchEvent(action: .down, normalizedX: norm.x, normalizedY: norm.y)
                                } else {
                                    receiver.sendTouchEvent(action: .move, normalizedX: norm.x, normalizedY: norm.y)
                                }
                            }
                            .onEnded { value in
                                let norm = normalizePoint(value.location, in: geometry.size)
                                isTouchActive = false
                                receiver.sendTouchEvent(action: .up, normalizedX: norm.x, normalizedY: norm.y)
                            }
                    )

                if !receiver.isConnected || !hasReceivedFrame {
                    waitingOverlay
                }
            }
        }
        .ignoresSafeArea()
        .onAppear {
            UIApplication.shared.isIdleTimerDisabled = true
            wireReceiver()
            receiver.startListening()
        }
        .onDisappear {
            UIApplication.shared.isIdleTimerDisabled = false
            receiver.stopListening()
        }
    }

    private var waitingOverlay: some View {
        VStack(spacing: 12) {
            Image(systemName: receiver.isConnected ? "video.fill" : "cable.connector")
                .font(.system(size: 42))
                .foregroundStyle(receiver.isConnected ? .green : .secondary)

            Text("iOSDisplayClient")
                .font(.headline)
                .foregroundStyle(.white)

            Text(receiver.statusText)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 24)

            if !receiver.resolutionText.isEmpty {
                Text(receiver.resolutionText)
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(.tertiary)
            }
        }
        .padding(24)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16))
    }

    private func wireReceiver() {
        receiver.onVideoConfig = { sps, pps, _, _ in
            displayController.updateVideoConfig(sps: sps, pps: pps)
        }
        receiver.onVideoFrame = { payload, _, timestampMs in
            if !hasReceivedFrame {
                hasReceivedFrame = true
            }
            displayController.enqueueFrame(payload: payload, timestampMs: timestampMs)
        }
    }

    /// Maps a touch location in view coordinates to normalized [0.0, 1.0] video coordinates
    /// accounting for AVSampleBufferDisplayLayer's .resizeAspect letterboxing.
    private func normalizePoint(_ point: CGPoint, in containerSize: CGSize) -> CGPoint {
        guard containerSize.width > 0, containerSize.height > 0 else {
            return .zero
        }

        let contentRect: CGRect
        let videoSize = receiver.videoSize
        if videoSize.width > 0, videoSize.height > 0 {
            let scale = min(containerSize.width / videoSize.width, containerSize.height / videoSize.height)
            let scaledW = videoSize.width * scale
            let scaledH = videoSize.height * scale
            let originX = (containerSize.width - scaledW) * 0.5
            let originY = (containerSize.height - scaledH) * 0.5
            contentRect = CGRect(x: originX, y: originY, width: scaledW, height: scaledH)
        } else {
            contentRect = CGRect(origin: .zero, size: containerSize)
        }

        let nx = min(max((point.x - contentRect.minX) / max(contentRect.width, 1), 0.0), 1.0)
        let ny = min(max((point.y - contentRect.minY) / max(contentRect.height, 1), 0.0), 1.0)
        return CGPoint(x: nx, y: ny)
    }
}
