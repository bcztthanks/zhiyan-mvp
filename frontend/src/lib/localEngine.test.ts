import assert from 'node:assert/strict'
import test from 'node:test'
import {
  analyzePcmSamples,
  buildFeedbackReport,
  buildStyleNotes,
  computeAlignmentSummary,
  localEngine,
  renderAlignmentCsv,
} from './localEngine.ts'

test('pure-browser audio analyzer detects 2 pauses in synthetic PCM samples', () => {
  const rate = 8000
  const samples = new Float32Array(6 * rate)
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate
    const speaking = (t >= 0 && t < 1.2) || (t >= 2.7 && t < 3.8) || (t >= 5.2 && t <= 6.0)
    samples[i] = speaking ? Math.sin(2 * Math.PI * 220 * t) * 0.4 : 0
  }
  const result = analyzePcmSamples(samples, rate, '', [])
  assert.equal(result.pause_count, 2)
  assert.ok(result.pause_ratio > 0.35 && result.pause_ratio < 0.65)
  assert.equal(result.segments.length, 1)
})

test('pure-browser style commentary quotes exact original sentences and never emits scores', () => {
  const draft = '总而言之，这是一个非常重要的现象。然后那个就是说我们应该多看看生活里的例子。'
  const notes = buildStyleNotes(draft)
  assert.ok(notes.some((n) => n.category === '模板化表达' && n.quote === '总而言之，这是一个非常重要的现象。'))
  assert.ok(notes.some((n) => n.category === '填充词'))

  const signal = {
    id: 'sig-1',
    session_id: 's-1',
    is_reference_only: true as const,
    disclaimer: '仅供参考',
    source: 'browser_webaudio',
    duration_sec: 10,
    pause_count: 5,
    pause_ratio: 0.3,
    speaking_ratio: 0.7,
    speech_rate_est_cpm: 180,
    rms_mean: 0.1,
    rms_std: 0.03,
    head_down_count: 0,
    head_down_ratio: 0,
    pause_events: [],
    head_down_events: [],
    segments: [{ start_sec: 0, end_sec: 10, rms_mean: 0.1, pause_count: 5, speaking_ratio: 0.7 }],
    accuracy_note: 'test',
    created_at: new Date().toISOString(),
  }
  const session = {
    id: 's-1',
    term_id: 't01',
    term: '熵增',
    domain: '物理/系统论',
    mode: 'demo' as const,
    stage: 'completed' as const,
    stage_timings: { research: 900, draft: 300, memorize: 120, speak: 180 },
    stage_started_at: new Date().toISOString(),
    stage_elapsed_sec: { research: 1, draft: 1, memorize: 1, speak: 10 },
    notes: '',
    draft,
    transcript: '',
    peek_count: 0,
    paste_attempt_count: 0,
    video_filename: null,
    video_url: null,
    duration_sec: 10,
    strategy_preset: 'normal' as const,
    head_down_events: [],
    live_metrics: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
  const feedback = buildFeedbackReport(session, signal)
  const serialized = JSON.stringify(feedback)
  assert.equal(feedback.is_reference_only, true)
  assert.equal(feedback.next_round_strategy.preset, 'pause_sensitive')
  assert.ok(!/"(score|rank|grade|ai_probability|is_ai_generated)"/i.test(serialized))
})

test('pure-browser engine enforces strict stage order and calculates alignment CSV', async () => {
  const s = await localEngine.create('t01', 'strict')
  await assert.rejects(() => localEngine.advance(s.id, 'memorize', 1000))
  await assert.rejects(() => localEngine.advance(s.id, 'draft', 5))

  const demo = await localEngine.create('t07', 'demo')
  await localEngine.advance(demo.id, 'draft', 1)
  await localEngine.advance(demo.id, 'memorize', 1)
  await localEngine.advance(demo.id, 'speak', 1)
  await localEngine.advance(demo.id, 'completed', 6)

  const sig = {
    id: 'sig-2',
    session_id: demo.id,
    is_reference_only: true as const,
    disclaimer: '仅供参考',
    source: 'browser_webaudio',
    duration_sec: 15,
    pause_count: 1,
    pause_ratio: 0.1,
    speaking_ratio: 0.9,
    speech_rate_est_cpm: 200,
    rms_mean: 0.1,
    rms_std: 0.02,
    head_down_count: 0,
    head_down_ratio: 0,
    pause_events: [{ start_sec: 5, end_sec: 6.5, duration_sec: 1.5 }],
    head_down_events: [],
    segments: [],
    accuracy_note: 'test',
    created_at: new Date().toISOString(),
  }
  const anns = [
    {
      id: 'a1',
      session_id: demo.id,
      annotator: '王奕卓',
      event_type: 'pause' as const,
      start_sec: 5.2,
      end_sec: 6.4,
      note: '停顿',
      created_at: new Date().toISOString(),
    },
  ]
  const alignment = computeAlignmentSummary(demo.id, sig, anns, 2)
  assert.equal(alignment.overall_exact_match_rate, 1)
  assert.equal(alignment.metrics.pause.precision, 1)
  assert.equal(alignment.metrics.pause.recall, 1)
  const csv = renderAlignmentCsv(demo, alignment, anns)
  assert.ok(csv.startsWith('\ufeff'))
  assert.ok(csv.includes('王奕卓'))
})
