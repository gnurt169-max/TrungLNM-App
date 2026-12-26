//
//  MouseInputInjector.swift
//  MacDisplayServer
//

import CoreGraphics
import Foundation

final class MouseInputInjector {
    private let inputQueue = DispatchQueue(label: "com.trunglnm.MacDisplayServer.mouseInput", qos: .userInteractive)
    private var isMouseButtonDown = false

    func injectTouch(_ touch: TouchEventPayload, on displayID: CGDirectDisplayID) {
        guard displayID != kCGNullDirectDisplay else { return }

        inputQueue.async { [weak self] in
            guard let self else { return }
            let bounds = CGDisplayBounds(displayID)
            guard !bounds.isEmpty else { return }

            let nx = CGFloat(min(max(touch.normalizedX, 0.0), 1.0))
            let ny = CGFloat(min(max(touch.normalizedY, 0.0), 1.0))

            let targetPoint = CGPoint(
                x: bounds.origin.x + nx * bounds.width,
                y: bounds.origin.y + ny * bounds.height
            )

            let eventType: CGEventType
            switch touch.action {
            case .down:
                self.isMouseButtonDown = true
                // Move cursor to target first so macOS updates hover state before mouseDown
                if let moveEvent = CGEvent(
                    mouseEventSource: nil,
                    mouseType: .mouseMoved,
                    mouseCursorPosition: targetPoint,
                    mouseButton: .left
                ) {
                    moveEvent.post(tap: .cghidEventTap)
                }
                eventType = .leftMouseDown

            case .move:
                eventType = self.isMouseButtonDown ? .leftMouseDragged : .mouseMoved

            case .up:
                self.isMouseButtonDown = false
                eventType = .leftMouseUp
            }

            if let event = CGEvent(
                mouseEventSource: nil,
                mouseType: eventType,
                mouseCursorPosition: targetPoint,
                mouseButton: .left
            ) {
                event.post(tap: .cghidEventTap)
            }
        }
    }

    func reset() {
        inputQueue.async { [weak self] in
            self?.isMouseButtonDown = false
        }
    }
}
