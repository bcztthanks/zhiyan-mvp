export function monitor(stream: MediaStream, level: HTMLMeterElement) {
  const context = new AudioContext()
  const analyser = context.createAnalyser()
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Float32Array(analyser.fftSize)
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples)
    level.value = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length)
  }, 80)
  return () => {
    clearInterval(timer)
    level.value = 0
    void context.close()
  }
}

export async function testAudio() {
  const rate = 16000
  const context = new OfflineAudioContext(1, rate * 6, rate)
  for (const start of [0, 2.5, 5]) {
    const tone = context.createOscillator()
    tone.connect(context.destination)
    tone.start(start)
    tone.stop(start + 1)
  }
  const samples = (await context.startRendering()).getChannelData(0)
  // 单声道 16 位 PCM，写入 WAV 文件头和采样值。
  const bytes = samples.length * 2
  const buffer = new ArrayBuffer(44 + bytes)
  const view = new DataView(buffer)
  const tag = (offset: number, value: string) => new Uint8Array(buffer, offset, 4).set(new TextEncoder().encode(value))
  tag(0, 'RIFF')
  view.setUint32(4, 36 + bytes, true)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, bytes, true)
  samples.forEach((v, i) => view.setInt16(44 + i * 2, v * 12000, true))
  return new File([buffer], 'pause-test.wav', { type: 'audio/wav' })
}
