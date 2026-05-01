import sqlite3, sys
sys.stdout.reconfigure(encoding='utf-8')

conn = sqlite3.connect('F:/echo-of-her/echo.db')
cur = conn.cursor()

rows = cur.execute('SELECT id, role, substr(content, 1, 100) FROM messages ORDER BY id DESC LIMIT 30').fetchall()
print(f'=== 最近 30 条消息 (共 {cur.execute("SELECT COUNT(*) FROM messages").fetchone()[0]} 条) ===')
for r in rows:
    c = r[2].replace('\n', '\\n')
    print(f'[{r[0]}] [{r[1]}] {c}')
    print()

# 检查是否有重复或脏数据
print('=== 问题检测 ===')
all_rows = cur.execute('SELECT id, role, content FROM messages ORDER BY id').fetchall()
dupes = 0
summary_pollution = 0
empty = 0
for i, r in enumerate(all_rows):
    content = r[2]
    if not content.strip() or content.strip() == '[]':
        empty += 1
    if r[1] == 'user' and content.startswith('用户:') or content.startswith('用户：'):
        summary_pollution += 1
    if i > 0 and all_rows[i-1][1] == r[1] and all_rows[i-1][2].replace('\n\n[]', '').strip() == content.replace('\n\n[]', '').strip():
        dupes += 1

print(f'重复消息: {dupes}')
print(f'对话摘要污染: {summary_pollution}')
print(f'空内容: {empty}')

conn.close()
