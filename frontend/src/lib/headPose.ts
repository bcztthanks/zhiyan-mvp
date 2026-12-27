import type { HeadDownEvent } from './types'

export class HeadDownTracker {
  private calibrationStart = 0
  private sum = 0
  private count = 0
  private baseline: number | undefined
  private last = 0
  private start: number | undefined
  private recorded = false

  get calibrated() { return this.baseline !== undefined }

  sample(ms: number, pitch: number | null): HeadDownEvent | undefined {
    const gap = ms - this.last > 400
    const previous = this.last
    this.last = ms
    if (this.baseline === undefined) {
      if (gap || pitch === null) this.count = this.sum = 0
      if (pitch === null) return
      if (!this.count) this.calibrationStart = ms
      this.sum += pitch
      this.count++
      if (ms - this.calibrationStart >= 1500) this.baseline = this.sum / this.count
      return
    }
    if (gap || pitch === null || pitch - this.baseline <= 18) {
      const event = this.recorded ? this.event(gap || pitch === null ? previous : ms) : undefined
      this.start = undefined
      this.recorded = false
      return event
    }
    this.start ??= ms
    if (!this.recorded && ms - this.start >= 900) {
      this.recorded = true
      return this.event(ms)
    }
  }

  private event(end: number): HeadDownEvent {
    const start = this.start!
    return { start_sec: start / 1000, end_sec: end / 1000, duration_sec: (end - start) / 1000, source: 'auto' }
  }
}

export function loadHeadPose(ready: (worker: Worker) => void, slow: () => void, failed: () => void) {
  if (!navigator.onLine) return failed()
  const worker = new Worker(new URL('./pose.worker.ts', import.meta.url))
  const notice = window.setTimeout(slow, 950)
  const timeout = window.setTimeout(failed, 15000)
  function clearTimers() {
    clearTimeout(notice)
    clearTimeout(timeout)
    window.removeEventListener('offline', failed)
  }
  window.addEventListener('offline', failed)
  worker.onerror = failed
  worker.onmessage = ({ data }) => {
    clearTimers()
    if (data === 'ready') ready(worker)
    else failed()
  }
  return () => {
    clearTimers()
    worker.terminate()
  }
}

export function trackHeadPose(worker: Worker, video: HTMLVideoElement, started: number,
  update: (event: HeadDownEvent) => void, calibrated: () => void, failed: () => void) {
  const tracker = new HeadDownTracker()
  let busy = false
  let stopped = false
  let lastFrame = -1
  function sample(ms: number, pitch: number | null) {
    const before = tracker.calibrated
    const event = tracker.sample(ms, pitch)
    if (!before && tracker.calibrated) calibrated()
    if (event) update(event)
  }
  worker.onmessage = ({ data }) => {
    busy = false
    if (data === 'error') return failed()
    sample(data.ms, data.pitch)
  }
  const timer = window.setInterval(async () => {
    if (busy || video.readyState < 2 || video.currentTime === lastFrame) return
    busy = true
    lastFrame = video.currentTime
    const ms = Math.round(performance.now() - started)
    try {
      const frame = await createImageBitmap(video)
      if (stopped) return frame.close()
      worker.postMessage({ frame, ms }, [frame])
    } catch {
      if (!stopped) failed()
    }
  }, 100)
  return () => {
    stopped = true
    clearInterval(timer)
    worker.onmessage = null
    sample(Math.round(performance.now() - started), null)
  }
}

// 手动标记覆盖按键前一秒，时间始终以媒体起点为准。
export function markHeadDown(events: HeadDownEvent[], time: number) {
  const end_sec = Number(time.toFixed(3))
  const start_sec = Math.max(0, end_sec - 1)
  return [...events, { start_sec, end_sec, duration_sec: end_sec - start_sec }]
}

export function bindHeadDown(mark: () => void) {
  function press(e: KeyboardEvent) {
    if (e.code !== 'Space' || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.target !== document.body) return
    e.preventDefault()
    mark()
  }
  window.addEventListener('keydown', press)
  return () => window.removeEventListener('keydown', press)
}
