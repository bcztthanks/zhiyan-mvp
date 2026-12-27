import type { Recommendation } from '../lib/types'
import { percent } from '../lib/format'

export default function StrategyDetails({ strategy: s }: { strategy: Recommendation }) {
  return <dl className="grid grid-cols-2 gap-4 rounded-lg bg-canvas p-4 text-sm sm:grid-cols-3">
    {[
      ['停顿触发', s.pause_distract_ms + ' 毫秒'], ['快速上限', s.fast_rate_threshold + ' 字/分'],
      ['慢速下限', s.slow_rate_threshold + ' 字/分'], ['点头灵敏度', percent(s.nod_sensitivity)],
      ['交谈灵敏度', percent(s.whisper_sensitivity)], ['微笑灵敏度', percent(s.smile_sensitivity)],
    ].map(([name, value]) => <div key={name}><dt className="text-body">{name}</dt><dd className="mt-1 font-semibold">{value}</dd></div>)}
  </dl>
}
