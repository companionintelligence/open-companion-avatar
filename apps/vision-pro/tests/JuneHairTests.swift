import Foundation
import simd

@main struct JuneHairTests {
    static func main() {
        func direction(_ yaw: Float) -> SIMD3<Float> { .init(sin(yaw), 0, cos(yaw)) }
        for style in [JuneHairStyle.bob, .pony, .waves] {
            var results = [Float]()
            for hz in [30, 60, 120] {
                var motion = JuneHairMotion()
                let dt: Float = 1 / Float(hz)
                for frame in 0...hz {
                    motion.advance(direction(Float(frame) * dt * 0.5), dt: dt, style: style, reduced: false)
                }
                results.append(motion.offset.x)
                for _ in 0..<hz {
                    motion.advance(direction(0.5), dt: dt, style: style, reduced: false)
                }
                precondition(simd_length(motion.offset) < 0.0002)
                motion.advance(direction(-2), dt: dt, style: style, reduced: false)
                precondition(abs(motion.offset.x) <= (style == .pony ? 0.030 : 0.011))
                motion.advance(direction(0), dt: 0.35, style: style, reduced: false)
                precondition(motion.offset == .zero)
                motion.advance(direction(.pi - 0.001), dt: dt, style: style, reduced: true)
                precondition(motion.offset == .zero)
                motion.advance(direction(-.pi + 0.001), dt: dt, style: style, reduced: false)
                precondition(abs(motion.offset.x) < 0.0003)
            }
            precondition(results.min()! > 0.001 && results.max()! - results.min()! < 0.0004)
        }
        print("June hair motion passed at 30, 60 and 120 Hz")
    }
}
