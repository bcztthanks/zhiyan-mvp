import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, ChartLine, ClockCounterClockwise, Cube, Microphone, Notebook, Timer, UsersThree } from '@phosphor-icons/react'
import { Loading, ReferenceTag } from '../components/ReferenceBanner'
import TrendSparkline from '../components/TrendSparkline'
import { api } from '../lib/api'
import { phases, relativeTime } from '../lib/format'
import { useLoad } from '../lib/useLoad'
import type { SessionSummary } from '../lib/types'

function Process() {
  const [active, setActive] = useState(0)
  const strategy = useLoad(api.active)
  return <section className="panel space-y-5">
    <div className="row justify-between">
      <h2>训练流程</h2><span className="badge"><Timer size={16} />25 分钟</span>
    </div>
    <div className="grid grid-cols-4 gap-2">
      {phases.map(({ minutes, name }, i) => <button key={name} aria-pressed={active === i} onClick={() => setActive(i)}
        className="rounded-lg bg-canvas py-4 text-body hover:bg-tint aria-pressed:bg-brand aria-pressed:text-white">
        <span className="block text-3xl font-bold tracking-tight sm:text-4xl">{minutes}<span className="ml-1 text-xs font-normal">分</span></span>
        <span className="mt-2 block text-xs sm:text-sm">{name}</span>
      </button>)}
    </div>
    <p className="hint min-h-12 sm:min-h-6" aria-live="polite">{phases[active].tip}</p>
    <div className="row border-t pt-4 text-sm text-body">
      <UsersThree size={22} className="text-brand" />3D 观众策略
      {strategy.data ? <strong className="ml-auto text-ink">{strategy.data.label}</strong> : <Loading {...strategy} />}
    </div>
  </section>
}

function Trends({ sessions }: { sessions: SessionSummary[] }) {
  const reports = useLoad(async () => {
    const selected = sessions.filter(s => s.has_signal_report).slice(0, 8).reverse()
    const details = await Promise.all(selected.map(s => api.detail(s.id)))
    return details.flatMap(s => s.signal_report ? [s.signal_report] : [])
  })
  if (!reports.data) return <Loading {...reports} />
  if (!reports.data.length) return <div className="empty"><ChartLine size={38} className="text-muted" />
    完成演讲后，在这里查看停顿和语速的变化。</div>
  return <div className="space-y-4">
    <TrendSparkline values={reports.data.map(r => Number((100 * r.pause_ratio).toFixed(1)))} label="停顿占比" unit="%" />
    <TrendSparkline values={reports.data.map(r => Math.round(r.speech_rate_est_cpm))} label="估算语速" unit="字/分钟" />
    <p className="hint">最近 {reports.data.length} 轮，右侧为最新记录。</p>
  </div>
}

export default function HomePage() {
  const history = useLoad(api.sessions)
  const recent = history.data?.slice().sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  return <>
    <div className="grid items-center gap-8 py-2 lg:grid-cols-[1.05fr_1fr] lg:gap-14 lg:py-7">
      <div>
        <div className="row text-sm font-semibold text-brand"><Microphone size={20} />限时脱稿演讲训练</div>
        <h1 className="mt-4 text-[clamp(2rem,4.3vw,3.6rem)] leading-[1.2]">抽到一个陌生词，<span className="block text-brand">用自己的话讲清楚。</span></h1>
        <p className="mt-5 max-w-md">独立查资料、写稿、脱稿演讲。讲完后，再听回放，查看 AI 对原句和表达节奏的建议。</p>
        <div className="row mt-7">
          <Link className="btn primary min-h-12" to="/stage1">开始限时训练<ArrowRight size={19} /></Link>
          <Link className="btn min-h-12" to="/stage2"><Cube size={19} />体验 3D 虚拟舞台</Link>
        </div>
      </div>
      <Process />
    </div>
    <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
      <section className="panel">
        <h2 className="row mb-5"><ClockCounterClockwise size={22} className="text-brand" />最近训练记录</h2>
        {!recent ? <Loading {...history} /> : recent.length === 0 ? <div className="empty">
          <Notebook size={38} className="text-muted" />还没有训练记录。
          <Link to="/stage1" className="link">抽取第一个题目<ArrowUpRight /></Link>
        </div> : recent.slice(0, 5).map(s => <div key={s.id} className="row justify-between border-t py-4">
          <div><h3>{s.term}</h3><p className="hint">{s.domain} · {relativeTime(s.created_at)} {s.mode === 'demo' && '（演示）'}</p></div>
          {s.stage === 'completed' ? <div className="row">
            <Link className="link" to={'/report/' + s.id}>查看报告</Link>
            <Link className="btn" to={'/evaluate?sessionId=' + s.id}>校准评测</Link>
          </div> : <Link className="link" to={'/stage1?sessionId=' + s.id}>继续训练<ArrowRight /></Link>}
        </div>)}
      </section>
      <section className="panel">
        <div className="row mb-5 justify-between"><h2>多轮趋势概览</h2><ReferenceTag /></div>
        {recent ? <Trends sessions={recent} /> : <Loading {...history} />}
      </section>
    </div>
  </>
}
