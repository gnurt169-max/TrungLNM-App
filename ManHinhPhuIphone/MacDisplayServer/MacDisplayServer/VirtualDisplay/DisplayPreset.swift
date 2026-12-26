//
//  DisplayPreset.swift
//  MacDisplayServer
//

import CoreGraphics
import Foundation

struct DisplayPreset: Identifiable, Hashable {
    let id: String
    let name: String
    let width: UInt32
    let height: UInt32
    let refreshRate: Double
    let sizeInMillimeters: CGSize

    var resolutionLabel: String {
        "\(width) × \(height) @ \(Int(refreshRate))Hz"
    }

    static let presets: [DisplayPreset] = [
        DisplayPreset(
            id: "iphone-15-16-pro",
            name: "iPhone 15 / 16 Pro (2556×1179)",
            width: 2556,
            height: 1179,
            refreshRate: 60.0,
            sizeInMillimeters: CGSize(width: 141, height: 65)
        ),
        DisplayPreset(
            id: "iphone-16-pro",
            name: "iPhone 16 Pro (2622×1206)",
            width: 2622,
            height: 1206,
            refreshRate: 60.0,
            sizeInMillimeters: CGSize(width: 145, height: 67)
        ),
        DisplayPreset(
            id: "iphone-pro-max",
            name: "iPhone Pro Max (2796×1290)",
            width: 2796,
            height: 1290,
            refreshRate: 60.0,
            sizeInMillimeters: CGSize(width: 154, height: 71)
        ),
        DisplayPreset(
            id: "iphone-standard",
            name: "iPhone 13 / 14 / 15 (2532×1170)",
            width: 2532,
            height: 1170,
            refreshRate: 60.0,
            sizeInMillimeters: CGSize(width: 140, height: 65)
        ),
        DisplayPreset(
            id: "hd-16-9",
            name: "Standard 16:9 (1920×1080)",
            width: 1920,
            height: 1080,
            refreshRate: 60.0,
            sizeInMillimeters: CGSize(width: 160, height: 90)
        )
    ]

    static let defaultPreset = presets[0]
}
