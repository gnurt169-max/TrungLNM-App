//
//  USBMuxTransport.swift
//  MacDisplayServer
//
//  Direct usbmuxd (/var/run/usbmuxd) client for zero-dependency USB/Thunderbolt
//  device discovery and TCP-over-USB streaming to iOSDisplayClient.
//

import Combine
import Darwin
import Foundation

@MainActor
final class USBMuxTransport: ObservableObject {
    nonisolated static let targetPort: UInt16 = 23456
    private nonisolated static let usbmuxdSocketPath = "/var/run/usbmuxd"

    @Published private(set) var isTunnelConnected: Bool = false
    @Published private(set) var attachedDeviceID: Int?
    @Published private(set) var transportStatus: String = "Đang chờ kết nối USB..."

    private let ioQueue = DispatchQueue(label: "com.trunglnm.MacDisplayServer.usbmuxIO", qos: .userInteractive)
    private let readQueue = DispatchQueue(label: "com.trunglnm.MacDisplayServer.usbmuxRead", qos: .userInteractive)
    private let listenQueue = DispatchQueue(label: "com.trunglnm.MacDisplayServer.usbmuxListen", qos: .utility)

    nonisolated(unsafe) var onTouchEvent: ((TouchEventPayload) -> Void)?

    private nonisolated(unsafe) var listenFD: Int32 = -1
    private nonisolated(unsafe) var dataFD: Int32 = -1
    private nonisolated(unsafe) var isRunning = false
    private nonisolated(unsafe) var tagCounter: UInt32 = 1
    private nonisolated(unsafe) var cachedConfigPacket: Data?

    deinit {
        stop()
    }

    func start() {
        guard !isRunning else { return }
        isRunning = true
        listenQueue.async { [weak self] in
            self?.runListenLoop()
        }
    }

    nonisolated func stop() {
        isRunning = false
        if listenFD >= 0 {
            Darwin.close(listenFD)
            listenFD = -1
        }
        ioQueue.async { [weak self] in
            self?.closeDataSocket()
        }
    }

    nonisolated func sendVideoConfig(sps: Data, pps: Data, width: UInt16, height: UInt16) {
        var payload = Data()
        var spsLen = UInt32(sps.count).bigEndian
        var ppsLen = UInt32(pps.count).bigEndian
        withUnsafeBytes(of: &spsLen) { payload.append(contentsOf: $0) }
        payload.append(sps)
        withUnsafeBytes(of: &ppsLen) { payload.append(contentsOf: $0) }
        payload.append(pps)

        let header = StreamPacketHeader(
            type: .videoConfig,
            flags: 1,
            width: width,
            height: height,
            timestampMs: 0,
            payloadLength: UInt32(payload.count)
        )
        let packet = header.serialize() + payload

        ioQueue.async { [weak self] in
            self?.cachedConfigPacket = packet
            self?.writeAll(packet)
        }
    }

    nonisolated func sendVideoFrame(_ frame: H264HardwareEncoder.EncodedFrame) {
        let header = StreamPacketHeader(
            type: .videoFrame,
            flags: frame.isKeyframe ? 1 : 0,
            width: frame.width,
            height: frame.height,
            timestampMs: frame.timestampMs,
            payloadLength: UInt32(frame.data.count)
        )
        let packet = header.serialize() + frame.data

        ioQueue.async { [weak self] in
            self?.writeAll(packet)
        }
    }

    // MARK: - usbmuxd Listen & Connect

    private nonisolated func runListenLoop() {
        while isRunning {
            let fd = connectToUsbmuxd()
            guard fd >= 0 else {
                updateStatus(connected: false, deviceID: nil, status: "Không kết nối được usbmuxd")
                Thread.sleep(forTimeInterval: 1.5)
                continue
            }
            listenFD = fd

            let listenPlist: [String: Any] = [
                "MessageType": "Listen",
                "ClientVersionString": "MacDisplayServer",
                "ProgName": "MacDisplayServer"
            ]
            guard sendPlistPacket(listenPlist, on: fd) else {
                Darwin.close(fd)
                listenFD = -1
                Thread.sleep(forTimeInterval: 1.0)
                continue
            }

            while isRunning, let dict = readPlistPacket(from: fd) {
                guard let messageType = dict["MessageType"] as? String else { continue }
                if messageType == "Attached", let deviceID = dict["DeviceID"] as? Int {
                    let props = dict["Properties"] as? [String: Any]
                    let connType = props?["ConnectionType"] as? String ?? "USB"
                    if connType == "USB" {
                        updateStatus(connected: false, deviceID: deviceID, status: "Đã thấy iPhone (ID \(deviceID)), đang mở kênh...")
                        connectDataTunnel(deviceID: deviceID)
                    }
                } else if messageType == "Detached", let deviceID = dict["DeviceID"] as? Int {
                    ioQueue.async { [weak self] in
                        self?.closeDataSocket()
                    }
                    updateStatus(connected: false, deviceID: nil, status: "iPhone (ID \(deviceID)) đã ngắt USB")
                }
            }

            Darwin.close(fd)
            listenFD = -1
            Thread.sleep(forTimeInterval: 1.0)
        }
    }

    private nonisolated func connectDataTunnel(deviceID: Int) {
        ioQueue.async { [weak self] in
            guard let self, self.isRunning else { return }
            self.closeDataSocket()

            let fd = self.connectToUsbmuxd()
            guard fd >= 0 else {
                self.updateStatus(connected: false, deviceID: deviceID, status: "Lỗi mở socket usbmuxd")
                return
            }

            let connectPlist: [String: Any] = [
                "MessageType": "Connect",
                "ClientVersionString": "MacDisplayServer",
                "ProgName": "MacDisplayServer",
                "DeviceID": deviceID,
                "PortNumber": Int(Self.targetPort.bigEndian)
            ]

            guard self.sendPlistPacket(connectPlist, on: fd),
                  let reply = self.readPlistPacket(from: fd),
                  let number = reply["Number"] as? Int, number == 0 else {
                Darwin.close(fd)
                self.updateStatus(connected: false, deviceID: deviceID, status: "Chờ mở app iOSDisplayClient trên iPhone...")
                // Retry periodically while device remains attached
                self.listenQueue.asyncAfter(deadline: .now() + 1.5) { [weak self] in
                    guard let self, self.isRunning, self.dataFD < 0 else { return }
                    self.connectDataTunnel(deviceID: deviceID)
                }
                return
            }

            // Disable Nagle's algorithm / set no-sigpipe on Unix socket
            var noSigPipe: Int32 = 1
            setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &noSigPipe, socklen_t(MemoryLayout<Int32>.size))

            self.dataFD = fd
            self.updateStatus(connected: true, deviceID: deviceID, status: "Đang truyền USB 2 chiều tới iPhone (Port \(Self.targetPort))")

            if let config = self.cachedConfigPacket {
                self.writeAll(config)
            }

            self.startReadingTouchEvents(from: fd)
        }
    }

    private nonisolated func closeDataSocket() {
        if dataFD >= 0 {
            Darwin.close(dataFD)
            dataFD = -1
            updateStatus(connected: false, deviceID: nil, status: "Đã đóng kênh truyền USB")
        }
    }

    private nonisolated func startReadingTouchEvents(from fd: Int32) {
        readQueue.async { [weak self] in
            guard let self else { return }
            while self.isRunning, self.dataFD == fd {
                guard let headerData = self.readExact(StreamPacketHeader.byteSize, from: fd),
                      let header = StreamPacketHeader.deserialize(from: headerData) else {
                    break
                }
                let payloadLen = Int(header.payloadLength)
                var payload = Data()
                if payloadLen > 0 {
                    guard let body = self.readExact(payloadLen, from: fd) else {
                        break
                    }
                    payload = body
                }
                if header.type == .touchEvent, let touch = TouchEventPayload.deserialize(from: payload) {
                    self.onTouchEvent?(touch)
                }
            }
        }
    }

    private nonisolated func connectToUsbmuxd() -> Int32 {
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { return -1 }

        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let pathBytes = Self.usbmuxdSocketPath.utf8CString
        guard pathBytes.count <= MemoryLayout.size(ofValue: addr.sun_path) else {
            Darwin.close(fd)
            return -1
        }
        withUnsafeMutableBytes(of: &addr.sun_path) { ptr in
            pathBytes.withUnsafeBytes { src in
                ptr.copyMemory(from: src)
            }
        }

        let addrLen = socklen_t(MemoryLayout<sockaddr_un>.size)
        let result = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.connect(fd, $0, addrLen)
            }
        }
        if result != 0 {
            Darwin.close(fd)
            return -1
        }
        return fd
    }

    private nonisolated func sendPlistPacket(_ dict: [String: Any], on fd: Int32) -> Bool {
        guard let plistData = try? PropertyListSerialization.data(fromPropertyList: dict, format: .xml, options: 0) else {
            return false
        }
        tagCounter &+= 1
        let length = UInt32(16 + plistData.count)
        var header = Data(capacity: 16)
        appendLE(length, to: &header)
        appendLE(UInt32(1), to: &header) // version
        appendLE(UInt32(8), to: &header) // kMuxMessageTypePlist
        appendLE(tagCounter, to: &header)

        let packet = header + plistData
        return writeRaw(packet, to: fd)
    }

    private nonisolated func readPlistPacket(from fd: Int32) -> [String: Any]? {
        guard let headerData = readExact(16, from: fd) else { return nil }
        let length = headerData.withUnsafeBytes { $0.load(as: UInt32.self) }
        let payloadLength = Int(length) - 16
        guard payloadLength > 0, let payload = readExact(payloadLength, from: fd) else { return nil }
        return try? PropertyListSerialization.propertyList(from: payload, options: [], format: nil) as? [String: Any]
    }

    private nonisolated func writeAll(_ data: Data) {
        guard dataFD >= 0 else { return }
        if !writeRaw(data, to: dataFD) {
            closeDataSocket()
        }
    }

    private nonisolated func writeRaw(_ data: Data, to fd: Int32) -> Bool {
        data.withUnsafeBytes { rawBuffer in
            guard let base = rawBuffer.baseAddress else { return false }
            var totalSent = 0
            while totalSent < data.count {
                let sent = Darwin.send(fd, base.advanced(by: totalSent), data.count - totalSent, 0)
                if sent <= 0 {
                    return false
                }
                totalSent += sent
            }
            return true
        }
    }

    private nonisolated func readExact(_ count: Int, from fd: Int32) -> Data? {
        var buffer = Data(count: count)
        var totalRead = 0
        let success = buffer.withUnsafeMutableBytes { rawBuffer -> Bool in
            guard let base = rawBuffer.baseAddress else { return false }
            while totalRead < count {
                let n = Darwin.recv(fd, base.advanced(by: totalRead), count - totalRead, 0)
                if n <= 0 {
                    return false
                }
                totalRead += n
            }
            return true
        }
        return success ? buffer : nil
    }

    private nonisolated func appendLE(_ value: UInt32, to data: inout Data) {
        var le = value.littleEndian
        withUnsafeBytes(of: &le) { data.append(contentsOf: $0) }
    }

    private nonisolated func updateStatus(connected: Bool, deviceID: Int?, status: String) {
        Task { @MainActor [weak self] in
            self?.isTunnelConnected = connected
            self?.attachedDeviceID = deviceID
            self?.transportStatus = status
        }
    }
}
