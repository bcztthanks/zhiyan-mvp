export const phases = [
  { key: 'research', name: '查找资料', minutes: 15, tip: '暂停使用 AI。查阅资料，用自己的话记录例子和观点。' },
  { key: 'draft', name: '整合成稿', minutes: 5, tip: '对照手写素材，写出开场、论点和结尾。' },
  { key: 'memorize', name: '脱稿背诵', minutes: 2, tip: '收起讲稿，看着提纲回忆每个要点。' },
  { key: 'speak', name: '脱稿演讲', minutes: 3, tip: '面对镜头讲述，结束后回放录音并查看表达建议。' },
] as const

export const events = { head_down: '低头看稿', pause: '卡壳停顿' }
export const presets = {
  normal: '均衡课堂', pacing_strict: '语速练习', pause_sensitive: '连贯表达', encouraging: '鼓励表达',
}

export function clock(seconds: number) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)].map(n => String(n).padStart(2, '0')).join(':')
}

export function percent(ratio: number) {
  return Number((ratio * 100).toFixed(1)) + '%'
}

export function relativeTime(value: string) {
  const date = new Date(value)
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return minutes + ' 分钟前'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' 小时前'
  return date.toLocaleDateString('zh-CN')
}
