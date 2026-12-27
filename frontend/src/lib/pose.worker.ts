const base = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18'
const model = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

async function start() {
  const [{ FilesetResolver, FaceLandmarker }, buffer] = await Promise.all([
    import(/* @vite-ignore */ `${base}/vision_bundle.mjs`),
    fetch(model).then(response => {
      if (!response.ok) throw new Error('无法加载姿态模型')
      return response.arrayBuffer()
    }),
  ])
  const vision = await FilesetResolver.forVisionTasks(base + '/wasm')
  const detector = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetBuffer: new Uint8Array(buffer) },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFacialTransformationMatrixes: true,
  })
  self.onmessage = ({ data: { frame, ms } }) => {
    try {
      const matrix = detector.detectForVideo(frame, ms).facialTransformationMatrixes[0]?.data
      // MediaPipe 按列存储旋转矩阵，绕 X 轴向下旋转为正。
      const pitch = matrix ? Math.atan2(matrix[6], matrix[10]) * 180 / Math.PI : null
      self.postMessage({ ms, pitch })
    } finally {
      frame.close()
    }
  }
  self.postMessage('ready')
}

void start().catch(() => self.postMessage('error'))
