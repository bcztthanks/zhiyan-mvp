import type { TimedEvent } from './types'

// 手动标记覆盖按键前一秒，时间始终以媒体起点为准。
export function markHeadDown(events: TimedEvent[], time: number) {
  const end_sec = Number(time.toFixed(3))
  const start_sec = Math.max(0, end_sec - 1)
  return [...events, { start_sec, end_sec, duration_sec: end_sec - start_sec }]
}

export function bindHeadDown(mark: () => void) {
  function press(e: KeyboardEvent) {
    if (e.code !== 'Space' || e.repeat || e.target !== document.body) return
    e.preventDefault()
    mark()
  }
  window.addEventListener('keydown', press)
  return () => window.removeEventListener('keydown', press)
}
