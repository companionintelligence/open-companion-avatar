// Optional on-device landmark detection. No camera, account, network, or file writes.
import Foundation
import Vision

let request = VNDetectFaceLandmarksRequest()
let image = URL(fileURLWithPath: CommandLine.arguments[1])
try VNImageRequestHandler(url: image, options: [:]).perform([request])
guard let faces = request.results, faces.count == 1,
      let marks = faces[0].landmarks else { exit(1) }
let box = faces[0].boundingBox
func points(_ region: VNFaceLandmarkRegion2D?) -> [[Double]] {
    (region?.normalizedPoints ?? []).map {
        [box.minX + $0.x * box.width, 1 - (box.minY + $0.y * box.height)]
    }
}
var result = ["left": points(marks.leftPupil ?? marks.leftEye),
              "right": points(marks.rightPupil ?? marks.rightEye),
              "jaw": points(marks.faceContour), "lips": points(marks.outerLips)]
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: result))
