import { useState } from 'react'

const references = [
  {
    title: 'Your Brain on ChatGPT: Accumulation of Cognitive Debt when Using an AI Assistant for Essay Writing Task',
    status: '已核实 · 预印本',
    source: 'Nataliya Kosmyna、Pattie Maes 等，MIT Media Lab，arXiv，2025 年',
    finding: '54 名高校被试分为大模型、搜索引擎和独立写作三组，使用 32 导 EEG。大模型组神经连接与作品归属感最低，较少能复述原文，第四轮交换条件后仍有适应滞后。',
    note: '引用时标明 arXiv 预印本，尚未经过正式期刊同行评议。',
  },
  {
    title: 'Writing is thinking',
    status: '已核实',
    source: 'Nature Reviews Bioengineering，2025 年 6 月，第 3 卷，第 431 页',
    finding: '社论提出，写作本身就是科学思考的一部分。将写作交给 AI，也会让 AI 代替作者完成部分思考。',
    note: '按社论引用，保留卷号和页码。',
  },
  {
    title: '虚拟观众反馈与演讲者的应激反应',
    status: '核心事实已核实 · 年份与 DOI 待确认',
    source: 'Michigan State University 的 Ralf Schmälzle、Gary Bente 与 Purdue University 的 Sue Lim，Scientific Reports',
    finding: '研究比较沉浸式 VR 中不同观众反馈，记录心率、呼吸、EEG、瞳孔、语音和动作。分心或敌意反馈会增加应激和焦虑，并改变语速。',
    note: '答辩前须核对期刊原文的发表年月和 DOI。',
  },
  {
    title: '中学生 VR 公开演讲训练实验',
    status: '已核实 · 短期自报',
    source: 'Chris Macdonald，University of Cambridge，Frontiers in Virtual Reality，2025 年初',
    finding: '完成一次约 30 分钟、可用智能手机参与的 VR 训练后，自报演讲焦虑的比例从 65% 降至 20%，自信比例从 31% 升至 79%，享受演讲的比例从 34% 升至 86%。',
    note: '仅引用短期自报变化，不能据此推断长期疗效。',
  },
]

const assets = [
  ['程序化低多边形观众', '内置默认', '使用 Three.js 几何体与层级骨骼，离线零延迟即开即用，无第三方版权风险。'],
  ['Ready Player Me', '停服预警', '公开角色编辑平台和公共 API 已于 2026 年 1 月 31 日关闭。台账仅保留历史下载的 .glb 本地使用说明。'],
  ['Quaternius', '推荐 CC0', '优先选择 CC0 基础包和 Universal Animation Library。部分新包采用 QAL，允许修改与商用，禁止转售原始包。'],
  ['Mixamo', '分发限制', '可用于个人、教育及商用项目。记录动作出处，禁止单独打包分发或销售原始 .fbx、.gltf。'],
  ['FFmpeg 与 NumPy', '本地分析', '命令行调用 FFmpeg 转换为 16 kHz 单声道音频，使用 NumPy（BSD-3）提取音量和停顿。'],
  ['Web Audio API', '浏览器标准', '本地计算音量，合成带停顿的测试音频。'],
  ['Web Speech API', '可选服务', '使用浏览器提供的中文转写，可能依赖厂商的在线服务。可手动补录。'],
  ['MediaPipe Tasks Vision', 'Apache-2.0', '可选姿态估计工具，模型权重需要单独托管或下载。当前采用手动低头标记。'],
  ['VERA', '商用限制', '项目资料登记为 MIT，未经明确许可禁止商用。仅参考 14 项信号的命名和提示方式。322 段样本为第三方开源项目自报校准数据。'],
  ['dsh-video-lens', '待核查', '仅参考分段缓存与时间轴点评思路，使用前须核查官方仓库版本与许可。'],
]

const team = [
  ['陶毅文', '训练计时与项目统筹', 'frontend/src/pages/StageOnePage.tsx', 'docs/mentor-report-template.md', 'M1 · 检查四阶段时长和顺序，验证正式模式限制及演示倍速。'],
  ['韦景元', '录像与表达信号', 'frontend/src/pages/ReportPage.tsx', 'backend/app/services/signal_analyzer.py', 'M2、M3 · 验证录制、上传、回放、JSON 导出及低头和停顿标记。'],
  ['王奕卓', '讲后点评与人工校准', 'backend/app/services/llm_service.py', 'backend/app/services/alignment.py', 'M3、M4 · 核查原句引用，在校准页记录至少 10 段真实样本的误差、Precision 和 Recall，导出 CSV。'],
  ['成心宇', '3D 观众与资产许可', 'frontend/src/features/audience/', 'frontend/public/assets/audience-manifest.json', 'M5、M6 · 已内置 8 位程序化观众、四类动作、百毫秒级规则引擎与策略热更新；后续可按清单无缝替换为 Quaternius CC0 / Mixamo 的 .glb 资产并登记许可。'],
]

const tabs = ['核心文献核查表', '开源资产与许可台账', '4 人分工与中期自检清单']

export default function LedgerPage() {
  const [tab, setTab] = useState(0)
  return <>
    <h1>台账说明</h1>
    <nav aria-label="台账分类" className="flex flex-wrap gap-2">
      {tabs.map((name, i) => <button key={name} aria-pressed={tab === i} onClick={() => setTab(i)}
        className="btn aria-pressed:border-brand aria-pressed:bg-tint aria-pressed:text-brand">{name}</button>)}
    </nav>
    {tab === 0 && <>
      <p className="hint">依据 2026 年 12 月 27 日的项目核查记录。正式引用前请核对原文、卷期及研究对象。</p>
      <div className="grid gap-5 md:grid-cols-2">
        {references.map(item => <article className="panel space-y-3" key={item.title}>
          <span className={item.status.includes('待确认') ? 'badge warning' : 'badge bg-emerald-50 text-ok'}>{item.status}</span>
          <h2>{item.title}</h2>
          <p className="hint">{item.source}</p>
          <p>{item.finding}</p>
          <p className="hint border-t pt-3">{item.note}</p>
        </article>)}
      </div>
    </>}
    {tab === 1 && <section className="panel divide-y">
      <h2 className="pb-4">资产来源与使用限制</h2>
      {assets.map(([name, status, detail]) => <div className="grid items-start gap-2 py-4 md:grid-cols-[14rem_8rem_1fr]" key={name}>
        <h3>{name}</h3>
        <span className={'badge justify-self-start ' + (/限制|预警|待核查/.test(status) ? 'warning' : '')}>{status}</span>
        <p className="hint">{detail}</p>
      </div>)}
      <p className="hint pt-4">新增角色或音频模型时，在 docs/asset-license-ledger.md 登记文件名、来源链接、下载日期、许可与商用条件。在 audience-manifest.json 注册角色。</p>
    </section>}
    {tab === 2 && <>
      <p className="hint">中期检查时间为 2026 年 12 月至 2027 年 2 月，验收依据见 docs/midterm-checklist.md。</p>
      <div className="grid gap-5 md:grid-cols-2">
        {team.map(([name, role, module, path, check]) => <section className="panel space-y-3" key={name}>
          <h2>{name}</h2><h3 className="text-brand">{role}</h3>
          <p>{check}</p>
          <code className="block border-t pt-3 text-sm text-body">{module}<br />{path}</code>
        </section>)}
      </div>
    </>}
  </>
}
