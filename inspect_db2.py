import sqlite3, sys
sys.stdout.reconfigure(encoding='utf-8')

conn = sqlite3.connect('echo.db')
cur = conn.cursor()

rows = cur.execute('SELECT id, session_id, role, content FROM messages ORDER BY id ASC').fetchall()
for r in rows:
    mid, sid, role, content = r
    # 截断显示
    c = content[:200].replace('\n', '\\n')
    print(f'[{mid}] [{role}] {c}')
    print()

conn.close()
