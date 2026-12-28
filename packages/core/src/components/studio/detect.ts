const path = '/assets/studio-v1'

export async function openBodyDetector() {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
  return PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(path), {
    baseOptions: { modelAssetPath: path + '/pose_landmarker_lite.task', delegate: 'CPU' },
    runningMode: 'IMAGE',
    numPoses: 2,
    outputSegmentationMasks: true
  })
}

export async function openHairDetector() {
  const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision')
  return ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(path), {
    baseOptions: { modelAssetPath: path + '/hair_segmenter.tflite', delegate: 'CPU' },
    runningMode: 'IMAGE',
    outputConfidenceMasks: true
  })
}

export async function segmentHair(canvas: HTMLCanvasElement) {
  const segmenter = await openHairDetector()
  try {
    // Segmenter and pose use the same float-mask reader. A non-aligned
    // row stride aborts the WASM runtime on some CPU builds.
    let input = canvas
    if (canvas.width % 16) {
      input = document.createElement('canvas')
      input.width = Math.ceil(canvas.width / 16) * 16
      input.height = canvas.height
      input.getContext('2d')!.drawImage(canvas, 0, 0)
    }
    const result = segmenter.segment(input)
    try {
      const hair = result.confidenceMasks?.[1]
      if (!hair || hair.width !== input.width || hair.height !== input.height) return
      const source = hair.getAsFloat32Array()
      if (input === canvas) return source.slice()
      const mask = new Float32Array(canvas.width * canvas.height)
      for (let y = 0; y < canvas.height; y++)
        mask.set(source.subarray(y * input.width, y * input.width + canvas.width), y * canvas.width)
      return mask
    } finally {
      result.close()
    }
  } finally {
    segmenter.close()
  }
}

// All code, weights and WASM come from the app's own installation.
export async function openDetector(expressions = false) {
  const { FilesetResolver, FaceLandmarker } = await import('@mediapipe/tasks-vision')
  const files = await FilesetResolver.forVisionTasks(path)
  return FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: path + '/face_landmarker.task', delegate: 'CPU' },
    runningMode: 'IMAGE',
    outputFaceBlendshapes: expressions,
    numFaces: 2
  })
}
