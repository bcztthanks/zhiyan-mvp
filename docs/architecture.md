# 「智言」架构与 4 人分工接手指南

> 本项目由 Antigravity + Codex CLI 协同构建 v1 初版，专门按你们 4 人的对齐会分工切分了清晰模块边界，每位同学都可以只打开自己的目录继续迭代，互不踩脚。

## 目录总览

```text
zhiyan-mvp/
├─ start.ps1                          # Windows 一键启动前后端
├─ README.md                          # 项目说明与快速上手
├─ docs/
│  ├─ api-contract.md                 # 前后端 + 3D 规则引擎共享契约（先读！）
│  ├─ architecture.md                 # 本文件：架构与 4 人接手入口
│  ├─ citations-audit.md              # 4 条申请书文献核查表
│  ├─ asset-license-ledger.md         # 开源资产与许可台账（含 RPM 停服预警）
│  ├─ mentor-report-template.md       # 梁孔明老师双周 5 栏汇报模板（已预填）
│  └─ midterm-checklist.md            # 中期考核 KPI 逐条核对清单
├─ backend/                           # FastAPI + SQLite + ffmpeg/numpy
│  ├─ app/
│  │  ├─ main.py                      # 入口与静态回放
│  │  ├─ config.py                    # 环境变量与 ffmpeg 探测
│  │  ├─ db.py                        # SQLite 建表 + 32 个跨学科陌生词库
│  │  ├─ schemas.py                   # 严格非评分 Pydantic 契约
│  │  ├─ routers/                     # sessions / analysis / annotations / strategies
│  │  └─ services/
│  │     ├─ signal_analyzer.py        # 音频停顿/语速分析 + ExternalAnalyzer 扩展位
│  │     ├─ llm_service.py            # 离线原句引用分析 + OpenAI 兼容 API（15s 分段缓存）
│  │     └─ alignment.py              # 人工标注 vs 系统信号一致率/误差范围/CSV
│  └─ tests/test_api.py               # 后端全链路自动化单测
└─ frontend/                          # React + TypeScript + Vite + Tailwind v4 + Three.js
   ├─ public/assets/
   │  └─ audience-manifest.json       # .glb 外部角色替换清单
   └─ src/
      ├─ lib/                         # API 封装 / 类型 / 可选低头检测 / 可选语音转写
      ├─ components/                  # 顶栏布局 / 常驻「仅供参考」条 / 趋势折线图
      ├─ features/audience/           # 界面二：Web Audio 特征 + 规则引擎 + Three.js 场景
      └─ pages/                       # Home / StageOne / StageTwo / Report / Evaluate / Ledger
```

## 4 位同学认领入口与下一步演进

### 1. 陶毅文（负责人 · 界面一状态机 + 统筹 + 导师汇报）
- **核心代码**：`frontend/src/pages/StageOnePage.tsx`、`backend/app/routers/sessions.py`
- **关键文档**：`docs/midterm-checklist.md`、`docs/mentor-report-template.md`、`docs/citations-audit.md`
- **下一步可以做**：
  1. 扩充 `backend/app/db.py` 中的跨学科随机词库（按课堂展示、竞赛答辩、面试三类场景补充）；
  2. 按真实试跑体验微调 `15 / 5 / 2 / 3` 默认时长与手写防粘贴引导文案；
  3. 组织中期前第一轮 3–5 人内部试跑，按 `docs/mentor-report-template.md` 给梁老师交汇报。

### 2. 韦景元（界面一录像与参考提示）
- **核心代码**：`backend/app/services/signal_analyzer.py`、`frontend/src/lib/headPose.ts`、`frontend/src/pages/ReportPage.tsx`
- **下一步可以做**：
  1. 用自己录制的 1–3 分钟样本测试 `ffmpeg + numpy` 停顿阈值灵敏度；
  2. 在有网环境下验证 `headPose.ts` 中的可选 MediaPipe FaceLandmarker 低头俯仰角阈值，并把误差记入实测表；
  3. 如后续在本地部署 Whisper 或其他开源语音识别，只需实现 `ExternalAnalyzerProtocol` 即可无痛接入。

### 3. 王奕卓（后端点评 + 人工校准对齐评测）
- **核心代码**：`backend/app/services/llm_service.py`、`backend/app/services/alignment.py`、`frontend/src/pages/EvaluatePage.tsx`
- **下一步可以做**：
  1. 复制 `backend/.env.example` 为 `backend/.env`，配置校园/课程可用的 OpenAI 兼容模型 Key，对比离线模式与真实大模型原句引用质量；
  2. 用 `/evaluate` 页面组织小样本（如 10 段 1–3 分钟录像）人工打点标注，导出 CSV 统计精确匹配率、`±1` 档一致率和误差范围——**这栏直接对口梁孔明老师的研究方向！**

### 4. 成心宇（界面二 3D 虚拟观众 + 资产授权台账）
- **核心代码**：`frontend/src/features/audience/`、`frontend/src/pages/StageTwoPage.tsx`、`frontend/public/assets/audience-manifest.json`
- **关键文档**：`docs/asset-license-ledger.md`
- **下一步可以做**：
  1. **注意**：`Ready Player Me` 公开平台与 API 已于 2026 年 1 月停服，请直接去 **Quaternius（CC0）** 下载低多边形角色与动作包（或用 Mixamo 绑定后通过 Blender 导出 `.glb`）；
  2. 将 `.glb` 放入 `frontend/public/assets/`，修改 `audience-manifest.json` 中的 `mode` 为 `gltf_with_fallback` 并填写角色与动画映射即可生效；
  3. 每放进一个新模型，顺手在 `docs/asset-license-ledger.md` 补一行来源与许可记录。
