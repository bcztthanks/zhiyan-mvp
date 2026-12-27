import assert from 'node:assert/strict'
import test from 'node:test'
import { AudienceRuleEngine } from './ruleEngine.ts'
import { makeSimulatedSnapshot, SIM_PRESETS } from './audioFeatures.ts'
import type { AudienceStrategy } from '../../lib/types.ts'
import type { AudioFeatureSnapshot } from './types.ts'

const normalStrategy: AudienceStrategy = {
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

const pauseSensitiveStrategy: AudienceStrategy = {
  ...normalStrategy,
  preset: 'pause_sensitive',
  label: '连贯表达',
  pause_distract_ms: 2000,
  whisper_sensitivity: 0.7,
}

function snap(overrides: Partial<AudioFeatureSnapshot>): AudioFeatureSnapshot {
  return {
    rms: 0.22,
    pauseMs: 200,
    speakingRatio: 0.85,
    speechRateCpm: 200,
    energyVariance: 0.1,
    isSpeaking: true,
    source: 'sim',
    timestampMs: 1000,
    ...overrides,
  }
}

test('连续切换四个演示场景时立即显示对应的观众反应和原因', () => {
  const engine = new AudienceRuleEngine(normalStrategy)
  const results = SIM_PRESETS.map((preset, index) => {
    engine.reset()
    return engine.evaluate(makeSimulatedSnapshot(preset, index * 100))
  })
  assert.deepEqual(results.map(r => r.dominantReaction), ['smile', 'distracted', 'whisper', 'distracted'])
  assert.equal(new Set(results.map(r => r.triggerReason)).size, 4)
  assert.ok(results[3].reactionCounts.whisper > 0)
})

test('steady clear speech triggers attentive nodding', () => {
  const engine = new AudienceRuleEngine(normalStrategy)
  const result = engine.evaluate(snap({ energyVariance: 0.08, speechRateCpm: 195 }))
  assert.equal(result.dominantReaction, 'nod')
  assert.ok(result.reactionCounts.nod >= 3)
  assert.ok(result.latencyMs < 50)
})

test('expressive fluent speech triggers smiling and nodding', () => {
  const engine = new AudienceRuleEngine(normalStrategy)
  const result = engine.evaluate(snap({ rms: 0.28, speechRateCpm: 205, energyVariance: 0.25 }))
  assert.equal(result.dominantReaction, 'smile')
  assert.ok(result.reactionCounts.smile >= 2)
})

test('long pause exceeding strategy threshold triggers distracted audience', () => {
  const engine = new AudienceRuleEngine(normalStrategy)
  const result = engine.evaluate(
    snap({ rms: 0.01, pauseMs: 3600, isSpeaking: false, speechRateCpm: 80 }),
  )
  assert.equal(result.dominantReaction, 'distracted')
  assert.ok(result.reactionCounts.distracted >= 3)
})

test('fast speech triggers paired neighbor whispering', () => {
  const engine = new AudienceRuleEngine(normalStrategy)
  const result = engine.evaluate(snap({ speechRateCpm: 305, energyVariance: 0.1 }))
  assert.equal(result.dominantReaction, 'whisper')
  assert.ok(result.reactionCounts.whisper >= 2)
  // Verify paired symmetry: seat 0 and seat 1 whisper together
  assert.equal(result.seatReactions[0].reaction, 'whisper')
  assert.equal(result.seatReactions[1].reaction, 'whisper')
})

test('updating strategy hot-changes pause threshold sensitivity', () => {
  const engine = new AudienceRuleEngine(normalStrategy)
  // 2300ms pause is below normal 3000ms threshold -> should not dominate distracted
  const before = engine.evaluate(snap({ rms: 0.015, pauseMs: 2300, isSpeaking: false, timestampMs: 1000 }))
  assert.notEqual(before.dominantReaction, 'distracted')

  // Switch to pause_sensitive (2000ms threshold) -> immediately becomes distracted
  engine.updateStrategy(pauseSensitiveStrategy)
  const after = engine.evaluate(snap({ rms: 0.015, pauseMs: 2300, isSpeaking: false, timestampMs: 1100 }))
  assert.equal(after.dominantReaction, 'distracted')
})

test('hysteresis prevents rapid flickering within cooldown window', () => {
  const engine = new AudienceRuleEngine(normalStrategy)
  const first = engine.evaluate(snap({ rms: 0.25, speechRateCpm: 200, energyVariance: 0.08, timestampMs: 1000 }))
  assert.equal(first.dominantReaction, 'nod')

  // Immediately drop to silent idle only 200ms later (not an urgent long pause) -> seats remain locked
  const second = engine.evaluate(snap({ rms: 0.02, pauseMs: 250, isSpeaking: false, timestampMs: 1200 }))
  assert.equal(second.dominantReaction, 'nod')

  // After cooldown (> 2500ms later), seats smoothly relax to idle
  const third = engine.evaluate(snap({ rms: 0.02, pauseMs: 250, isSpeaking: false, timestampMs: 4200 }))
  assert.equal(third.dominantReaction, 'idle')
})
