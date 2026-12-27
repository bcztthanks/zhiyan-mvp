import type { AudioFeatureSnapshot } from './types'

export interface SimulationPreset {
  id: string
  label: string
  description: string
  rms: number
  pauseMs: number
  speechRateCpm: number
  energyVariance: number
  isSpeaking: boolean
}

export const SIM_PRESETS: SimulationPreset[] = [
  {
    id: 'confident',
    label: '流畅自信',
    description: '语速自然、音量饱满、有抑扬顿挫，台下点头并会心一笑。',
    rms: 0.24,
    pauseMs: 320,
    speechRateCpm: 205,
    energyVariance: 0.24,
    isSpeaking: true,
  },
  {
    id: 'pause',
    label: '突然卡壳冷场',
    description: '连续停顿超过 3.5 秒，前排和后排观众陆续走神看手机。',
    rms: 0.01,
    pauseMs: 3800,
    speechRateCpm: 95,
    energyVariance: 0.04,
    isSpeaking: false,
  },
  {
    id: 'fast',
    label: '语速过快',
    description: '语速飙升至 305 字/分像背稿念经，邻座开始交头接耳。',
    rms: 0.26,
    pauseMs: 120,
    speechRateCpm: 305,
    energyVariance: 0.11,
    isSpeaking: true,
  },
  {
    id: 'monotone',
    label: '低声单调',
    description: '声音微弱平淡、缺乏停顿变化，听众走神并小声议论。',
    rms: 0.035,
    pauseMs: 600,
    speechRateCpm: 105,
    energyVariance: 0.05,
    isSpeaking: true,
  },
]

export function makeSimulatedSnapshot(
  params: Pick<SimulationPreset, 'rms' | 'pauseMs' | 'speechRateCpm' | 'energyVariance' | 'isSpeaking'>,
  timestampMs = performance.now(),
): AudioFeatureSnapshot {
  const speaking = params.isSpeaking && params.rms >= 0.02 && params.pauseMs < 2000
  return {
    rms: params.rms,
    pauseMs: params.pauseMs,
    speakingRatio: speaking ? Math.max(0.2, 1 - params.pauseMs / 6000) : 0.15,
    speechRateCpm: params.speechRateCpm,
    energyVariance: params.energyVariance,
    isSpeaking: speaking,
    source: 'sim',
    timestampMs,
  }
}

export class BrowserAudioFeatureExtractor {
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private stream: MediaStream | null = null
  private ownsStream = false
  private timer: number | null = null
  private noiseFloor = 0.012
  private lastSpeechTime = 0
  private lastPeakTime = 0
  private prevRms = 0
  private recentRms: number[] = []
  private recentSpeaking: boolean[] = []
  private peakTimestamps: number[] = []

  async start(
    onFeatures: (snapshot: AudioFeatureSnapshot) => void,
    existingStream?: MediaStream,
  ): Promise<MediaStream> {
    this.stop()
    if (existingStream) {
      this.stream = existingStream
      this.ownsStream = false
    } else {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('当前浏览器不支持麦克风采集，请使用场景模拟滑块体验。')
      }
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      this.ownsStream = true
    }

    const ctx = new AudioContext()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    analyser.smoothingTimeConstant = 0.35
    ctx.createMediaStreamSource(this.stream).connect(analyser)

    this.ctx = ctx
    this.analyser = analyser
    this.noiseFloor = 0.012
    this.lastSpeechTime = performance.now()
    this.lastPeakTime = 0
    this.prevRms = 0
    this.recentRms = []
    this.recentSpeaking = []
    this.peakTimestamps = []

    const buffer = new Float32Array(analyser.fftSize)
    const sampleIntervalMs = 75

    this.timer = window.setInterval(() => {
      if (!this.analyser) return
      const now = performance.now()
      this.analyser.getFloatTimeDomainData(buffer)
      let sum = 0
      for (let i = 0; i < buffer.length; i++) {
        sum += buffer[i] * buffer[i]
      }
      const rms = Math.sqrt(sum / buffer.length)

      // 缓慢更新底噪估计（仅在低于门限时收敛）
      if (rms < this.noiseFloor * 1.6) {
        this.noiseFloor = this.noiseFloor * 0.94 + rms * 0.06
      }
      const speechThreshold = Math.max(0.022, this.noiseFloor * 2.4)
      const isSpeaking = rms >= speechThreshold

      if (isSpeaking) {
        this.lastSpeechTime = now
        if (rms > this.prevRms * 1.18 && rms > speechThreshold * 1.15 && now - this.lastPeakTime >= 165) {
          this.lastPeakTime = now
          this.peakTimestamps.push(now)
        }
      }
      this.prevRms = rms

      // 保留近 8 秒的音节峰值估算语速（字/分）
      const cutoff = now - 8000
      while (this.peakTimestamps.length && this.peakTimestamps[0] < cutoff) {
        this.peakTimestamps.shift()
      }

      this.recentSpeaking.push(isSpeaking)
      if (this.recentSpeaking.length > 120) this.recentSpeaking.shift()

      this.recentRms.push(rms)
      if (this.recentRms.length > 40) this.recentRms.shift()

      const mean = this.recentRms.reduce((a, b) => a + b, 0) / Math.max(1, this.recentRms.length)
      const variance =
        this.recentRms.reduce((a, b) => a + (b - mean) * (b - mean), 0) /
        Math.max(1, this.recentRms.length)
      const energyVariance = Math.min(1, Math.sqrt(variance) * 3.2)

      const speakingCount = this.recentSpeaking.filter(Boolean).length
      const speakingRatio = speakingCount / Math.max(1, this.recentSpeaking.length)
      const pauseMs = isSpeaking ? 0 : Math.round(now - this.lastSpeechTime)

      // 近 8 秒内有效发声估算每分钟字数（每音节峰约 1.15 字）
      const activeSec = Math.max(1.5, speakingRatio * 8)
      const speechRateCpm = this.peakTimestamps.length
        ? Math.min(380, Math.round((this.peakTimestamps.length * 1.15 * 60) / activeSec))
        : 0

      onFeatures({
        rms: Number(Math.min(1, rms * 1.8).toFixed(3)),
        pauseMs,
        speakingRatio: Number(speakingRatio.toFixed(2)),
        speechRateCpm,
        energyVariance: Number(energyVariance.toFixed(3)),
        isSpeaking,
        source: 'mic',
        timestampMs: now,
      })
    }, sampleIntervalMs)

    return this.stream
  }

  stop() {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    if (this.ctx) {
      void this.ctx.close()
      this.ctx = null
    }
    this.analyser = null
    if (this.stream && this.ownsStream) {
      this.stream.getTracks().forEach((t) => t.stop())
    }
    this.stream = null
    this.ownsStream = false
  }
}
