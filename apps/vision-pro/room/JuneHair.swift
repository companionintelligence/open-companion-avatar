import Foundation
import simd

enum JuneHairStyle: String, CaseIterable {
    case original, bob, pony, waves
    var label: String {
        switch self {
        case .original: "Original"
        case .bob: "Velvet bob"
        case .pony: "High ponytail"
        case .waves: "Long waves"
        }
    }
}

/// Damped displacement in the local head frame, measured in metres.
struct JuneHairMotion {
    private var previous: SIMD2<Float>?
    private var velocity = SIMD2<Float>.zero
    private(set) var offset = SIMD2<Float>.zero

    mutating func advance(_ gaze: SIMD3<Float>, dt: Float, style: JuneHairStyle, reduced: Bool) {
        let angles = SIMD2(atan2(gaze.x, gaze.z), gaze.y)
        defer { previous = angles }
        guard let last = previous, dt > 0, dt <= 0.12, !reduced else {
            offset = .zero
            velocity = .zero
            return
        }
        let yaw = JuneMotion.angle(angles.x - last.x)
        let strength: Float = style == .pony ? 0.12 : (style == .waves ? 0.065 : 0.044)
        let delta = SIMD2(yaw, last.y - angles.y) * strength
        let steps = Int(ceil(dt * 120))
        let h = dt / Float(steps)
        let limit: Float = style == .pony ? 0.030 : 0.011
        for _ in 0..<steps {
            offset += delta / Float(steps)
            velocity -= (offset * 92 + velocity * 13) * h
            offset = simd_clamp(offset + velocity * h, .init(repeating: -limit), .init(repeating: limit))
        }
    }
}

#if os(visionOS)
import RealityKit
import UIKit

/// The two joints share the same neutral origin. The authored card weights
/// pin roots to June's head and let only the free ends move.
@MainActor final class JuneHair {
    let entity: ModelEntity
    let style: JuneHairStyle
    private var motion = JuneHairMotion()
    private let rest = simd_normalize(simd_quatf(ix: 0.53804, iy: 0.45882, iz: 0.53804, r: 0.45882))

    init(style: JuneHairStyle) throws {
        self.style = style
        let folder = Bundle.main.bundleURL.appendingPathComponent("JuneRoom")
        let data = try Data(contentsOf: folder.appendingPathComponent(style.rawValue + ".bin"))
        let count = data.count / 18
        guard count > 0, count <= 65535, data.count.isMultiple(of: 18 * 32) else {
            throw CocoaError(.fileReadCorruptFile)
        }
        let values = data.withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }
        var points = [SIMD3<Float>]()
        var normals = [SIMD3<Float>]()
        var uv = [SIMD2<Float>]()
        var indices = [UInt32]()
        var influences = [MeshJointInfluence]()
        for i in 0..<count {
            let k = i * 9
            func number(_ j: Int) -> Float { Float(values[k+j]) / (j < 3 ? 100000 : 32767) }
            points.append(SIMD3(number(0), number(1), number(2)))
            normals.append(SIMD3(number(3), number(4), number(5)))
            uv.append(SIMD2(number(6), 1 - number(7)))
            let w = number(8)
            guard w >= 0, w <= 1 else { throw CocoaError(.fileReadCorruptFile) }
            influences.append(.init(jointIndex: 0, weight: 1 - w))
            influences.append(.init(jointIndex: 1, weight: w))
            if i % 2 == 0 && i % 32 != 0 {
                let v = UInt32(i)
                indices += [v-2, v-1, v, v, v-1, v+1]
            }
        }
        let skeleton = MeshResource.Skeleton(id: "Locks", joints: [
            .init(name: "Root", parentIndex: nil, inverseBindPoseMatrix: matrix_identity_float4x4, restPoseTransform: .identity),
            .init(name: "Ends", parentIndex: 0, inverseBindPoseMatrix: matrix_identity_float4x4, restPoseTransform: .identity)
        ])
        var part = MeshResource.Part(id: style.rawValue, materialIndex: 0)
        part.positions = .init(points)
        part.normals = .init(normals)
        part.textureCoordinates = .init(uv)
        part.triangleIndices = .init(indices)
        part.skeletonID = skeleton.id
        part.jointInfluences = .init(influences: .init(influences), influencesPerVertex: 2)
        var content = MeshResource.Contents()
        content.skeletons.insert(skeleton)
        content.models.insert(.init(id: "cards", parts: [part]))
        content.instances.insert(.init(id: "hair", model: "cards"))
        let mesh = try MeshResource.generate(from: content)
        guard let image = UIImage(contentsOfFile: folder.appendingPathComponent("silk.png").path)?.cgImage
        else { throw CocoaError(.fileReadCorruptFile) }
        let texture = try TextureResource(image: image, withName: "JuneLocks", options: .init(semantic: .color))
        var mat = PhysicallyBasedMaterial()
        mat.baseColor = .init(texture: .init(texture))
        mat.roughness = .init(floatLiteral: 0.8)
        mat.faceCulling = .none
        mat.opacityThreshold = 0.30
        entity = ModelEntity(mesh: mesh, materials: [mat])
        guard entity.jointNames.count == 2 else { throw CocoaError(.fileReadCorruptFile) }
    }

    func update(_ head: simd_float4x4, heading: simd_quatf, dt: Float) {
        var pose = Transform(matrix: head)
        pose.rotation *= rest.inverse
        entity.transform = pose
        let gaze = (heading * pose.rotation).act(SIMD3(0, 0, 1))
        motion.advance(gaze, dt: dt, style: style, reduced: UIAccessibility.isReduceMotionEnabled)
        entity.jointTransforms = [.identity, Transform(translation: SIMD3(motion.offset.x, 0, motion.offset.y))]
    }
}
#endif
