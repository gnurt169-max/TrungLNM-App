//
//  USBConnectionMonitor.swift
//  MacDisplayServer
//

import Combine
import Foundation
import IOKit
import IOKit.usb

@MainActor
final class USBConnectionMonitor: ObservableObject {
    @Published private(set) var isUSBConnected: Bool = false
    @Published private(set) var connectedDeviceName: String?

    private nonisolated(unsafe) var notificationPort: IONotificationPortRef?
    private nonisolated(unsafe) var addedIterator: io_iterator_t = 0
    private nonisolated(unsafe) var removedIterator: io_iterator_t = 0

    init() {
        startMonitoring()
    }

    deinit {
        stopMonitoring()
    }

    func startMonitoring() {
        stopMonitoring()

        guard let port = IONotificationPortCreate(kIOMainPortDefault) else { return }
        notificationPort = port
        IONotificationPortSetDispatchQueue(port, DispatchQueue.main)

        // Match Apple USB devices (Vendor ID 0x05AC)
        let matchingDict = IOServiceMatching("IOUSBHostDevice") as NSMutableDictionary
        matchingDict["idVendor"] = NSNumber(value: 0x05AC)

        let selfPtr = Unmanaged.passUnretained(self).toOpaque()

        let addedCallback: IOServiceMatchingCallback = { refcon, iterator in
            guard let refcon else { return }
            let monitor = Unmanaged<USBConnectionMonitor>.fromOpaque(refcon).takeUnretainedValue()
            monitor.handleAddedDevices(iterator: iterator)
        }

        let removedCallback: IOServiceMatchingCallback = { refcon, iterator in
            guard let refcon else { return }
            let monitor = Unmanaged<USBConnectionMonitor>.fromOpaque(refcon).takeUnretainedValue()
            monitor.handleRemovedDevices(iterator: iterator)
        }

        if let addDict = matchingDict.mutableCopy() as? NSMutableDictionary {
            let kr = IOServiceAddMatchingNotification(
                port,
                kIOFirstMatchNotification,
                addDict,
                addedCallback,
                selfPtr,
                &addedIterator
            )
            if kr == KERN_SUCCESS {
                handleAddedDevices(iterator: addedIterator)
            }
        }

        if let removeDict = matchingDict.mutableCopy() as? NSMutableDictionary {
            let kr = IOServiceAddMatchingNotification(
                port,
                kIOTerminatedNotification,
                removeDict,
                removedCallback,
                selfPtr,
                &removedIterator
            )
            if kr == KERN_SUCCESS {
                handleRemovedDevices(iterator: removedIterator)
            }
        }
    }

    nonisolated func stopMonitoring() {
        if addedIterator != 0 {
            IOObjectRelease(addedIterator)
            addedIterator = 0
        }
        if removedIterator != 0 {
            IOObjectRelease(removedIterator)
            removedIterator = 0
        }
        if let port = notificationPort {
            IONotificationPortDestroy(port)
            notificationPort = nil
        }
    }

    private nonisolated func handleAddedDevices(iterator: io_iterator_t) {
        var foundDeviceName: String?
        while case let service = IOIteratorNext(iterator), service != 0 {
            if let name = deviceName(for: service), name.localizedCaseInsensitiveContains("iPhone") {
                foundDeviceName = name
            }
            IOObjectRelease(service)
        }
        if let foundDeviceName {
            Task { @MainActor [weak self] in
                self?.isUSBConnected = true
                self?.connectedDeviceName = foundDeviceName
            }
        }
    }

    private nonisolated func handleRemovedDevices(iterator: io_iterator_t) {
        var sawIPhone = false
        while case let service = IOIteratorNext(iterator), service != 0 {
            if let name = deviceName(for: service), name.localizedCaseInsensitiveContains("iPhone") {
                sawIPhone = true
            }
            IOObjectRelease(service)
        }
        if sawIPhone {
            Task { @MainActor [weak self] in
                self?.refreshConnectionState()
            }
        }
    }

    private nonisolated func refreshConnectionState() {
        let matchingDict = IOServiceMatching("IOUSBHostDevice") as NSMutableDictionary
        matchingDict["idVendor"] = NSNumber(value: 0x05AC)

        var iterator: io_iterator_t = 0
        guard IOServiceGetMatchingServices(kIOMainPortDefault, matchingDict, &iterator) == KERN_SUCCESS else {
            return
        }
        defer { IOObjectRelease(iterator) }

        var activeName: String?
        while case let service = IOIteratorNext(iterator), service != 0 {
            if let name = deviceName(for: service), name.localizedCaseInsensitiveContains("iPhone") {
                activeName = name
            }
            IOObjectRelease(service)
        }

        Task { @MainActor [weak self] in
            self?.isUSBConnected = (activeName != nil)
            self?.connectedDeviceName = activeName
        }
    }

    private nonisolated func deviceName(for service: io_service_t) -> String? {
        if let prop = IORegistryEntryCreateCFProperty(service, "USB Product Name" as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() as? String {
            return prop
        }
        var nameBuffer = [CChar](repeating: 0, count: 128)
        if IORegistryEntryGetName(service, &nameBuffer) == KERN_SUCCESS {
            return String(cString: nameBuffer)
        }
        return nil
    }
}
