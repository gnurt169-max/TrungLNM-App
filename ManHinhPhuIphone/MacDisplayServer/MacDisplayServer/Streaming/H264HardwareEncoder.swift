//
//  H264HardwareEncoder.swift
//  MacDisplayServer
//

import CoreMedia
import CoreVideo
import Foundation
import VideoToolbox

final class H264HardwareEncoder {
    struct EncodedFrame {
        let data: Data
        let isKeyframe: Bool
        let width: UInt16
        let height: UInt16
        let timestampMs: UInt64
    }

    var onConfigReady: ((_ sps: Data, _ pps: Data, _ width: UInt16, _ height: UInt16) -> Void)?
    var onFrameEncoded: ((EncodedFrame) -> Void)?

    private var session: VTCompressionSession?
    private let encoderQueue = DispatchQueue(
        label: "com.trunglnm.MacDisplayServer.h264Encoder",
        qos: .userInteractive
    )
    private var currentWidth: Int32 = 0
    private var currentHeight: Int32 = 0
    private var lastSentSPSPPS: Data?

    deinit {
        invalidate()
    }

    func encode(pixelBuffer: CVPixelBuffer, presentationTime: CMTime) {
        let width = Int32(CVPixelBufferGetWidth(pixelBuffer))
        let height = Int32(CVPixelBufferGetHeight(pixelBuffer))

        encoderQueue.async { [weak self] in
            guard let self else { return }
            if self.session == nil || self.currentWidth != width || self.currentHeight != height {
                self.createSession(width: width, height: height)
            }
            guard let session = self.session else { return }

            var flags: VTEncodeInfoFlags = []
            VTCompressionSessionEncodeFrame(
                session,
                imageBuffer: pixelBuffer,
                presentationTimeStamp: presentationTime,
                duration: CMTime(value: 1, timescale: 60),
                frameProperties: nil,
                sourceFrameRefcon: nil,
                infoFlagsOut: &flags
            )
        }
    }

    func invalidate() {
        encoderQueue.sync {
            if let session {
                VTCompressionSessionCompleteFrames(session, untilPresentationTimeStamp: .invalid)
                VTCompressionSessionInvalidate(session)
                self.session = nil
            }
            lastSentSPSPPS = nil
        }
    }

    private func createSession(width: Int32, height: Int32) {
        if let existing = session {
            VTCompressionSessionInvalidate(existing)
            session = nil
        }
        lastSentSPSPPS = nil
        currentWidth = width
        currentHeight = height

        let encoderSpecification: [CFString: Any] = [
            kVTVideoEncoderSpecification_EnableHardwareAcceleratedVideoEncoder: true
        ]

        let outputCallback: VTCompressionOutputCallback = { refcon, _, status, _, sampleBuffer in
            guard status == noErr, let refcon, let sampleBuffer else { return }
            let encoder = Unmanaged<H264HardwareEncoder>.fromOpaque(refcon).takeUnretainedValue()
            encoder.handleEncodedSampleBuffer(sampleBuffer)
        }

        var newSession: VTCompressionSession?
        let status = VTCompressionSessionCreate(
            allocator: kCFAllocatorDefault,
            width: width,
            height: height,
            codecType: kCMVideoCodecType_H264,
            encoderSpecification: encoderSpecification as CFDictionary,
            imageBufferAttributes: nil,
            compressedDataAllocator: nil,
            outputCallback: outputCallback,
            refcon: Unmanaged.passUnretained(self).toOpaque(),
            compressionSessionOut: &newSession
        )

        guard status == noErr, let newSession else { return }

        // Low-latency real-time H.264 configuration (no B-frames, short keyframe interval)
        VTSessionSetProperty(newSession, key: kVTCompressionPropertyKey_RealTime, value: kCFBooleanTrue)
        VTSessionSetProperty(newSession, key: kVTCompressionPropertyKey_AllowFrameReordering, value: kCFBooleanFalse)
        VTSessionSetProperty(newSession, key: kVTCompressionPropertyKey_ProfileLevel, value: kVTProfileLevel_H264_High_AutoLevel)
        VTSessionSetProperty(newSession, key: kVTCompressionPropertyKey_MaxKeyFrameInterval, value: 30 as CFNumber)
        VTSessionSetProperty(newSession, key: kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration, value: 0.5 as CFNumber)
        VTSessionSetProperty(newSession, key: kVTCompressionPropertyKey_ExpectedFrameRate, value: 60 as CFNumber)
        VTSessionSetProperty(newSession, key: kVTCompressionPropertyKey_AverageBitRate, value: 20_000_000 as CFNumber)

        VTCompressionSessionPrepareToEncodeFrames(newSession)
        self.session = newSession
    }

    private func handleEncodedSampleBuffer(_ sampleBuffer: CMSampleBuffer) {
        guard CMSampleBufferDataIsReady(sampleBuffer) else { return }

        let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false) as? [[CFString: Any]]
        let notSync = attachments?.first?[kCMSampleAttachmentKey_NotSync] as? Bool ?? false
        let isKeyframe = !notSync

        if isKeyframe, let formatDesc = CMSampleBufferGetFormatDescription(sampleBuffer) {
            emitParameterSetsIfNeeded(from: formatDesc)
        }

        guard let blockBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) else { return }
        var totalLength = 0
        var dataPointer: UnsafeMutablePointer<Int8>?
        let status = CMBlockBufferGetDataPointer(
            blockBuffer,
            atOffset: 0,
            lengthAtOffsetOut: nil,
            totalLengthOut: &totalLength,
            dataPointerOut: &dataPointer
        )
        guard status == kCMBlockBufferNoErr, let dataPointer, totalLength > 0 else { return }

        let payload = Data(bytes: dataPointer, count: totalLength)
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        let timestampMs = UInt64(max(0, CMTimeGetSeconds(pts) * 1000.0))

        let frame = EncodedFrame(
            data: payload,
            isKeyframe: isKeyframe,
            width: UInt16(clamping: currentWidth),
            height: UInt16(clamping: currentHeight),
            timestampMs: timestampMs
        )
        onFrameEncoded?(frame)
    }

    private func emitParameterSetsIfNeeded(from formatDescription: CMFormatDescription) {
        var spsPointer: UnsafePointer<UInt8>?
        var spsSize = 0
        var ppsPointer: UnsafePointer<UInt8>?
        var ppsSize = 0
        var nalUnitHeaderLength: Int32 = 0

        let spsStatus = CMVideoFormatDescriptionGetH264ParameterSetAtIndex(
            formatDescription,
            parameterSetIndex: 0,
            parameterSetPointerOut: &spsPointer,
            parameterSetSizeOut: &spsSize,
            parameterSetCountOut: nil,
            nalUnitHeaderLengthOut: &nalUnitHeaderLength
        )
        let ppsStatus = CMVideoFormatDescriptionGetH264ParameterSetAtIndex(
            formatDescription,
            parameterSetIndex: 1,
            parameterSetPointerOut: &ppsPointer,
            parameterSetSizeOut: &ppsSize,
            parameterSetCountOut: nil,
            nalUnitHeaderLengthOut: nil
        )

        guard spsStatus == noErr, ppsStatus == noErr,
              let spsPointer, let ppsPointer,
              spsSize > 0, ppsSize > 0 else { return }

        let sps = Data(bytes: spsPointer, count: spsSize)
        let pps = Data(bytes: ppsPointer, count: ppsSize)
        let combined = sps + pps
        if combined != lastSentSPSPPS {
            lastSentSPSPPS = combined
            onConfigReady?(sps, pps, UInt16(clamping: currentWidth), UInt16(clamping: currentHeight))
        }
    }
}
