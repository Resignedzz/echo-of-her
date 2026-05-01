"""
Echo of Her — 数据库脏数据清理脚本

清理三类问题：
1. 重复消息：同一 session 内 role+content 相同且时间差 < 10 秒的只保留最早一条
2. 格式化对话摘要被误存为 user 消息
3. 空内容 & 错误信息
"""
import sqlite3
import time
from pathlib import Path

DB_PATH = Path(__file__).parent / "echo.db"


def cleanup():
    if not DB_PATH.exists():
        print(f"❌ 数据库不存在: {DB_PATH}")
        return

    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row

    total_before = conn.execute("SELECT COUNT(*) as c FROM messages").fetchone()["c"]
    print(f"📊 清理前消息总数: {total_before}")

    # ── 1. 删除空内容和纯错误信息 ──
    empty_count = conn.execute(
        "DELETE FROM messages WHERE content IS NULL OR trim(content) = '' OR content = '[]'"
    ).rowcount
    error_count = conn.execute(
        "DELETE FROM messages WHERE content LIKE '[DeepSeek 错误]%' OR content LIKE '[Ollama 错误]%'"
    ).rowcount
    print(f"🧹 删除空内容: {empty_count} 条")
    print(f"🧹 删除错误信息: {error_count} 条")

    # ── 2. 删除格式化对话摘要（被误存为 user 消息） ──
    # 特征：role=user，内容包含多行 "用户:" / "她:" / "对方:" 等角色标签
    rows = conn.execute(
        "SELECT id, session_id, content FROM messages WHERE role = 'user' AND length(content) > 20"
    ).fetchall()

    import re
    summary_ids = []
    for row in rows:
        content = row["content"]
        # 检测是否有多种角色标签（用户/她/对方/你/我/他）
        role_labels = re.findall(r'^(?:用户|她|对方|你|我|他)\s*[:：]', content, re.MULTILINE)
        if role_labels and len(set(role_labels)) >= 2 and '\n' in content:
            summary_ids.append(row["id"])

    if summary_ids:
        placeholders = ','.join('?' * len(summary_ids))
        summary_count = conn.execute(
            f"DELETE FROM messages WHERE id IN ({placeholders})", summary_ids
        ).rowcount
        print(f"🧹 删除格式化对话摘要: {summary_count} 条")
    else:
        print(f"🧹 删除格式化对话摘要: 0 条")

    # ── 3. 去重（同 session + 同 role + 同内容，10 秒内） ──
    dupes = conn.execute("""
        SELECT m1.id, m1.session_id, m1.role, m1.content, m1.ts
        FROM messages m1
        INNER JOIN messages m2 ON
            m1.session_id = m2.session_id AND
            m1.role = m2.role AND
            m1.content = m2.content AND
            m1.id > m2.id AND
            abs(m1.ts - m2.ts) < 10
    """).fetchall()

    if dupes:
        dup_ids = [d["id"] for d in dupes]
        placeholders = ','.join('?' * len(dup_ids))
        dup_count = conn.execute(
            f"DELETE FROM messages WHERE id IN ({placeholders})", dup_ids
        ).rowcount
        print(f"🧹 删除重复消息: {dup_count} 条")
    else:
        print(f"🧹 删除重复消息: 0 条")

    conn.commit()

    total_after = conn.execute("SELECT COUNT(*) as c FROM messages").fetchone()["c"]
    removed = total_before - total_after
    print(f"\n✅ 清理完成: 删除 {removed} 条，剩余 {total_after} 条")

    conn.close()


if __name__ == "__main__":
    cleanup()
