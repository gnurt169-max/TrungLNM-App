//
//  USBStreamReceiver.swift
//  iOSDisplayClient
//

import Combine
import Foundation
import Network

@MainActor
final class USBStreamReceiver: ObservableObject {
    static let listenPort: UInt16 = 23456

    @Published private(set) var isConnected: Bool = false
    @Published private(set) var statusText: String = "Đang chờ MacDisplayServer qua USB..."
    @Published private(set) var resolutionText: String = ""
    @Published private(set) var videoSize: CGSize = .zero

    var onVideoConfig: ((_ sps: Data, _ pps: Data, _ width: UInt16, _ height: UInt16) -> Void)?
    var onVideoFrame: ((_ payload: Data, _ isKeyframe: Bool, _ timestampMs: UInt64) -> Void)?

    private var listener: NWListener?
    private var activeConnection: NWConnection?
    private let networkQueue = DispatchQueue(label: "com.trunglnm.iOSDisplayClient.network", qos: .userInteractive)
    private var receiveBuffer = Data()

    func startListening() {
        stopListening()

        do {
            let params = NWParameters.tcp
            params.allowLocalEndpointReuse = true
            let port = NWEndpoint.Port(rawValue: Self.listenPort)!
            let newListener = try NWListener(using: params, on: port)

            newListener.stateUpdateHandler = { [weak self] state in
                Task { @MainActor [weak self] in
                    switch state {
                    case .ready:
                        self?.statusText = "Đang lắng nghe USB (Port \(Self.listenPort))..."
                    case .failed(let error):
                        self?.statusText = "Lỗi listener: \(error.localizedDescription)"
                    default:
                        break
                    }
                }
            }

            newListener.newConnectionHandler = { [weak self] connection in
                Task { @MainActor [weak self] in
                    self?.acceptConnection(connection)
                }
            }

            newListener.start(queue: networkQueue)
            self.listener = newListener
        } catch {
            statusText = "Không thể mở port \(Self.listenPort): \(error.localizedDescription)"
        }
    }

    func stopListening() {
        activeConnection?.cancel()
        activeConnection = nil
        listener?.cancel()
        listener = nil
        receiveBuffer.removeAll(keepingCapacity: false)
        isConnected = false
    }

    func sendTouchEvent(action: TouchAction, normalizedX: Double, normalizedY: Double) {
        guard isConnected, let connection = activeConnection else { return }

        let clampedX = Float(min(max(normalizedX, 0.0), 1.0))
        let clampedY = Float(min(max(normalizedY, 0.0), 1.0))
        let payload = TouchEventPayload(
            action: action,
            normalizedX: clampedX,
            normalizedY: clampedY
        ).serialize()

        let header = StreamPacketHeader(
            type: .touchEvent,
            flags: 0,
            width: 0,
            height: 0,
            timestampMs: 0,
            payloadLength: UInt32(payload.count)
        )
        let packet = header.serialize() + payload
        connection.send(content: packet, completion: .idempotent)
    }

    private func acceptConnection(_ connection: NWConnection) {
        activeConnection?.cancel()
        receiveBuffer.removeAll(keepingCapacity: true)
        activeConnection = connection

        connection.stateUpdateHandler = { [weak self] state in
            Task { @MainActor [weak self] in
                guard let self else { return }
                switch state {
                case .ready:
                    self.isConnected = true
                    self.statusText = "Đã kết nối với MacDisplayServer"
                    self.receiveNextChunk(on: connection)
                case .failed(let error):
                    self.isConnected = false
                    self.statusText = "Mất kết nối: \(error.localizedDescription)"
                case .cancelled:
                    self.isConnected = false
                    self.statusText = "Đang chờ MacDisplayServer qua USB..."
                default:
                    break
                }
            }
        }

        connection.start(queue: networkQueue)
    }

    private nonisolated func receiveNextChunk(on connection: NWConnection) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 262_144) { [weak self] data, _, isComplete, error in
            guard let self else { return }
            if let data, !data.isEmpty {
                Task { @MainActor [weak self] in
                    self?.processIncomingData(data)
                }
            }
            if error != nil || isComplete {
                Task { @MainActor [weak self] in
                    self?.isConnected = false
                    self?.statusText = "Kết nối đã đóng, đang chờ kết nối lại..."
                }
                return
            }
            self.receiveNextChunk(on: connection)
        }
    }

    private func processIncomingData(_ chunk: Data) {
        receiveBuffer.append(chunk)

        while receiveBuffer.count >= StreamPacketHeader.byteSize {
            guard let header = StreamPacketHeader.deserialize(from: receiveBuffer) else {
                // Stream desynced; drop oldest byte and rescan for magic
                receiveBuffer.removeFirst()
                continue
            }

            let totalPacketSize = StreamPacketHeader.byteSize + Int(header.payloadLength)
            guard receiveBuffer.count >= totalPacketSize else {
                break
            }

            let payloadStart = receiveBuffer.startIndex + StreamPacketHeader.byteSize
            let payloadEnd = payloadStart + Int(header.payloadLength)
            let payload = receiveBuffer.subdata(in: payloadStart..<payloadEnd)
            receiveBuffer.removeFirst(totalPacketSize)

            handlePacket(header: header, payload: payload)
        }
    }

    private func handlePacket(header: StreamPacketHeader, payload: Data) {
        switch header.type {
        case .videoConfig:
            guard payload.count >= 8 else { return }
            let spsLen = Int(payload.readBigEndianUInt32(at: 0))
            guard payload.count >= 4 + spsLen + 4 else { return }
            let sps = payload.subdata(in: 4..<(4 + spsLen))
            let ppsOffset = 4 + spsLen
            let ppsLen = Int(payload.readBigEndianUInt32(at: ppsOffset))
            guard payload.count >= ppsOffset + 4 + ppsLen else { return }
            let pps = payload.subdata(in: (ppsOffset + 4)..<(ppsOffset + 4 + ppsLen))

            resolutionText = "\(header.width) × \(header.height)"
            videoSize = CGSize(width: CGFloat(header.width), height: CGFloat(header.height))
            onVideoConfig?(sps, pps, header.width, header.height)

        case .videoFrame:
            let isKeyframe = (header.flags & 0x01) != 0
            onVideoFrame?(payload, isKeyframe, header.timestampMs)

        case .heartbeat:
            break
        }
    }
}
