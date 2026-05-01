"""
Echo of Her — 数据层（SQLite）
"""
import json
import time

import sqlite3

from .config import DB_PATH

_emotion_map_chars = None


def get_db():
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    conn = get_db()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL DEFAULT '她',
            avatar TEXT DEFAULT '',
            created_at REAL NOT NULL,
            last_active REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL REFERENCES sessions(id),
            role TEXT NOT NULL CHECK(role IN ('user','assistant','system')),
            content TEXT NOT NULL,
            ts REAL NOT NULL,
            FOREIGN KEY (session_id) REFERENCES sessions(id)
        );
        CREATE INDEX IF NOT EXISTS idx_msg_session ON messages(session_id, ts);
        CREATE TABLE IF NOT EXISTS user_profile (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS memory_facts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            fact TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'general',
            importance REAL NOT NULL DEFAULT 0.5,
            ref_count INTEGER NOT NULL DEFAULT 0,
            last_referenced REAL,
            source_msg_id INTEGER,
            ts REAL NOT NULL,
            FOREIGN KEY (session_id) REFERENCES sessions(id)
        );
        CREATE INDEX IF NOT EXISTS idx_facts_session ON memory_facts(session_id);
        CREATE INDEX IF NOT EXISTS idx_facts_category ON memory_facts(session_id, category);

        -- 人格档案表
        CREATE TABLE IF NOT EXISTS persona_profile (
            session_id TEXT PRIMARY KEY,
            speaking_style TEXT DEFAULT '{}',
            emotional_pattern TEXT DEFAULT '{}',
            attachment_type TEXT DEFAULT '',
            decision_pattern TEXT DEFAULT '{}',
            interpersonal TEXT DEFAULT '{}',
            tags TEXT DEFAULT '[]',
            nickname_for_user TEXT DEFAULT '',
            nickname_self TEXT DEFAULT '',
            source_raw TEXT DEFAULT '',
            version INTEGER NOT NULL DEFAULT 1,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );

        -- 关系记忆表
        CREATE TABLE IF NOT EXISTS relationship_memory (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL REFERENCES sessions(id),
            category TEXT NOT NULL DEFAULT 'general',
            content TEXT NOT NULL,
            importance REAL NOT NULL DEFAULT 0.5,
            ref_count INTEGER NOT NULL DEFAULT 0,
            last_referenced REAL,
            source_raw TEXT,
            ts REAL NOT NULL,
            FOREIGN KEY (session_id) REFERENCES sessions(id)
        );
        CREATE INDEX IF NOT EXISTS idx_relmem_session ON relationship_memory(session_id);
        CREATE INDEX IF NOT EXISTS idx_relmem_category ON relationship_memory(session_id, category);
    """)
    conn.commit()
    conn.close()


# ─── Session ──────────────────────────────────────────

def session_get_or_create(session_id, name="她", avatar=""):
    conn = get_db()
    now = time.time()
    row = conn.execute("SELECT * FROM sessions WHERE id=?", (session_id,)).fetchone()
    if row:
        conn.execute(
            "UPDATE sessions SET last_active=?, name=?, avatar=? WHERE id=?",
            (now, name or row["name"], avatar or row["avatar"], session_id),
        )
    else:
        conn.execute(
            "INSERT INTO sessions (id, name, avatar, created_at, last_active) VALUES (?,?,?,?,?)",
            (session_id, name, avatar, now, now),
        )
    conn.commit()
    row = conn.execute("SELECT * FROM sessions WHERE id=?", (session_id,)).fetchone()
    result = dict(row)
    conn.close()
    return result


# ─── Messages ─────────────────────────────────────────

def messages_save(session_id, role, content):
    content = (content or "").strip()
    if not content or content in ("[]", "{}", "[ ]", "{ }"):
        return
    conn = get_db()
    now = time.time()
    # 确保 session 存在（外键约束）
    conn.execute(
        "INSERT OR IGNORE INTO sessions (id, name, created_at, last_active) VALUES (?, '她', ?, ?)",
        (session_id, now, now),
    )
    # 去重：5 秒内同 session 同 role 同内容视为重复，不存
    dup = conn.execute(
        "SELECT id FROM messages WHERE session_id=? AND role=? AND content=? AND ts>? ORDER BY ts DESC LIMIT 1",
        (session_id, role, content, now - 5),
    ).fetchone()
    if dup:
        conn.close()
        return
    conn.execute(
        "INSERT INTO messages (session_id, role, content, ts) VALUES (?,?,?,?)",
        (session_id, role, content, now),
    )
    conn.commit()
    conn.close()


def messages_save_batch(session_id, messages):
    conn = get_db()
    for m in messages:
        conn.execute(
            "INSERT INTO messages (session_id, role, content, ts) VALUES (?,?,?,?)",
            (session_id, m["role"], m["content"], time.time()),
        )
    conn.commit()
    conn.close()


def messages_load_recent(session_id, limit=20):
    conn = get_db()
    rows = conn.execute(
        "SELECT role, content FROM messages WHERE session_id=? ORDER BY ts DESC LIMIT ?",
        (session_id, limit),
    ).fetchall()
    conn.close()
    return [dict(r) for r in reversed(rows)]


def messages_load_history(session_id, since=0, limit=100):
    conn = get_db()
    rows = conn.execute(
        "SELECT id, role, content, ts FROM messages WHERE session_id=? AND ts>? ORDER BY ts ASC LIMIT ?",
        (session_id, since, limit),
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


# ─── User Profile ─────────────────────────────────────

def profile_get(key, default=None):
    conn = get_db()
    row = conn.execute("SELECT value FROM user_profile WHERE key=?", (key,)).fetchone()
    conn.close()
    return row["value"] if row else default


def profile_set(key, value):
    conn = get_db()
    conn.execute(
        "INSERT INTO user_profile (key, value, updated_at) VALUES (?,?,?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
        (key, value, time.time()),
    )
    conn.commit()
    conn.close()


def profile_get_all():
    conn = get_db()
    rows = conn.execute("SELECT key, value FROM user_profile ORDER BY updated_at DESC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


# ─── Memory Facts ─────────────────────────────────────

def _similarity(a, b):
    if not a or not b:
        return 0.0
    a2 = set(a[i:i+2] for i in range(len(a) - 1))
    b2 = set(b[i:i+2] for i in range(len(b) - 1))
    intersection = a2 & b2
    union = a2 | b2
    return len(intersection) / len(union) if union else 0.0


def facts_save(session_id, fact, category="general", importance=0.5, source_msg_id=None):
    conn = get_db()
    existing = conn.execute(
        "SELECT id, fact FROM memory_facts WHERE session_id=?", (session_id,)
    ).fetchall()
    for row in existing:
        if _similarity(fact, row["fact"]) > 0.7:
            new_text = fact if len(fact) > len(row["fact"]) else row["fact"]
            existing_importance = conn.execute(
                "SELECT importance FROM memory_facts WHERE id=?", (row["id"],)
            ).fetchone()["importance"]
            new_importance = min(1.0, existing_importance + 0.1)
            conn.execute(
                "UPDATE memory_facts SET fact=?, importance=?, "
                "ref_count=ref_count+1, last_referenced=? WHERE id=?",
                (new_text, new_importance, time.time(), row["id"]),
            )
            conn.commit()
            conn.close()
            return
    conn.execute(
        "INSERT INTO memory_facts (session_id, fact, category, importance, ref_count, last_referenced, source_msg_id, ts) "
        "VALUES (?,?,?,?,1,?,?,?)",
        (session_id, fact, category, importance, time.time(), source_msg_id, time.time()),
    )
    conn.commit()
    conn.close()


def facts_save_batch(session_id, facts_data):
    for item in facts_data:
        facts_save(
            session_id,
            item.get("fact", ""),
            item.get("category", "general"),
            item.get("importance", 0.5),
        )


def facts_load(session_id, limit=50):
    conn = get_db()
    rows = conn.execute("""
        SELECT id, fact, category, importance, ref_count, last_referenced, ts
        FROM memory_facts
        WHERE session_id=?
        ORDER BY
            importance * (1.0 + ref_count * 0.1) *
            1.0 / (1.0 + (strftime('%s','now') - ts) / 86400.0)
        DESC LIMIT ?
    """, (session_id, limit)).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def facts_search(session_id, query, limit=5):
    conn = get_db()
    keywords = [w for w in query if len(w) >= 2]
    if not keywords:
        return []
    conditions = " OR ".join(["fact LIKE ?" for _ in keywords])
    params = [f"%{kw}%" for kw in keywords] + [session_id, limit]
    rows = conn.execute(f"""
        SELECT id, fact, category, importance, ref_count
        FROM memory_facts
        WHERE session_id=? AND ({conditions})
        ORDER BY importance * (1.0 + ref_count * 0.1) DESC
        LIMIT ?
    """, params).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def facts_touch(session_id, fact_ids):
    if not fact_ids:
        return
    conn = get_db()
    conn.execute(
        f"UPDATE memory_facts SET ref_count=ref_count+1, last_referenced=? "
        f"WHERE session_id=? AND id IN ({','.join('?'*len(fact_ids))})",
        [time.time(), session_id] + fact_ids,
    )
    conn.commit()
    conn.close()


def facts_delete(session_id, fact_id):
    conn = get_db()
    conn.execute("DELETE FROM memory_facts WHERE session_id=? AND id=?", (session_id, fact_id))
    conn.commit()
    conn.close()


def facts_stats(session_id):
    conn = get_db()
    total = conn.execute(
        "SELECT COUNT(*) as c FROM memory_facts WHERE session_id=?", (session_id,)
    ).fetchone()["c"]
    cats = conn.execute("""
        SELECT category, COUNT(*) as cnt, AVG(importance) as avg_imp
        FROM memory_facts WHERE session_id=? GROUP BY category
    """, (session_id,)).fetchall()
    conn.close()
    return {"total": total, "categories": [dict(r) for r in cats]}


# ─── Persona Profile ──────────────────────────────────

def persona_get(session_id: str) -> dict | None:
    """获取人格档案"""
    conn = get_db()
    row = conn.execute("SELECT * FROM persona_profile WHERE session_id=?", (session_id,)).fetchone()
    conn.close()
    if not row:
        return None
    result = dict(row)
    # 解析 JSON 字段
    for key in ("speaking_style", "emotional_pattern", "decision_pattern", "interpersonal", "tags"):
        try:
            result[key] = json.loads(result[key])
        except (json.JSONDecodeError, TypeError):
            result[key] = [] if key == "tags" else {}
    return result


def persona_upsert(session_id: str, data: dict) -> dict:
    """创建或更新人格档案（version 自增）"""
    conn = get_db()
    now = time.time()
    existing = conn.execute(
        "SELECT version FROM persona_profile WHERE session_id=?", (session_id,)
    ).fetchone()

    # 序列化 JSON 字段
    speaking_style = json.dumps(data.get("speaking_style", {}), ensure_ascii=False)
    emotional_pattern = json.dumps(data.get("emotional_pattern", {}), ensure_ascii=False)
    decision_pattern = json.dumps(data.get("decision_pattern", {}), ensure_ascii=False)
    interpersonal = json.dumps(data.get("interpersonal", {}), ensure_ascii=False)
    tags = json.dumps(data.get("tags", []), ensure_ascii=False)

    if existing:
        new_version = existing["version"] + 1
        conn.execute(
            """UPDATE persona_profile SET
                speaking_style=?, emotional_pattern=?, attachment_type=?,
                decision_pattern=?, interpersonal=?, tags=?,
                nickname_for_user=?, nickname_self=?,
                source_raw=?, version=?, updated_at=?
            WHERE session_id=?""",
            (speaking_style, emotional_pattern, data.get("attachment_type", ""),
             decision_pattern, interpersonal, tags,
             data.get("nickname_for_user", ""), data.get("nickname_self", ""),
             data.get("source_raw", ""), new_version, now, session_id),
        )
    else:
        new_version = 1
        conn.execute(
            """INSERT INTO persona_profile
                (session_id, speaking_style, emotional_pattern, attachment_type,
                 decision_pattern, interpersonal, tags, nickname_for_user, nickname_self,
                 source_raw, version, created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (session_id, speaking_style, emotional_pattern, data.get("attachment_type", ""),
             decision_pattern, interpersonal, tags,
             data.get("nickname_for_user", ""), data.get("nickname_self", ""),
             data.get("source_raw", ""), new_version, now, now),
        )
    conn.commit()
    result = persona_get(session_id)
    conn.close()
    return result


def persona_delete(session_id: str):
    conn = get_db()
    conn.execute("DELETE FROM persona_profile WHERE session_id=?", (session_id,))
    conn.commit()
    conn.close()


# ─── Relationship Memory ──────────────────────────────

_REL_CATEGORIES = (
    "timeline",    # 关系时间线
    "daily",       # 日常模式
    "shared",      # 共同经历
    "inside_jokes", # 只有两个人懂的梗
    "diet",        # 饮食偏好
    "hobby",       # 兴趣爱好
    "conflict",    # 争吵模式
    "sweet",       # 甜蜜时刻
    "breakup",     # 分手相关
)


def relmem_save(session_id: str, category: str, content: str,
               importance: float = 0.5, source_raw: str = None):
    """保存一条关系记忆"""
    if category not in _REL_CATEGORIES:
        category = "shared"  # 兜底
    conn = get_db()
    now = time.time()
    conn.execute(
        """INSERT INTO relationship_memory
            (session_id, category, content, importance, ref_count, last_referenced, source_raw, ts)
        VALUES (?,?,?,?,1,?,?,?)""",
        (session_id, category, content, importance, now, source_raw, now),
    )
    conn.commit()
    conn.close()


def relmem_save_batch(session_id: str, items: list[dict]):
    """批量保存关系记忆"""
    conn = get_db()
    now = time.time()
    for item in items:
        cat = item.get("category", "shared")
        if cat not in _REL_CATEGORIES:
            cat = "shared"
        conn.execute(
            """INSERT INTO relationship_memory
                (session_id, category, content, importance, ref_count, last_referenced, source_raw, ts)
            VALUES (?,?,?,?,1,?,?,?)""",
            (session_id, cat, item.get("content", ""),
             item.get("importance", 0.5), now, item.get("source_raw"), now),
        )
    conn.commit()
    conn.close()


def relmem_load(session_id: str, category: str = None, limit: int = 50) -> list[dict]:
    """加载关系记忆"""
    conn = get_db()
    if category:
        rows = conn.execute(
            """SELECT id, category, content, importance, ref_count, ts
            FROM relationship_memory
            WHERE session_id=? AND category=?
            ORDER BY importance * (1.0 + ref_count * 0.1) DESC
            LIMIT ?""",
            (session_id, category, limit),
        ).fetchall()
    else:
        rows = conn.execute(
            """SELECT id, category, content, importance, ref_count, ts
            FROM relationship_memory
            WHERE session_id=?
            ORDER BY category, importance DESC
            LIMIT ?""",
            (session_id, limit),
        ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def relmem_search(session_id: str, query: str, limit: int = 10) -> list[dict]:
    """搜索关系记忆"""
    conn = get_db()
    rows = conn.execute(
        """SELECT id, category, content, importance
        FROM relationship_memory
        WHERE session_id=? AND content LIKE ?
        ORDER BY importance DESC LIMIT ?""",
        (session_id, f"%{query}%", limit),
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def relmem_stats(session_id: str) -> dict:
    """关系记忆统计"""
    conn = get_db()
    total = conn.execute(
        "SELECT COUNT(*) as c FROM relationship_memory WHERE session_id=?", (session_id,)
    ).fetchone()["c"]
    cats = conn.execute(
        "SELECT category, COUNT(*) as cnt FROM relationship_memory WHERE session_id=? GROUP BY category",
        (session_id,),
    ).fetchall()
    conn.close()
    return {"total": total, "categories": [dict(r) for r in cats]}


# ─── Stats ────────────────────────────────────────────

def stats_get(session_id):
    conn = get_db()
    total = conn.execute(
        "SELECT COUNT(*) as c FROM messages WHERE session_id=?", (session_id,)
    ).fetchone()["c"]
    first = conn.execute(
        "SELECT ts FROM messages WHERE session_id=? ORDER BY ts ASC LIMIT 1", (session_id,)
    ).fetchone()
    last = conn.execute(
        "SELECT ts FROM messages WHERE session_id=? ORDER BY ts DESC LIMIT 1", (session_id,)
    ).fetchone()
    conn.close()
    return {
        "total_messages": total,
        "first_message": first["ts"] if first else None,
        "last_message": last["ts"] if last else None,
    }
