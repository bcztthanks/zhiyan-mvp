import type {
  AlignmentSummary, Annotation, AnnotationInput, AudienceStrategy, FeedbackReport, Mode, Provider,
  Recommendation, Session, SessionDetail, SessionPatch, SessionSummary, SignalReport, Stage, TermItem,
} from './types'

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function request<T>(path: string, method = 'GET', data?: object, keepalive = false): Promise<T> {
  const form = data instanceof FormData
  const response = await fetch('/api' + path, {
    method, keepalive,
    headers: data && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? data : JSON.stringify(data),
  })
  if (!response.ok) {
    const detail = response.headers.get('content-type')?.includes('json') && (await response.json()).detail
    throw new ApiError(typeof detail === 'string' ? detail : '请求失败，请检查本地服务（' + response.status + '）', response.status)
  }
  return response.json()
}

const session = (id: string) => '/sessions/' + encodeURIComponent(id)

export const api = {
  health: () => request<{ llm_provider: Provider; ffmpeg_available: boolean }>('/health'),
  terms: () => request<TermItem[]>('/terms'),
  randomTerm: (domain: string, exclude = '') => {
    const query = new URLSearchParams()
    if (domain) query.set('domain', domain)
    if (exclude) query.set('exclude', exclude)
    return request<TermItem>('/terms/random?' + query)
  },
  create: (term_id: string, mode: Mode) => request<Session>('/sessions', 'POST', { term_id, mode }),
  sessions: () => request<SessionSummary[]>('/sessions'),
  detail: (id: string) => request<SessionDetail>(session(id)),
  save: (id: string, data: SessionPatch, keepalive = false) => request<Session>(session(id), 'PATCH', data, keepalive),
  advance: (id: string, target_stage: Stage, client_elapsed_sec: number) =>
    request<Session>(session(id) + '/advance', 'POST', { target_stage, client_elapsed_sec }),
  upload: (id: string, file: File, duration?: number) => {
    const form = new FormData()
    form.set('file', file)
    if (duration) form.set('duration_sec', String(duration))
    return request<Session>(session(id) + '/upload', 'POST', form)
  },
  analyze: (id: string) => request<SignalReport>(session(id) + '/analyze', 'POST'),
  feedback: (id: string) => request<FeedbackReport>(session(id) + '/feedback', 'POST'),
  exportUrl: (id: string) => '/api' + session(id) + '/export',
  mediaUrl: (filename: string) => '/api/media/' + encodeURIComponent(filename),
  annotations: (id: string) => request<Annotation[]>('/annotations?session_id=' + encodeURIComponent(id)),
  annotate: (input: AnnotationInput) => request<Annotation>('/annotations', 'POST', input),
  removeAnnotation: (id: string) => request<{ deleted: boolean }>('/annotations/' + encodeURIComponent(id), 'DELETE'),
  alignment: (id: string, tolerance = 2) => request<AlignmentSummary>(session(id) + '/alignment?tolerance_sec=' + tolerance),
  csvUrl: (id: string) => '/api' + session(id) + '/alignment.csv',
  presets: () => request<AudienceStrategy[]>('/strategies/presets'),
  active: () => request<AudienceStrategy>('/strategies/active'),
  apply: (strategy: Recommendation, source_session_id?: string | null) =>
    request<AudienceStrategy>('/strategies/active', 'PUT', {
      ...strategy,
      source_session_id: source_session_id ?? null,
    }),
}
