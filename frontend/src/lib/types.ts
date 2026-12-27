export type Mode = 'strict' | 'demo'
export type Phase = 'research' | 'draft' | 'memorize' | 'speak'
export type Stage = Phase | 'completed'
export type Preset = 'normal' | 'pacing_strict' | 'pause_sensitive' | 'encouraging'
export type EventType = 'head_down' | 'pause'
export type Provider = 'mock' | 'openai_compatible'

export interface TermItem {
  id: string
  term: string
  domain: string
  difficulty: string
  hint: string
}

export interface Interval {
  start_sec: number
  end_sec: number
}

export interface TimedEvent extends Interval {
  duration_sec: number
}

export interface HeadDownEvent extends TimedEvent {
  source?: 'auto'
}

export interface Session {
  id: string
  term_id: string
  term: string
  domain: string
  mode: Mode
  stage: Stage
  stage_timings: Record<Phase, number>
  stage_started_at: string
  stage_elapsed_sec: Record<Phase, number>
  notes: string
  draft: string
  transcript: string
  peek_count: number
  paste_attempt_count: number
  video_filename: string | null
  video_url: string | null
  duration_sec: number
  strategy_preset: Preset
  head_down_events: HeadDownEvent[]
  live_metrics: Record<string, unknown> | null
  created_at: string
  updated_at: string
}

export type SessionPatch = Partial<Pick<Session, 'notes' | 'draft' | 'transcript' | 'peek_count' |
  'paste_attempt_count' | 'head_down_events' | 'live_metrics' | 'stage_elapsed_sec'>>

export interface SessionSummary extends Session {
  has_signal_report: boolean
  has_feedback_report: boolean
}

export interface SessionDetail extends Session {
  signal_report: SignalReport | null
  feedback_report: FeedbackReport | null
  annotations: Annotation[]
}

interface Reference {
  session_id: string
  is_reference_only: true
  disclaimer: string
}

export interface SignalReport extends Reference {
  id: string
  source: string
  duration_sec: number
  pause_count: number
  pause_ratio: number
  speaking_ratio: number
  speech_rate_est_cpm: number
  rms_mean: number
  rms_std: number
  head_down_count: number
  head_down_ratio: number
  pause_events: TimedEvent[]
  head_down_events: HeadDownEvent[]
  segments: (Interval & { rms_mean: number; pause_count: number; speaking_ratio: number })[]
  accuracy_note: string
  created_at: string
}

export interface Recommendation {
  preset: Preset
  reason: string
  pause_distract_ms: number
  fast_rate_threshold: number
  slow_rate_threshold: number
  nod_sensitivity: number
  whisper_sensitivity: number
  smile_sensitivity: number
}

export interface AudienceStrategy extends Recommendation {
  label: string
  description: string
  source_session_id: string | null
  updated_at: string
}

export interface FeedbackReport extends Reference {
  id: string
  provider: Provider
  fallback_used: boolean
  model: string
  summary: string
  style_notes: { category: string; quote: string; observation: string; suggestion: string }[]
  delivery_tips: string[]
  next_round_strategy: Recommendation
  cached_segments: (Interval & { index: number; note: string; cached: boolean })[]
  created_at: string
}

export interface AnnotationInput extends Interval {
  session_id: string
  annotator: string
  event_type: EventType
  note: string
}

export interface Annotation extends AnnotationInput {
  id: string
  created_at: string
}

export interface AlignmentSummary extends Reference {
  tolerance_sec: number
  overall_within_one_rate: number
  overall_exact_match_rate: number
  metrics: Record<EventType, {
    manual_count: number
    system_count: number
    matched_events: number
    precision: number
    recall: number
    exact_count_match: boolean
    within_one_match: boolean
    mae_count: number
    error_range: string
  }>
}
