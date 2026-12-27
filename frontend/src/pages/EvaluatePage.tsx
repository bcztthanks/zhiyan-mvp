import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DownloadSimple, Trash } from '@phosphor-icons/react'
import { Loading, ReferenceTag } from '../components/ReferenceBanner'
import { api } from '../lib/api'
import { events, percent } from '../lib/format'
import type { EventType, SessionSummary } from '../lib/types'
import { message, useLoad } from '../lib/useLoad'

const kinds = Object.keys(events) as EventType[]

function Alignment({ id, revision }: { id: string; revision: number }) {
  const result = useLoad(() => api.alignment(id), String(revision))
  const data = result.data
  if (!data) return <Loading {...result} />
  return <section className="panel space-y-5">
    <div className="row justify-between"><h2>人工与系统记录比较</h2><ReferenceTag /></div>
    <div className="grid grid-cols-2 gap-2 rounded-lg bg-tint p-4 text-sm text-body">
      <div>次数精确匹配率<strong className="metric">{percent(data.overall_exact_match_rate)}</strong></div>
      <div>±1 次命中率<strong className="metric">{percent(data.overall_within_one_rate)}</strong></div>
    </div>
    {kinds.map(kind => {
      const m = data.metrics[kind]
      return <article key={kind} className="space-y-3 border-t pt-4">
        <h3>{events[kind]}</h3>
        <dl className="grid grid-cols-3 gap-3">
          {[
            ['系统计数', m.system_count], ['人工计数', m.manual_count], ['时间匹配', m.matched_events],
            ['Precision', percent(m.precision)], ['Recall', percent(m.recall)], ['绝对误差', m.mae_count],
          ].map(([label, value]) => <div key={label}><dt className="hint">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
        </dl>
        <p className="hint">{m.error_range} · 精确匹配{m.exact_count_match ? '成功' : '未达成'} · {m.within_one_match ? '符合' : '超出'} ±1 次范围</p>
      </article>
    })}
    <p className="hint">上方比例按两类事件分别计算后取平均。起点相差不超过 {data.tolerance_sec} 秒或区间重叠时，每个事件最多匹配一次。Precision 表示系统记录中匹配的比例，Recall 表示人工记录中匹配的比例。</p>
    <p className="hint">{data.disclaimer}</p>
    <button type="button" className="btn" onClick={() => void api.downloadCsv(id)}>
      <DownloadSimple size={18} />下载中文 CSV 校准报告
    </button>
  </section>
}

function Review({ session }: { session: SessionSummary }) {
  const player = useRef<HTMLVideoElement>(null)
  const [annotator, setAnnotator] = useState('王奕卓')
  const [starts, setStarts] = useState<Partial<Record<EventType, number>>>({})
  const [kind, setKind] = useState<EventType>('head_down')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const { id } = session
  const items = useLoad(() => api.annotations(id), String(revision))

  async function change(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      setRevision(v => v + 1)
    } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }

  function add(event_type: EventType, start_sec: number, end_sec: number, manual = false) {
    if (!annotator.trim()) return setError('请填写标注人姓名。')
    if (start_sec < 0 || end_sec <= start_sec) return setError('开始时间应从零秒起，结束时间须晚于开始时间。')
    const duration = player.current?.duration || session.duration_sec
    if (duration && end_sec > duration + 0.001) return setError('结束时间超出演讲时长。')
    return change(async () => {
      await api.annotate({ session_id: id, event_type, start_sec, end_sec, annotator: annotator.trim(), note: manual ? note : '' })
      if (manual) {
        setStart('')
        setEnd('')
        setNote('')
      } else setStarts({ ...starts, [event_type]: undefined })
    })
  }

  function mark(type: EventType) {
    if (busy || !player.current) return
    const time = Number(player.current.currentTime.toFixed(3))
    const from = starts[type]
    if (from === undefined) {
      setError('')
      setStarts({ ...starts, [type]: time })
    } else void add(type, from, time)
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || (e.target instanceof Element && e.target.closest('input, textarea, select'))) return
      if (e.key === '1' || e.key === '2') {
        e.preventDefault()
        mark(e.key === '1' ? 'head_down' : 'pause')
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })
  return <div className="split">
    <section className="panel space-y-5">
      <h2>回放与人工标注</h2>
      {session.video_url && <video aria-label="校准回放" ref={player} controls playsInline src={session.video_url} className="aspect-video w-full rounded-lg bg-ink" />}
      <label>标注人姓名<input value={annotator} onChange={e => setAnnotator(e.target.value)} /></label>
      {session.video_url && <div className="row">
        {kinds.map((type, i) => <button disabled={busy} className="btn" key={type} onClick={() => mark(type)}>
          <kbd className="text-brand">{i + 1}</kbd>{starts[type] === undefined ? '开始' : '结束'}{events[type]}
        </button>)}
        {kinds.map(type => starts[type] !== undefined && <p className="notice row" key={type}>
          {events[type]}从 {starts[type]} 秒开始
          <button className="link" onClick={() => setStarts({ ...starts, [type]: undefined })}>取消</button>
        </p>)}
      </div>}
      <form className="space-y-3 border-t pt-4" onSubmit={e => { e.preventDefault(); void add(kind, Number(start), Number(end), true) }}>
        <h3>手动输入时间</h3>
        <label>事件类型<select value={kind} onChange={e => setKind(e.target.value as EventType)}>
          {kinds.map(type => <option key={type} value={type}>{events[type]}</option>)}
        </select></label>
        <div className="grid grid-cols-2 gap-3">
          <label>开始（秒）<input type="number" required min="0" step="any" value={start} onChange={e => setStart(e.target.value)} /></label>
          <label>结束（秒）<input type="number" required min="0" step="any" value={end} onChange={e => setEnd(e.target.value)} /></label>
        </div>
        <label>备注（选填）<input value={note} onChange={e => setNote(e.target.value)} /></label>
        <button className="btn primary" disabled={busy}>添加标注</button>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
      <h3>已保存标注</h3>
      {!items.data ? <Loading {...items} /> : items.data.length === 0 ? <p className="hint">暂无标注。播放时按同一数字键两次，记录开始和结束时间。</p>
        : items.data.map(a => <div className="row justify-between border-t pt-3" key={a.id}>
          <div className="text-sm">{events[a.event_type]}　{a.start_sec} 至 {a.end_sec} 秒<p className="hint">{a.annotator}　{a.note}</p></div>
          <button className="link text-danger" disabled={busy} onClick={() => change(() => api.removeAnnotation(a.id))}><Trash />删除</button>
        </div>)}
    </section>
    {session.has_signal_report ? <Alignment id={id} revision={revision} />
      : <Link className="btn" to={'/report/' + id}>前往报告页生成参考信号</Link>}
  </div>
}

export default function EvaluatePage() {
  const [params, setParams] = useSearchParams()
  const sessions = useLoad(api.sessions)
  const options = sessions.data?.filter(s => s.stage === 'completed')
  const selected = params.get('sessionId') ?? options?.[0]?.id
  const current = options?.find(s => s.id === selected)
  return <>
    <h1>校准评测</h1>
    {!options ? <Loading {...sessions} /> : !options.length ? <div className="panel empty">完成一轮演讲后，即可回放并标注事件。<Link className="link" to="/stage1">开始限时训练</Link></div> : <>
      <label className="max-w-xl">选择已完成的会话
        <select value={current?.id ?? ''} onChange={e => setParams({ sessionId: e.target.value })}>
          {!current && <option value="" disabled>未找到该会话，请重新选择</option>}
          {options.map(s => <option key={s.id} value={s.id}>{s.term} · {new Date(s.created_at).toLocaleString('zh-CN')}</option>)}
        </select>
      </label>
      {current && <Review key={current.id} session={current} />}
    </>}
  </>
}
