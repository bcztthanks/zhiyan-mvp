# 「智言」2026 雏雁计划中期考核 KPI 逐条自检表

> 对照 [雏雁计划立项申请书-排版整理版.docx](file:///D:/BUPT/竞赛/2026雏雁计划/立项/雏雁计划立项申请书-排版整理版.docx) 中期阶段（`2026.12—2027.2`）全部目标与考核指标。

| 编号 | 申请书中期指标 | v1 初版对应实现位置 | 验收方式 | 当前状态 |
|---|---|---|---|---|
| M1 | 界面一四阶段计时状态机（`15/5/2/3` 分钟，禁跳/禁回退） | `frontend/src/pages/StageOnePage.tsx` + `backend/app/routers/sessions.py` | 正式模式服务端+前端双锁死拦截跳段/回退（单测通过）；另备 60x 演示调试模式（浏览器端到端跑通） | **已通过验收** |
| M2 | 录像与上传评测端到端闭环（WebRTC 录制、回放、JSON 导出） | `SpeechRecorder.tsx` + `backend/app/routers/sessions.py` + `ReportPage.tsx` | 摄像头录制/本地上传/6 秒合成音频 → 后端 `ffmpeg+numpy` 分析 → 报告页时间轴回放与 JSON 归档 | **已通过验收** |
| M3 | 文本风格参考提示（引用原句）与看稿、卡壳参考信号 | `backend/app/services/signal_analyzer.py` + `llm_service.py` + `ReportPage.tsx` | 报告页高亮引用真实原句；所有指标常驻「仅供参考」，接口与单测硬断言不含评分/排名/AI 判定 | **已通过验收** |
| M4 | 参考信号与人工抽查一致率、误差范围量化说明 | `backend/app/services/alignment.py` + `frontend/src/pages/EvaluatePage.tsx` | `/evaluate` 快捷键 `1`/`2` 与表单打点标注 + 实时计算 Precision/Recall、`±1` 档一致率、MAE、误差范围 + UTF-8 BOM CSV 导出 | **工具已通过验收**（待团队补录 10 段真实自录样本） |
| M5 | 开源角色观众厅场景、反应动画库与百毫秒级规则引擎驱动 | `frontend/src/features/audience/` + `frontend/src/pages/StageTwoPage.tsx` | Three.js 第一人称讲台视角 + 8 位可动观众 + 4 类动作（点头/走神/交头接耳/会心一笑）+ 离线点评策略热回写 + 6 项规则单测 + 预留 `.glb` 槽位 | **已通过验收** |
| M6 | 学术文献核查与开源资产许可台账 | `docs/citations-audit.md` + `docs/asset-license-ledger.md` + `/ledger` 页面 | 4 条文献一手来源核实完毕；Ready Player Me 2026-01 停服预警与 Quaternius CC0 / VERA 非商用条款清晰入账 | **已通过验收** |

## 后期阶段（2027.3—2027.4）预留就绪度
- **大模型异步点评（分段缓存）**：`backend/app/services/llm_service.py` 已内置 OpenAI 兼容接口 + 10–15s 分段缓存 + 严格非评分/原句存在性校验 + 失败自动降级，填 `.env` 即用。
- **≥10 名同学多轮试用**：数据库 `sessions` + `GET /api/sessions/{id}/export` + `/evaluate` CSV 导出已为试用数据汇总铺好底座。
