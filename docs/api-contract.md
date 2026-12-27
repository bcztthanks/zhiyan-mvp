# 「智言」API 与数据契约（v1 冻结版）

> 所有模块必须严格遵守「**不评分、不排名、不判定是否使用 AI**」约束。
> 任何 `SignalReport` 与 `FeedbackReport` 禁止出现 `score`、`rank`、`grade`、`ai_probability`、`is_ai_generated` 字段，必须包含 `is_reference_only: true` 与 `disclaimer`。

Base URL: `http://127.0.0.1:8000`（Vite 前端开发期通过 `/api` 代理转发）

## 1. 枚举与常量

- `mode`: `"strict"` | `"demo"`
  - `strict`：正式训练模式，服务端与前端同时锁死阶段顺序：`15m (900s)` 查资料 → `5m (300s)` 成稿 → `2m (120s)` 背稿 → `3m (180s)` 脱稿演讲，禁止回退与跳过。
  - `demo`：演示调试模式（默认关闭），支持前端 `60x` 倍速与单向快进，仍保留清晰角标。
- `stage`: `"research"` | `"draft"` | `"memorize"` | `"speak"` | `"completed"`
- `strategy_preset`: `"normal"` | `"pacing_strict"` | `"pause_sensitive"` | `"encouraging"`

## 2. 数据结构

### `TermItem`
```json
{
  "id": "string",
  "term": "熵增",
  "domain": "物理/系统论",
  "difficulty": "medium",
  "hint": "提示：可用于讨论组织松散、习惯退化或信息秩序（不提供范文）。"
}
```

### `Session`
```json
{
  "id": "uuid",
  "term_id": "string",
  "term": "熵增",
  "domain": "物理/系统论",
  "mode": "strict",
  "stage": "research",
  "stage_timings": { "research": 900, "draft": 300, "memorize": 120, "speak": 180 },
  "stage_started_at": "2026-12-27T16:40:00Z",
  "stage_elapsed_sec": { "research": 0, "draft": 0, "memorize": 0, "speak": 0 },
  "notes": "",
  "draft": "",
  "transcript": "",
  "peek_count": 0,
  "paste_attempt_count": 0,
  "video_filename": null,
  "video_url": null,
  "duration_sec": 0,
  "strategy_preset": "normal",
  "head_down_events": [],
  "live_metrics": null,
  "created_at": "2026-12-27T16:40:00Z",
  "updated_at": "2026-12-27T16:40:00Z"
}
```

### `SignalReport`（参考信号 · 兼容 `VERA` 字段思路，不含非商用代码）
```json
{
  "id": "uuid",
  "session_id": "uuid",
  "is_reference_only": true,
  "disclaimer": "仅供参考，不参与评分或排名，不作为是否使用 AI 的判定。",
  "source": "ffmpeg_numpy+browser",
  "duration_sec": 42.5,
  "pause_count": 5,
  "pause_ratio": 0.21,
  "speaking_ratio": 0.79,
  "speech_rate_est_cpm": 210,
  "rms_mean": 0.084,
  "rms_std": 0.041,
  "head_down_count": 2,
  "head_down_ratio": 0.14,
  "pause_events": [{ "start_sec": 8.2, "end_sec": 9.6, "duration_sec": 1.4 }],
  "head_down_events": [{ "start_sec": 12.0, "end_sec": 14.5, "duration_sec": 2.5 }],
  "segments": [{ "start_sec": 0, "end_sec": 15, "rms_mean": 0.09, "pause_count": 1, "speaking_ratio": 0.85 }],
  "accuracy_note": "音频停顿由 ffmpeg+numpy 能量包络检测；低头参考来自前端可选姿态检测或手动记录；第三方公开参考基准（VERA README 自报 322 段样本）显示多项指标精确匹配有限，故仅作趋势观察。",
  "created_at": "..."
}
```

### `FeedbackReport`（异步讲后点评）
```json
{
  "id": "uuid",
  "session_id": "uuid",
  "is_reference_only": true,
  "disclaimer": "仅供参考，不参与评分或排名，不作为是否使用 AI 的判定。",
  "provider": "mock",
  "fallback_used": false,
  "model": "offline-rule-analyzer-v1",
  "summary": "定性总结（不含分数）",
  "style_notes": [
    {
      "category": "模板化表达",
      "quote": "从演讲稿或转写中截取的真实原句",
      "observation": "出现较常见的套话连接结构",
      "suggestion": "尝试改用一个具体例子或个人观察开场"
    }
  ],
  "delivery_tips": ["针对停顿/语速/低头参考的温和建议"],
  "next_round_strategy": {
    "preset": "pause_sensitive",
    "reason": "检测到较长停顿较多，下轮适当提前触发走神动作以锻炼连贯度。",
    "pause_distract_ms": 2200,
    "fast_rate_threshold": 265,
    "slow_rate_threshold": 120,
    "nod_sensitivity": 0.72,
    "whisper_sensitivity": 0.65,
    "smile_sensitivity": 0.58
  },
  "cached_segments": [{ "index": 0, "start_sec": 0, "end_sec": 15, "note": "...", "cached": true }],
  "created_at": "..."
}
```

### `AudienceStrategy`
```json
{
  "preset": "normal",
  "label": "均衡课堂",
  "description": "正常灵敏度，适合日常脱稿演练。",
  "pause_distract_ms": 3000,
  "fast_rate_threshold": 270,
  "slow_rate_threshold": 115,
  "nod_sensitivity": 0.65,
  "whisper_sensitivity": 0.5,
  "smile_sensitivity": 0.55,
  "source_session_id": null,
  "reason": "",
  "updated_at": "..."
}
```

### `Annotation` & `AlignmentSummary`
```json
// POST /api/annotations
{
  "session_id": "uuid",
  "annotator": "王奕卓",
  "event_type": "head_down", // "head_down" | "pause"
  "start_sec": 12.1,
  "end_sec": 14.3,
  "note": "低头看手写提纲"
}

// GET /api/sessions/{id}/alignment?tolerance_sec=2.0
{
  "session_id": "uuid",
  "tolerance_sec": 2.0,
  "metrics": {
    "pause": { "manual_count": 4, "system_count": 5, "matched_events": 3, "precision": 0.6, "recall": 0.75, "exact_count_match": false, "within_one_match": true, "mae_count": 1, "error_range": "系统较人工 +1 次" },
    "head_down": { "manual_count": 2, "system_count": 2, "matched_events": 2, "precision": 1.0, "recall": 1.0, "exact_count_match": true, "within_one_match": true, "mae_count": 0, "error_range": "系统较人工 0 次" }
  },
  "overall_within_one_rate": 1.0,
  "overall_exact_match_rate": 0.5,
  "is_reference_only": true,
  "disclaimer": "人工抽查校准指标仅用于评估参考信号的误差范围。"
}
```

## 3. REST 接口一览

| Method | Path | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 + 当前 LLM 模式 (`mock`/`openai_compatible`) + ffmpeg 可用性 |
| GET | `/api/terms/random` | 随机抽词（支持 `?domain=&exclude=`） |
| GET | `/api/terms` | 列出词库 |
| POST | `/api/sessions` | 创建训练会话（自动继承当前激活的 `AudienceStrategy`） |
| GET | `/api/sessions` | 会话列表（含是否有信号/点评报告） |
| GET | `/api/sessions/{id}` | 会话详情（聚合 `signal_report`, `feedback_report`, `annotations`） |
| PATCH | `/api/sessions/{id}` | 保存 `notes` / `draft` / `transcript` / `peek_count` / `paste_attempt_count` / `head_down_events` / `live_metrics` / `stage_elapsed_sec` |
| POST | `/api/sessions/{id}/advance` | 推进阶段 `{ "target_stage": "...", "client_elapsed_sec": 0 }`（`strict` 模式服务端校验禁止跳段/回退！） |
| POST | `/api/sessions/{id}/upload` | 上传演讲录像/音频 (`multipart/form-data` 字段 `file`) + 可选 `duration_sec` |
| POST | `/api/sessions/{id}/analyze` | 触发信号提取（`ffmpeg+numpy` + 前端事件融合） |
| POST | `/api/sessions/{id}/feedback` | 触发异步讲后点评（Mock 或 OpenAI 兼容 API + 10-15s 分段缓存），自动回写推荐策略 |
| GET | `/api/sessions/{id}/export` | 导出完整会话 JSON 包（含报告与标注） |
| GET | `/api/media/{filename}` | 回放已上传录像/音频（FastAPI `FileResponse`，支持 Range） |
| GET | `/api/annotations?session_id=...` | 查询标注 |
| POST | `/api/annotations` | 新增人工标注 |
| DELETE | `/api/annotations/{ann_id}` | 删除人工标注 |
| GET | `/api/sessions/{id}/alignment` | 计算系统 vs 人工一致率与误差范围 |
| GET | `/api/sessions/{id}/alignment.csv` | 导出对齐报告 CSV |
| GET | `/api/strategies/presets` | 获取 4 套观众策略预设 |
| GET | `/api/strategies/active` | 获取当前激活的观众策略 |
| PUT | `/api/strategies/active` | 应用/更新当前观众策略（支持从报告一键回写） |
