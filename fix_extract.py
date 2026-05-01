import sys
sys.stdout.reconfigure(encoding='utf-8')

with open('F:/echo-of-her/web/chat.js', 'r', encoding='utf-8') as f:
    content = f.read()

# 定位并替换 extractMemories 函数
old_func = '''async function extractMemories(userMsg, aiReply){
  try{
    const r=await fetch('/api/chat',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        sid:sessionId,
        message:'用户: '+userMsg+'\\n她: '+aiReply,
        system_prompt:EXTRACT_PROMPT
      })
    });
    if(!r.ok)return;

    // 读取 SSE 流，拼合完整回复
    const reader=r.body.getReader();
    const decoder=new TextDecoder();
    let raw='',buf='';
    while(true){
      const{done,value}=await reader.read();
      if(done)break;
      buf+=decoder.decode(value,{stream:true});
      const lines=buf.split('\\n');buf=lines.pop();
      for(const line of lines){
        if(!line.startsWith('data: '))continue;
        const payload=line.slice(6).trim();
        if(payload==='[DONE]')continue;
        try{const d=JSON.parse(payload);if(d.content)raw+=d.content}catch(e){}
      }
    }
    raw=raw.trim();

    // 解析结构化记忆
    let facts=[];
    try{
      const parsed=JSON.parse(raw);
      if(Array.isArray(parsed)) facts=parsed.filter(f=>f.fact&&typeof f.fact==='string'&&f.fact.length>0);
    }catch(e){
      const m=raw.match(/\\[[\\s\\S]*?\\]/);
      if(m){try{const p=JSON.parse(m[0]);if(Array.isArray(p))facts=p.filter(f=>f.fact&&typeof f.fact==='string')}catch(e2){}}
    }
    if(facts.length===0)return;'''

new_func = '''async function extractMemories(userMsg, aiReply){
  try{
    // 直接调后端专用接口，不会污染 messages 表
    const r=await fetch('/api/extract-facts',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        sid:sessionId,
        user_msg:userMsg,
        ai_reply:aiReply
      })
    });
    if(!r.ok)return;
    const data=await r.json();
    if(!data.ok||!data.facts||data.facts.length===0)return;
    const facts=data.facts;'''

if old_func in content:
    content = content.replace(old_func, new_func)
    print('OK: replaced extractMemories function body')
else:
    print('WARN: old function text not found, trying manual approach')
    # Find the function start and end
    import re
    pattern = r'(async function extractMemories\(userMsg, aiReply\)\{[\s\S]*?^})'
    # This is hard with regex, let's try line-by-line
    lines = content.split('\n')
    start_idx = None
    end_idx = None
    brace_count = 0
    found_start = False
    for i, line in enumerate(lines):
        if 'async function extractMemories(userMsg, aiReply)' in line and not found_start:
            start_idx = i
            found_start = True
            brace_count = line.count('{') - line.count('}')
            continue
        if found_start:
            brace_count += line.count('{') - line.count('}')
            if brace_count <= 0:
                end_idx = i
                break

    if start_idx is not None and end_idx is not None:
        new_lines = lines[:start_idx] + [
            'async function extractMemories(userMsg, aiReply){',
            '  try{',
            '    // 直接调后端专用接口，不会污染 messages 表',
            '    const r=await fetch(\'/api/extract-facts\',{',
            '      method:\'POST\',headers:{\'Content-Type\':\'application/json\'},',
            '      body:JSON.stringify({',
            '        sid:sessionId,',
            '        user_msg:userMsg,',
            '        ai_reply:aiReply',
            '      })',
            '    });',
            '    if(!r.ok)return;',
            '    const data=await r.json();',
            '    if(!data.ok||!data.facts||data.facts.length===0)return;',
            '    const facts=data.facts;',
            # Keep the rest (filter duplicates + save + profile extraction)
        ] + lines[start_idx+53:end_idx]  # skip old body, keep the tail
        content = '\n'.join(new_lines)
        print(f'OK: manual replace lines {start_idx+1}-{end_idx+1}')
    else:
        print(f'ERROR: could not locate function (start={start_idx}, end={end_idx})')
        sys.exit(1)

with open('F:/echo-of-her/web/chat.js', 'w', encoding='utf-8') as f:
    f.write(content)
