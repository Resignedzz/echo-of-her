import sqlite3, sys, re
sys.stdout.reconfigure(encoding='utf-8')

conn = sqlite3.connect('echo.db')
cur = conn.cursor()

# 获取所有消息
rows = cur.execute('SELECT id, session_id, role, content FROM messages ORDER BY id ASC').fetchall()

to_delete = []
seen = set()  # 用于去重

for r in rows:
    mid, sid, role, content = r

    # 规则1: 空内容或纯错误信息
    if not content.strip() or content.strip() == '[]':
        to_delete.append(mid)
        continue

    if re.match(r'^\[DeepSeek 错误\]', content):
        to_delete.append(mid)
        continue

    # 规则2: 对话摘要被当用户消息 (格式: "用户: ... \n她: ...")
    if role == 'user' and re.match(r'^用户[:：]', content):
        to_delete.append(mid)
        continue

    # 规则3: 去重 - 相同 role + content 只保留第一条
    dedup_key = (role, content.strip())
    if dedup_key in seen:
        to_delete.append(mid)
    else:
        seen.add(dedup_key)

# 执行删除
for mid in to_delete:
    cur.execute('DELETE FROM messages WHERE id = ?', (mid,))

conn.commit()

print(f'共 {len(rows)} 条消息')
print(f'删除 {len(to_delete)} 条脏数据: {to_delete}')
print(f'剩余 {len(rows) - len(to_delete)} 条')

# 验证
remaining = cur.execute('SELECT id, role, substr(content, 1, 80) FROM messages ORDER BY id').fetchall()
print('\n=== 清理后的记录 ===')
for r in remaining:
    c = r[2].replace('\n', '\\n')
    print(f'[{r[0]}] [{r[1]}] {c}')

conn.close()
