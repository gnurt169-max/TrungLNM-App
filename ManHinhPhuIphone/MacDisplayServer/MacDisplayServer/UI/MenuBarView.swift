//
//  MenuBarView.swift
//  MacDisplayServer
//

import AppKit
import SwiftUI

struct MenuBarView: View {
    @ObservedObject var coordinator: StreamCoordinator
    @ObservedObject var displayManager: VirtualDisplayManager
    @ObservedObject var captureManager: ScreenCaptureManager
    @ObservedObject var usbMonitor: USBConnectionMonitor
    @ObservedObject var usbTransport: USBMuxTransport

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            headerSection
            Divider()
            virtualDisplaySection
            Divider()
            resolutionSection
            Divider()
            usbStatusSection

            if let error = displayManager.lastError ?? captureManager.lastCaptureError {
                Text(error)
                    .font(.caption)
                    .foregroundStyle(.red)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Divider()
            footerSection
        }
        .padding(14)
        .frame(width: 315)
    }

    private var headerSection: some View {
        HStack {
            Image(systemName: "iphone.and.arrow.forward")
                .font(.title3)
                .foregroundStyle(.tint)
            VStack(alignment: .leading, spacing: 2) {
                Text("MacDisplayServer")
                    .font(.headline)
                Text("Extended Virtual Display • H.264 60Hz")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer()
        }
    }

    private var virtualDisplaySection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Toggle(isOn: Binding(
                get: { displayManager.isDisplayActive },
                set: { enabled in
                    if enabled {
                        coordinator.startAll()
                    } else {
                        coordinator.stopAll()
                    }
                }
            )) {
                HStack {
                    Circle()
                        .fill(displayManager.isDisplayActive ? Color.green : Color.secondary.opacity(0.4))
                        .frame(width: 8, height: 8)
                    Text(displayManager.isDisplayActive ? "Màn hình ảo: Đang bật" : "Màn hình ảo: Đang tắt")
                        .font(.subheadline.weight(.medium))
                }
            }
            .toggleStyle(.switch)

            if displayManager.isDisplayActive {
                HStack(spacing: 6) {
                    Text("ID: \(displayManager.activeDisplayID)")
                    Text("•")
                    Text(captureManager.isCapturing ? "Đang quay H.264" : "Đang khởi tạo quay...")
                        .foregroundStyle(captureManager.isCapturing ? .green : .orange)
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
        }
    }

    private var resolutionSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Độ phân giải & Hiển thị")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)

            Picker("Độ phân giải", selection: Binding(
                get: { displayManager.selectedPreset },
                set: { coordinator.updateResolution(preset: $0) }
            )) {
                ForEach(DisplayPreset.presets) { preset in
                    Text(preset.name).tag(preset)
                }
            }
            .labelsHidden()
            .pickerStyle(.menu)

            Toggle("Retina HiDPI (2x)", isOn: Binding(
                get: { displayManager.isHiDPIEnabled },
                set: { displayManager.updateHiDPI($0) }
            ))
            .font(.subheadline)

            Toggle("Hiển thị con trỏ chuột", isOn: Binding(
                get: { captureManager.showsCursor },
                set: { show in
                    Task { await captureManager.updateCursorVisibility(show) }
                }
            ))
            .font(.subheadline)
        }
    }

    private var usbStatusSection: some View {
        HStack(spacing: 8) {
            Image(systemName: usbTransport.isTunnelConnected ? "cable.connector" : (usbMonitor.isUSBConnected ? "cable.connector" : "cable.connector.slash"))
                .foregroundStyle(usbTransport.isTunnelConnected ? .green : (usbMonitor.isUSBConnected ? .orange : .secondary))

            VStack(alignment: .leading, spacing: 2) {
                Text("Kết nối USB / usbmuxd")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Text(usbTransport.transportStatus)
                    .font(.caption)
                    .foregroundStyle(usbTransport.isTunnelConnected ? .primary : .secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer()
        }
    }

    private var footerSection: some View {
        HStack {
            Spacer()
            Button("Thoát") {
                coordinator.stopAll()
                usbTransport.stop()
                NSApplication.shared.terminate(nil)
            }
            .keyboardShortcut("q")
        }
    }
}
