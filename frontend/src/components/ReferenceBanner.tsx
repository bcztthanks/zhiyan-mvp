import { Info } from '@phosphor-icons/react'

export function ReferenceTag() {
  return <span className="badge warning">仅供参考</span>
}

export default function ReferenceBanner() {
  return <div className="notice warning"><Info size={20} className="mt-0.5" />
    <span>仅供参考，不参与评分或名次比较，不用于判断是否使用 AI。</span>
  </div>
}

export function Loading({ error, retry }: { error: string; retry: () => void }) {
  if (error) return <div role="alert" className="error row">{error}<button className="link" onClick={retry}>重新加载</button></div>
  return <div role="status" aria-label="正在加载数据" className="space-y-2.5 py-2">
    <div className="h-3.5 w-2/3 animate-pulse rounded bg-slate-200/80" />
    <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-200/60" />
  </div>
}
