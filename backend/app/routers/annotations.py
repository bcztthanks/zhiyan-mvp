from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response

from .. import db
from ..schemas import AlignmentSummary, Annotation, AnnotationInput
from ..services.alignment import compute_alignment, render_alignment_csv

router = APIRouter()
Tolerance = Annotated[float, Query(ge=0, allow_inf_nan=False)]


@router.get("/annotations")
def annotations(session_id: str) -> list[Annotation]:
    with db.connect() as conn:
        db.get_session(conn, session_id)
        return db.annotations(conn, session_id)


@router.post("/annotations")
def annotate(body: AnnotationInput) -> Annotation:
    item = Annotation(**body.model_dump())
    with db.connect(write=True) as conn:
        db.get_session(conn, item.session_id)
        conn.execute("INSERT INTO annotations VALUES (?, ?, ?)", (item.id, item.session_id, item.model_dump_json()))
    return item


@router.delete("/annotations/{ann_id}")
def delete(ann_id: str):
    with db.connect(write=True) as conn:
        if not conn.execute("DELETE FROM annotations WHERE id=?", (ann_id,)).rowcount:
            raise HTTPException(404, "未找到标注")
    return {"deleted": True}


def compare(id, tolerance_sec):
    with db.connect() as conn:
        session = db.get_session(conn, id)
        signal = db.get_signal(conn, id)
        if not signal:
            raise HTTPException(409, "请先生成参考信号报告")
        items = db.annotations(conn, id)
    return session, compute_alignment(signal, items, tolerance_sec), items


@router.get("/sessions/{id}/alignment")
def alignment(id: str, tolerance_sec: Tolerance = 2.0) -> AlignmentSummary:
    return compare(id, tolerance_sec)[1]


@router.get("/sessions/{id}/alignment.csv")
def export(id: str, tolerance_sec: Tolerance = 2.0):
    session, result, items = compare(id, tolerance_sec)
    return Response(render_alignment_csv(session, result, items), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="alignment-{session.id}.csv"'})
