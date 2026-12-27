from fastapi import APIRouter, HTTPException

from .. import db
from ..schemas import AudienceStrategy, StrategyUpdate, now

router = APIRouter(prefix="/strategies")


@router.get("/presets")
def presets() -> list[AudienceStrategy]:
    return list(db.PRESETS.values())


@router.get("/active")
def active() -> AudienceStrategy:
    with db.connect() as conn:
        return db.get_active(conn)


def apply_strategy(conn, body: StrategyUpdate):
    if body.source_session_id is not None:
        db.get_session(conn, body.source_session_id)
    values = db.PRESETS[body.preset].model_dump()
    values.update(body.model_dump(exclude_unset=True))
    values["updated_at"] = now()
    strategy = AudienceStrategy(**values)
    if strategy.slow_rate_threshold >= strategy.fast_rate_threshold:
        raise HTTPException(422, "慢速阈值必须低于快速阈值")
    conn.execute("UPDATE active_strategy SET data=? WHERE id=1", (strategy.model_dump_json(),))
    return strategy


@router.put("/active")
def update(body: StrategyUpdate) -> AudienceStrategy:
    with db.connect(write=True) as conn:
        return apply_strategy(conn, body)
