import argparse
import asyncio
import io
import sys
import wave
from pathlib import Path

import numpy as np
from fastapi import UploadFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import config, db
from app.routers import analysis, annotations, sessions
from app.schemas import Advance, AnnotationInput, SessionCreate, SessionPatch
from app.services.signal_analyzer import SAMPLE_RATE


# 每轮使用独立的节奏、静音区间和演讲稿，语速由后端从音频估算。
ROUNDS = [
    ("t01", 32, 0.35, [(3, 5), (9, 11), (14, 16), (19, 22), (26, 28)],
     "众所周知，整理房间需要花时间。整理桌面时，我们把书归类，也需要消耗能量。房间和外界交换能量，理解熵增时要注意这个条件。"),
    ("t07", 22, 0.20, [(7, 8), (15, 16)],
     "周六只有两个小时，我可以去排练，也可以去听一场讲座。如果讲座是我放弃的选择中最有价值的一个，参加排练的机会成本就是我原本能从讲座中获得的收获。"),
    ("t28", 27, 0.30, [(12, 13)],
     "家里的空调怎么知道什么时候该停止制冷？比如把温度设成二十六度，屋里越热，空调越努力工作。等到室温接近目标，制冷就减弱了。这就是负反馈。"),
]


def rhythm_wav(seconds, interval, pauses):
    time = np.arange(seconds * SAMPLE_RATE) / SAMPLE_RATE
    envelope = np.sin(np.pi * (time % interval) / interval) ** 4
    phase = 2 * np.pi * 145 * time + 3 * np.sin(2 * np.pi * time)
    samples = envelope * (np.sin(phase) + 0.4 * np.sin(phase * 3))
    for start, end in pauses:
        samples[start * SAMPLE_RATE:end * SAMPLE_RATE] = 0
    stream = io.BytesIO()
    with wave.open(stream, "wb") as audio:
        audio.setparams((1, 2, SAMPLE_RATE, 0, "NONE", ""))
        audio.writeframes((samples * 10500).astype("<i2").tobytes())
    stream.seek(0)
    return UploadFile(stream, filename="rhythm.wav", size=stream.getbuffer().nbytes)


def reset_demo():
    if not config.FFMPEG:
        raise RuntimeError("生成演示报告需要 ffmpeg，请将其放入 backend/bin 或 PATH。")
    db.initialize()
    with db.connect(write=True) as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS demo_sessions (id TEXT PRIMARY KEY REFERENCES sessions(id))")
        previous = [db.get_session(conn, sid) for sid, in conn.execute("SELECT id FROM demo_sessions")]

    for index, (term, seconds, interval, pauses, draft) in enumerate(ROUNDS, 1):
        session = sessions.create(SessionCreate(term_id=term, mode="demo"))
        sid = session.id
        with db.connect(write=True) as conn:
            conn.execute("INSERT INTO demo_sessions VALUES (?)", (sid,))
        sessions.update(sid, SessionPatch(notes="演示音频为合成节奏，供观察停顿和语速变化。", draft=draft))
        for stage in ("draft", "memorize", "speak"):
            sessions.advance(sid, Advance(target_stage=stage))
        sessions.upload(sid, rhythm_wav(seconds, interval, pauses), seconds)
        sessions.advance(sid, Advance(target_stage="completed", client_elapsed_sec=seconds))
        signal = analysis.analyze(sid)
        if not signal.source.startswith("ffmpeg_numpy"):
            raise RuntimeError("演示音频解码失败")
        asyncio.run(analysis.feedback(sid))
        print(f"第 {index} 轮 {session.term} · {seconds} 秒 · 停顿 {signal.pause_count} 次 · "
              f"{signal.speech_rate_est_cpm} 字/分")

    annotations.annotate(AnnotationInput(session_id=sid, annotator="演示标注", event_type="pause",
                                         start_sec=12.1, end_sec=13.1, note="中间换气"))
    with db.connect(write=True) as conn:
        active = db.get_active(conn)
        for old in previous:
            if active.source_session_id == old.id:
                active.source_session_id = None
                conn.execute("UPDATE active_strategy SET data=? WHERE id=1", (active.model_dump_json(),))
            db.invalidate(conn, old.id)
            conn.execute("DELETE FROM annotations WHERE session_id=?", (old.id,))
            conn.execute("DELETE FROM demo_sessions WHERE id=?", (old.id,))
            conn.execute("DELETE FROM sessions WHERE id=?", (old.id,))
    for old in previous:
        if old.video_filename:
            (config.UPLOAD_DIR / old.video_filename).unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="生成三轮演示音频、参考报告和一组校准标注。")
    parser.add_argument("--reset", action="store_true", required=True, help="仅重建本脚本创建的演示会话")
    parser.add_argument("--data-dir", type=Path, default=config.DATA_DIR, help="数据库和上传文件目录")
    args = parser.parse_args()
    config.DATA_DIR = args.data_dir.resolve()
    config.DB_PATH = config.DATA_DIR / "zhiyan.db"
    config.UPLOAD_DIR = config.DATA_DIR / "uploads"
    config.LLM_PROVIDER = "mock"
    reset_demo()
