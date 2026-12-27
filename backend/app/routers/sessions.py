import random
import re
import shutil
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Form, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse

from .. import config, db
from ..schemas import (
    Advance, Session, SessionCreate, SessionDetail, SessionPatch, SessionSummary, TermItem, TIMINGS, now,
)

router = APIRouter()
STAGES = (*TIMINGS, "completed")
MAX_UPLOAD = 150 * 1024 * 1024
EXTENSIONS = {".webm", ".wav", ".mp4", ".ogg", ".m4a"}


@router.get("/terms")
def terms() -> list[TermItem]:
    return db.TERMS


@router.get("/terms/random")
def random_term(domain: str = "", exclude: str = "") -> TermItem:
    excluded = {item.strip() for item in exclude.split(",")}
    pool = [t for t in db.TERMS if (not domain or t.domain == domain) and t.id not in excluded]
    if not pool:
        raise HTTPException(404, "当前条件下没有可选词条")
    return random.choice(pool)


@router.post("/sessions")
def create(body: SessionCreate) -> Session:
    term = next((item for item in db.TERMS if item.id == body.term_id), None)
    if not term:
        raise HTTPException(404, "未找到词条")
    with db.connect(write=True) as conn:
        session = Session(**body.model_dump(), term=term.term, domain=term.domain,
                          strategy_preset=db.get_active(conn).preset)
        conn.execute("INSERT INTO sessions VALUES (?, ?)", (session.id, session.model_dump_json()))
        return session


@router.get("/sessions")
def sessions() -> list[SessionSummary]:
    with db.connect() as conn:
        rows = conn.execute("""
            SELECT s.data, r.session_id IS NOT NULL, f.session_id IS NOT NULL
            FROM sessions s LEFT JOIN signal_reports r ON s.id=r.session_id
            LEFT JOIN feedback_reports f ON s.id=f.session_id ORDER BY s.rowid DESC
        """)
        return [SessionSummary(**Session.model_validate_json(data).model_dump(),
                               has_signal_report=signal, has_feedback_report=feedback)
                for data, signal, feedback in rows]


@router.get("/sessions/{id}")
def detail(id: str) -> SessionDetail:
    with db.connect() as conn:
        session = db.get_session(conn, id)
        return SessionDetail(**session.model_dump(), signal_report=db.get_signal(conn, id),
                             feedback_report=db.get_feedback(conn, id), annotations=db.annotations(conn, id))


@router.get("/sessions/{id}/export")
def export(id: str, response: Response) -> SessionDetail:
    session = detail(id)
    response.headers["Content-Disposition"] = f'attachment; filename="zhiyan-{session.id}.json"'
    return session


@router.patch("/sessions/{id}")
def update(id: str, body: SessionPatch) -> Session:
    with db.connect(write=True) as conn:
        session = db.get_session(conn, id)
        changed = {key for key in body.model_fields_set if getattr(session, key) != getattr(body, key)}
        for key in changed:
            if key == "stage_elapsed_sec":
                session.stage_elapsed_sec.update(body.stage_elapsed_sec)
            else:
                setattr(session, key, getattr(body, key))
        if changed & {"transcript", "head_down_events", "live_metrics"}:
            db.invalidate(conn, id)
        elif "draft" in changed:
            db.invalidate(conn, id, signal=False)
        return db.save_session(conn, session)


@router.post("/sessions/{id}/advance")
def advance(id: str, body: Advance) -> Session:
    with db.connect(write=True) as conn:
        session = db.get_session(conn, id)
        current = session.stage
        if current == "completed":
            raise HTTPException(400, "训练已经完成")
        target = STAGES[STAGES.index(current) + 1]
        if body.target_stage != target:
            raise HTTPException(400, f"当前阶段为 {current}，只能进入 {target}")
        timestamp = now()
        elapsed = (timestamp - session.stage_started_at).total_seconds()
        if session.mode == "demo":
            elapsed = max(body.client_elapsed_sec, elapsed)
        required = session.stage_timings[current]
        if session.mode == "strict" and elapsed < required:
            raise HTTPException(400, f"{current} 阶段至少需要 {required} 秒，当前已用 {int(elapsed)} 秒")
        session.stage_elapsed_sec[current] = int(elapsed)
        session.stage = target
        session.stage_started_at = timestamp
        return db.save_session(conn, session)


@router.post("/sessions/{id}/upload")
def upload(id: str, file: UploadFile, duration_sec: float = Form(0, ge=0, allow_inf_nan=False)) -> Session:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in EXTENSIONS:
        raise HTTPException(400, "请上传 webm、wav、mp4、ogg 或 m4a 文件")
    if file.size is None or file.size > MAX_UPLOAD:
        raise HTTPException(413, "文件大小上限为 150 MB")
    if not file.size:
        raise HTTPException(400, "上传文件为空")
    with db.connect() as conn:
        db.get_session(conn, id)
    path = config.UPLOAD_DIR / (uuid4().hex + suffix)
    try:
        with path.open("xb") as output:
            shutil.copyfileobj(file.file, output)
        with db.connect(write=True) as conn:
            session = db.get_session(conn, id)
            previous = session.video_filename
            session.video_filename = path.name
            session.video_url = "/api/media/" + path.name
            session.duration_sec = duration_sec
            db.invalidate(conn, id)
            db.save_session(conn, session)
    except Exception:
        path.unlink(missing_ok=True)
        raise
    if previous:
        (config.UPLOAD_DIR / previous).unlink(missing_ok=True)
    return session


@router.get("/media/{filename}")
def media(filename: str):
    if not re.fullmatch(r"[0-9a-f]{32}\.[a-z0-9]+", filename):
        raise HTTPException(404, "未找到媒体文件")
    path = config.UPLOAD_DIR / filename
    if path.suffix not in EXTENSIONS or path.resolve().parent != config.UPLOAD_DIR.resolve() or not path.is_file():
        raise HTTPException(404, "未找到媒体文件")
    return FileResponse(path)
