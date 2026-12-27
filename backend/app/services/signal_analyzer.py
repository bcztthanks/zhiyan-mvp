import math
import re
import subprocess
from pathlib import Path
from typing import Protocol

import numpy as np

from .. import config
from ..schemas import LiveMetrics, Segment, TimedEvent

SAMPLE_RATE = 16000
FRAME = 800
FRAMES_PER_SECOND = SAMPLE_RATE // FRAME


class ExternalAnalyzerProtocol(Protocol):
    def analyze(self, media_path: Path, duration_sec: float) -> LiveMetrics: ...


def decode(path):
    if not config.FFMPEG or not path or not Path(path).is_file():
        return None
    try:
        result = subprocess.run(
            [config.FFMPEG, "-y", "-protocol_whitelist", "file,pipe",
             "-format_whitelist", "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,ogg,wav",
             "-i", str(path), "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "pipe:1"],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=90, check=True,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    samples = np.frombuffer(result.stdout, dtype="<f4")
    if not samples.size or not np.isfinite(samples).all():
        return None
    energy = np.add.reduceat(np.square(samples, dtype=np.float64), np.arange(0, samples.size, FRAME))
    energy[-1] *= FRAME / (samples.size % FRAME or FRAME)
    return np.sqrt(energy / FRAME), samples.size / SAMPLE_RATE


def detect_pauses(rms, duration):
    floor, peak = np.percentile(rms, [15, 95])
    threshold = max(0.003, min(peak * 0.35, floor * 1.8 + peak * 0.06))
    silent = rms < threshold
    edges = np.flatnonzero(np.diff(silent, prepend=False, append=False))
    pauses = []
    for left, right in edges.reshape(-1, 2):
        event = TimedEvent(start_sec=left / FRAMES_PER_SECOND, end_sec=min(right / FRAMES_PER_SECOND, duration))
        if event.duration_sec >= 0.7:
            pauses.append(event)
    return pauses


def covered(events, start, end):
    cursor, total = start, 0
    for event in sorted(events, key=lambda e: e.start_sec):
        left = max(cursor, event.start_sec)
        right = min(end, event.end_sec)
        if right > left:
            total += right - left
            cursor = right
    return min(1.0, total / (end - start)) if end > start else 0


def estimate_rate(transcript, seconds, rms, live):
    words = re.findall(r"[\u3400-\u9fff]|[A-Za-z]+(?:['-][A-Za-z]+)*", transcript)
    if seconds and words:
        return round(len(words) * 60 / seconds, 1)
    if live.speech_rate_est_cpm or rms is None or not seconds:
        return live.speech_rate_est_cpm
    # 相邻能量峰至少间隔 150 毫秒，持续单音不计作连续发音。
    threshold = max(0.005, np.percentile(rms, 90) * 0.12)
    peaks = np.flatnonzero((rms[1:-1] > rms[:-2]) & (rms[1:-1] >= rms[2:])
                           & (rms[1:-1] > threshold))
    last, count = -3, 0
    for index in peaks:
        if index - last >= 3 and rms[index + 1] - min(rms[max(0, index - 2):index + 1]) > threshold:
            count += 1
            last = index
    return round(count * 60 / seconds, 1)


def analyze_media_and_events(media_path, duration_sec, transcript, head_down_events, live_metrics):
    heads = [TimedEvent.model_validate(event) for event in head_down_events]
    live = LiveMetrics.model_validate(live_metrics or {})
    decoded = decode(media_path)
    if decoded:
        rms, duration = decoded
        pauses = detect_pauses(rms, duration)
        pause_count = len(pauses)
        pause_ratio = covered(pauses, 0, duration)
        speaking = 1 - pause_ratio
        mean, std = float(rms.mean()), float(rms.std())
        source = "ffmpeg_numpy+browser" if heads or live_metrics else "ffmpeg_numpy"
        note = "音频停顿根据 50 毫秒音量变化估算，连续安静至少 0.7 秒记为一次停顿。"
    else:
        rms = None
        pauses = live.pause_events
        duration = duration_sec or live.duration_sec or max((e.end_sec for e in heads + pauses), default=0)
        pause_count = max(live.pause_count, len(pauses))
        pause_ratio = covered(pauses, 0, duration) if pauses else live.pause_ratio
        speaking = live.speaking_ratio
        if speaking is None:
            speaking = 1 - pause_ratio if live_metrics and duration else 0
        mean, std = live.rms_mean, live.rms_std
        source = "browser" if live_metrics or heads else "unavailable"
        note = "未能解码音频，仅使用浏览器提供的记录。缺少时间记录时无法定位具体停顿。"

    segments = []
    for start in range(0, math.ceil(duration), 15):
        end = min(start + 15, duration)
        local = rms[start * FRAMES_PER_SECOND:(start + 15) * FRAMES_PER_SECOND] if rms is not None else None
        segments.append(Segment(
            start_sec=start, end_sec=end, rms_mean=float(local.mean()) if local is not None else mean,
            pause_count=sum(start <= event.start_sec < end for event in pauses),
            speaking_ratio=1 - covered(pauses, start, end) if pauses else speaking,
        ))
    return dict(
        source=source, duration_sec=duration, pause_count=pause_count, pause_ratio=pause_ratio,
        speaking_ratio=speaking, speech_rate_est_cpm=estimate_rate(transcript, duration * speaking, rms, live),
        rms_mean=mean, rms_std=std, head_down_count=len(heads), head_down_ratio=covered(heads, 0, duration),
        pause_events=pauses, head_down_events=heads, segments=segments,
        accuracy_note=note + "低头来自浏览器姿态检测或手动记录。语速及动作信号仅供观察趋势。",
    )
