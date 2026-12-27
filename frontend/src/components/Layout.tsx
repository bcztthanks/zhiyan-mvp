import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { List, Waveform, X } from '@phosphor-icons/react'
import { api } from '../lib/api'

const routes = [['/', '首页'], ['/stage1', '限时备稿'], ['/stage2', '3D舞台'], ['/evaluate', '校准评测'], ['/ledger', '台账说明']]

export default function Layout() {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState('连接中')
  const { pathname } = useLocation()
  useEffect(() => {
    setOpen(false)
    window.scrollTo(0, 0)
  }, [pathname])
  useEffect(() => {
    const check = () =>
      api.health().then(
        h => setStatus(h.standalone ? '纯浏览器版' : h.llm_provider === 'openai_compatible' ? '在线模型' : '离线规则'),
        () => setStatus('服务未连接'),
      )
    void check()
    const timer = setInterval(check, 30000)
    return () => clearInterval(timer)
  }, [])

  return <div className="flex min-h-dvh flex-col">
    <header className="sticky top-0 z-20 border-b bg-white">
      <div className="frame flex h-[63px] items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-2 whitespace-nowrap text-xl font-bold" onClick={() => setOpen(false)}>
          <span className="rounded-lg bg-brand p-1.5 text-white"><Waveform size={24} /></span>智言
          <span className="hidden text-sm font-medium text-muted sm:inline">ZhiYan</span>
        </Link>
        <nav aria-label="主要导航" className={(open ? 'flex' : 'hidden') + ' absolute inset-x-0 top-full flex-col gap-1 border-y bg-white p-3 md:static md:flex md:flex-row md:border-0 md:p-0'}>
          {routes.map(([to, name]) => <NavLink key={to} to={to} end={to === '/'} className="navitem" onClick={() => setOpen(false)}>{name}</NavLink>)}
        </nav>
        <div className="flex items-center gap-2 text-xs text-body">
          <span className={'size-2 rounded-full ' + (status === '服务未连接' ? 'bg-danger' : status === '连接中' ? 'bg-muted' : 'bg-ok')} />
          {status}
          <button className="p-2 md:hidden" aria-label="导航菜单" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <X size={22} /> : <List size={22} />}
          </button>
        </div>
      </div>
    </header>
    <main className="frame flex-1 space-y-6 py-7 sm:py-10"><Outlet /></main>
    <footer className="frame row justify-between border-t py-5 text-xs text-body">
      <span>智言 · AI 辅助演讲能力训练平台</span><Link to="/ledger">北京邮电大学 雏雁计划</Link>
    </footer>
  </div>
}
