import sqlite3, sys
sys.stdout.reconfigure(encoding='utf-8')

conn = sqlite3.connect('echo.db')
cur = conn.cursor()

# 清理尾部带 \n\n[] 的 assistant 消息（只保留干净的版本）
rows = cur.execute('SELECT id, role, content FROM messages WHERE role="assistant" ORDER BY id ASC').fetchall()

seen_clean = set()
to_delete = []

for r in rows:
    mid, role, content = r
    # 提取干净内容（去掉尾部 \n\n[]）
    clean = content.replace('\n\n[]', '').strip()
    
    if clean in seen_clean:
        to_delete.append(mid)
    else:
        seen_clean.add(clean)
        # 如果当前内容有脏后缀，修复它
        if content.endswith('\n\n[]'):
            cur.execute('UPDATE messages SET content = ? WHERE id = ?', (clean, mid))

for mid in to_delete:
    cur.execute('DELETE FROM messages WHERE id = ?', (mid,))

conn.commit()
print(f'修复 {len(rows) - len(to_delete) - len([m for m in to_delete])} 条, 删除重复 {len(to_delete)} 条')

remaining = cur.execute('SELECT id, role, substr(content, 1, 80) FROM messages ORDER BY id').fetchall()
print(f'\n=== 最终记录 ({len(remaining)} 条) ===')
for r in remaining:
    c = r[2].replace('\n', '\\n')
    print(f'[{r[0]}] [{r[1]}] {c}')

conn.close()
