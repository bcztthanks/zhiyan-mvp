import { lazy, Suspense } from 'react'
import { BrowserRouter, HashRouter, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import HomePage from './pages/HomePage'
import StageOnePage from './pages/StageOnePage'
import ReportPage from './pages/ReportPage'
import EvaluatePage from './pages/EvaluatePage'
import LedgerPage from './pages/LedgerPage'

const StageTwoPage = lazy(() => import('./pages/StageTwoPage'))
const Router = import.meta.env.VITE_STANDALONE === 'true' ? HashRouter : BrowserRouter

export default function App() {
  return <Router>
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="stage1" element={<StageOnePage />} />
        <Route
          path="stage2"
          element={
            <Suspense fallback={<div className="panel empty">正在加载 3D 虚拟观众舞台…</div>}>
              <StageTwoPage />
            </Suspense>
          }
        />
        <Route path="report/:sessionId" element={<ReportPage />} />
        <Route path="evaluate" element={<EvaluatePage />} />
        <Route path="ledger" element={<LedgerPage />} />
      </Route>
    </Routes>
  </Router>
}
