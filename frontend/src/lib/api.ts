import { localEngine } from './localEngine'
import type {
  AlignmentSummary,
  Annotation,
  AnnotationInput,
  AudienceStrategy,
  FeedbackReport,
  Mode,
  Provider,
  Recommendation,
  Session,
  SessionDetail,
  SessionPatch,
  SessionSummary,
  SignalReport,
  Stage,
  TermItem,
} from './types'

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

const FORCE_STANDALONE = import.meta.env.VITE_STANDALONE === 'true'
let standaloneMode: boolean | null = FORCE_STANDALONE ? true : null
let modeProbe: Promise<boolean> | null = null

async function isStandalone(): Promise<boolean> {
  if (standaloneMode !== null) return standaloneMode
  if (!modeProbe) {
    modeProbe = (async () => {
      try {
        const controller = new AbortController()
        const timer = window.setTimeout(() => controller.abort(), 1200)
        const res = await fetch('/api/health', { signal: controller.signal })
        clearTimeout(timer)
        const ok = res.ok && (res.headers.get('content-type')?.includes('json') ?? false)
        standaloneMode = !ok
      } catch {
        standaloneMode = true
      }
      return standaloneMode
    })()
  }
  return modeProbe
}

async function request<T>(path: string, method = 'GET', data?: object, keepalive = false): Promise<T> {
  const form = data instanceof FormData
  const response = await fetch('/api' + path, {
    method,
    keepalive,
    headers: data && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? data : JSON.stringify(data),
  })
  if (!response.ok) {
    const detail = response.headers.get('content-type')?.includes('json') && (await response.json()).detail
    throw new ApiError(typeof detail === 'string' ? detail : '请求失败，请检查本地服务（' + response.status + '）', response.status)
  }
  return response.json()
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const session = (id: string) => '/sessions/' + encodeURIComponent(id)

export const api = {
  async health(): Promise<{ llm_provider: Provider; ffmpeg_available: boolean; standalone?: boolean }> {
    if (await isStandalone()) return localEngine.health()
    return request<{ llm_provider: Provider; ffmpeg_available: boolean }>('/health')
  },
  async terms(): Promise<TermItem[]> {
    if (await isStandalone()) return localEngine.terms()
    return request<TermItem[]>('/terms')
  },
  async randomTerm(domain: string, exclude = ''): Promise<TermItem> {
    if (await isStandalone()) return localEngine.randomTerm(domain, exclude)
    const query = new URLSearchParams()
    if (domain) query.set('domain', domain)
    if (exclude) query.set('exclude', exclude)
    return request<TermItem>('/terms/random?' + query)
  },
  async create(term_id: string, mode: Mode): Promise<Session> {
    if (await isStandalone()) return localEngine.create(term_id, mode)
    return request<Session>('/sessions', 'POST', { term_id, mode })
  },
  async sessions(): Promise<SessionSummary[]> {
    if (await isStandalone()) return localEngine.sessions()
    return request<SessionSummary[]>('/sessions')
  },
  async detail(id: string): Promise<SessionDetail> {
    if (await isStandalone()) {
      try {
        return await localEngine.detail(id)
      } catch (e) {
        throw new ApiError(e instanceof Error ? e.message : '未找到训练会话', 404)
      }
    }
    return request<SessionDetail>(session(id))
  },
  async save(id: string, data: SessionPatch, keepalive = false): Promise<Session> {
    if (await isStandalone()) return localEngine.save(id, data)
    return request<Session>(session(id), 'PATCH', data, keepalive)
  },
  async advance(id: string, target_stage: Stage, client_elapsed_sec: number): Promise<Session> {
    if (await isStandalone()) return localEngine.advance(id, target_stage, client_elapsed_sec)
    return request<Session>(session(id) + '/advance', 'POST', { target_stage, client_elapsed_sec })
  },
  async upload(id: string, file: File, duration?: number): Promise<Session> {
    if (await isStandalone()) return localEngine.upload(id, file, duration)
    const form = new FormData()
    form.set('file', file)
    if (duration) form.set('duration_sec', String(duration))
    return request<Session>(session(id) + '/upload', 'POST', form)
  },
  async analyze(id: string): Promise<SignalReport> {
    if (await isStandalone()) return localEngine.analyze(id)
    return request<SignalReport>(session(id) + '/analyze', 'POST')
  },
  async feedback(id: string): Promise<FeedbackReport> {
    if (await isStandalone()) return localEngine.feedback(id)
    return request<FeedbackReport>(session(id) + '/feedback', 'POST')
  },
  exportUrl: (id: string) => '/api' + session(id) + '/export',
  mediaUrl: (filename: string) => '/api/media/' + encodeURIComponent(filename),
  async downloadExport(id: string): Promise<void> {
    if (await isStandalone()) {
      const json = await localEngine.exportJsonText(id)
      triggerDownload(new Blob([json], { type: 'application/json;charset=utf-8' }), `zhiyan-${id}.json`)
      return
    }
    const res = await fetch('/api' + session(id) + '/export')
    if (!res.ok) throw new ApiError('导出失败', res.status)
    triggerDownload(await res.blob(), `zhiyan-${id}.json`)
  },
  async annotations(id: string): Promise<Annotation[]> {
    if (await isStandalone()) return localEngine.annotations(id)
    return request<Annotation[]>('/annotations?session_id=' + encodeURIComponent(id))
  },
  async annotate(input: AnnotationInput): Promise<Annotation> {
    if (await isStandalone()) return localEngine.annotate(input)
    return request<Annotation>('/annotations', 'POST', input)
  },
  async removeAnnotation(id: string): Promise<{ deleted: boolean }> {
    if (await isStandalone()) return localEngine.removeAnnotation(id)
    return request<{ deleted: boolean }>('/annotations/' + encodeURIComponent(id), 'DELETE')
  },
  async alignment(id: string, tolerance = 2): Promise<AlignmentSummary> {
    if (await isStandalone()) return localEngine.alignment(id, tolerance)
    return request<AlignmentSummary>(session(id) + '/alignment?tolerance_sec=' + tolerance)
  },
  csvUrl: (id: string) => '/api' + session(id) + '/alignment.csv',
  async downloadCsv(id: string, tolerance = 2): Promise<void> {
    if (await isStandalone()) {
      const csv = await localEngine.exportCsvText(id, tolerance)
      triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `zhiyan-alignment-${id}.csv`)
      return
    }
    const res = await fetch('/api' + session(id) + '/alignment.csv?tolerance_sec=' + tolerance)
    if (!res.ok) throw new ApiError('下载 CSV 失败', res.status)
    triggerDownload(await res.blob(), `zhiyan-alignment-${id}.csv`)
  },
  async presets(): Promise<AudienceStrategy[]> {
    if (await isStandalone()) return localEngine.presets()
    return request<AudienceStrategy[]>('/strategies/presets')
  },
  async active(): Promise<AudienceStrategy> {
    if (await isStandalone()) return localEngine.active()
    return request<AudienceStrategy>('/strategies/active')
  },
  async apply(strategy: Recommendation, source_session_id?: string | null): Promise<AudienceStrategy> {
    if (await isStandalone()) return localEngine.apply(strategy, source_session_id)
    return request<AudienceStrategy>('/strategies/active', 'PUT', {
      ...strategy,
      source_session_id: source_session_id ?? null,
    })
  },
}
