import { deleteMediaBlob, loadMediaBlob, resolveMediaUrl, saveMediaBlob } from './mediaStore.ts'
import type {
  AlignmentSummary,
  Annotation,
  AnnotationInput,
  AudienceStrategy,
  EventType,
  FeedbackReport,
  Mode,
  Phase,
  Preset,
  Recommendation,
  Session,
  SessionDetail,
  SessionPatch,
  SessionSummary,
  SignalReport,
  Stage,
  TermItem,
  TimedEvent,
} from './types'

const STORAGE_KEY = 'zhiyan.standalone.state.v1'
const DISCLAIMER = '仅供参考，不参与评分或排名，不作为是否使用 AI 的判定。'
const ALIGNMENT_DISCLAIMER = '人工抽查校准指标仅用于评估参考信号的误差范围。'
const OFFLINE_MODEL = 'browser-rule-analyzer-v1'
const TIMINGS: Record<Phase, number> = { research: 900, draft: 300, memorize: 120, speak: 180 }
const STAGES: Stage[] = ['research', 'draft', 'memorize', 'speak', 'completed']

export const BUILTIN_TERMS: TermItem[] = (
  [
    ['物理/系统论', '熵增', 'medium', '整理房间需要投入能量，这和孤立系统有什么区别？'],
    ['物理/系统论', '相变', 'medium', '水结冰前后，哪些性质突然改变？'],
    ['物理/系统论', '涌现', 'hard', '观察单只蚂蚁和整个蚁群，哪些行为只在群体中出现？'],
    ['物理/系统论', '迟滞效应', 'hard', '磁场恢复原值后，磁铁为何还记得过去的状态？'],
    ['物理/系统论', '共振', 'easy', '推动秋千的时机如何影响摆动幅度？'],
    ['物理/系统论', '临界阻尼', 'hard', '门怎样才能尽快关闭又不来回摆动？'],
    ['经济学/行为科学', '机会成本', 'easy', '选择一门选修课，放弃的最佳选择是什么？'],
    ['经济学/行为科学', '沉没成本', 'easy', '已经购买的电影票该如何影响离场决定？'],
    ['经济学/行为科学', '锚定效应', 'medium', '先看到的标价会怎样改变你对价格的判断？'],
    ['经济学/行为科学', '逆向选择', 'hard', '二手车买家难以判断车况时，好车卖家会如何选择？'],
    ['经济学/行为科学', '损失厌恶', 'medium', '获得与失去同样金额时，感受有何差别？'],
    ['经济学/行为科学', '外部性', 'medium', '深夜施工的成本由哪些人承担？'],
    ['生物/认知', '工作记忆', 'easy', '心算时被打断，哪些中间结果容易忘记？'],
    ['生物/认知', '突触可塑性', 'hard', '反复练习如何改变神经元之间的连接强度？'],
    ['生物/认知', '昼夜节律', 'medium', '跨时区旅行后，困意为何仍按原有时间出现？'],
    ['生物/认知', '注意瞬脱', 'hard', '快速连续出现的目标中，为什么容易错过第二个？'],
    ['生物/认知', '生态位', 'medium', '同一片林地的鸟类怎样分配食物与活动空间？'],
    ['计算机/信息论', '信道容量', 'hard', '带宽和噪声如何限制可靠传输的速度？'],
    ['计算机/信息论', '缓存局部性', 'medium', '为什么连续读取相邻数据通常更快？'],
    ['计算机/信息论', '冗余编码', 'medium', '增加额外信息怎样帮助接收方恢复受损数据？'],
    ['计算机/信息论', '幂等性', 'medium', '重复点击同一个电梯楼层按钮会有什么结果？'],
    ['计算机/信息论', '信息增益', 'hard', '猜物品时，怎样提问能更快减少候选范围？'],
    ['社会/传播', '沉默的螺旋', 'medium', '担心孤立的人减少发言后，其他人怎样感知多数意见？'],
    ['社会/传播', '议程设置', 'medium', '报道频率如何影响人们觉得哪些问题重要？'],
    ['社会/传播', '旁观者效应', 'easy', '围观人数如何影响个人感受到的求助责任？'],
    ['社会/传播', '弱关系', 'medium', '不常联系的熟人为何可能提供新的求职消息？'],
    ['社会/传播', '框架效应', 'medium', '同一结果用成功率或失败率描述，听众会怎样选择？'],
    ['工程/控制', '负反馈', 'easy', '恒温器怎样根据室温调整加热功率？'],
    ['工程/控制', '超调量', 'medium', '热水器温度短暂超过目标值多少？'],
    ['工程/控制', '采样混叠', 'hard', '视频中的车轮有时为何看似反向旋转？'],
    ['工程/控制', '前馈控制', 'hard', '室外降温时，怎样在室内变冷前调整供暖？'],
    ['工程/控制', '容错性', 'medium', '一台电梯检修时，其余电梯如何继续提供服务？'],
  ] as const
).map(([domain, term, difficulty, hint], idx) => ({
  id: `t${String(idx + 1).padStart(2, '0')}`,
  term,
  domain,
  difficulty,
  hint,
}))

export const STRATEGY_PRESETS: Record<Preset, AudienceStrategy> = {
  normal: {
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
    updated_at: new Date().toISOString(),
  },
  pause_sensitive: {
    preset: 'pause_sensitive',
    label: '连贯表达',
    description: '较早提示长时间停顿。',
    reason: '',
    pause_distract_ms: 2200,
    fast_rate_threshold: 265,
    slow_rate_threshold: 120,
    nod_sensitivity: 0.72,
    whisper_sensitivity: 0.65,
    smile_sensitivity: 0.58,
    source_session_id: null,
    updated_at: new Date().toISOString(),
  },
  pacing_strict: {
    preset: 'pacing_strict',
    label: '语速练习',
    description: '语速加快时及时提醒。',
    reason: '',
    pause_distract_ms: 3000,
    fast_rate_threshold: 240,
    slow_rate_threshold: 125,
    nod_sensitivity: 0.65,
    whisper_sensitivity: 0.7,
    smile_sensitivity: 0.55,
    source_session_id: null,
    updated_at: new Date().toISOString(),
  },
  encouraging: {
    preset: 'encouraging',
    label: '鼓励表达',
    description: '增加点头和微笑，留出思考时间。',
    reason: '',
    pause_distract_ms: 4500,
    fast_rate_threshold: 270,
    slow_rate_threshold: 90,
    nod_sensitivity: 0.85,
    whisper_sensitivity: 0.3,
    smile_sensitivity: 0.82,
    source_session_id: null,
    updated_at: new Date().toISOString(),
  },
}

interface StoreState {
  seeded: boolean
  demoSessionIds: string[]
  sessions: Record<string, Session>
  sessionOrder: string[]
  signals: Record<string, SignalReport>
  feedbacks: Record<string, FeedbackReport>
  annotations: Annotation[]
  activeStrategy: AudienceStrategy
}

const TEMPLATE_RE = /总而言之|综上所述|众所周知|不可否认|一方面.*另一方面|在当今社会|由此可见/
const FILLER_RE = /然后|那个|就是说|嗯|呃/g
const EXAMPLE_RE = /例如|比如|举例|有一次|我曾|上周|昨天|\d/

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'id-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36)
}

function nowIso(): string {
  return new Date().toISOString()
}

function createEmptyState(): StoreState {
  return {
    seeded: false,
    demoSessionIds: [],
    sessions: {},
    sessionOrder: [],
    signals: {},
    feedbacks: {},
    annotations: [],
    activeStrategy: { ...STRATEGY_PRESETS.normal, updated_at: nowIso() },
  }
}

let inMemoryState: StoreState | null = null

function readState(): StoreState {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        return JSON.parse(raw) as StoreState
      }
    } catch {
      // fall through
    }
  }
  if (!inMemoryState) inMemoryState = createEmptyState()
  return inMemoryState
}

function writeState(state: StoreState): void {
  inMemoryState = state
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // ignore storage quota errors
    }
  }
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？!?])|(?<=\.)\s+|[\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function buildStyleNotes(text: string): FeedbackReport['style_notes'] {
  const parts = splitSentences(text)
  if (!parts.length) return []
  const notes: FeedbackReport['style_notes'] = []
  for (const sentence of parts) {
    if (TEMPLATE_RE.test(sentence)) {
      notes.push({
        category: '模板化表达',
        quote: sentence,
        observation: '这里使用了常见的概括语。',
        suggestion: '直接说出你观察到的现象，让听众自己判断。',
      })
    }
    const charCount = (sentence.match(/[\u3400-\u9fffA-Za-z0-9]/g) ?? []).length
    if (charCount > 45) {
      notes.push({
        category: '长句',
        quote: sentence,
        observation: '这句话超过 45 个字，换气机会较少。',
        suggestion: '在原因和结果之间结束前一句，换气后再讲结果。',
      })
    }
  }
  const totalFillers = (text.match(FILLER_RE) ?? []).length
  if (totalFillers >= 3) {
    const worst = parts.reduce((best, cur) =>
      (cur.match(FILLER_RE)?.length ?? 0) > (best.match(FILLER_RE)?.length ?? 0) ? cur : best,
    )
    notes.push({
      category: '填充词',
      quote: worst,
      observation: '多次使用填充词衔接内容。',
      suggestion: '转入下一个观点前，试着安静换气一次。',
    })
  }
  for (const paragraph of text.split(/\r?\n/)) {
    const lines = splitSentences(paragraph)
    if (lines.length && !EXAMPLE_RE.test(lines[0]) && !EXAMPLE_RE.test(lines[lines.length - 1])) {
      notes.push({
        category: '具体案例',
        quote: lines[0],
        observation: '这部分首尾缺少明显的举例提示。',
        suggestion: '补充一件亲历的事情，说明当时的选择和结果。',
      })
    }
  }
  return notes
}

function coveredRatio(events: TimedEvent[], start: number, end: number): number {
  if (end <= start) return 0
  let cursor = start
  let total = 0
  for (const ev of [...events].sort((a, b) => a.start_sec - b.start_sec)) {
    const left = Math.max(cursor, ev.start_sec)
    const right = Math.min(end, ev.end_sec)
    if (right > left) {
      total += right - left
      cursor = right
    }
  }
  return Math.min(1, total / (end - start))
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0
  const idx = (p / 100) * (sorted.length - 1)
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo)
}

export function analyzePcmSamples(
  samples: Float32Array,
  sampleRate: number,
  transcript: string,
  headDownEvents: TimedEvent[],
): Omit<SignalReport, 'id' | 'session_id' | 'created_at' | 'is_reference_only' | 'disclaimer'> {
  const duration = samples.length / sampleRate
  const frameSize = Math.max(1, Math.round(sampleRate * 0.05)) // 50ms
  const framesPerSec = sampleRate / frameSize
  const rms: number[] = []

  for (let i = 0; i < samples.length; i += frameSize) {
    const end = Math.min(samples.length, i + frameSize)
    let sumSq = 0
    for (let j = i; j < end; j++) {
      const v = samples[j]
      sumSq += v * v
    }
    rms.push(Math.sqrt(sumSq / Math.max(1, end - i)))
  }

  const sorted = [...rms].sort((a, b) => a - b)
  const floor = percentile(sorted, 15)
  const peak = percentile(sorted, 95)
  const threshold = Math.max(0.003, Math.min(peak * 0.35, floor * 1.8 + peak * 0.06))

  const pauses: TimedEvent[] = []
  let silentStart: number | null = null
  for (let i = 0; i <= rms.length; i++) {
    const isSilent = i < rms.length ? rms[i] < threshold : false
    if (isSilent && silentStart === null) {
      silentStart = i
    } else if (!isSilent && silentStart !== null) {
      const startSec = Number((silentStart / framesPerSec).toFixed(2))
      const endSec = Number(Math.min(duration, i / framesPerSec).toFixed(2))
      const dur = Number((endSec - startSec).toFixed(2))
      if (dur >= 0.7) {
        pauses.push({ start_sec: startSec, end_sec: endSec, duration_sec: dur })
      }
      silentStart = null
    }
  }

  const pauseRatio = Number(coveredRatio(pauses, 0, duration).toFixed(4))
  const speakingRatio = Number(Math.max(0, 1 - pauseRatio).toFixed(4))
  const mean = rms.length ? rms.reduce((a, b) => a + b, 0) / rms.length : 0
  const variance = rms.length ? rms.reduce((a, b) => a + (b - mean) ** 2, 0) / rms.length : 0
  const std = Math.sqrt(variance)

  const words = transcript.match(/[\u3400-\u9fff]|[A-Za-z]+(?:['-][A-Za-z]+)*/g) ?? []
  const activeSeconds = duration * speakingRatio
  let rateCpm = 0
  if (activeSeconds > 0 && words.length > 0) {
    rateCpm = Number(((words.length * 60) / activeSeconds).toFixed(1))
  } else if (activeSeconds > 0 && rms.length > 3) {
    const p90 = percentile(sorted, 90)
    const peakThresh = Math.max(0.005, p90 * 0.12)
    let last = -3
    let count = 0
    for (let i = 1; i < rms.length - 1; i++) {
      if (rms[i] > rms[i - 1] && rms[i] >= rms[i + 1] && rms[i] > peakThresh) {
        const localMin = Math.min(rms[Math.max(0, i - 2)], rms[Math.max(0, i - 1)], rms[i])
        if (i - last >= 3 && rms[i] - localMin > peakThresh) {
          count++
          last = i
        }
      }
    }
    rateCpm = Number(((count * 60) / activeSeconds).toFixed(1))
  }

  const segments: SignalReport['segments'] = []
  for (let start = 0; start < Math.ceil(duration); start += 15) {
    const end = Number(Math.min(start + 15, duration).toFixed(2))
    const lo = Math.floor(start * framesPerSec)
    const hi = Math.min(rms.length, Math.ceil(end * framesPerSec))
    const slice = rms.slice(lo, hi)
    const segMean = slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : mean
    segments.push({
      start_sec: start,
      end_sec: end,
      rms_mean: Number(segMean.toFixed(4)),
      pause_count: pauses.filter((p) => p.start_sec >= start && p.start_sec < end).length,
      speaking_ratio: Number((1 - coveredRatio(pauses, start, end)).toFixed(4)),
    })
  }

  return {
    source: 'browser_webaudio',
    duration_sec: Number(duration.toFixed(2)),
    pause_count: pauses.length,
    pause_ratio: pauseRatio,
    speaking_ratio: speakingRatio,
    speech_rate_est_cpm: rateCpm,
    rms_mean: Number(mean.toFixed(4)),
    rms_std: Number(std.toFixed(4)),
    head_down_count: headDownEvents.length,
    head_down_ratio: Number(coveredRatio(headDownEvents, 0, duration).toFixed(4)),
    pause_events: pauses,
    head_down_events: headDownEvents,
    segments,
    accuracy_note:
      '音频停顿由浏览器 Web Audio API 按 50 毫秒能量包络实时解算，连续安静至少 0.7 秒记为一次停顿。低头来自浏览器姿态检测或手动记录。语速及动作信号仅供观察趋势。',
  }
}

export function buildFeedbackReport(session: Session, signal: SignalReport): FeedbackReport {
  const tips: string[] = []
  let preset: Preset = 'normal'
  let reason = '沿用均衡课堂设置，继续观察语速和停顿。'

  if (signal.pause_ratio >= 0.25 || signal.pause_count >= 5) {
    preset = 'pause_sensitive'
    reason = '停顿次数较多或占比较高，下轮提前提示较长的停顿。'
    tips.push('回听最长的停顿，在相邻观点之间准备一个过渡词。')
  } else if (signal.speech_rate_est_cpm > 270) {
    preset = 'pacing_strict'
    reason = '估算语速较快，下轮提前提醒语速变化。'
    tips.push('讲完关键数字或术语后，留出一次换气的时间。')
  } else if (
    (signal.speech_rate_est_cpm > 0 && signal.speech_rate_est_cpm < 115) ||
    (signal.rms_mean > 0 && signal.rms_mean < 0.025)
  ) {
    preset = 'encouraging'
    reason = '估算语速较慢或音量较低，下轮增加鼓励动作。'
    tips.push('面向最后一排，把每句话的最后几个字讲清楚。')
  } else {
    tips.push('回听开场和结尾，检查关键词是否清楚。')
  }
  if (signal.head_down_count > 0) {
    tips.push('回看低头记录，试着记住关键词后抬头讲完一句话。')
  }

  const basePreset = STRATEGY_PRESETS[preset]
  const nextStrategy: Recommendation = {
    preset,
    reason,
    pause_distract_ms: basePreset.pause_distract_ms,
    fast_rate_threshold: basePreset.fast_rate_threshold,
    slow_rate_threshold: basePreset.slow_rate_threshold,
    nod_sensitivity: basePreset.nod_sensitivity,
    whisper_sensitivity: basePreset.whisper_sensitivity,
    smile_sensitivity: basePreset.smile_sensitivity,
  }

  const hasText = Boolean(session.draft.trim() || session.transcript.trim())
  const notes = [...buildStyleNotes(session.draft), ...buildStyleNotes(session.transcript)]
  const summaryPrefix = !hasText
    ? '未提供稿件或转写，仅基于音频信号给出参考建议。'
    : notes.length
      ? '建议结合原句练习口头表达。'
      : '可以结合录音检查句间衔接。'

  const cachedSegments = signal.segments.map((part, index) => ({
    index,
    start_sec: part.start_sec,
    end_sec: part.end_sec,
    note: `记录停顿 ${part.pause_count} 次，估算发声时间占 ${Math.round(part.speaking_ratio * 100)}%。`,
    cached: true,
  }))

  return {
    id: uuid(),
    session_id: session.id,
    is_reference_only: true,
    disclaimer: DISCLAIMER,
    provider: 'mock',
    fallback_used: false,
    model: OFFLINE_MODEL,
    summary: summaryPrefix + reason,
    style_notes: notes,
    delivery_tips: tips,
    next_round_strategy: nextStrategy,
    cached_segments: cachedSegments,
    created_at: nowIso(),
  }
}

export function computeAlignmentSummary(
  sessionId: string,
  signal: SignalReport,
  annotations: Annotation[],
  toleranceSec = 2,
): AlignmentSummary {
  const computeKind = (kind: EventType) => {
    const sys = kind === 'pause' ? signal.pause_events : signal.head_down_events
    const man = annotations.filter((a) => a.event_type === kind)
    const used = new Set<number>()
    let matched = 0
    for (const ann of [...man].sort((a, b) => a.start_sec - b.start_sec)) {
      let bestIdx = -1
      let bestDist = Infinity
      sys.forEach((ev, idx) => {
        if (used.has(idx)) return
        const overlap = ann.start_sec <= ev.end_sec && ev.start_sec <= ann.end_sec
        const dist = Math.abs(ann.start_sec - ev.start_sec)
        if ((overlap || dist <= toleranceSec) && dist < bestDist) {
          bestDist = dist
          bestIdx = idx
        }
      })
      if (bestIdx !== -1) {
        used.add(bestIdx)
        matched++
      }
    }
    const precision = sys.length ? Number((matched / sys.length).toFixed(4)) : 0
    const recall = man.length ? Number((matched / man.length).toFixed(4)) : 0
    const diff = sys.length - man.length
    const mae = Math.abs(diff)
    const errorRange =
      diff === 0 ? '系统较人工 0 次' : diff > 0 ? `系统较人工 +${diff} 次` : `系统较人工 ${diff} 次`
    return {
      manual_count: man.length,
      system_count: sys.length,
      matched_events: matched,
      precision,
      recall,
      exact_count_match: diff === 0,
      within_one_match: mae <= 1,
      mae_count: mae,
      error_range: errorRange,
    }
  }

  const pause = computeKind('pause')
  const headDown = computeKind('head_down')
  const exactRate = ((pause.exact_count_match ? 1 : 0) + (headDown.exact_count_match ? 1 : 0)) / 2
  const withinOneRate = ((pause.within_one_match ? 1 : 0) + (headDown.within_one_match ? 1 : 0)) / 2

  return {
    session_id: sessionId,
    tolerance_sec: toleranceSec,
    overall_exact_match_rate: exactRate,
    overall_within_one_rate: withinOneRate,
    metrics: { head_down: headDown, pause },
    is_reference_only: true,
    disclaimer: ALIGNMENT_DISCLAIMER,
  }
}

function escapeCsvCell(value: string | number | boolean): string {
  const s = String(value)
  const safe = /^[=+\-@]/.test(s) ? "'" + s : s
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function renderAlignmentCsv(
  session: Session,
  alignment: AlignmentSummary,
  annotations: Annotation[],
): string {
  const labels: Record<EventType, string> = { pause: '停顿', head_down: '低头' }
  const rows: (string | number | boolean)[][] = [
    ['会话题目', session.term, '模式', session.mode, '容差（秒）', alignment.tolerance_sec],
    ['事件类型', '人工计数', '系统计数', '时间匹配次数', '精确率', '召回率', '次数相同', '相差不超过一次', '绝对误差', '误差范围'],
  ]
  for (const kind of ['pause', 'head_down'] as EventType[]) {
    const m = alignment.metrics[kind]
    rows.push([
      labels[kind],
      m.manual_count,
      m.system_count,
      m.matched_events,
      m.precision,
      m.recall,
      m.exact_count_match,
      m.within_one_match,
      m.mae_count,
      m.error_range,
    ])
  }
  rows.push(['次数相同比例', alignment.overall_exact_match_rate, '相差不超过一次的比例', alignment.overall_within_one_rate])
  rows.push(['标注人', '事件', '开始（秒）', '结束（秒）', '备注'])
  for (const ann of annotations) {
    rows.push([ann.annotator, labels[ann.event_type], ann.start_sec, ann.end_sec, ann.note])
  }
  return '\ufeff' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n')
}

function encodeWavFromSamples(samples: Float32Array, sampleRate: number): Blob {
  const bytes = samples.length * 2
  const buffer = new ArrayBuffer(44 + bytes)
  const view = new DataView(buffer)
  const writeTag = (offset: number, value: string) => {
    for (let i = 0; i < 4; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  writeTag(0, 'RIFF')
  view.setUint32(4, 36 + bytes, true)
  writeTag(8, 'WAVE')
  writeTag(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeTag(36, 'data')
  view.setUint32(40, bytes, true)
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, Math.round(clamped * 12000), true)
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

function synthesizeDemoSamples(seconds: number, interval: number, pauses: [number, number][]): Float32Array {
  const rate = 8000 // 轻量 8kHz，3 段总大小 < 1.3MB，首屏毫秒级生成
  const total = seconds * rate
  const samples = new Float32Array(total)
  for (let i = 0; i < total; i++) {
    const t = i / rate
    const env = Math.pow(Math.sin((Math.PI * (t % interval)) / interval), 4)
    const phase = 2 * Math.PI * 150 * t + 3 * Math.sin(2 * Math.PI * t)
    samples[i] = env * (Math.sin(phase) + 0.35 * Math.sin(phase * 3)) * 0.65
  }
  for (const [s, e] of pauses) {
    const lo = Math.max(0, Math.floor(s * rate))
    const hi = Math.min(total, Math.floor(e * rate))
    samples.fill(0, lo, hi)
  }
  return samples
}

const DEMO_ROUNDS: {
  termId: string
  seconds: number
  interval: number
  pauses: [number, number][]
  draft: string
}[] = [
  {
    termId: 't01',
    seconds: 32,
    interval: 0.35,
    pauses: [
      [3, 5],
      [9, 11],
      [14, 16],
      [19, 22],
      [26, 28],
    ],
    draft:
      '众所周知，整理房间需要花时间。整理桌面时，我们把书归类，也需要消耗能量。房间和外界交换能量，理解熵增时要注意这个条件。',
  },
  {
    termId: 't07',
    seconds: 22,
    interval: 0.2,
    pauses: [
      [7, 8],
      [15, 16],
    ],
    draft:
      '周六只有两个小时，我可以去排练，也可以去听一场讲座。如果讲座是我放弃的选择中最有价值的一个，参加排练的机会成本就是我原本能从讲座中获得的收获。',
  },
  {
    termId: 't28',
    seconds: 27,
    interval: 0.3,
    pauses: [[12, 13]],
    draft:
      '家里的空调怎么知道什么时候该停止制冷？比如把温度设成二十六度，屋里越热，空调越努力工作。等到室温接近目标，制冷就减弱了。这就是负反馈。',
  },
]

let seedingPromise: Promise<void> | null = null

async function ensureSeeded(): Promise<StoreState> {
  const state = readState()
  if (state.seeded) return state
  if (!seedingPromise) {
    seedingPromise = (async () => {
      await resetDemoData(true)
    })().finally(() => {
      seedingPromise = null
    })
  }
  await seedingPromise
  return readState()
}

export async function resetDemoData(onlyIfEmpty = false): Promise<void> {
  const state = readState()
  if (onlyIfEmpty && state.seeded) return

  // 仅清理之前脚本生成的演示会话，保留用户自己练的记录
  for (const oldId of state.demoSessionIds) {
    const oldSession = state.sessions[oldId]
    if (oldSession?.video_filename) {
      await deleteMediaBlob(oldSession.video_filename)
    }
    delete state.sessions[oldId]
    delete state.signals[oldId]
    delete state.feedbacks[oldId]
    state.annotations = state.annotations.filter((a) => a.session_id !== oldId)
    state.sessionOrder = state.sessionOrder.filter((id) => id !== oldId)
    if (state.activeStrategy.source_session_id === oldId) {
      state.activeStrategy.source_session_id = null
    }
  }
  state.demoSessionIds = []

  let lastSid = ''
  const baseTime = Date.now() - 180000
  for (let i = 0; i < DEMO_ROUNDS.length; i++) {
    const round = DEMO_ROUNDS[i]
    const term = BUILTIN_TERMS.find((t) => t.id === round.termId) ?? BUILTIN_TERMS[0]
    const sid = uuid()
    const createdAt = new Date(baseTime + i * 60000).toISOString()
    const samples = synthesizeDemoSamples(round.seconds, round.interval, round.pauses)
    const wavBlob = encodeWavFromSamples(samples, 8000)
    const filename = `demo-${sid}.wav`
    await saveMediaBlob(filename, wavBlob)

    const session: Session = {
      id: sid,
      term_id: term.id,
      term: term.term,
      domain: term.domain,
      mode: 'demo',
      stage: 'completed',
      stage_timings: { ...TIMINGS },
      stage_started_at: createdAt,
      stage_elapsed_sec: { research: 1, draft: 1, memorize: 1, speak: round.seconds },
      notes: '演示音频由浏览器本地合成节奏，供体验停顿检测、语速变化与原句点评。',
      draft: round.draft,
      transcript: '',
      peek_count: 0,
      paste_attempt_count: 0,
      video_filename: filename,
      video_url: null,
      duration_sec: round.seconds,
      strategy_preset: 'normal',
      head_down_events: [],
      live_metrics: null,
      created_at: createdAt,
      updated_at: createdAt,
    }

    const core = analyzePcmSamples(samples, 8000, '', [])
    const signal: SignalReport = {
      id: uuid(),
      session_id: sid,
      is_reference_only: true,
      disclaimer: DISCLAIMER,
      created_at: createdAt,
      ...core,
    }
    const feedback = buildFeedbackReport(session, signal)

    state.sessions[sid] = session
    state.sessionOrder.push(sid)
    state.demoSessionIds.push(sid)
    state.signals[sid] = signal
    state.feedbacks[sid] = feedback
    lastSid = sid
  }

  if (lastSid) {
    state.annotations.push({
      id: uuid(),
      session_id: lastSid,
      annotator: '演示标注',
      event_type: 'pause',
      start_sec: 12.1,
      end_sec: 13.1,
      note: '中间换气',
      created_at: nowIso(),
    })
  }
  state.seeded = true
  writeState(state)
}

async function hydrateSession(session: Session): Promise<Session> {
  const video_url = await resolveMediaUrl(session.video_filename)
  return { ...session, video_url }
}

async function decodeBlobToPcm(blob: Blob): Promise<{ samples: Float32Array; sampleRate: number } | null> {
  if (typeof AudioContext === 'undefined') return null
  const ctx = new AudioContext()
  try {
    const arr = await blob.arrayBuffer()
    const audioBuf = await ctx.decodeAudioData(arr.slice(0))
    const mono = new Float32Array(audioBuf.length)
    for (let ch = 0; ch < audioBuf.numberOfChannels; ch++) {
      const data = audioBuf.getChannelData(ch)
      for (let i = 0; i < data.length; i++) {
        mono[i] += data[i] / audioBuf.numberOfChannels
      }
    }
    return { samples: mono, sampleRate: audioBuf.sampleRate }
  } catch {
    return null
  } finally {
    void ctx.close()
  }
}

export const localEngine = {
  async health() {
    await ensureSeeded()
    return { llm_provider: 'mock' as const, ffmpeg_available: true, standalone: true }
  },

  async terms(): Promise<TermItem[]> {
    return BUILTIN_TERMS
  },

  async randomTerm(domain: string, exclude = ''): Promise<TermItem> {
    const excluded = new Set(exclude.split(',').map((x) => x.trim()).filter(Boolean))
    const pool = BUILTIN_TERMS.filter((t) => (!domain || t.domain === domain) && !excluded.has(t.id))
    if (!pool.length) throw new Error('当前条件下没有可选词条')
    return pool[Math.floor(Math.random() * pool.length)]
  },

  async create(termId: string, mode: Mode): Promise<Session> {
    const state = await ensureSeeded()
    const term = BUILTIN_TERMS.find((t) => t.id === termId)
    if (!term) throw new Error('未找到词条')
    const ts = nowIso()
    const session: Session = {
      id: uuid(),
      term_id: term.id,
      term: term.term,
      domain: term.domain,
      mode,
      stage: 'research',
      stage_timings: { ...TIMINGS },
      stage_started_at: ts,
      stage_elapsed_sec: { research: 0, draft: 0, memorize: 0, speak: 0 },
      notes: '',
      draft: '',
      transcript: '',
      peek_count: 0,
      paste_attempt_count: 0,
      video_filename: null,
      video_url: null,
      duration_sec: 0,
      strategy_preset: state.activeStrategy.preset,
      head_down_events: [],
      live_metrics: null,
      created_at: ts,
      updated_at: ts,
    }
    state.sessions[session.id] = session
    state.sessionOrder.push(session.id)
    writeState(state)
    return session
  },

  async sessions(): Promise<SessionSummary[]> {
    const state = await ensureSeeded()
    const list: SessionSummary[] = []
    for (const id of [...state.sessionOrder].reverse()) {
      const s = state.sessions[id]
      if (!s) continue
      const hydrated = await hydrateSession(s)
      list.push({
        ...hydrated,
        has_signal_report: Boolean(state.signals[id]),
        has_feedback_report: Boolean(state.feedbacks[id]),
      })
    }
    return list
  },

  async detail(id: string): Promise<SessionDetail> {
    const state = await ensureSeeded()
    const s = state.sessions[id]
    if (!s) throw new Error('未找到训练会话')
    const hydrated = await hydrateSession(s)
    return {
      ...hydrated,
      signal_report: state.signals[id] ?? null,
      feedback_report: state.feedbacks[id] ?? null,
      annotations: state.annotations.filter((a) => a.session_id === id),
    }
  },

  async save(id: string, patch: SessionPatch): Promise<Session> {
    const state = await ensureSeeded()
    const s = state.sessions[id]
    if (!s) throw new Error('未找到训练会话')
    const updated: Session = {
      ...s,
      ...patch,
      stage_elapsed_sec: patch.stage_elapsed_sec
        ? { ...s.stage_elapsed_sec, ...patch.stage_elapsed_sec }
        : s.stage_elapsed_sec,
      updated_at: nowIso(),
    }
    state.sessions[id] = updated
    if (patch.transcript !== undefined || patch.head_down_events !== undefined || patch.live_metrics !== undefined) {
      delete state.signals[id]
      delete state.feedbacks[id]
    } else if (patch.draft !== undefined) {
      delete state.feedbacks[id]
    }
    writeState(state)
    return hydrateSession(updated)
  },

  async advance(id: string, targetStage: Stage, clientElapsedSec: number): Promise<Session> {
    const state = await ensureSeeded()
    const s = state.sessions[id]
    if (!s) throw new Error('未找到训练会话')
    if (s.stage === 'completed') throw new Error('训练已经完成')
    const nextStage = STAGES[STAGES.indexOf(s.stage) + 1]
    if (targetStage !== nextStage) {
      throw new Error(`当前阶段为 ${s.stage}，只能进入 ${nextStage}`)
    }
    const serverElapsed = (Date.now() - Date.parse(s.stage_started_at)) / 1000
    const required = s.stage_timings[s.stage]
    const elapsed = s.mode === 'strict' ? serverElapsed : Math.max(clientElapsedSec, serverElapsed)
    if (s.mode === 'strict' && elapsed < required) {
      throw new Error(`${s.stage} 阶段至少需要 ${required} 秒，当前已用 ${Math.floor(elapsed)} 秒`)
    }
    const ts = nowIso()
    s.stage_elapsed_sec[s.stage] = Math.max(0, Math.floor(elapsed))
    s.stage = nextStage
    s.stage_started_at = ts
    s.updated_at = ts
    state.sessions[id] = s
    writeState(state)
    return hydrateSession(s)
  },

  async upload(id: string, file: File, durationSec = 0): Promise<Session> {
    if (!file.size) throw new Error('不能上传空文件')
    const state = await ensureSeeded()
    const s = state.sessions[id]
    if (!s) throw new Error('未找到训练会话')
    if (s.video_filename) {
      await deleteMediaBlob(s.video_filename)
    }
    const ext = (file.name.match(/\.[a-z0-9]+$/i)?.[0] ?? '.webm').toLowerCase()
    const key = `media-${uuid()}${ext}`
    await saveMediaBlob(key, file)
    s.video_filename = key
    s.duration_sec = durationSec
    s.updated_at = nowIso()
    delete state.signals[id]
    delete state.feedbacks[id]
    writeState(state)
    return hydrateSession(s)
  },

  async analyze(id: string): Promise<SignalReport> {
    const state = await ensureSeeded()
    const s = state.sessions[id]
    if (!s) throw new Error('未找到训练会话')

    const blob = s.video_filename ? await loadMediaBlob(s.video_filename) : null
    const decoded = blob ? await decodeBlobToPcm(blob) : null

    let report: SignalReport
    if (decoded && decoded.samples.length > 0) {
      const core = analyzePcmSamples(decoded.samples, decoded.sampleRate, s.transcript, s.head_down_events)
      report = {
        id: uuid(),
        session_id: id,
        is_reference_only: true,
        disclaimer: DISCLAIMER,
        created_at: nowIso(),
        ...core,
      }
      if (!s.duration_sec) {
        s.duration_sec = core.duration_sec
      }
    } else {
      const dur = s.duration_sec || Math.max(1, ...s.head_down_events.map((e) => e.end_sec), 6)
      report = {
        id: uuid(),
        session_id: id,
        is_reference_only: true,
        disclaimer: DISCLAIMER,
        source: 'browser_fallback',
        duration_sec: dur,
        pause_count: 0,
        pause_ratio: 0,
        speaking_ratio: 1,
        speech_rate_est_cpm: s.transcript
          ? Number((((s.transcript.match(/[\u3400-\u9fff]|[A-Za-z]+/g) ?? []).length * 60) / dur).toFixed(1))
          : 0,
        rms_mean: 0,
        rms_std: 0,
        head_down_count: s.head_down_events.length,
        head_down_ratio: Number(coveredRatio(s.head_down_events, 0, dur).toFixed(4)),
        pause_events: [],
        head_down_events: s.head_down_events,
        segments: [{ start_sec: 0, end_sec: dur, rms_mean: 0, pause_count: 0, speaking_ratio: 1 }],
        accuracy_note: '当前浏览器未能解码该音视频轨，仅保留低头与文本转写记录供参考。',
        created_at: nowIso(),
      }
    }

    state.signals[id] = report
    writeState(state)
    return report
  },

  async feedback(id: string): Promise<FeedbackReport> {
    const state = await ensureSeeded()
    const s = state.sessions[id]
    if (!s) throw new Error('未找到训练会话')
    const signal = state.signals[id] ?? (await this.analyze(id))
    const report = buildFeedbackReport(s, signal)
    state.feedbacks[id] = report
    writeState(state)
    return report
  },

  async annotations(sessionId: string): Promise<Annotation[]> {
    const state = await ensureSeeded()
    return state.annotations.filter((a) => a.session_id === sessionId)
  },

  async annotate(input: AnnotationInput): Promise<Annotation> {
    const state = await ensureSeeded()
    if (!state.sessions[input.session_id]) throw new Error('未找到训练会话')
    if (input.end_sec <= input.start_sec || input.start_sec < 0) {
      throw new Error('结束时间必须晚于开始时间')
    }
    const item: Annotation = {
      ...input,
      id: uuid(),
      created_at: nowIso(),
    }
    state.annotations.push(item)
    writeState(state)
    return item
  },

  async removeAnnotation(annId: string): Promise<{ deleted: boolean }> {
    const state = await ensureSeeded()
    state.annotations = state.annotations.filter((a) => a.id !== annId)
    writeState(state)
    return { deleted: true }
  },

  async alignment(sessionId: string, toleranceSec = 2): Promise<AlignmentSummary> {
    const state = await ensureSeeded()
    const signal = state.signals[sessionId]
    if (!signal) throw new Error('请先生成参考信号报告')
    const anns = state.annotations.filter((a) => a.session_id === sessionId)
    return computeAlignmentSummary(sessionId, signal, anns, toleranceSec)
  },

  async exportJsonText(sessionId: string): Promise<string> {
    const detail = await this.detail(sessionId)
    return JSON.stringify(detail, null, 2)
  },

  async exportCsvText(sessionId: string, toleranceSec = 2): Promise<string> {
    const state = await ensureSeeded()
    const s = state.sessions[sessionId]
    if (!s) throw new Error('未找到训练会话')
    const summary = await this.alignment(sessionId, toleranceSec)
    const anns = state.annotations.filter((a) => a.session_id === sessionId)
    return renderAlignmentCsv(s, summary, anns)
  },

  async presets(): Promise<AudienceStrategy[]> {
    return Object.values(STRATEGY_PRESETS)
  },

  async active(): Promise<AudienceStrategy> {
    const state = await ensureSeeded()
    return { ...state.activeStrategy }
  },

  async apply(strategy: Recommendation, sourceSessionId?: string | null): Promise<AudienceStrategy> {
    const state = await ensureSeeded()
    if (strategy.slow_rate_threshold >= strategy.fast_rate_threshold) {
      throw new Error('慢速阈值必须低于快速阈值')
    }
    const base = STRATEGY_PRESETS[strategy.preset]
    const next: AudienceStrategy = {
      ...base,
      ...strategy,
      source_session_id: sourceSessionId ?? null,
      updated_at: nowIso(),
    }
    state.activeStrategy = next
    writeState(state)
    return next
  },
}
