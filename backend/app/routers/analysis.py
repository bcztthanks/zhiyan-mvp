from fastapi import APIRouter, HTTPException
from starlette.concurrency import run_in_threadpool

from .. import config, db
from ..schemas import FeedbackReport, FeedbackRequest, SignalReport, StrategyUpdate
from ..services.llm_service import OFFLINE_MODEL, generate_feedback
from ..services.signal_analyzer import analyze_media_and_events
from .strategies import apply_strategy

router = APIRouter(prefix="/sessions")


@router.post("/{id}/analyze")
def analyze(id: str) -> SignalReport:
    with db.connect() as conn:
        session = db.get_session(conn, id)
    path = config.UPLOAD_DIR / session.video_filename if session.video_filename else None
    values = analyze_media_and_events(path, session.duration_sec, session.transcript,
                                      session.head_down_events, session.live_metrics)
    report = SignalReport(session_id=id, **values)
    with db.connect(write=True) as conn:
        current = db.get_session(conn, id)
        if session.updated_at != current.updated_at:
            raise HTTPException(409, "分析期间会话内容已更新，请重新分析")
        db.invalidate(conn, id)
        conn.execute("INSERT INTO signal_reports VALUES (?, ?)", (id, report.model_dump_json()))
        if path and report.source.startswith("ffmpeg_numpy"):
            current.duration_sec = report.duration_sec
            db.save_session(conn, current)
    return report


@router.post("/{id}/feedback")
async def feedback(id: str, body: FeedbackRequest | None = None, auto_apply_strategy: bool = False) -> FeedbackReport:
    with db.connect() as conn:
        session = db.get_session(conn, id)
        if session.stage != "completed":
            raise HTTPException(400, "请完成演讲后再生成点评")
        signal = db.get_signal(conn, id)
        cached = db.get_feedback(conn, id)
    if not signal:
        signal = await run_in_threadpool(analyze, id)
    provider = config.provider() if session.draft.strip() or session.transcript.strip() else "mock"
    model = config.LLM_MODEL if provider == "openai_compatible" else OFFLINE_MODEL
    if cached and cached.provider == provider and cached.model == model and not cached.fallback_used:
        report = cached
    else:
        report = await generate_feedback(session, signal)
    with db.connect(write=True) as conn:
        latest = db.get_signal(conn, id)
        current = db.get_session(conn, id)
        if (not latest or latest.id != signal.id or current.draft != session.draft
                or current.transcript != session.transcript):
            raise HTTPException(409, "点评期间会话内容已更新，请重新生成")
        if report is not cached:
            conn.execute("INSERT OR REPLACE INTO feedback_reports VALUES (?, ?)", (id, report.model_dump_json()))
        if auto_apply_strategy or (body and body.auto_apply_strategy):
            apply_strategy(conn, StrategyUpdate(**report.next_round_strategy.model_dump(), source_session_id=id))
    return report
