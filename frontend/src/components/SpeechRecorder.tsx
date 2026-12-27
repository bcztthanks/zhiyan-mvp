import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Camera, Cube, Microphone, Record, Stop, UploadSimple } from '@phosphor-icons/react'
import { api } from '../lib/api'
import { monitor, testAudio } from '../lib/audio'
import { bindHeadDown, markHeadDown } from '../lib/headPose'
import { canTranscribe, transcribe } from '../lib/speechRecognition'
import type { Session, SessionPatch } from '../lib/types'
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
    if (!recording && !file) return
    return bindHeadDown(mark)
  }, [recording, file, head_down_events])

  function mark() {
    const time = recording ? (performance.now() - started.current) / 1000 : preview.current!.currentTime
    if (time > 0) edit({ head_down_events: markHeadDown(head_down_events, time) })
  }

  async function record(video: boolean) {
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
      const mimeType = video ? 'video/webm' : 'audio/webm'
      if (!MediaRecorder.isTypeSupported(mimeType)) throw new Error('当前浏览器不支持 WebM')
      const capture = new MediaRecorder(stream, { mimeType })
      recorder.current = capture
      const chunks: Blob[] = []
      capture.ondataavailable = event => chunks.push(event.data)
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
        setFile(new File(chunks, 'speech.webm', { type: mimeType }))
      }
      player.removeAttribute('src')
      player.srcObject = stream
      capture.start()
      started.current = performance.now()
      setFile(undefined)
      setRecording(true)
      edit({ head_down_events: [] })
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
      if (test) edit({ head_down_events: [] })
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
      <div className="row">
        {recording ? <button className="btn primary" onClick={() => recorder.current?.stop()}><Stop />结束录制</button> : <>
          <button className="btn primary" disabled={locked || expired} onClick={() => record(true)}><Camera size={18} />开始录像</button>
          <button className="btn" disabled={locked || expired} onClick={() => record(false)}><Microphone size={18} />仅录音</button>
        </>}
        {requesting && <p role="status" className="hint">正在请求设备权限…</p>}
      </div>
      <button className="btn" onClick={mark} disabled={(!file && !recording) || !!progress || completed}>标记一次低头（空格键）</button>
      <p className="hint">录制或回放时手动标记前一秒，已记录 {head_down_events.length} 次，仅供参考。重新录制会清除标记。</p>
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
            edit({ head_down_events: [] })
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
