# 「智言」ZhiYan —— AI 辅助演讲能力训练平台（v1 初版）

> 北邮 2026 年雏雁计划（自主探索类）｜指导教师：梁孔明｜负责人：陶毅文  
> 核心定位：**训练时禁 AI（逼你独立思考），讲完后才让 AI 说话（给参考反馈）。**  
> 严格遵守：**不评分、不排名、不判定稿件是否由 AI 生成。**

## 在线体验（无需安装任何环境）

- **在线网址（GitHub Pages · 纯浏览器运行版）**：https://bcztthanks.github.io/zhiyan-mvp/
- 修改前端后一键更新在线网址：`.\deploy-pages.ps1`

## 本地一键启动（含 Python 后端 · Windows）

```powershell
cd C:\Users\tyw\.gemini\antigravity\scratch\zhiyan-mvp
.\start.ps1
```

默认打开：
- 前端页面：`http://127.0.0.1:5179`
- 后端接口：`http://127.0.0.1:8000/api/health`

> 若首次运行前端依赖未安装，先执行一次：`cd frontend; pnpm.cmd install`。

在 `backend` 目录运行 `python scripts/seed_demo.py --reset`，仅重建三轮合成节奏音频、参考报告和一组校准标注，保留自己的训练记录。

## 双模式说明

1. **离线即用模式（默认）**：无需 API Key、无需外网模型，自带 `ffmpeg + numpy` 音频停顿分析、规则式原句引用文风提示、程序化 3D 可动观众席。
2. **接入真实大模型（可选）**：复制 `backend/.env.example` 为 `backend/.env`，填入 OpenAI 兼容的 `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` 即可开启真实异步点评与 `10–15s` 分段缓存；调用失败时会自动优雅降级为离线分析器。

## 功能导览

- **首页概览**：先禁后评流程说明、历史练习趋势（不含总分/排名）。
- **界面一 · 限时备稿训练器**：随机陌生词 → `15m` 查资料（禁 AI / 手写素材）→ `5m` 成稿 → `2m` 背稿 → `3m` 脱稿对镜头录像（WebRTC）；正式模式严格锁死不可回退/跳过，另提供默认关闭的「演示调试模式（60x 倍速）」方便答辩演示。
- **报告页**：「仅供参考」停顿/语速/低头信号、带**原句引用**的文风提示、时间轴录像回放、以及**下轮 3D 观众策略自动回写**。
- **界面二 · 3D 虚拟观众舞台**：Three.js 第一人称讲台视角 + 8 位可动观众角色 + 浏览器端百毫秒级规则引擎（点头 / 走神 / 交头接耳 / 会心一笑），支持麦克风实时驱动与模拟滑块双模式，预留 `.glb` 资产替换槽位。
- **人工校准评测（`/evaluate`）**：对着录像手动打点标注低头/卡壳，自动算出系统 vs 人工精确匹配率、`±1` 档/时间容差命中率与误差范围，并导出 CSV（直接对接中期考核与导师汇报）。
- **台账与说明（`/ledger`）**：文献核查、开源许可台账（含 `Ready Player Me` 停服预警与 `VERA` 非商用提示）、4 人分工导航。

## 4 人分工入口

- **陶毅文（统筹 / 界面一状态机）**：`frontend/src/pages/StageOnePage.tsx`、`docs/midterm-checklist.md`、`docs/mentor-report-template.md`
- **韦景元（界面一录像与参考信号）**：`backend/app/services/signal_analyzer.py`、`frontend/src/pages/ReportPage.tsx`
- **王奕卓（后端点评与人工校准）**：`backend/app/services/llm_service.py`、`backend/app/services/alignment.py`、`frontend/src/pages/EvaluatePage.tsx`
- **成心宇（界面二 3D 观众与资产台账）**：`frontend/src/features/audience/`、`frontend/public/assets/audience-manifest.json`、`docs/asset-license-ledger.md`
