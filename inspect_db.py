import sqlite3

conn = sqlite3.connect('echo.db')
cur = conn.cursor()

# 列出所有表和结构
tables = cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
for t in tables:
    name = t[0]
    cols = cur.execute(f'PRAGMA table_info({name})').fetchall()
    print(f'=== {name} ===')
    for c in cols:
        print(f'  {c}')
    count = cur.execute(f'SELECT COUNT(*) FROM {name}').fetchone()[0]
    print(f'  rows: {count}')
    print()

# 查看最近的对话记录，找乱码/网址
if any(t[0] == 'messages' for t in tables):
    print('=== Recent messages (last 30) ===')
    rows = cur.execute('SELECT * FROM messages ORDER BY id DESC LIMIT 30').fetchall()
    for r in rows:
        content = str(r).replace('\n', ' ')[:200]
        print(content)
        print()

conn.close()
