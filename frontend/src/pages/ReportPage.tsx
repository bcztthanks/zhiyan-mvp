import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowClockwise, ArrowRight, DownloadSimple, Play } from '@phosphor-icons/react'
import ReferenceBanner, { Loading, ReferenceTag } from '../components/ReferenceBanner'
import StrategyDetails from '../components/StrategyDetails'
import { api } from '../lib/api'
import { clock, percent, presets } from '../lib/format'
import type { FeedbackReport, SessionDetail, SignalReport } from '../lib/types'
import { message, useLoad } from '../lib/useLoad'

function Playback({ session }: { session: SessionDetail }) {
  const player = useRef<HTMLVideoElement>(null)
  const report = session.signal_report
  const events = report ? [
    ...report.pause_events.map(e => ({ ...e, name: '停顿' })),
    ...report.head_down_events.map(e => ({ ...e, name: e.source === 'auto' ? '低头（自动检测参考）' : '低头' })),
  ].sort((a, b) => a.start_sec - b.start_sec) : []
  function seek(time: number) {
    const media = player.current!
    media.currentTime = time
    void media.play()
  }
  return <div className="space-y-5 lg:sticky lg:top-20">
    <section className="panel space-y-4">
      <div className="row justify-between"><h2>演讲回放</h2><ReferenceTag /></div>
      {session.video_url ? <video ref={player} controls playsInline className="aspect-video w-full rounded-lg bg-ink"
        src={session.video_url} aria-label="演讲回放" /> : <p>本轮没有上传音视频。</p>}
      <h3>时间轴事件</h3>
      <div className="row max-h-64 overflow-auto p-1">
        {events.length === 0 && <p className="hint">暂无可定位的事件。</p>}
        {events.map((item, i) => <button key={i} disabled={!session.video_url} onClick={() => seek(item.start_sec)}
          className="btn px-2 text-sm">
          <Play className="text-brand" />{clock(item.start_sec)} {item.name} {item.duration_sec.toFixed(1)} 秒
        </button>)}
      </div>
    </section>
    <section className="panel">
      <h2>备稿与转写</h2>
      <p className="hint my-3">粘贴素材 {session.paste_attempt_count} 次 · 查看原稿 {session.peek_count} 次</p>
      {[['手写素材', session.notes], ['演讲稿', session.draft], ['演讲转写', session.transcript]].map(([name, value]) =>
        <details key={name} className="border-t py-3">
          <summary className="font-semibold">{name}</summary>
          <p className="mt-2 whitespace-pre-wrap">{value || '本轮未填写'}</p>
        </details>)}
      <div className="row mt-4">
        <button type="button" className="btn" onClick={() => void api.downloadExport(session.id)}>
          <DownloadSimple size={18} />下载完整 JSON 归档包
        </button>
        <Link className="btn" to={'/evaluate?sessionId=' + session.id}>去人工校准评测此会话<ArrowRight size={16} /></Link>
      </div>
    </section>
  </div>
}

function Signals({ report: r }: { report: SignalReport }) {
  return <section className="panel space-y-5">
    <div className="row justify-between"><h2>表达信号参考</h2><ReferenceTag /></div>
    <dl className="grid grid-cols-2 gap-5 sm:grid-cols-3">
      {[
        ['停顿次数', r.pause_count + ' 次'], ['停顿占比', percent(r.pause_ratio)], ['发声占比', percent(r.speaking_ratio)],
        ['估算语速', r.speech_rate_est_cpm + ' 字/分'], ['低头次数', r.head_down_count + ' 次'], ['低头占比', percent(r.head_down_ratio)],
      ].map(([label, value]) => <div key={label}><dt className="hint">{label}</dt><dd className="metric">{value}</dd></div>)}
    </dl>
    {r.segments.length > 0 && <figure className="space-y-3 border-t pt-4">
      <figcaption className="hint">每 15 秒的发声占比</figcaption>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {r.segments.map(s => <div key={s.start_sec} className="min-w-14 text-center text-xs text-body" title={'停顿 ' + s.pause_count + ' 次'}>
          {percent(s.speaking_ratio)}
          <div className="my-2 flex h-20 items-end justify-center border-b">
            <div className="w-7 rounded-t bg-brand" style={{ height: s.speaking_ratio * 100 + '%' }} />
          </div>
          {clock(s.start_sec)}
        </div>)}
      </div>
    </figure>}
    <p className="hint">{r.accuracy_note}</p>
  </section>
}

function Feedback({ report: r }: { report: FeedbackReport }) {
  return <>
    <p className="hint">{r.provider === 'mock' || r.fallback_used ? '离线规则分析' : '在线大模型'}（{r.model}）
      · 分段缓存命中 {r.cached_segments.filter(s => s.cached).length} / {r.cached_segments.length}</p>
    <p>{r.summary}</p>
    {r.style_notes.map((item, i) => <article key={i} className="space-y-3 border-t pt-4">
      <div className="row"><span className="badge">{item.category}</span><ReferenceTag /></div>
      <blockquote className="border-l-4 border-brand bg-tint p-4 text-press">{item.quote}</blockquote>
      <p className="hint">{item.observation}</p>
      <p><strong className="text-ink">改写建议　</strong>{item.suggestion}</p>
    </article>)}
    {r.delivery_tips.length > 0 && <div className="space-y-2 border-t pt-4">
      <h3>表达建议</h3>
      {r.delivery_tips.map((tip, i) => <p className="hint" key={i}>{tip}</p>)}
    </div>}
  </>
}

function Report({ session }: { session: SessionDetail }) {
  const navigate = useNavigate()
  const [signal, setSignal] = useState(session.signal_report)
  const [feedback, setFeedback] = useState(session.feedback_report)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const strategy = feedback?.next_round_strategy
  async function run(apply: boolean) {
    setError('')
    try {
      if (apply && strategy) {
        setBusy('正在更新观众策略…')
        await api.apply(strategy, session.id)
        navigate('/stage2')
      } else {
        if (!signal) {
          setBusy('正在提取表达信号…')
          setSignal(await api.analyze(session.id))
        }
        setBusy('正在生成点评…')
        setFeedback(await api.feedback(session.id))
      }
    } catch (e) { setError(message(e)) } finally { setBusy('') }
  }

  if (session.stage !== 'completed') return <Link className="btn" to={'/stage1?sessionId=' + session.id}>继续未完成的训练</Link>
  return <>
    <ReferenceBanner />
    <div className="row justify-between"><h1>{session.term} · 训练报告</h1>
      <p className="hint">{new Date(session.created_at).toLocaleString('zh-CN')} · {session.mode === 'demo' ? '演示调试' : '正式训练'}</p>
    </div>
    <div className="grid items-start gap-6 lg:grid-cols-[0.85fr_1.15fr]">
      <Playback session={{ ...session, signal_report: signal }} />
      <div className="min-w-0 space-y-5">
        {signal && <Signals report={signal} />}
        <section className="panel space-y-4">
          <div className="row justify-between"><h2>文风参考提示</h2><ReferenceTag /></div>
          {feedback && <Feedback report={feedback} />}
          <button className="btn" disabled={!!busy} onClick={() => run(false)}>
            <ArrowClockwise size={18} />{feedback ? '重新生成点评' : '生成参考报告'}
          </button>
        </section>
        {strategy && <section className="panel space-y-4">
          <div className="row justify-between"><h2>下轮虚拟观众策略</h2><ReferenceTag /></div>
          <h3 className="text-brand">{presets[strategy.preset]}</h3>
          <p>{strategy.reason}</p>
          <StrategyDetails strategy={strategy} />
          <button className="btn primary px-2" disabled={!!busy} onClick={() => run(true)}>应用此策略并前往 3D 舞台再练一轮</button>
        </section>}
        {busy && <p className="notice" role="status">{busy}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </div>
  </>
}

export default function ReportPage() {
  const id = useParams().sessionId!
  const result = useLoad(() => api.detail(id), id)
  return result.data?.id === id ? <Report key={id} session={result.data} /> : <Loading {...result} />
}
