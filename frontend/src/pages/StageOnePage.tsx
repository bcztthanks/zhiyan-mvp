import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, CheckCircle, Eye, FastForward, LockSimple, Shuffle, UsersThree } from '@phosphor-icons/react'
import { Loading } from '../components/ReferenceBanner'
import SpeechRecorder from '../components/SpeechRecorder'
import { api, ApiError } from '../lib/api'
import { clock, phases, presets } from '../lib/format'
import type { Mode, Session, SessionPatch, TermItem } from '../lib/types'
import { message, useLoad } from '../lib/useLoad'

const storageKey = 'zhiyan.sessionId'

function Prepare({ start }: { start: (session: Session) => void }) {
  const [domain, setDomain] = useState('')
  const [mode, setMode] = useState<Mode>('strict')
  const [term, setTerm] = useState<TermItem>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setup = useLoad(async () => {
    const [terms, strategy, first] = await Promise.all([api.terms(), api.active(), api.randomTerm('')])
    const saved = localStorage.getItem(storageKey)
    const previous = saved ? await api.detail(saved).catch(reason => {
      if (reason instanceof ApiError && reason.status === 404) return null
      throw reason
    }) : null
    return { terms, strategy, first, previous }
  })
  if (!setup.data) return <Loading {...setup} />
  const { terms, strategy, first, previous } = setup.data
  const selected = term ?? first
  const domains = [...new Set(terms.map(t => t.domain))]
  const canChange = terms.some(t => (!domain || t.domain === domain) && t.id !== selected.id)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action() } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }

  function draw(next: string) {
    return run(async () => {
      setTerm(await api.randomTerm(next, next === domain ? selected.id : ''))
      setDomain(next)
    })
  }

  return <>
    <h1>限时备稿</h1>
    {previous && previous.stage !== 'completed' && <div className="notice row justify-between">
      <span>上次练习《{previous.term}》仍在进行中</span>
      <button className="link" disabled={busy} onClick={() => start(previous)}>继续训练<ArrowRight /></button>
    </div>}
    <div className="split">
      <section className="panel space-y-6">
        <div className="row items-end">
          <label className="min-w-0 flex-1">题目领域
            <select value={domain} disabled={busy} onChange={e => draw(e.target.value)}>
              <option value="">全部领域</option>
              {domains.map(d => <option key={d}>{d}</option>)}
            </select>
          </label>
          <button className="btn" disabled={busy || !canChange} onClick={() => draw(domain)}><Shuffle size={18} />换个词</button>
        </div>
        <div className="space-y-5 border-y py-8" aria-live="polite">
          <span className="badge">{selected.domain}</span>
          <h2 className="text-4xl">{selected.term}</h2>
          <p>{selected.hint}</p>
        </div>
        <p className="row text-sm"><UsersThree size={20} />本轮观众策略 <strong className="text-brand">{strategy.label}</strong></p>
      </section>
      <section className="panel space-y-5">
        <h2>训练模式</h2>
        {(['strict', 'demo'] as const).map(value => <button key={value} disabled={busy} aria-pressed={mode === value}
          className="block w-full rounded-lg border p-4 text-left aria-pressed:border-brand aria-pressed:bg-tint" onClick={() => setMode(value)}>
          <span className="row font-semibold">{value === 'strict' ? '正式训练模式' : '演示调试模式'}
            {value === 'demo' && <span className="badge warning">60× 倍速</span>}
            {mode === value && <CheckCircle className="ml-auto text-brand" size={20} />}
          </span>
          <span className="hint mt-2 block whitespace-normal">{value === 'strict'
            ? '查资料 15 分钟，成稿 5 分钟，背诵 2 分钟，演讲 3 分钟。依次计时，不能跳过或返回。'
            : '每分钟缩短为一秒，可以提前进入下一阶段。'}</span>
        </button>)}
        <button className="btn primary w-full" disabled={busy} onClick={() => run(async () => start(await api.create(selected.id, mode)))}>
          开始计时<ArrowRight size={18} />
        </button>
        {error && <p role="alert" className="error">{error}</p>}
      </section>
    </div>
  </>
}

function Memorize({ draft, count, peek }: { draft: string; count: number; peek: () => void }) {
  const [visible, setVisible] = useState(false)
  const lines = draft.split(/\n+/).map(s => s.trim()).filter(Boolean)
  function reveal() {
    if (visible || count || !lines.length) return
    setVisible(true)
    peek()
  }
  useEffect(() => {
    const hide = () => setVisible(false)
    window.addEventListener('blur', hide)
    return () => window.removeEventListener('blur', hide)
  }, [])
  return <section className="panel space-y-5">
    <h2>{visible ? '原稿' : '首句提纲'}</h2>
    {!lines.length ? <p>本轮没有讲稿，请尝试直接复述主要观点。</p> : visible
      ? <p className="whitespace-pre-wrap">{draft}</p>
      : <ol className="list-decimal space-y-3 pl-5">{lines.map((line, i) => {
        const first = line.split(/[。？！!?；]/)[0]
        return <li key={i}>{first.length > 32 ? first.slice(0, 32) + '…' : first}</li>
      })}</ol>}
    <button className="btn touch-none select-none" disabled={!lines.length || (!!count && !visible)}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); reveal() }}
      onLostPointerCapture={() => setVisible(false)} onBlur={() => setVisible(false)}
      onKeyDown={e => { if ([' ', 'Enter'].includes(e.key) && !e.repeat) reveal() }}
      onKeyUp={() => setVisible(false)}>
      <Eye size={18} />{visible ? '松开后收起' : count ? '已查看原稿' : '按住查看原稿一次'}
    </button>
  </section>
}

function Training({ initial, advance }: { initial: Session; advance: (s: Session) => void }) {
  const [session, setSession] = useState(initial)
  const [now, setNow] = useState(Date.now)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [transitionError, setTransitionError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<SessionPatch>({})
  const timer = useRef<number>(0)
  const queue = useRef(Promise.resolve())
  const moving = useRef(false)
  const { id, mode, stage, notes, draft, paste_attempt_count } = session
  const index = phases.findIndex(p => p.key === stage)
  const phase = phases[index]
  const duration = session.stage_timings[phase.key]
  const elapsed = Math.max(0, (now - Date.parse(initial.stage_started_at)) / 1000) * (mode === 'demo' ? 60 : 1)
  const left = Math.max(0, Math.ceil(duration - elapsed))
  const words = draft.replace(/\s/g, '').length

  // 保存请求依次执行，阶段切换等待最后一次写入。
  const flush = useCallback((leaving = false) => {
    clearTimeout(timer.current)
    queue.current = queue.current.catch(() => {}).then(async () => {
      const patch = pending.current
      if (!Object.keys(patch).length) return
      pending.current = {}
      try {
        await api.save(id, patch, leaving)
        setSaveError('')
        if (!Object.keys(pending.current).length) setSaving(false)
      } catch (e) {
        pending.current = { ...patch, ...pending.current }
        setSaveError(message(e))
        throw e
      }
    })
    return queue.current
  }, [id])

  function edit(patch: SessionPatch) {
    setSession(s => ({ ...s, ...patch }))
    Object.assign(pending.current, patch)
    setSaving(true)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => flush().catch(() => {}), 400)
  }

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 100)
    const leave = () => { void flush(true).catch(() => {}) }
    window.addEventListener('pagehide', leave)
    return () => {
      clearInterval(tick)
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [flush])

  async function next() {
    if (moving.current || (mode === 'strict' && left > 0)) return
    moving.current = true
    setBusy(true)
    setTransitionError('')
    try {
      await flush()
      advance(await api.advance(id, phases[index + 1].key, Math.min(duration, elapsed)))
    } catch (e) {
      setTransitionError(message(e))
      moving.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!left && stage !== 'speak') void next()
  }, [left, stage])

  return <>
    <ol className="grid grid-cols-4 gap-2">
      {phases.map((p, i) => <li key={p.key} aria-current={index === i ? 'step' : undefined}
        className={'border-t-4 pt-3 text-center sm:text-left ' + (i <= index ? 'border-brand' : 'text-body')}>
        <strong className="text-sm sm:text-base">{p.name}</strong>
        <span className="mt-1 flex items-center justify-center gap-1 text-xs text-body sm:justify-start">
          {i === index ? <span className="text-brand">进行中</span> : <><LockSimple />{i < index ? '已锁定' : '未解锁'}</>}
        </span>
      </li>)}
    </ol>
    <div className="row justify-between">
      <div className="space-y-2">
        <div className="row"><h1>{session.term}</h1>{mode === 'demo' && <span className="badge warning">演示调试 · 60×</span>}</div>
        <p className="hint">{session.domain} · {presets[session.strategy_preset]}</p>
      </div>
      <div className="row">
        {mode === 'demo' && stage !== 'speak' && <button className="btn" disabled={busy} onClick={next}><FastForward />下一阶段</button>}
        <span role="timer" className="font-mono text-4xl font-semibold tracking-tight text-brand sm:text-5xl">{clock(left)}</span>
      </div>
    </div>
    {transitionError && <p className="error row" role="alert">{transitionError}<button className="link" onClick={next}>重试</button></p>}
    {stage === 'research' && <section className="panel space-y-4">
      <p className={'notice ' + (paste_attempt_count ? 'warning' : '')}>查资料期间请停用 AI。建议手写吸收，避免直接粘贴 AI 稿件。{paste_attempt_count > 0 && '已记录粘贴 ' + paste_attempt_count + ' 次，仅供个人参考。'}</p>
      <label>手写素材
        <textarea rows={10} value={notes} disabled={busy || !left} onPaste={() => edit({ paste_attempt_count: paste_attempt_count + 1 })}
          onChange={e => edit({ notes: e.target.value })} placeholder="记下你找到的事实、出处和个人观察" />
      </label>
    </section>}
    {stage === 'draft' && <div className="split">
      <section className="panel"><h2>手写素材</h2><p className="mt-4 max-h-96 overflow-auto whitespace-pre-wrap">{notes || '本轮未记录素材'}</p></section>
      <section className="panel">
        <label>演讲稿<textarea rows={11} value={draft} disabled={busy || !left} onChange={e => edit({ draft: e.target.value })} /></label>
        <p className="hint mt-3">{words} 字 · 预计 {clock(Math.ceil(words * 60 / 220))}（按每分钟 220 字估算）</p>
      </section>
    </div>}
    {stage === 'memorize' && <Memorize draft={draft} count={session.peek_count} peek={() => edit({ peek_count: session.peek_count + 1 })} />}
    {stage === 'speak' && <SpeechRecorder session={session} left={left} edit={edit} flush={flush} />}
    {saveError ? <p role="alert" className="error row">保存失败，{saveError}<button className="link" onClick={() => flush().catch(() => {})}>重新保存</button></p>
      : <p className="hint text-right">{saving ? '正在保存…' : '已自动保存'}</p>}
  </>
}

export default function StageOnePage() {
  const [params, setParams] = useSearchParams()
  const id = params.get('sessionId')
  const [session, setSession] = useState<Session>()
  const restored = useLoad(async () => id && id !== session?.id ? api.detail(id) : null, id ?? '')
  const current = session?.id === id ? session : restored.data
  function start(s: Session) {
    localStorage.setItem(storageKey, s.id)
    setSession(s)
    setParams({ sessionId: s.id }, { replace: true })
  }
  if (!id) return <Prepare start={start} />
  if (!current || current.id !== id) return <Loading {...restored} />
  if (current.stage === 'completed') return <Link className="btn" to={'/report/' + id}>查看本轮报告</Link>
  return <Training key={id + current.stage} initial={current} advance={setSession} />
}
