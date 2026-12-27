import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Camera, Cube, Microphone, Record, Stop, UploadSimple } from '@phosphor-icons/react'
import { api } from '../lib/api'
import { createRecording, monitor, testAudio } from '../lib/audio'
import { bindHeadDown, loadHeadPose, markHeadDown, trackHeadPose } from '../lib/headPose'
import { canTranscribe, transcribe } from '../lib/speechRecognition'
import type { HeadDownEvent, Session, SessionPatch } from '../lib/types'
import { message } from '../lib/useLoad'

interface Props {
  session: Session
  left: number
  edit: (patch: SessionPatch) => void
  flush: () => Promise<void>
}

export default function SpeechRecorder({ session, left, edit, flush }: Props) {
  const navigate = useNavigate()
  const preview = useRef<HTMLVideoElement>(null)
  const meter = useRef<HTMLMeterElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const started = useRef(0)
  const release = useRef<() => void>(() => {})
  const [recording, setRecording] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const [recognize, setRecognize] = useState(false)
  const [listening, setListening] = useState(false)
  const [file, setFile] = useState<File>()
  const [duration, setDuration] = useState(0)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [completed, setCompleted] = useState(false)
  const { id, mode, transcript, head_down_events } = session
  const events = useRef(head_down_events)
  const [autoPose, setAutoPose] = useState(false)
  const [detector, setDetector] = useState<Worker>()
  const [poseStatus, setPoseStatus] = useState('')
  const canSubmit = mode === 'demo' || !left
  const expired = mode === 'strict' && !left
  const locked = recording || requesting || !!progress || completed

  useEffect(() => () => release.current(), [])
  useEffect(() => {
    if (expired && recorder.current?.state === 'recording') recorder.current.stop()
  }, [expired, recording])
  useEffect(() => {
    if (!file || !preview.current) return
    const url = URL.createObjectURL(file)
    preview.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  useEffect(() => {
    if ((!recording && !file) || progress || completed) return
    return bindHeadDown(mark)
  }, [recording, file, progress, completed])

  function saveEvents(next: HeadDownEvent[]) {
    events.current = next
    edit({ head_down_events: next })
  }

  function manualMode() {
    setAutoPose(false)
    setPoseStatus('自动检测不可用，已切换为手动标记。')
  }

  useEffect(() => {
    if (!autoPose) return
    setPoseStatus('正在加载摄像头检测组件…')
    try {
      const stop = loadHeadPose(worker => {
        setDetector(worker)
        setPoseStatus('检测组件已就绪，开始录像后请抬头正视镜头 1.5 秒。')
      }, () => setPoseStatus('当前使用手动标记。组件仍在加载，等待就绪后开始录像可启用自动检测。'), manualMode)
      return () => {
        stop?.()
        setDetector(undefined)
      }
    } catch { manualMode() }
  }, [autoPose])

  useEffect(() => {
    if (!recording || !autoPose || !detector || !preview.current) return
    setPoseStatus('请抬头正视镜头 1.5 秒，正在记录起始角度。')
    return trackHeadPose(detector, preview.current, started.current, event => {
      const next = [...events.current]
      const i = next.findIndex(e => e.source === 'auto' && e.start_sec === event.start_sec)
      if (i < 0) next.push(event)
      else next[i] = event
      saveEvents(next)
    }, () => setPoseStatus('自动检测参考已启用，持续低头至少 0.9 秒记录一次。'), manualMode)
  }, [recording, autoPose, detector])

  function mark() {
    const time = recording ? (performance.now() - started.current) / 1000 : preview.current!.currentTime
    if (time > 0) saveEvents(markHeadDown(events.current, time))
  }

  async function record(video: boolean) {
    if (autoPose && (!video || !detector)) manualMode()
    setError('')
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError('浏览器不支持录制，请上传已有文件或生成测试音频。')
      return
    }
    setRequesting(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video, audio: true })
      const close = () => stream.getTracks().forEach(track => track.stop())
      const player = preview.current
      if (!player) return close()
      release.current = close
      const { capture, file } = createRecording(stream, 'speech')
      recorder.current = capture
      const disconnect = monitor(stream, meter.current!)
      let stopSpeech: (() => void) | undefined
      release.current = () => {
        capture.onstop = null
        if (capture.state === 'recording') capture.stop()
        close()
        disconnect()
        stopSpeech?.()
        player.srcObject = null
        release.current = () => {}
      }
      capture.onstop = () => {
        setDuration((performance.now() - started.current) / 1000)
        release.current()
        setRecording(false)
        setListening(false)
        if (detector) {
          setAutoPose(false)
          setPoseStatus('')
        }
        try { setFile(file()) } catch (e) { setError(message(e)) }
      }
      player.removeAttribute('src')
      player.muted = true
      player.autoplay = true
      player.srcObject = stream
      capture.start()
      started.current = performance.now()
      setFile(undefined)
      setRecording(true)
      saveEvents([])
      if (recognize) {
        setListening(true)
        stopSpeech = transcribe(text => edit({ transcript: text }), () => setListening(false))
      }
    } catch (e) {
      release.current()
      setRecording(false)
      setListening(false)
      setError('无法开始录制，请检查设备和权限，也可以上传文件或生成测试音频。' + message(e))
    } finally {
      setRequesting(false)
    }
  }

  async function submit(test: boolean) {
    if (locked || !canSubmit) return
    setError('')
    setProgress('正在准备音视频…')
    try {
      const media = test ? await testAudio() : file
      if (test) saveEvents([])
      await flush()
      setProgress('1 / 3　正在上传音视频…')
      if (media) await api.upload(id, media, test ? 6 : duration)
      await api.advance(id, 'completed', session.stage_timings.speak - left)
      setCompleted(true)
      setProgress('2 / 3　正在分析停顿、语速和低头记录…')
      await api.analyze(id)
      setProgress('3 / 3　正在生成原句点评和观众策略…')
      await api.feedback(id)
      navigate('/report/' + id, { replace: true })
    } catch (e) {
      setError(message(e))
      setProgress('')
    }
  }

  return <div className="split">
    <section className="panel space-y-4">
      <div className="row justify-between">
        <h2>对镜头脱稿演讲</h2>
        {recording && <span className="badge bg-red-50 text-danger"><Record />录制中</span>}
      </div>
      <video ref={preview} aria-label="演讲预览" playsInline autoPlay={recording} muted={recording} controls={!recording}
        className="aspect-video w-full rounded-lg bg-ink" src={!file && !recording ? session.video_url ?? undefined : undefined} />
      <label>实时音量<meter ref={meter} min={0} max={0.35} className="mt-1 block h-4 w-full" /></label>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={autoPose} disabled={locked || expired}
          onChange={e => { setPoseStatus(''); setAutoPose(e.target.checked) }} />
        尝试启用摄像头自动低头参考检测
      </label>
      {poseStatus && <p className="hint" role="status">{poseStatus}</p>}
      <div className="row">
        {recording ? <button className="btn primary" onClick={() => recorder.current?.stop()}><Stop />结束录制</button> : <>
          <button className="btn primary" disabled={locked || expired} onClick={() => record(true)}><Camera size={18} />开始录像</button>
          <button className="btn" disabled={locked || expired} onClick={() => record(false)}><Microphone size={18} />仅录音</button>
        </>}
        {requesting && <p role="status" className="hint">正在请求设备权限…</p>}
      </div>
      <button className="btn" onClick={mark} disabled={(!file && !recording) || !!progress || completed}>标记一次低头（空格键）</button>
      <p className="hint">录制或回放时手动标记前一秒，已记录 {head_down_events.length} 次，仅供参考。重新录制会清除标记。</p>
      {head_down_events.some(e => e.source === 'auto') &&
        <p className="hint">其中自动检测参考 {head_down_events.filter(e => e.source === 'auto').length} 次。</p>}
      <Link className="link" to={'/stage2?sessionId=' + id}><Cube size={18} />带着本题进入 3D 虚拟舞台演讲</Link>
    </section>
    <section className="panel space-y-4">
      <h2>演讲记录</h2>
      {canTranscribe && <label className="row"><input type="checkbox" checked={recognize} disabled={locked}
        onChange={e => setRecognize(e.target.checked)} />录制时开启中文转写（可能使用浏览器云服务）</label>}
      <label>演讲转写{listening ? ' · 正在识别' : '（选填，可手动补录）'}
        <textarea rows={4} value={transcript} disabled={listening || !!progress || completed} onChange={e => edit({ transcript: e.target.value })} />
      </label>
      <label>上传本地音视频测试文件（最大 150 MB）
        <input type="file" disabled={locked} accept=".webm,.wav,.mp4,.ogg,.m4a" className="file:mr-3 file:font-semibold file:text-brand"
          onChange={e => {
            const selected = e.target.files?.[0]
            if (!selected) return
            setError('')
            setFile(selected)
            setDuration(0)
            saveEvents([])
            e.target.value = ''
          }} />
      </label>
      {file && <p className="hint">待上传文件 · {file.name}</p>}
      {!canSubmit && <p className="notice">正式训练计时结束后可以提交。届时录制将自动停止。</p>}
      <button className="btn primary w-full" disabled={!canSubmit || locked || (!file && !session.video_url)} onClick={() => submit(false)}>
        <UploadSimple size={18} />上传录像并生成参考报告
      </button>
      <button className="btn w-full" disabled={!canSubmit || locked} onClick={() => submit(true)}>生成 6 秒测试音频并提交评测</button>
      {progress && <p role="status" className="notice">{progress}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {completed && error && <Link className="link" to={'/report/' + id}>在报告页继续生成</Link>}
    </section>
  </div>
}
