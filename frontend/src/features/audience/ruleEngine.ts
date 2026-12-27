import type { AudienceStrategy } from '../../lib/types'
import type { AudioFeatureSnapshot, ReactionType, RuleEvaluation, SeatReaction, SeatSpec } from './types'

export const AUDIENCE_SEATS: SeatSpec[] = [
  { seatId: 'seat_1', label: '前排左一', row: 0, col: 0, partnerDir: 1, phaseBias: 0.0 },
  { seatId: 'seat_2', label: '前排左二', row: 0, col: 1, partnerDir: -1, phaseBias: 0.22 },
  { seatId: 'seat_3', label: '前排右二', row: 0, col: 2, partnerDir: 1, phaseBias: 0.48 },
  { seatId: 'seat_4', label: '前排右一', row: 0, col: 3, partnerDir: -1, phaseBias: 0.71 },
  { seatId: 'seat_5', label: '后排左一', row: 1, col: 0, partnerDir: 1, phaseBias: 0.14 },
  { seatId: 'seat_6', label: '后排左二', row: 1, col: 1, partnerDir: -1, phaseBias: 0.36 },
  { seatId: 'seat_7', label: '后排右二', row: 1, col: 2, partnerDir: 1, phaseBias: 0.62 },
  { seatId: 'seat_8', label: '后排右一', row: 1, col: 3, partnerDir: -1, phaseBias: 0.85 },
]

export const REACTION_LABELS: Record<ReactionType, string> = {
  idle: '平静注视',
  nod: '专注点头',
  distracted: '走神分心',
  whisper: '交头接耳',
  smile: '会心一笑',
}

const DEFAULT_STRATEGY: AudienceStrategy = {
  preset: 'normal',
  label: '均衡课堂',
  description: '适合日常脱稿演练。',
  reason: '',
  pause_distract_ms: 3000,
  fast_rate_threshold: 270,
  slow_rate_threshold: 115,
  nod_sensitivity: 0.65,
  whisper_sensitivity: 0.5,
  smile_sensitivity: 0.55,
  source_session_id: null,
  updated_at: '',
}

interface SeatMemory {
  reaction: ReactionType
  intensity: number
  reason: string
  lockedUntilMs: number
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v))
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

export class AudienceRuleEngine {
  private strategy: AudienceStrategy
  private seats = new Map<string, SeatMemory>()
  private fluentStreakMs = 0
  private lastTimestampMs: number | null = null

  constructor(initialStrategy?: AudienceStrategy) {
    this.strategy = initialStrategy ? { ...initialStrategy } : { ...DEFAULT_STRATEGY }
    this.reset()
  }

  getStrategy(): AudienceStrategy {
    return { ...this.strategy }
  }

  updateStrategy(next: AudienceStrategy) {
    this.strategy = { ...next }
    // 热切换策略时释放旧的防抖锁，方便实时体验新阈值差异
    for (const mem of this.seats.values()) {
      mem.lockedUntilMs = 0
    }
  }

  reset() {
    this.fluentStreakMs = 0
    this.lastTimestampMs = null
    this.seats.clear()
    for (const spec of AUDIENCE_SEATS) {
      this.seats.set(spec.seatId, {
        reaction: 'idle',
        intensity: 0.35,
        reason: '等待开讲，注视讲台。',
        lockedUntilMs: 0,
      })
    }
  }

  evaluate(features: AudioFeatureSnapshot): RuleEvaluation {
    const t0 = nowMs()
    const ts = features.timestampMs
    const dt = this.lastTimestampMs === null ? 80 : clamp(ts - this.lastTimestampMs, 0, 1000)
    this.lastTimestampMs = ts

    const s = this.strategy
    const comfortableRate =
      features.speechRateCpm > s.slow_rate_threshold &&
      features.speechRateCpm < s.fast_rate_threshold

    if (
      features.isSpeaking &&
      features.rms >= 0.08 &&
      comfortableRate &&
      features.pauseMs < s.pause_distract_ms * 0.5
    ) {
      this.fluentStreakMs = Math.min(20000, this.fluentStreakMs + dt)
    } else if (!features.isSpeaking && features.pauseMs >= s.pause_distract_ms * 0.75) {
      this.fluentStreakMs = Math.max(0, this.fluentStreakMs - dt * 1.5)
    } else {
      this.fluentStreakMs = Math.max(0, this.fluentStreakMs - dt * 0.4)
    }

    const pauseRatioOverThreshold = features.pauseMs / Math.max(500, s.pause_distract_ms)
    const isLongPause = features.pauseMs >= s.pause_distract_ms || (!features.isSpeaking && features.rms < 0.018 && pauseRatioOverThreshold >= 0.95)
    const isTooFast = features.isSpeaking && features.speechRateCpm >= s.fast_rate_threshold
    const isTooSlowMonotone =
      features.isSpeaking &&
      features.speechRateCpm > 0 &&
      features.speechRateCpm <= s.slow_rate_threshold &&
      features.energyVariance < 0.14
    const isWeakVoice = features.isSpeaking && features.rms > 0.01 && features.rms < 0.045
    const isExpressiveFluent =
      features.isSpeaking &&
      features.rms >= 0.1 &&
      features.rms <= 0.72 &&
      comfortableRate &&
      features.energyVariance >= 0.14 &&
      (this.fluentStreakMs >= 900 || features.source === 'sim')
    const isSteadyClear =
      features.isSpeaking &&
      features.rms >= 0.055 &&
      comfortableRate &&
      features.pauseMs < s.pause_distract_ms * 0.65

    let triggerReason = '台下观众平静注视讲台，等待下一句展开。'
    let urgentMode = false

    const desired = new Map<string, { reaction: ReactionType; intensity: number; reason: string }>()

    if (isLongPause) {
      urgentMode = true
      const severity = clamp((pauseRatioOverThreshold - 0.85) / 1.15, 0.25, 1)
      const distractedTarget = Math.min(
        AUDIENCE_SEATS.length,
        Math.max(3, Math.round(3 + severity * 5)),
      )
      triggerReason = `检测到连续停顿 ${(features.pauseMs / 1000).toFixed(1)} 秒（超过当前策略阈值 ${(s.pause_distract_ms / 1000).toFixed(1)} 秒），台下逐渐走神。`
      AUDIENCE_SEATS.forEach((spec, idx) => {
        // 停顿越久，更多观众低头看手机或张望；极长停顿时后排偶有低声议论
        const rank = (idx * 3 + spec.row) % AUDIENCE_SEATS.length
        if (rank < distractedTarget) {
          desired.set(spec.seatId, {
            reaction: 'distracted',
            intensity: clamp(0.55 + severity * 0.45, 0.5, 1),
            reason: '停顿偏长，注意力分散',
          })
        } else if (severity > 0.75 && spec.row === 1 && s.whisper_sensitivity >= 0.45) {
          desired.set(spec.seatId, {
            reaction: 'whisper',
            intensity: 0.65,
            reason: '冷场较久，后排低声交流',
          })
        } else {
          desired.set(spec.seatId, {
            reaction: 'idle',
            intensity: 0.35,
            reason: '等待继续讲述',
          })
        }
      })
    } else if (isTooFast || isTooSlowMonotone || isWeakVoice) {
      urgentMode = isTooFast && features.speechRateCpm >= s.fast_rate_threshold + 35
      const whisperPairs = s.whisper_sensitivity >= 0.65 ? 3 : s.whisper_sensitivity >= 0.4 ? 2 : 1
      if (isTooFast) {
        triggerReason = `估算语速 ${Math.round(features.speechRateCpm)} 字/分（高于阈值 ${s.fast_rate_threshold} 字/分），邻座开始交头接耳。`
      } else if (isTooSlowMonotone) {
        triggerReason = `语速偏慢（${Math.round(features.speechRateCpm)} 字/分）且起伏较小，部分听众小声议论或走神。`
      } else {
        triggerReason = `音量偏轻（RMS ${features.rms.toFixed(2)}），后排听不清开始交头接耳。`
      }

      // 成对分配交头接耳（0-1, 2-3, 4-5, 6-7）
      const activePairs = new Set<number>()
      if (whisperPairs >= 1) activePairs.add(0) // 前排左两人
      if (whisperPairs >= 2) activePairs.add(3) // 后排右两人
      if (whisperPairs >= 3) activePairs.add(1) // 前排右两人

      AUDIENCE_SEATS.forEach((spec, idx) => {
        const pairIndex = Math.floor(idx / 2)
        if (activePairs.has(pairIndex)) {
          desired.set(spec.seatId, {
            reaction: 'whisper',
            intensity: clamp(0.55 + s.whisper_sensitivity * 0.4, 0.5, 1),
            reason: isTooFast ? '语速偏急，与邻座低声确认' : '声音偏平淡，与邻座低声议论',
          })
        } else if (isTooSlowMonotone || isWeakVoice) {
          desired.set(spec.seatId, {
            reaction: 'distracted',
            intensity: 0.6,
            reason: '前排音量偏轻或节奏较平，轻微走神',
          })
        } else {
          desired.set(spec.seatId, {
            reaction: 'idle',
            intensity: 0.45,
            reason: '努力跟上语速',
          })
        }
      })
    } else if (isExpressiveFluent && s.smile_sensitivity >= 0.35) {
      const smileTarget = Math.min(6, Math.max(2, Math.round(s.smile_sensitivity * 6.5)))
      const nodTarget = Math.max(2, AUDIENCE_SEATS.length - smileTarget)
      triggerReason = `语速适中（${Math.round(features.speechRateCpm)} 字/分）、音量清晰且有抑扬顿挫，台下频频会心一笑并点头。`
      AUDIENCE_SEATS.forEach((spec, idx) => {
        if (idx < smileTarget) {
          desired.set(spec.seatId, {
            reaction: 'smile',
            intensity: clamp(0.6 + features.energyVariance * 1.1, 0.6, 1),
            reason: '表达有起伏和感染力，会心一笑',
          })
        } else if (idx < smileTarget + nodTarget) {
          desired.set(spec.seatId, {
            reaction: 'nod',
            intensity: clamp(0.6 + s.nod_sensitivity * 0.3, 0.55, 0.95),
            reason: '认同当前论点，专注点头',
          })
        } else {
          desired.set(spec.seatId, {
            reaction: 'idle',
            intensity: 0.45,
            reason: '认真倾听',
          })
        }
      })
    } else if (isSteadyClear) {
      const nodTarget = Math.min(AUDIENCE_SEATS.length, Math.max(3, Math.round(s.nod_sensitivity * 8)))
      triggerReason = `讲述连贯清晰（${Math.round(features.speechRateCpm)} 字/分，停顿合理），前排与后排轮流点头呼应。`
      AUDIENCE_SEATS.forEach((spec, idx) => {
        if (idx < nodTarget) {
          desired.set(spec.seatId, {
            reaction: 'nod',
            intensity: clamp(0.55 + s.nod_sensitivity * 0.35, 0.5, 0.95),
            reason: '逻辑清晰，自然点头',
          })
        } else {
          desired.set(spec.seatId, {
            reaction: 'idle',
            intensity: 0.4,
            reason: '保持专注注视',
          })
        }
      })
    } else {
      AUDIENCE_SEATS.forEach((spec) => {
        desired.set(spec.seatId, {
          reaction: 'idle',
          intensity: 0.35,
          reason: '注视讲台，准备倾听',
        })
      })
    }

    // 应用每座防抖迟滞，避免动作高频鬼畜切换
    const seatReactions: SeatReaction[] = AUDIENCE_SEATS.map((spec) => {
      const mem = this.seats.get(spec.seatId)!
      const target = desired.get(spec.seatId)!
      const canSwitch =
        target.reaction === mem.reaction ||
        ts >= mem.lockedUntilMs ||
        (urgentMode && target.reaction !== 'idle' && mem.reaction !== target.reaction)

      if (canSwitch) {
        const changed = mem.reaction !== target.reaction
        mem.reaction = target.reaction
        mem.intensity = target.intensity
        mem.reason = target.reason
        if (changed) {
          const holdMs = 1400 + Math.round(spec.phaseBias * 900)
          mem.lockedUntilMs = ts + holdMs
        }
      }

      return {
        seatId: spec.seatId,
        label: spec.label,
        row: spec.row,
        col: spec.col,
        reaction: mem.reaction,
        intensity: mem.intensity,
        partnerDir: spec.partnerDir,
        reason: mem.reason,
      }
    })

    const reactionCounts: Record<ReactionType, number> = {
      idle: 0,
      nod: 0,
      distracted: 0,
      whisper: 0,
      smile: 0,
    }
    for (const r of seatReactions) {
      reactionCounts[r.reaction] += 1
    }

    // 决定主导反应（优先非 idle 的最高票）
    let dominantReaction: ReactionType = 'idle'
    let maxCount = 0
    for (const key of ['distracted', 'whisper', 'smile', 'nod', 'idle'] as ReactionType[]) {
      const count = reactionCounts[key]
      if (key === 'idle' && maxCount > 0) continue
      if (count > maxCount) {
        maxCount = count
        dominantReaction = key
      }
    }

    const latencyMs = Math.max(0.1, Number((nowMs() - t0).toFixed(2)))
    return {
      dominantReaction,
      dominantLabel: REACTION_LABELS[dominantReaction],
      triggerReason,
      latencyMs,
      seatReactions,
      activePreset: s.preset,
      reactionCounts,
    }
  }
}
