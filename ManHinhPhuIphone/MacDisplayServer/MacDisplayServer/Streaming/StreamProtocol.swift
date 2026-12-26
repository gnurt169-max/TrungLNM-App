//
//  StreamProtocol.swift
//  MacDisplayServer
//
//  Lightweight binary framing protocol for H.264 + display dimensions over usbmuxd.
//

import Foundation

enum StreamPacketType: UInt8 {
    case videoConfig = 1   // Payload: [spsLength: UInt32BE][sps][ppsLength: UInt32BE][pps]
    case videoFrame = 2    // Payload: AVCC length-prefixed H.264 NALUs
    case heartbeat = 3
    case touchEvent = 4    // Payload: 12 bytes [action: UInt8][reserved: 3B][normX: Float32BE][normY: Float32BE]
}

enum TouchAction: UInt8 {
    case down = 1
    case move = 2
    case up = 3
}

struct TouchEventPayload {
    static let byteSize = 12

    let action: TouchAction
    let normalizedX: Float
    let normalizedY: Float

    func serialize() -> Data {
        var data = Data(capacity: Self.byteSize)
        data.append(action.rawValue)
        data.append(0)
        data.append(0)
        data.append(0)
        data.appendBigEndian(normalizedX.bitPattern)
        data.appendBigEndian(normalizedY.bitPattern)
        return data
    }

    static func deserialize(from data: Data) -> TouchEventPayload? {
        guard data.count >= byteSize else { return nil }
        guard let action = TouchAction(rawValue: data[data.startIndex]) else { return nil }
        let xBits = data.readBigEndianUInt32(at: 4)
        let yBits = data.readBigEndianUInt32(at: 8)
        return TouchEventPayload(
            action: action,
            normalizedX: Float(bitPattern: xBits),
            normalizedY: Float(bitPattern: yBits)
        )
    }
}

struct StreamPacketHeader {
    static let magic: UInt32 = 0x4D445331 // "MDS1"
    static let byteSize = 24

    let magic: UInt32
    let type: StreamPacketType
    let flags: UInt8          // bit 0: keyframe
    let width: UInt16
    let height: UInt16
    let timestampMs: UInt64
    let payloadLength: UInt32

    init(
        type: StreamPacketType,
        flags: UInt8 = 0,
        width: UInt16 = 0,
        height: UInt16 = 0,
        timestampMs: UInt64 = 0,
        payloadLength: UInt32 = 0
    ) {
        self.magic = Self.magic
        self.type = type
        self.flags = flags
        self.width = width
        self.height = height
        self.timestampMs = timestampMs
        self.payloadLength = payloadLength
    }

    func serialize() -> Data {
        var data = Data(capacity: Self.byteSize)
        data.appendBigEndian(magic)
        data.append(type.rawValue)
        data.append(flags)
        data.appendBigEndian(UInt16(0)) // reserved
        data.appendBigEndian(width)
        data.appendBigEndian(height)
        data.appendBigEndian(timestampMs)
        data.appendBigEndian(payloadLength)
        return data
    }

    static func deserialize(from data: Data) -> StreamPacketHeader? {
        guard data.count >= byteSize else { return nil }
        let magic = data.readBigEndianUInt32(at: 0)
        guard magic == Self.magic else { return nil }
        guard let type = StreamPacketType(rawValue: data[data.startIndex + 4]) else { return nil }
        let flags = data[data.startIndex + 5]
        let width = data.readBigEndianUInt16(at: 8)
        let height = data.readBigEndianUInt16(at: 10)
        let timestampMs = data.readBigEndianUInt64(at: 12)
        let payloadLength = data.readBigEndianUInt32(at: 20)
        return StreamPacketHeader(
            type: type,
            flags: flags,
            width: width,
            height: height,
            timestampMs: timestampMs,
            payloadLength: payloadLength
        )
    }
}

private extension Data {
    mutating func appendBigEndian<T: FixedWidthInteger>(_ value: T) {
        var big = value.bigEndian
        Swift.withUnsafeBytes(of: &big) { append(contentsOf: $0) }
    }

    func readBigEndianUInt16(at offset: Int) -> UInt16 {
        let start = startIndex + offset
        return (UInt16(self[start]) << 8) | UInt16(self[start + 1])
    }

    func readBigEndianUInt32(at offset: Int) -> UInt32 {
        let start = startIndex + offset
        return (UInt32(self[start]) << 24)
            | (UInt32(self[start + 1]) << 16)
            | (UInt32(self[start + 2]) << 8)
            | UInt32(self[start + 3])
    }

    func readBigEndianUInt64(at offset: Int) -> UInt64 {
        let start = startIndex + offset
        var value: UInt64 = 0
        for i in 0..<8 {
            value = (value << 8) | UInt64(self[start + i])
        }
        return value
    }
}
