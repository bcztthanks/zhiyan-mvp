export default function TrendSparkline({ values, label, unit }: { values: number[]; label: string; unit: string }) {
  const min = Math.min(...values)
  const span = Math.max(...values) - min
  const points = values.map((v, i) => ({
    x: values.length === 1 ? 165 : 6 + i * 318 / (values.length - 1),
    y: span ? 59 - (v - min) * 50 / span : 34,
  }))
  return <figure>
    <figcaption className="row justify-between text-sm text-body">{label}
      <strong className="text-lg text-ink">{values.at(-1)} {unit}</strong>
    </figcaption>
    <svg viewBox="0 0 330 68" className="w-full text-brand" role="img" aria-label={label + '，从早到晚 ' + values.join('、') + unit}>
      {[9, 34, 59].map(y => <path key={y} d={'M0 ' + y + 'h330'} className="stroke-line" strokeDasharray="4 4" />)}
      <polyline fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" points={points.map(p => [p.x, p.y].join(',')).join(' ')} />
      {points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="3.5" fill="white" stroke="currentColor" strokeWidth="2">
        <title>{values[i]} {unit}</title>
      </circle>)}
    </svg>
  </figure>
}
