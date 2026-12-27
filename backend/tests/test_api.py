import csv
import io
import secrets
import socket
import subprocess
import sys
import tempfile
import unittest
import wave
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path

import numpy as np
from fastapi import UploadFile
from fastapi.testclient import TestClient

from app import config, db
from app.main import app
from app.routers.sessions import upload
from app.schemas import Commentary


def speech_wav(seconds=6, pauses=((1, 2.5), (3.5, 5))):
    time = np.arange(seconds * 16000) / 16000
    samples = np.sin(2 * np.pi * 440 * time) * 16000
    for start, end in pauses:
        samples[(time >= start) & (time < end)] = 0
    stream = io.BytesIO()
    with wave.open(stream, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(16000)
        audio.writeframes(samples.astype("<i2").tobytes())
    return stream.getvalue()


class ApiTests(unittest.TestCase):
    def setUp(self):
        root = Path(__file__).resolve().parents[1] / ".work"
        root.mkdir(exist_ok=True)
        directory = Path(self.enterContext(tempfile.TemporaryDirectory(dir=root)))
        self.addCleanup(setattr, tempfile, "tempdir", tempfile.tempdir)
        tempfile.tempdir = str(directory)
        self.configure(DATA_DIR=directory, DB_PATH=directory / "test.db",
                       UPLOAD_DIR=directory / "uploads", LLM_PROVIDER="mock", LLM_API_KEY="")
        self.client = self.enterContext(TestClient(app))

    def configure(self, **values):
        for key, value in values.items():
            self.addCleanup(setattr, config, key, getattr(config, key))
            setattr(config, key, value)

    def request(self, method, path, status=200, **kwargs):
        response = self.client.request(method, "/api" + path, **kwargs)
        self.assertEqual(response.status_code, status, response.text)
        self.assertNotRegex(response.text, r'"(score|rank|grade|ai_probability|is_ai_generated)"\s*:')
        return response.json()

    def create(self, mode="demo"):
        term = self.request("GET", "/terms/random")
        session = self.request("POST", "/sessions", json={"mode": mode, "term_id": term["id"]})
        self.assertEqual(session["term"], term["term"])
        self.path = "/sessions/" + session["id"]
        return session

    def advance(self, stage, seconds=0, status=200):
        return self.request("POST", self.path + "/advance", status,
                            json={"target_stage": stage, "client_elapsed_sec": seconds})

    def complete(self):
        session = self.create()
        for stage in ("draft", "memorize", "speak", "completed"):
            self.advance(stage)
        return session["id"]

    def reference(self, report):
        self.assertIs(report["is_reference_only"], True)
        self.assertTrue(report["disclaimer"])

    def test_health_terms_and_empty_database(self):
        health = self.request("GET", "/health")
        self.assertEqual(health["llm_provider"], "mock")
        self.assertTrue(health["ffmpeg_available"])
        self.assertEqual(self.request("GET", "/sessions"), [])
        terms = self.request("GET", "/terms")
        self.assertEqual(len({term["term"] for term in terms}), 32)
        pool = [t for t in terms if t["domain"] == terms[0]["domain"]]
        params = {"domain": pool[0]["domain"], "exclude": ",".join(t["id"] for t in pool[:-1])}
        self.assertEqual(self.request("GET", "/terms/random", params=params), pool[-1])
        with db.connect() as conn:
            self.assertEqual(conn.execute("PRAGMA journal_mode").fetchone()[0], "wal")
            self.assertEqual(conn.execute("PRAGMA foreign_keys").fetchone()[0], 1)
            for sql, in conn.execute("SELECT sql FROM sqlite_master WHERE type='table'"):
                self.assertNotRegex(sql, r"\b(score|rank|grade|ai_probability|is_ai_generated)\b")

    def test_seed_demo_reset_preserves_existing_training(self):
        self.configure(DB_PATH=config.DATA_DIR / "zhiyan.db")
        db.initialize()
        sid = self.complete()
        original = self.analyze_wav()
        command = [sys.executable, "scripts/seed_demo.py", "--reset", "--data-dir", str(config.DATA_DIR)]
        for _ in range(2):
            subprocess.run(command, cwd=config.ROOT, check=True, stdout=subprocess.DEVNULL)
            third, second, first, original_session = self.request("GET", "/sessions")
            self.assertEqual(original_session["id"], sid)
            self.assertEqual(self.request("GET", self.path)["signal_report"], original)
            self.assertEqual(len(list(config.UPLOAD_DIR.iterdir())), 4)
            rounds = [self.request("GET", "/sessions/" + s["id"]) for s in (first, second, third)]
            self.assertEqual(len({s["duration_sec"] for s in rounds}), 3)
            for item, preset in zip(rounds, ("pause_sensitive", "pacing_strict", "normal")):
                self.assertEqual(item["stage"], "completed")
                self.assertTrue(item["signal_report"]["source"].startswith("ffmpeg_numpy"))
                self.assertEqual(item["feedback_report"]["next_round_strategy"]["preset"], preset)
                self.assertGreater(len(item["feedback_report"]["cached_segments"]), 1)
            self.assertEqual([len(s["annotations"]) > 0 for s in rounds], [False, False, True])
            alignment = self.request("GET", "/sessions/" + third["id"] + "/alignment")
            self.assertGreater(alignment["metrics"]["pause"]["matched_events"], 0)

    def test_strict_timing_and_sequence(self):
        session = self.create("strict")
        self.assertEqual(session["stage"], "research")
        self.request("POST", self.path + "/feedback", 400)
        self.request("PATCH", self.path, 422, json={"stage": "completed"})
        self.request("PATCH", self.path, json={"stage_elapsed_sec": {"research": 900}})
        self.advance("memorize", 900, 400)
        for target, seconds in zip(("draft", "memorize", "speak", "completed"), (900, 300, 120, 180)):
            self.advance(target, seconds - 1, 400)
            self.advance(target, seconds, 400)
            with db.connect(write=True) as conn:
                current = db.get_session(conn, session["id"])
                current.stage_started_at -= timedelta(seconds=seconds)
                db.save_session(conn, current)
            result = self.advance(target, seconds)
            self.assertGreaterEqual(result["stage_elapsed_sec"][current.stage], seconds)
            self.advance("research", 900, 400)
        self.advance("completed", 180, 400)

    def test_local_cors(self):
        for host in ("localhost", "127.0.0.1"):
            for port in (5173, 5179, 8000):
                origin = f"http://{host}:{port}"
                response = self.client.options("/api/sessions", headers={
                    "Origin": origin, "Access-Control-Request-Method": "PATCH",
                    "Access-Control-Request-Headers": "content-type"})
                self.assertEqual(response.headers.get("access-control-allow-origin"), origin)
        response = self.client.get("/api/health", headers={"Origin": "http://localhost.example:5179"})
        self.assertNotIn("access-control-allow-origin", response.headers)

    def test_parallel_session_updates_and_read_snapshot(self):
        sid = self.create()["id"]
        with db.connect() as conn, ThreadPoolExecutor(max_workers=4) as pool:
            before = db.get_session(conn, sid)
            updates = {"draft": "稿件", "notes": "笔记", "peek_count": 2, "paste_attempt_count": 3}
            list(pool.map(lambda key: self.request("PATCH", self.path, json={key: updates[key]}), updates))
            self.assertEqual(db.get_session(conn, sid), before)
        result = self.request("GET", self.path)
        self.assertEqual({key: result[key] for key in updates}, updates)

    def test_empty_upload_preserves_media_and_report(self):
        self.complete()
        report = self.analyze_wav()
        files = list(config.UPLOAD_DIR.iterdir())
        self.request("POST", self.path + "/upload", 400, files={"file": ("empty.wav", b"")})
        self.assertEqual(list(config.UPLOAD_DIR.iterdir()), files)
        self.assertEqual(self.request("GET", self.path)["signal_report"], report)

    def test_interrupted_upload_removes_unfinished_file(self):
        sid = self.complete()
        report = self.analyze_wav()
        files = list(config.UPLOAD_DIR.iterdir())
        with files[0].open("rb") as media:
            incoming = UploadFile(media, filename="speech.wav", size=files[0].stat().st_size)
        with self.assertRaises(ValueError):
            upload(sid, incoming, 6)
        self.assertEqual(list(config.UPLOAD_DIR.iterdir()), files)
        self.assertEqual(self.request("GET", self.path)["signal_report"], report)

    def test_automatic_head_down_reference(self):
        self.complete()
        events = [{"start_sec": 1, "end_sec": 2}, {"start_sec": 3, "end_sec": 4, "source": "auto"}]
        self.request("PATCH", self.path, json={"head_down_events": events})
        report = self.analyze_wav()
        self.assertEqual(report["head_down_count"], 2)
        manual, automatic = self.request("GET", self.path + "/export")["signal_report"]["head_down_events"]
        self.assertNotIn("source", manual)
        self.assertEqual(automatic["source"], "auto")
        self.request("PATCH", self.path, 422, json={"head_down_events": [{**events[1], "grade": "A"}]})

    def test_qualitative_commentary(self):
        for text in ("综合评价：９／１０", "排名第一", "打分 85", "疑似ＡＩ生成", "ai_probability: 0.8",
                     "is_ai_generated=true", "这是机器写的", "总分八十分"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                Commentary(summary=text, style_notes=[], delivery_tips=[])
        with self.assertRaises(ValueError):
            Commentary(summary="试试举例。", style_notes=[], delivery_tips=["grade: A"])
        Commentary(summary="每分钟 210 字，停顿 3 分钟。", style_notes=[], delivery_tips=[])

    def test_strict_server_time(self):
        sid = self.create("strict")["id"]
        with db.connect(write=True) as conn:
            session = db.get_session(conn, sid)
            session.stage_started_at -= timedelta(seconds=900)
            db.save_session(conn, session)
        result = self.advance("draft")
        self.assertGreaterEqual(result["stage_elapsed_sec"]["research"], 900)

    def test_demo_sequence_and_patch(self):
        self.create()
        self.request("POST", self.path + "/feedback", 400)
        self.advance("speak", status=400)
        self.advance("draft")
        self.advance("research", status=400)
        patch = {"draft": "演讲稿", "notes": "笔记", "peek_count": 1, "paste_attempt_count": 2}
        self.request("PATCH", self.path, json=patch)
        session = self.request("GET", self.path)
        self.assertEqual({key: session[key] for key in patch}, patch)
        self.request("PATCH", self.path, 422, json={"live_metrics": {"score": 10}})
        self.request("GET", "/sessions/missing", 404)

    def analyze_wav(self):
        self.request("POST", self.path + "/upload", 400, files={"file": ("x.txt", b"text")})
        media = speech_wav()
        result = self.request("POST", self.path + "/upload", data={"duration_sec": "6"},
                              files={"file": ("speech.wav", media, "audio/wav")})
        partial = self.client.get(result["video_url"], headers={"Range": "bytes=2-19"})
        self.assertEqual(partial.status_code, 206)
        self.assertEqual(partial.content, media[2:20])
        return self.request("POST", self.path + "/analyze")

    def test_audio_and_media_access(self):
        self.complete()
        self.request("PATCH", self.path, json={
            "transcript": "今天学习英文 test",
            "head_down_events": [{"start_sec": 2, "end_sec": 3.5, "duration_sec": 1.5}],
        })
        signal = self.analyze_wav()
        self.reference(signal)
        self.assertIn("ffmpeg_numpy", signal["source"])
        self.assertEqual(signal["pause_count"], 2)
        self.assertEqual([e["start_sec"] for e in signal["pause_events"]], [1, 3.5])
        self.assertEqual([e["duration_sec"] for e in signal["pause_events"]], [1.5, 1.5])
        self.assertEqual(signal["pause_ratio"], 0.5)
        self.assertEqual(signal["speaking_ratio"], 0.5)
        self.assertEqual(signal["speech_rate_est_cpm"], 140)
        self.assertGreater(signal["rms_std"], 0)
        self.assertEqual(signal["head_down_ratio"], 0.25)
        self.assertEqual(signal["segments"][0]["pause_count"], 2)
        for name in ("..%5Ctest.db", "..%2Ftest.db", ".gitkeep", "missing.wav"):
            self.assertEqual(self.client.get("/api/media/" + name).status_code, 404)

    def test_other_media_formats(self):
        self.complete()
        for suffix in ("webm", "mp4", "ogg", "m4a"):
            with self.subTest(suffix=suffix):
                path = config.DATA_DIR / f"audio.{suffix}"
                subprocess.run([config.FFMPEG, "-v", "error", "-i", "pipe:0", str(path)],
                               input=speech_wav(), check=True)
                with path.open("rb") as media:
                    self.request("POST", self.path + "/upload", files={"file": (path.name, media)})
                signal = self.request("POST", self.path + "/analyze")
                self.assertIn("ffmpeg_numpy", signal["source"])
                self.assertEqual(signal["pause_count"], 2)
                self.assertEqual(len(list(config.UPLOAD_DIR.iterdir())), 1)

    def test_pause_threshold_and_segment_boundary(self):
        self.complete()
        audio = speech_wav(30, [(2, 2.65), (14.7, 15.4)])
        self.request("POST", self.path + "/upload", files={"file": ("speech.wav", audio)})
        signal = self.request("POST", self.path + "/analyze")
        self.assertEqual(signal["duration_sec"], 30)
        self.assertEqual(signal["pause_count"], 1)
        self.assertEqual(signal["pause_events"][0]["duration_sec"], 0.7)
        first, last = signal["segments"]
        self.assertEqual([first["pause_count"], last["pause_count"]], [1, 0])
        self.assertAlmostEqual(first["speaking_ratio"], 14.7 / 15)
        self.assertAlmostEqual(last["speaking_ratio"], 14.6 / 15)
        report = self.request("POST", self.path + "/feedback")
        self.assertEqual([part["end_sec"] for part in report["cached_segments"]], [15, 30])

    def test_style_notes_across_paragraphs(self):
        self.complete()
        draft = "例如昨天我去了图书馆。\n在当今社会，" + "我们需要充分思考这一问题的影响" * 4 + "。"
        transcript = "嗯，然后，那个，我想继续。"
        self.request("PATCH", self.path, json={"draft": draft, "transcript": transcript})
        report = self.request("POST", self.path + "/feedback")
        self.assertEqual({note["category"] for note in report["style_notes"]},
                         {"模板化表达", "长句", "具体案例", "填充词"})
        self.assertTrue(any(note["category"] == "具体案例" and note["quote"] == draft.splitlines()[1]
                            for note in report["style_notes"]))
        for note in report["style_notes"]:
            self.assertIn(note["quote"], [*draft.splitlines(), transcript])

    def test_upload_limit(self):
        self.create()
        with tempfile.TemporaryFile(dir=config.DATA_DIR) as media:
            media.truncate(150 * 1024 * 1024 + 1)
            self.request("POST", self.path + "/upload", 413, files={"file": ("large.wav", media)})
        self.assertFalse(list(config.UPLOAD_DIR.iterdir()))

    def test_failed_decode_and_head_down_matching(self):
        sid = self.complete()
        self.request("POST", self.path + "/upload", files={"file": ("broken.wav", speech_wav()[:16])})
        self.request("PATCH", self.path, json={
            "live_metrics": {"duration_sec": 10, "pause_count": 3, "pause_ratio": 0.2, "rms_mean": 0.01},
            "head_down_events": [{"start_sec": 1, "end_sec": 4}, {"start_sec": 3, "end_sec": 5}],
        })
        signal = self.request("POST", self.path + "/analyze")
        self.assertEqual(signal["source"], "browser")
        self.assertEqual(signal["pause_count"], 3)
        self.assertEqual(signal["head_down_ratio"], 0.4)
        self.request("POST", "/annotations", json={"session_id": sid, "event_type": "head_down",
                     "annotator": "王奕卓", "start_sec": 7, "end_sec": 8})
        self.assertEqual(self.request("GET", self.path + "/alignment?tolerance_sec=4")
                         ["metrics"]["head_down"]["matched_events"], 1)
        self.assertEqual(self.request("GET", self.path + "/alignment?tolerance_sec=3.99")
                         ["metrics"]["head_down"]["matched_events"], 0)
        report = self.request("POST", self.path + "/feedback")
        self.assertEqual(report["next_round_strategy"]["preset"], "encouraging")

    def test_unavailable_provider(self):
        self.complete()
        self.request("PATCH", self.path, json={"transcript": "综上所述，这是今天的主题。"})
        with socket.socket() as endpoint:
            endpoint.bind(("127.0.0.1", 0))
            self.configure(LLM_BASE_URL=f"http://127.0.0.1:{endpoint.getsockname()[1]}/v1",
                           LLM_API_KEY=secrets.token_urlsafe(), LLM_PROVIDER="openai_compatible",
                           LLM_TIMEOUT_SEC=0.2)
            self.assertEqual(self.request("GET", "/health")["llm_provider"], "openai_compatible")
            report = self.request("POST", self.path + "/feedback")
        self.assertTrue(report["fallback_used"])
        self.assertEqual(report["provider"], "mock")
        self.assertEqual(report["style_notes"][0]["quote"], "综上所述，这是今天的主题。")

    def test_feedback_cache_and_strategy(self):
        sid = self.complete()
        original = "众所周知，这是一个很重要的问题。然后，嗯，然后我们怎么办？"
        self.request("PATCH", self.path, json={"draft": original})
        self.analyze_wav()
        report = self.request("POST", self.path + "/feedback")
        self.reference(report)
        self.assertEqual(report["provider"], "mock")
        self.assertFalse(report["fallback_used"])
        self.assertTrue(report["style_notes"])
        for note in report["style_notes"]:
            self.assertTrue(note["quote"])
            self.assertIn(note["quote"], original)
        self.assertTrue(report["cached_segments"][0]["cached"])
        self.assertEqual(report, self.request("POST", self.path + "/feedback"))
        row = self.request("GET", "/sessions")[0]
        self.assertTrue(row["has_signal_report"] and row["has_feedback_report"])
        self.assertEqual(len(self.request("GET", "/strategies/presets")), 4)
        self.assertEqual(self.request("GET", "/strategies/active")["preset"], "normal")
        strategy = report["next_round_strategy"]
        self.assertEqual(strategy["preset"], "pause_sensitive")
        active = self.request("PUT", "/strategies/active", json={**strategy, "source_session_id": sid})
        self.assertEqual(active["source_session_id"], sid)
        self.assertEqual(self.create()["strategy_preset"], strategy["preset"])
        package = self.request("GET", f"/sessions/{sid}/export")
        self.assertEqual(package["feedback_report"], report)
        self.assertTrue(package["signal_report"])
        self.request("PATCH", f"/sessions/{sid}", json={"draft": ""})
        self.assertIsNone(self.request("GET", f"/sessions/{sid}")["feedback_report"])
        self.assertIsNotNone(self.request("GET", f"/sessions/{sid}")["signal_report"])
        self.request("PATCH", f"/sessions/{sid}", json={"transcript": "新的转写。"})
        self.assertIsNone(self.request("GET", f"/sessions/{sid}")["signal_report"])

    def test_browser_and_automatic_strategy(self):
        self.complete()
        self.request("PATCH", self.path, json={
            "live_metrics": {"duration_sec": 31, "speech_rate_est_cpm": 310, "pause_ratio": 0.1}})
        signal = self.request("POST", self.path + "/analyze")
        self.assertEqual(signal["source"], "browser")
        self.assertEqual(len(signal["segments"]), 3)
        report = self.request("POST", self.path + "/feedback", json={"auto_apply_strategy": True})
        self.assertEqual(report["style_notes"], [])
        self.assertIn("未提供稿件或转写", report["summary"])
        self.assertEqual(self.request("GET", "/strategies/active")["preset"], "pacing_strict")

    def test_strategy_thresholds_and_persistence(self):
        self.complete()
        self.request("PATCH", self.path, json={"live_metrics": {"duration_sec": 18, "pause_ratio": 0.35}})
        report = self.request("POST", self.path + "/feedback")
        self.request("PUT", "/strategies/active", 422, json={"preset": "pacing_strict", "slow_rate_threshold": 245})
        self.assertEqual(self.request("GET", "/strategies/active")["preset"], "normal")
        active = self.request("PUT", "/strategies/active", json={"preset": "encouraging", "fast_rate_threshold": 100})
        self.assertEqual(active["slow_rate_threshold"], 90)
        with TestClient(app) as reopened:
            self.assertEqual(reopened.get("/api/strategies/active").json(), active)
            self.assertEqual(reopened.post("/api" + self.path + "/feedback").json(), report)
            applied = reopened.post("/api" + self.path + "/feedback?auto_apply_strategy=true")
            self.assertEqual(applied.json(), report)
            self.assertEqual(reopened.get("/api/strategies/active").json()["preset"], "pause_sensitive")

    def test_annotations_alignment_csv(self):
        sid = self.complete()
        self.analyze_wav()
        item = {"session_id": sid, "event_type": "pause", "annotator": "王奕卓", "note": "练习"}
        self.request("POST", "/annotations", 422, json={**item, "start_sec": 2, "end_sec": 1})
        for start, end in [(2.3, 2.6), (2.4, 2.7), (5.4, 5.6)]:
            self.request("POST", "/annotations", json={**item, "start_sec": start, "end_sec": end})
        annotations = self.request("GET", "/annotations", params={"session_id": sid})
        self.assertEqual(len(annotations), 3)
        result = self.request("GET", self.path + "/alignment")
        self.reference(result)
        metric = result["metrics"]["pause"]
        self.assertEqual(metric["matched_events"], 2)
        self.assertEqual(metric["precision"], 1)
        self.assertAlmostEqual(metric["recall"], 2/3, places=3)
        self.assertEqual(metric["mae_count"], 1)
        self.assertEqual(result["overall_within_one_rate"], 1)
        self.assertEqual(result["overall_exact_match_rate"], 0.5)
        tight = self.request("GET", self.path + "/alignment?tolerance_sec=0.1")
        self.assertEqual(tight["metrics"]["pause"]["matched_events"], 1)
        data = self.client.get("/api" + self.path + "/alignment.csv")
        self.assertTrue(data.content.startswith(b"\xef\xbb\xbf"))
        rows = list(csv.reader(io.StringIO(data.content.decode("utf-8-sig"))))
        self.assertTrue(any("王奕卓" in row for row in rows))
        self.request("DELETE", "/annotations/" + annotations[0]["id"])
        self.assertEqual(len(self.request("GET", self.path)["annotations"]), 2)
        self.assertTrue(self.request("GET", self.path + "/alignment")["metrics"]["pause"]["exact_count_match"])
