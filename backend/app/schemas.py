import re
import unicodedata
from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, NonNegativeFloat, NonNegativeInt, model_validator

Mode = Literal["strict", "demo"]
Phase = Literal["research", "draft", "memorize", "speak"]
Stage = Literal[Phase, "completed"]
Preset = Literal["normal", "pacing_strict", "pause_sensitive", "encouraging"]
Provider = Literal["mock", "openai_compatible"]
EventType = Literal["pause", "head_down"]
Ratio = Annotated[float, Field(ge=0, le=1)]
TIMINGS = {"research": 900, "draft": 300, "memorize": 120, "speak": 180}
DISCLAIMER = "仅供参考，不参与评分或排名，不作为是否使用 AI 的判定。"


def now():
    return datetime.now(timezone.utc)


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Record(Model):
    id: str = Field(default_factory=lambda: str(uuid4()))
    created_at: datetime = Field(default_factory=now)


class Health(Model):
    status: Literal["ok"] = "ok"
    llm_provider: Provider
    ffmpeg_available: bool


class TermItem(Model):
    id: str
    term: str
    domain: str
    difficulty: str
    hint: str


class Interval(Model):
    start_sec: NonNegativeFloat
    end_sec: NonNegativeFloat

    @model_validator(mode="after")
    def ordered(self):
        if self.end_sec < self.start_sec:
            raise ValueError("结束时间不能早于开始时间")
        return self


class TimedEvent(Interval):
    duration_sec: NonNegativeFloat = 0

    @model_validator(mode="after")
    def measure(self):
        self.duration_sec = round(self.end_sec - self.start_sec, 6)
        return self


class AutomaticHeadDown(TimedEvent):
    source: Literal["auto"]


HeadDownEvent = TimedEvent | AutomaticHeadDown


class LiveMetrics(Model):
    duration_sec: NonNegativeFloat = 0
    pause_count: NonNegativeInt = 0
    pause_ratio: Ratio = 0
    speaking_ratio: Ratio | None = None
    rms_mean: NonNegativeFloat = 0
    rms_std: NonNegativeFloat = 0
    speech_rate_est_cpm: NonNegativeFloat = 0
    pause_events: list[TimedEvent] = []


class SessionCreate(Model):
    term_id: str
    mode: Mode = "strict"


class SessionPatch(Model):
    notes: str = ""
    draft: str = ""
    transcript: str = ""
    peek_count: NonNegativeInt = 0
    paste_attempt_count: NonNegativeInt = 0
    head_down_events: list[HeadDownEvent] = []
    live_metrics: LiveMetrics | None = None
    stage_elapsed_sec: dict[Phase, NonNegativeFloat] = Field(default_factory=lambda: dict.fromkeys(TIMINGS, 0))


class Session(Record, SessionCreate, SessionPatch):
    term: str
    domain: str
    stage: Stage = "research"
    stage_timings: dict[Phase, int] = TIMINGS
    stage_started_at: datetime = Field(default_factory=now)
    video_filename: str | None = None
    video_url: str | None = None
    duration_sec: NonNegativeFloat = 0
    strategy_preset: Preset
    updated_at: datetime = Field(default_factory=now)


class SessionSummary(Session):
    has_signal_report: bool
    has_feedback_report: bool


class Advance(Model):
    target_stage: Stage
    client_elapsed_sec: NonNegativeFloat = 0


class Reference(Model):
    session_id: str
    is_reference_only: Literal[True] = True
    disclaimer: str = Field(default=DISCLAIMER, min_length=1)


class Segment(Interval):
    rms_mean: NonNegativeFloat
    pause_count: NonNegativeInt
    speaking_ratio: Ratio


class SignalReport(Record, Reference):
    source: str
    duration_sec: NonNegativeFloat
    pause_count: NonNegativeInt
    pause_ratio: Ratio
    speaking_ratio: Ratio
    speech_rate_est_cpm: NonNegativeFloat
    rms_mean: NonNegativeFloat
    rms_std: NonNegativeFloat
    head_down_count: NonNegativeInt
    head_down_ratio: Ratio
    pause_events: list[TimedEvent]
    head_down_events: list[HeadDownEvent]
    segments: list[Segment]
    accuracy_note: str


class Recommendation(Model):
    preset: Preset
    reason: str = ""
    pause_distract_ms: int = Field(default=3000, gt=0)
    fast_rate_threshold: int = Field(default=270, gt=0)
    slow_rate_threshold: NonNegativeInt = 115
    nod_sensitivity: Ratio = 0.65
    whisper_sensitivity: Ratio = 0.5
    smile_sensitivity: Ratio = 0.55


class StrategyUpdate(Recommendation):
    source_session_id: str | None = None


class AudienceStrategy(StrategyUpdate):
    label: str
    description: str
    updated_at: datetime = Field(default_factory=now)


class FeedbackRequest(Model):
    auto_apply_strategy: bool = False


class StyleNote(Model):
    category: str
    quote: str = Field(min_length=1)
    observation: str
    suggestion: str


class CachedSegment(Interval):
    index: NonNegativeInt
    note: str
    cached: bool = True


RESTRICTED = re.compile(
    r"排名|评分|打分|得分|总分|名次|第[一二三四五六七八九十\d]+名|"
    r"\d+\s*分(?!钟)|\d+\s*/\s*(?:5|10|100)(?!\d)|"
    r"(?<![a-z])A\s*I(?![a-z])|人工智能|机器(?:生成|写作|写的)|大模型生成|"
    r"(?<![a-z])(?:score|rank|grade|ai_probability|is_ai_generated)(?![a-z])", re.I
)


class Commentary(Model):
    summary: str = Field(min_length=1)
    style_notes: list[StyleNote]
    delivery_tips: list[str]

    @model_validator(mode="after")
    def qualitative_only(self):
        advice = [self.summary, *self.delivery_tips]
        for item in self.style_notes:
            advice.extend([item.category, item.observation, item.suggestion])
        if any(RESTRICTED.search(unicodedata.normalize("NFKC", text)) for text in advice):
            raise ValueError("点评超出定性建议范围")
        return self


class FeedbackReport(Record, Reference, Commentary):
    provider: Provider
    fallback_used: bool
    model: str
    next_round_strategy: Recommendation
    cached_segments: list[CachedSegment]


class AnnotationInput(Interval):
    session_id: str
    annotator: str = Field(min_length=1)
    event_type: EventType
    note: str = ""


class Annotation(Record, AnnotationInput):
    pass


class SessionDetail(Session):
    signal_report: SignalReport | None
    feedback_report: FeedbackReport | None
    annotations: list[Annotation]


class Metrics(Model):
    manual_count: int
    system_count: int
    matched_events: int
    precision: Ratio
    recall: Ratio
    exact_count_match: bool
    within_one_match: bool
    mae_count: int
    error_range: str


class AlignmentSummary(Reference):
    tolerance_sec: NonNegativeFloat
    metrics: dict[EventType, Metrics]
    overall_within_one_rate: Ratio
    overall_exact_match_rate: Ratio
    disclaimer: str = "人工抽查校准指标仅用于评估参考信号的误差范围。"
