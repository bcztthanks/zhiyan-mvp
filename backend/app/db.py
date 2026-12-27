import sqlite3
from contextlib import closing, contextmanager

from fastapi import HTTPException

from . import config
from .schemas import Annotation, AudienceStrategy, FeedbackReport, Session, SignalReport, TermItem, now

TERMS = [
    TermItem(id=f"t{i:02}", term=term, domain=domain, difficulty=difficulty, hint=hint)
    for i, (domain, term, difficulty, hint) in enumerate([
        ("物理/系统论", "熵增", "medium", "整理房间需要投入能量，这和孤立系统有什么区别？"),
        ("物理/系统论", "相变", "medium", "水结冰前后，哪些性质突然改变？"),
        ("物理/系统论", "涌现", "hard", "观察单只蚂蚁和整个蚁群，哪些行为只在群体中出现？"),
        ("物理/系统论", "迟滞效应", "hard", "磁场恢复原值后，磁铁为何还记得过去的状态？"),
        ("物理/系统论", "共振", "easy", "推动秋千的时机如何影响摆动幅度？"),
        ("物理/系统论", "临界阻尼", "hard", "门怎样才能尽快关闭又不来回摆动？"),
        ("经济学/行为科学", "机会成本", "easy", "选择一门选修课，放弃的最佳选择是什么？"),
        ("经济学/行为科学", "沉没成本", "easy", "已经购买的电影票该如何影响离场决定？"),
        ("经济学/行为科学", "锚定效应", "medium", "先看到的标价会怎样改变你对价格的判断？"),
        ("经济学/行为科学", "逆向选择", "hard", "二手车买家难以判断车况时，好车卖家会如何选择？"),
        ("经济学/行为科学", "损失厌恶", "medium", "获得与失去同样金额时，感受有何差别？"),
        ("经济学/行为科学", "外部性", "medium", "深夜施工的成本由哪些人承担？"),
        ("生物/认知", "工作记忆", "easy", "心算时被打断，哪些中间结果容易忘记？"),
        ("生物/认知", "突触可塑性", "hard", "反复练习如何改变神经元之间的连接强度？"),
        ("生物/认知", "昼夜节律", "medium", "跨时区旅行后，困意为何仍按原有时间出现？"),
        ("生物/认知", "注意瞬脱", "hard", "快速连续出现的目标中，为什么容易错过第二个？"),
        ("生物/认知", "生态位", "medium", "同一片林地的鸟类怎样分配食物与活动空间？"),
        ("计算机/信息论", "信道容量", "hard", "带宽和噪声如何限制可靠传输的速度？"),
        ("计算机/信息论", "缓存局部性", "medium", "为什么连续读取相邻数据通常更快？"),
        ("计算机/信息论", "冗余编码", "medium", "增加额外信息怎样帮助接收方恢复受损数据？"),
        ("计算机/信息论", "幂等性", "medium", "重复点击同一个电梯楼层按钮会有什么结果？"),
        ("计算机/信息论", "信息增益", "hard", "猜物品时，怎样提问能更快减少候选范围？"),
        ("社会/传播", "沉默的螺旋", "medium", "担心孤立的人减少发言后，其他人怎样感知多数意见？"),
        ("社会/传播", "议程设置", "medium", "报道频率如何影响人们觉得哪些问题重要？"),
        ("社会/传播", "旁观者效应", "easy", "围观人数如何影响个人感受到的求助责任？"),
        ("社会/传播", "弱关系", "medium", "不常联系的熟人为何可能提供新的求职消息？"),
        ("社会/传播", "框架效应", "medium", "同一结果用成功率或失败率描述，听众会怎样选择？"),
        ("工程/控制", "负反馈", "easy", "恒温器怎样根据室温调整加热功率？"),
        ("工程/控制", "超调量", "medium", "热水器温度短暂超过目标值多少？"),
        ("工程/控制", "采样混叠", "hard", "视频中的车轮有时为何看似反向旋转？"),
        ("工程/控制", "前馈控制", "hard", "室外降温时，怎样在室内变冷前调整供暖？"),
        ("工程/控制", "容错性", "medium", "一台电梯检修时，其余电梯如何继续提供服务？"),
    ], 1)
]

PRESETS = {item.preset: item for item in [
    AudienceStrategy(preset="normal", label="均衡课堂", description="适合日常脱稿演练。"),
    AudienceStrategy(preset="pause_sensitive", label="连贯表达", description="较早提示长时间停顿。",
                     pause_distract_ms=2200, fast_rate_threshold=265, slow_rate_threshold=120,
                     nod_sensitivity=0.72, whisper_sensitivity=0.65, smile_sensitivity=0.58),
    AudienceStrategy(preset="pacing_strict", label="语速练习", description="语速加快时及时提醒。",
                     fast_rate_threshold=240, slow_rate_threshold=125, whisper_sensitivity=0.7),
    AudienceStrategy(preset="encouraging", label="鼓励表达", description="增加点头和微笑，留出思考时间。",
                     pause_distract_ms=4500, slow_rate_threshold=90, nod_sensitivity=0.85,
                     whisper_sensitivity=0.3, smile_sensitivity=0.82),
]}


@contextmanager
def connect(*, write=False):
    with closing(sqlite3.connect(config.DB_PATH)) as conn, conn:
        conn.execute("PRAGMA foreign_keys=ON")
        if write:
            conn.execute("BEGIN IMMEDIATE")
        yield conn


def initialize():
    config.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    with connect() as conn:
        conn.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY, data TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS signal_reports (
                session_id TEXT PRIMARY KEY REFERENCES sessions(id), data TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS feedback_reports (
                session_id TEXT PRIMARY KEY REFERENCES sessions(id), data TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS annotations (
                id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), data TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS annotations_session ON annotations(session_id);
            CREATE TABLE IF NOT EXISTS active_strategy (
                id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL
            );
        """)
        conn.execute("INSERT OR IGNORE INTO active_strategy VALUES (1, ?)",
                     (PRESETS["normal"].model_dump_json(),))


def get_session(conn, sid):
    row = conn.execute("SELECT data FROM sessions WHERE id=?", (sid,)).fetchone()
    if not row:
        raise HTTPException(404, "未找到训练会话")
    return Session.model_validate_json(row[0])


def save_session(conn, session):
    session.updated_at = now()
    conn.execute("UPDATE sessions SET data=? WHERE id=?", (session.model_dump_json(), session.id))
    return session


def invalidate(conn, sid, *, signal=True):
    if signal:
        conn.execute("DELETE FROM signal_reports WHERE session_id=?", (sid,))
    conn.execute("DELETE FROM feedback_reports WHERE session_id=?", (sid,))


def get_signal(conn, sid):
    row = conn.execute("SELECT data FROM signal_reports WHERE session_id=?", (sid,)).fetchone()
    return SignalReport.model_validate_json(row[0]) if row else None


def get_feedback(conn, sid):
    row = conn.execute("SELECT data FROM feedback_reports WHERE session_id=?", (sid,)).fetchone()
    return FeedbackReport.model_validate_json(row[0]) if row else None


def annotations(conn, sid):
    rows = conn.execute("SELECT data FROM annotations WHERE session_id=? ORDER BY json_extract(data,'$.start_sec')",
                        (sid,))
    return [Annotation.model_validate_json(row[0]) for row in rows]


def get_active(conn):
    data, = conn.execute("SELECT data FROM active_strategy WHERE id=1").fetchone()
    return AudienceStrategy.model_validate_json(data)
