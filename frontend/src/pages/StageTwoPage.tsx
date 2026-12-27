import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  CaretDown,
  CaretUp,
  ChatsCircle,
  CheckCircle,
  Eye,
  Gauge,
  Microphone,
  MicrophoneSlash,
  Record,
  SlidersHorizontal,
  Smiley,
  Stop,
  UploadSimple,
  UsersThree,
  WarningCircle,
} from '@phosphor-icons/react'
import { Loading, ReferenceTag } from '../components/ReferenceBanner'
import StrategyDetails from '../components/StrategyDetails'
import {
  BrowserAudioFeatureExtractor,
  makeSimulatedSnapshot,
  SIM_PRESETS,
  type SimulationPreset,
} from '../features/audience/audioFeatures'
import { AudienceScene } from '../features/audience/AudienceScene'
import { AudienceRuleEngine, REACTION_LABELS } from '../features/audience/ruleEngine'
import type {
  AudienceAssetStatus,
  AudioFeatureSnapshot,
  CameraViewMode,
  ReactionType,
  RuleEvaluation,
} from '../features/audience/types'
import { api } from '../lib/api'
import { createRecording, testAudio } from '../lib/audio'
import { clock, presets as presetLabels } from '../lib/format'
import type { AudienceStrategy, SessionDetail } from '../lib/types'
import { message, useLoad } from '../lib/useLoad'

function reactionBadgeStyle(reaction: ReactionType) {
  switch (reaction) {
    case 'smile':
      return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30'
    case 'nod':
      return 'bg-blue-500/20 text-blue-200 border-blue-400/30'
    case 'distracted':
      return 'bg-amber-500/20 text-amber-200 border-amber-400/30'
    case 'whisper':
      return 'bg-orange-500/20 text-orange-200 border-orange-400/30'
    default:
      return 'bg-slate-700/70 text-slate-200 border-slate-500/40'
  }
}

function reactionSeatTileStyle(reaction: ReactionType) {
  switch (reaction) {
    case 'smile':
      return 'border-emerald-300 bg-emerald-50 text-emerald-900'
    case 'nod':
      return 'border-blue-300 bg-tint text-press'
    case 'distracted':
      return 'border-amber-300 bg-amber-50 text-warning'
    case 'whisper':
      return 'border-orange-300 bg-orange-50 text-orange-900'
    default:
      return 'border-line bg-canvas text-body'
  }
}

function ReactionIcon({ reaction }: { reaction: ReactionType }) {
  switch (reaction) {
    case 'smile':
      return <Smiley size={16} />
    case 'nod':
      return <CheckCircle size={16} />
    case 'distracted':
      return <WarningCircle size={16} />
    case 'whisper':
      return <ChatsCircle size={16} />
    default:
      return <UsersThree size={16} />
  }
}

export default function StageTwoPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const sessionId = params.get('sessionId')

  const stageHostRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<AudienceScene | null>(null)
  const [engine] = useState(() => new AudienceRuleEngine())
  const [extractor] = useState(() => new BrowserAudioFeatureExtractor())
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recordStartRef = useRef(0)
  const micRequest = useRef<AbortController | null>(null)
  const [requesting, setRequesting] = useState(false)

  const [webglError, setWebglError] = useState('')
  const [assetStatus, setAssetStatus] = useState<AudienceAssetStatus>({
    mode: 'procedural',
    loadedGltfCount: 0,
    totalSeats: 8,
    note: '程序化默认观众（零版权风险 · 离线可用）',
  })

  const [activeStrategy, setActiveStrategy] = useState<AudienceStrategy | null>(null)
  const [strategyBusy, setStrategyBusy] = useState(false)
  const [strategyError, setStrategyError] = useState('')

  const [cameraMode, setCameraMode] = useState<CameraViewMode>('podium')
  const [inputMode, setInputMode] = useState<'sim' | 'mic'>('sim')
  const [micError, setMicError] = useState('')
  const [showTelemetry, setShowTelemetry] = useState(true)
  const [showOutline, setShowOutline] = useState(false)

  const [simState, setSimState] = useState<SimulationPreset>(SIM_PRESETS[0])
  const [features, setFeatures] = useState<AudioFeatureSnapshot>(() =>
    makeSimulatedSnapshot(SIM_PRESETS[0]),
  )
  const [evaluation, setEvaluation] = useState<RuleEvaluation>(() =>
    engine.evaluate(features),
  )
  const [openedAt] = useState(() => performance.now())
  const lastReaction = useRef(evaluation.dominantReaction)
  const [history, setHistory] = useState<{ time: number; label: string; reason: string }[]>([])

  const [recording, setRecording] = useState(false)
  const [recordElapsed, setRecordElapsed] = useState(0)
  const [recordedFile, setRecordedFile] = useState<File | null>(null)
  const [recordedDuration, setRecordedDuration] = useState(0)
  const [submitProgress, setSubmitProgress] = useState('')
  const [submitError, setSubmitError] = useState('')

  const bootstrap = useLoad(async () => {
    const [presets, active, session] = await Promise.all([
      api.presets(),
      api.active(),
      sessionId ? api.detail(sessionId).catch(() => null) : Promise.resolve(null),
    ])
    return { presets, active, session }
  }, sessionId ?? '')

  const session: SessionDetail | null = bootstrap.data?.session ?? null

  // 同步后端加载的当前策略到规则引擎
  useEffect(() => {
    const active = bootstrap.data?.active
    if (!active) return
    setActiveStrategy(active)
    engine.updateStrategy(active)
  }, [bootstrap.data?.active])

  // 初始化 Three.js 剧场场景
  useEffect(() => {
    const host = stageHostRef.current
    if (!host) return
    try {
      const scene = new AudienceScene(host, setAssetStatus)
      sceneRef.current = scene
      scene.setCameraMode(cameraMode)
      return () => {
        scene.dispose()
        sceneRef.current = null
      }
    } catch (err) {
      setWebglError('当前浏览器环境暂不支持 WebGL 3D 渲染：' + message(err))
    }
  }, [])

  useEffect(() => {
    sceneRef.current?.setCameraMode(cameraMode)
  }, [cameraMode])

  function updateAudience(snap: AudioFeatureSnapshot) {
    const next = engine.evaluate(snap)
    setFeatures(snap)
    setEvaluation(next)
    sceneRef.current?.applyReactions(next.seatReactions, next.dominantReaction, snap)
    if (lastReaction.current !== next.dominantReaction) {
      lastReaction.current = next.dominantReaction
      const entry = { time: snap.timestampMs - openedAt, label: next.dominantLabel, reason: next.triggerReason }
      setHistory(items => [entry, ...items.slice(0, 7)])
    }
  }

  // 模拟模式定时刷新，让防抖与连续时长流畅推进
  useEffect(() => {
    if (inputMode !== 'sim') return
    const runTick = () => updateAudience(makeSimulatedSnapshot(simState))
    runTick()
    const timer = window.setInterval(runTick, 120)
    return () => clearInterval(timer)
  }, [inputMode, simState])

  function selectScene(preset: SimulationPreset) {
    disableMicrophone()
    engine.reset()
    setSimState(preset)
  }

  const shortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.repeat || event.isComposing || event.defaultPrevented || event.altKey || event.ctrlKey ||
        event.metaKey || event.shiftKey || !/^[1-4]$/.test(event.key)) return
    if (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input, textarea, select, [role="textbox"]'))) return
    event.preventDefault()
    selectScene(SIM_PRESETS[Number(event.key) - 1])
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => shortcut(event)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      micRequest.current?.abort()
      const capture = recorderRef.current
      if (capture) {
        capture.onstop = null
        if (capture.state === 'recording') capture.stop()
      }
      extractor.stop()
    }
  }, [])

  // 录制计时显示
  useEffect(() => {
    if (!recording) return
    const id = window.setInterval(() => {
      setRecordElapsed(Math.floor((performance.now() - recordStartRef.current) / 1000))
    }, 250)
    return () => clearInterval(id)
  }, [recording])

  async function switchStrategy(preset: AudienceStrategy) {
    setStrategyBusy(true)
    setStrategyError('')
    try {
      const updated = await api.apply(
        {
          preset: preset.preset,
          reason: `在 3D 舞台手动切换为「${preset.label}」`,
          pause_distract_ms: preset.pause_distract_ms,
          fast_rate_threshold: preset.fast_rate_threshold,
          slow_rate_threshold: preset.slow_rate_threshold,
          nod_sensitivity: preset.nod_sensitivity,
          whisper_sensitivity: preset.whisper_sensitivity,
          smile_sensitivity: preset.smile_sensitivity,
        },
        null,
      )
      setActiveStrategy(updated)
      engine.updateStrategy(updated)
    } catch (e) {
      setStrategyError(message(e))
    } finally {
      setStrategyBusy(false)
    }
  }

  const onMicrophone = useEffectEvent((snap: AudioFeatureSnapshot) => {
    if (inputMode === 'mic') updateAudience(snap)
  })

  function disableMicrophone() {
    micRequest.current?.abort()
    setRequesting(false)
    if (!recorderRef.current) extractor.stop()
    setInputMode('sim')
  }

  async function enableMicrophone(record = false) {
    setSubmitError('')
    setMicError('')
    if (recorderRef.current) {
      setInputMode('mic')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || (record && !window.MediaRecorder)) {
      setMicError('当前浏览器不支持此操作，请使用场景模拟。')
      return
    }
    const request = new AbortController()
    micRequest.current = request
    setRequesting(true)
    try {
      const stream = await extractor.start(onMicrophone, request.signal)
      if (!stream) return
      setInputMode('mic')
      if (!record) return
      const { capture, file } = createRecording(stream, 'stage2-rehearsal')
      capture.onstop = () => {
        recorderRef.current = null
        disableMicrophone()
        setRecording(false)
        setRecordedDuration((performance.now() - recordStartRef.current) / 1000)
        try { setRecordedFile(file()) } catch (e) { setSubmitError(message(e)) }
      }
      capture.start()
      recorderRef.current = capture
      recordStartRef.current = performance.now()
      setRecordElapsed(0)
      setRecordedFile(null)
      setRecording(true)
    } catch (e) {
      if (request.signal.aborted) return
      disableMicrophone()
      setMicError('无法启动麦克风：' + message(e))
    } finally {
      if (!request.signal.aborted) setRequesting(false)
    }
  }

  function stopStageRecording() {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop()
    }
  }

  async function submitRehearsal(useTestWav: boolean) {
    setSubmitError('')
    setSubmitProgress('正在准备上传试讲记录…')
    try {
      const media = useTestWav ? await testAudio() : recordedFile
      if (!media) {
        setSubmitError('请先录制一段试讲，或点击生成 6 秒测试音频体验完整闭环。')
        setSubmitProgress('')
        return
      }
      const durationSec = useTestWav ? 6 : recordedDuration

      let targetId = session?.id ?? ''
      if (session) {
        // 若从界面一带入且还在演讲前的演示阶段，确保顺着状态机推进到 completed
        if (session.stage === 'speak') {
          const elapsed = (Date.now() - Date.parse(session.stage_started_at)) / 1000
          const remaining = Math.ceil(session.stage_timings.speak - elapsed)
          if (session.mode === 'strict' && remaining > 0) {
            throw new Error(`正式训练还剩 ${remaining} 秒，请在计时结束后提交。`)
          }
          setSubmitProgress('1 / 3　正在上传 3D 舞台试讲录音…')
          await api.upload(session.id, media, durationSec)
          await api.advance(session.id, 'completed', durationSec)
        } else if (session.stage === 'completed') {
          setSubmitProgress('1 / 3　正在更新本轮试讲录音…')
          await api.upload(session.id, media, durationSec)
        } else {
          // 仍在查资料/成稿/背诵阶段，新建一次独立舞台排练以免破坏原严格计时会话
          targetId = ''
        }
      }

      if (!targetId) {
        setSubmitProgress('1 / 3　正在为本次 3D 舞台试讲建立归档会话…')
        const term = await api.randomTerm('')
        const created = await api.create(term.id, 'demo')
        await api.advance(created.id, 'draft', 1)
        await api.advance(created.id, 'memorize', 1)
        await api.advance(created.id, 'speak', 1)
        await api.upload(created.id, media, durationSec)
        await api.advance(created.id, 'completed', Math.ceil(durationSec))
        targetId = created.id
      }

      setSubmitProgress('2 / 3　正在分析停顿与语速信号…')
      await api.analyze(targetId)
      setSubmitProgress('3 / 3　正在生成参考点评并更新下轮策略…')
      await api.feedback(targetId)
      navigate('/report/' + targetId)
    } catch (e) {
      setSubmitError(message(e))
      setSubmitProgress('')
    }
  }

  const outlineLines = useMemo(() => {
    if (!session?.draft) return []
    return session.draft
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((line) => {
        const first = line.split(/[。？！!?；]/)[0]
        return first.length > 34 ? first.slice(0, 34) + '…' : first
      })
  }, [session?.draft])

  const presetList = bootstrap.data?.presets ?? []

  return (
    <div className="space-y-6">
      <div className="row justify-between">
        <div className="space-y-1">
          <div className="row">
            <h1>3D 虚拟观众舞台</h1>
            <ReferenceTag />
            {activeStrategy && (
              <span className="badge">
                当前策略：{activeStrategy.label}
              </span>
            )}
            {activeStrategy?.source_session_id && (
              <span className="badge bg-emerald-50 text-ok">已继承上轮点评回写策略</span>
            )}
          </div>
          <p className="hint">
            第一人称讲台视角 · 浏览器本地规则引擎百毫秒级驱动台下反应，不调用大模型实时响应，不评分、不排名。
          </p>
        </div>
        {session && (
          <div className="row">
            <span className="badge">当前题目 · {session.term}</span>
            <Link className="btn" to={'/stage1?sessionId=' + session.id}>
              <ArrowLeft size={16} />
              返回界面一
            </Link>
          </div>
        )}
      </div>

      {/* 核心 3D 阶梯演讲厅容器（首屏直接完整呈现） */}
      <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#162033] shadow-sm">
        <div className="relative flex w-full flex-wrap items-start justify-between gap-2 p-3 lg:aspect-[16/9] lg:max-h-[540px] lg:p-4">
          <div ref={stageHostRef} className="order-last aspect-video min-h-60 w-full lg:absolute lg:inset-0 lg:order-first lg:h-full" aria-label="3D 虚拟观众演讲厅画布" />

          {webglError && (
            <div className="absolute inset-x-0 bottom-0 flex min-h-60 flex-col items-center justify-center gap-3 bg-[#0B1120] p-6 text-center text-slate-200 lg:inset-0">
              <WarningCircle size={40} className="text-amber-400" />
              <p className="max-w-md text-sm text-slate-300">{webglError}</p>
              <p className="text-xs text-slate-400">你仍可使用下方规则引擎遥测面板验证 8 个座位的实时状态变化。</p>
            </div>
          )}

          {/* 左上角克制 HUD：当前主导观众反应 + 本地引擎延迟 */}
          <div className="pointer-events-none relative flex flex-wrap items-center gap-2">
            <span
              className={
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold backdrop-blur-md ' +
                reactionBadgeStyle(evaluation.dominantReaction)
              }
            >
              <ReactionIcon reaction={evaluation.dominantReaction} />
              台下主导反应：{evaluation.dominantLabel}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-600/60 bg-slate-900/75 px-3 py-1.5 font-mono text-xs text-slate-200 backdrop-blur-md">
              <Gauge size={14} className="text-blue-300" />
              {evaluation.latencyMs.toFixed(1)} ms · 本地规则引擎
            </span>
            {recording && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-400/50 bg-red-950/80 px-3 py-1.5 font-mono text-xs font-semibold text-red-200 backdrop-blur-md">
                <Record size={14} weight="fill" className="text-red-400" />
                录制中 {clock(recordElapsed)}
              </span>
            )}
          </div>

          {/* 右上角：视角切换与提纲开关 */}
          <div className="relative flex flex-wrap items-center gap-1.5">
            {(
              [
                ['podium', '讲台视角'],
                ['front_row', '前排特写'],
                ['wide', '全景剧场'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={cameraMode === mode}
                onClick={() => setCameraMode(mode)}
                className="rounded-lg border border-slate-600/70 bg-slate-900/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 backdrop-blur-md hover:border-blue-400 aria-pressed:border-blue-400 aria-pressed:bg-blue-600 aria-pressed:text-white"
              >
                {label}
              </button>
            ))}
            {outlineLines.length > 0 && (
              <button
                type="button"
                onClick={() => setShowOutline((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-600/70 bg-slate-900/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 backdrop-blur-md hover:border-blue-400"
              >
                <Eye size={14} />
                {showOutline ? '收起提纲' : '提纲'}
              </button>
            )}
          </div>

          {/* 可选浮动提纲卡片（仅在从界面一带入讲稿时可用） */}
          {showOutline && outlineLines.length > 0 && (
            <aside className="absolute right-4 bottom-16 max-h-48 w-72 overflow-auto rounded-lg border border-slate-600/80 bg-slate-950/90 p-3.5 text-xs text-slate-200 backdrop-blur-md">
              <p className="mb-2 font-semibold text-blue-300">本轮首句提纲（仅辅助回忆）</p>
              <ol className="list-decimal space-y-1.5 pl-4">
                {outlineLines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ol>
            </aside>
          )}

        </div>
        <p className="px-4 py-2 text-xs text-slate-200 sm:text-sm">
          {evaluation.dominantLabel} · {evaluation.triggerReason}
        </p>

        {/* 舞台下沿操作条 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-950 px-4 py-3 text-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={inputMode === 'sim'}
              onClick={disableMicrophone}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-blue-400 aria-pressed:border-blue-500 aria-pressed:bg-blue-600 aria-pressed:text-white"
            >
              <SlidersHorizontal size={15} />
              场景模拟（免麦体验）
            </button>
            <button
              type="button"
              aria-pressed={inputMode === 'mic'}
              disabled={requesting}
              onClick={() => void (inputMode === 'mic' ? disableMicrophone() : enableMicrophone())}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-blue-400 aria-pressed:border-emerald-500 aria-pressed:bg-emerald-700 aria-pressed:text-white"
            >
              {inputMode === 'mic' ? <MicrophoneSlash size={15} /> : <Microphone size={15} />}
              {requesting ? '正在请求麦克风权限…' : inputMode === 'mic' ? '关闭麦克风驱动' : '开启麦克风驱动'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {recording ? (
              <button
                type="button"
                onClick={stopStageRecording}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                <Stop size={15} />
                结束台下试讲录制
              </button>
            ) : (
              <button
                type="button"
                disabled={!!submitProgress || requesting}
                onClick={() => void enableMicrophone(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:border-blue-400"
              >
                <Record size={15} className="text-red-400" />
                对台下观众录音试讲
              </button>
            )}
            <button
              type="button"
              disabled={!!submitProgress || recording || requesting}
              onClick={() => void submitRehearsal(!recordedFile)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:bg-press"
            >
              <UploadSimple size={15} />
              {recordedFile ? '提交试讲并生成报告' : '用 6 秒测试音频走通报告闭环'}
            </button>
            <button
              type="button"
              aria-expanded={showTelemetry}
              onClick={() => setShowTelemetry((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-300 hover:border-slate-500"
            >
              {showTelemetry ? <CaretUp size={14} /> : <CaretDown size={14} />}
              {showTelemetry ? '收起控制与遥测' : '展开控制与遥测'}
            </button>
          </div>
        </div>
      </section>

      {micError && <p className="notice warning" role="status">{micError}</p>}
      {submitProgress && <p className="notice" role="status">{submitProgress}</p>}
      {submitError && <p className="error" role="alert">{submitError}</p>}

      {/* 策略继承与热切换栏 */}
      <section className="panel space-y-4">
        <div className="row justify-between">
          <div className="row">
            <UsersThree size={20} className="text-brand" />
            <h2>观众反应策略切换</h2>
            {activeStrategy?.source_session_id && (
              <span className="badge bg-emerald-50 text-ok">来自上轮点评回写</span>
            )}
          </div>
          {activeStrategy && (
            <span className="hint">
              当前生效：<strong className="text-ink">{activeStrategy.label}</strong>
              {activeStrategy.reason ? ` · ${activeStrategy.reason}` : ''}
            </span>
          )}
        </div>

        {!bootstrap.data ? (
          <Loading {...bootstrap} />
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {presetList.map((item) => {
              const selected = activeStrategy?.preset === item.preset
              return (
                <button
                  key={item.preset}
                  disabled={strategyBusy}
                  aria-pressed={selected}
                  onClick={() => void switchStrategy(item)}
                  className="rounded-lg border p-3.5 text-left transition hover:border-brand aria-pressed:border-brand aria-pressed:bg-tint"
                >
                  <div className="row justify-between">
                    <span className="text-sm font-semibold text-ink">{item.label}</span>
                    {selected && <CheckCircle size={16} className="text-brand" />}
                  </div>
                  <p className="hint mt-1 whitespace-normal text-xs">{item.description}</p>
                </button>
              )
            })}
          </div>
        )}
        {strategyError && <p className="error" role="alert">{strategyError}</p>}
      </section>

      {/* 可折叠实时控制与遥测面板 */}
      {showTelemetry && (
        <div className="split">
          <section className="panel space-y-5">
            <div className="row justify-between">
              <h2>{inputMode === 'sim' ? '场景模拟与特征调节' : '麦克风实时特征流'}</h2>
              <span className="badge">{inputMode === 'sim' ? '模拟驱动' : '实时采集'}</span>
            </div>
            <p className="hint text-xs">快捷键 1–4 切换场景{recording && '，录音继续'}</p>

            {inputMode === 'sim' ? (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  {SIM_PRESETS.map((preset, index) => {
                    const active = simState.id === preset.id
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={active}
                        aria-keyshortcuts={String(index + 1)}
                        onClick={() => selectScene(preset)}
                        className="rounded-lg border p-3 text-left whitespace-normal transition hover:border-brand aria-pressed:border-brand aria-pressed:bg-tint"
                      >
                        <span className="block text-sm font-semibold text-ink"><kbd className="mr-2 text-brand">{index + 1}</kbd>{preset.label}</span>
                        <span className="hint mt-1 block whitespace-normal text-xs">{preset.description}</span>
                      </button>
                    )
                  })}
                </div>

                <div className="space-y-4 border-t pt-4">
                  <label>
                    <span className="flex justify-between">
                      <span>音量强度（RMS）</span>
                      <span className="font-mono text-ink">{simState.rms.toFixed(2)}</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={0.6}
                      step={0.01}
                      value={simState.rms}
                      onChange={(e) => {
                        const rms = Number(e.target.value)
                        setSimState((s) => ({
                          ...s,
                          id: 'custom',
                          rms,
                          isSpeaking: rms >= 0.025 && s.pauseMs < 2000,
                        }))
                      }}
                    />
                  </label>

                  <label>
                    <span className="flex justify-between">
                      <span>连续停顿时长（毫秒）</span>
                      <span className="font-mono text-ink">{simState.pauseMs} ms</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={5500}
                      step={100}
                      value={simState.pauseMs}
                      onChange={(e) => {
                        const pauseMs = Number(e.target.value)
                        setSimState((s) => ({
                          ...s,
                          id: 'custom',
                          pauseMs,
                          isSpeaking: pauseMs < 1800 && s.rms >= 0.025,
                        }))
                      }}
                    />
                  </label>

                  <label>
                    <span className="flex justify-between">
                      <span>估算语速（字/分钟）</span>
                      <span className="font-mono text-ink">{simState.speechRateCpm} 字/分</span>
                    </span>
                    <input
                      type="range"
                      min={60}
                      max={350}
                      step={5}
                      value={simState.speechRateCpm}
                      onChange={(e) =>
                        setSimState((s) => ({ ...s, id: 'custom', speechRateCpm: Number(e.target.value) }))
                      }
                    />
                  </label>

                  <label>
                    <span className="flex justify-between">
                      <span>抑扬顿挫（能量起伏）</span>
                      <span className="font-mono text-ink">{simState.energyVariance.toFixed(2)}</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={0.45}
                      step={0.01}
                      value={simState.energyVariance}
                      onChange={(e) =>
                        setSimState((s) => ({ ...s, id: 'custom', energyVariance: Number(e.target.value) }))
                      }
                    />
                  </label>
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <p className="notice">
                  正在通过 Web Audio API 每 75 ms 采样麦克风音量、停顿与音节节奏。试着停顿 3 秒或加快语速观察台下变化。
                </p>
                <dl className="grid grid-cols-2 gap-4">
                  <div>
                    <dt className="hint">实时音量 RMS</dt>
                    <dd className="metric font-mono">{features.rms.toFixed(3)}</dd>
                  </div>
                  <div>
                    <dt className="hint">连续停顿</dt>
                    <dd className="metric font-mono">{features.pauseMs} ms</dd>
                  </div>
                  <div>
                    <dt className="hint">估算语速</dt>
                    <dd className="metric font-mono">{features.speechRateCpm} 字/分</dd>
                  </div>
                  <div>
                    <dt className="hint">抑扬顿挫</dt>
                    <dd className="metric font-mono">{features.energyVariance.toFixed(2)}</dd>
                  </div>
                </dl>
              </div>
            )}
          </section>

          <section className="panel space-y-5">
            <div className="row justify-between">
              <h2>规则引擎实时遥测</h2>
              <span className="badge">{presetLabels[evaluation.activePreset]}</span>
            </div>

            <div>
              <h3 className="mb-2.5 text-sm text-body">8 席观众实时姿态矩阵（上排后排 · 下排前排）</h3>
              <div className="grid grid-cols-4 gap-1 sm:gap-2">
                {[...evaluation.seatReactions.slice(4, 8), ...evaluation.seatReactions.slice(0, 4)].map(
                  (seat) => (
                    <div
                      key={seat.seatId}
                      className={'rounded-lg border px-1 py-2 text-center text-xs ' + reactionSeatTileStyle(seat.reaction)}
                      title={seat.reason}
                    >
                      <span className="block font-semibold">{seat.label}</span>
                      <span className="mt-1 block">{REACTION_LABELS[seat.reaction]}</span>
                    </div>
                  ),
                )}
              </div>
            </div>

            <div className="space-y-2 border-t pt-4">
              <div className="row justify-between">
                <h3 className="text-sm">实时反应日志</h3>
                <button type="button" className="link" disabled={!history.length} onClick={() => setHistory([])}>清空日志</button>
              </div>
              {!history.length && <p className="hint">主导反应改变时，记录最近 8 次变化。</p>}
              <ol className="max-h-48 space-y-2 overflow-auto text-xs leading-5 text-body" aria-live="polite">
                {history.map(item => <li key={item.time}>
                  <strong className="text-ink">{clock(item.time / 1000)} · {item.label}</strong> · {item.reason}
                </li>)}
              </ol>
            </div>

            {activeStrategy && (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm text-body">当前生效阈值参数</h3>
                <StrategyDetails strategy={activeStrategy} />
              </div>
            )}

            <div className="space-y-1 border-t pt-4 text-xs text-body">
              <p>
                <strong className="text-ink">3D 资产模式：</strong>
                {assetStatus.note}
              </p>
              <p>
                替换外部开源角色请将 Quaternius（CC0）或 Mixamo 导出的 <code>.glb</code> 放入{' '}
                <code>frontend/public/assets/</code> 并更新 <code>audience-manifest.json</code>。
              </p>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
