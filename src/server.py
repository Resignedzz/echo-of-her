"""
Echo of Her — FastAPI 路由 + 启动入口
"""
import asyncio
import json
import re
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import (
    FileResponse,
    HTMLResponse,
    JSONResponse,
    Response,
    StreamingResponse,
)
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .config import BASE_DIR, DB_PATH, EMOTION_CHECK_INTERVAL, VOICES
from . import db
from . import tts
from . import emotion
from . import llm
from . import chat_parser
from . import persona_extractor

# ─── Pydantic Models ──────────────────────────────────

class MessageReq(BaseModel):
    sid: str
    role: str
    content: str

class MessagesReq(BaseModel):
    sid: str
    messages: list[dict]

class ProfileReq(BaseModel):
    key: str
    value: str = ""

class FactsReq(BaseModel):
    sid: str
    facts: list

class FactDeleteReq(BaseModel):
    sid: str
    id: int

class FactSearchReq(BaseModel):
    sid: str
    query: str

class ChatReq(BaseModel):
    sid: str
    message: str
    voice: str = "xiaoxiao"
    mood: str = "neutral"
    system_prompt: str = ""  # 前端传入完整 system prompt

class ImportChatReq(BaseModel):
    sid: str
    file_path: str
    target_name: str
    fmt: str = "auto"

# ─── WebSocket Manager ────────────────────────────────

class WSManager:
    def __init__(self):
        self.connections: dict[str, list[WebSocket]] = {}  # sid → [ws, ...]

    async def connect(self, sid: str, ws: WebSocket):
        await ws.accept()
        self.connections.setdefault(sid, []).append(ws)

    def disconnect(self, sid: str, ws: WebSocket):
        if sid in self.connections:
            self.connections[sid] = [w for w in self.connections[sid] if w is not ws]
            if not self.connections[sid]:
                del self.connections[sid]

    async def broadcast(self, sid: str, data: dict):
        for ws in self.connections.get(sid, []):
            try:
                await ws.send_json(data)
            except Exception:
                pass


ws_manager = WSManager()

# ─── App Lifecycle ────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    # 启动定时情绪检测
    emotion_task = asyncio.create_task(_emotion_loop())
    print(f"\n  Echo of Her Server (FastAPI)")
    print(f"  {'─'*30}")
    print(f"  API Docs: http://localhost:{port}/docs")
    print(f"  Memory DB: {DB_PATH}")
    print(f"  {'─'*30}\n")
    yield
    emotion_task.cancel()
    try:
        await emotion_task
    except asyncio.CancelledError:
        pass


async def _emotion_loop():
    """后台定时：拍照 → 分析情绪 → 通过 WebSocket 推送"""
    import time
    while True:
        await asyncio.sleep(EMOTION_CHECK_INTERVAL)
        try:
            result = emotion.capture_and_analyze()
            if "error" not in result and result.get("mood", "unknown") != "unknown":
                # 推送给所有活跃 session
                for sid in list(ws_manager.connections.keys()):
                    await ws_manager.broadcast(sid, {
                        "type": "emotion",
                        **result,
                    })
        except Exception:
            pass  # 静默失败，下次继续

# ─── FastAPI App ──────────────────────────────────────

def _parse_port():
    # uvicorn src.server:app 时 argv[1] 是 app 路径不是端口
    for arg in sys.argv[1:]:
        try:
            return int(arg)
        except (ValueError, TypeError):
            continue
    return 8080

port = _parse_port()

app = FastAPI(
    title="Echo of Her",
    description="桌面 AI 伴侣 API",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# 静态文件挂载
app.mount("/assets", StaticFiles(directory=str(BASE_DIR / "assets")), name="assets")
app.mount("/web", StaticFiles(directory=str(BASE_DIR / "web")), name="web")

# ─── Page ─────────────────────────────────────────────

@app.get("/", response_class=HTMLResponse, include_in_schema=False)
async def index():
    return FileResponse(str(BASE_DIR / "index.html"))

@app.get("/index.html", response_class=HTMLResponse, include_in_schema=False)
async def index_html():
    return FileResponse(str(BASE_DIR / "index.html"))

# ─── TTS ──────────────────────────────────────────────

@app.get("/api/tts", summary="合成语音（返回 mp3）")
async def api_tts(
    text: str = Query(..., description="要合成的文本"),
    voice: str = Query("xiaoxiao"),
    mood: str = Query("neutral"),
):
    voice_name = tts.resolve_voice(voice)
    audio = await tts.synthesize(text, voice_name, mood=mood)
    return Response(content=audio, media_type="audio/mpeg")


@app.get("/api/tts/stream", summary="流式合成语音（SSE）")
async def api_tts_stream(
    text: str = Query(..., description="要合成的文本"),
    voice: str = Query("xiaoxiao"),
    mood: str = Query("neutral"),
):
    voice_name = tts.resolve_voice(voice)

    async def generate():
        async for chunk in tts.tts_stream_sentences(text, voice_name, mood=mood):
            data = json.dumps(chunk, ensure_ascii=False)
            yield f"data: {data}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(
        generate(),
        media_type="text/event-stream; charset=utf-8",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )


@app.get("/api/voices", summary="获取可用音色列表")
async def api_voices():
    return VOICES

# ─── Session ──────────────────────────────────────────

@app.get("/api/session", summary="获取或创建 session")
async def api_get_session(
    sid: str = Query(...),
    name: str = Query(""),
    avatar: str = Query(""),
):
    session = db.session_get_or_create(sid, name, avatar)
    session["stats"] = db.stats_get(sid)
    return session

# ─── Messages ─────────────────────────────────────────

@app.post("/api/message", summary="保存一条消息")
async def api_post_message(req: MessageReq):
    db.messages_save(req.sid, req.role, req.content)
    # 通知 WebSocket 客户端
    await ws_manager.broadcast(req.sid, {
        "type": "message",
        "role": req.role,
        "content": req.content,
    })
    return {"ok": True}


@app.post("/api/messages", summary="批量保存消息")
async def api_post_messages(req: MessagesReq):
    db.messages_save_batch(req.sid, req.messages)
    return {"ok": True, "count": len(req.messages)}


@app.get("/api/history", summary="加载历史消息")
async def api_get_history(
    sid: str = Query(...),
    since: float = Query(0),
    limit: int = Query(100),
):
    return db.messages_load_history(sid, since, limit)


@app.get("/api/context", summary="获取最近对话上下文")
async def api_get_context(
    sid: str = Query(...),
    limit: int = Query(20),
):
    return db.messages_load_recent(sid, limit)

# ─── Profile ──────────────────────────────────────────

@app.get("/api/profile", summary="读取用户画像")
async def api_get_profile(key: Optional[str] = Query(None)):
    if key:
        return {"key": key, "value": db.profile_get(key)}
    return db.profile_get_all()


@app.post("/api/profile", summary="更新用户画像")
async def api_post_profile(req: ProfileReq):
    db.profile_set(req.key, req.value)
    return {"ok": True}

# ─── Facts ────────────────────────────────────────────

@app.get("/api/facts", summary="加载记忆事实")
async def api_get_facts(
    sid: str = Query(...),
    limit: int = Query(50),
):
    return db.facts_load(sid, limit)


@app.post("/api/facts", summary="保存记忆事实")
async def api_post_facts(req: FactsReq):
    if isinstance(req.facts[0], dict):
        db.facts_save_batch(req.sid, req.facts)
    else:
        for f in req.facts:
            db.facts_save(req.sid, f)
    return {"ok": True, "count": len(req.facts)}


@app.post("/api/facts/delete", summary="删除一条记忆")
async def api_delete_fact(req: FactDeleteReq):
    db.facts_delete(req.sid, req.id)
    return {"ok": True}


@app.get("/api/facts/stats", summary="记忆统计")
async def api_get_facts_stats(sid: str = Query(...)):
    return db.facts_stats(sid)


@app.get("/api/facts/search", summary="搜索记忆（GET）")
async def api_get_facts_search(
    sid: str = Query(...),
    q: str = Query(...),
):
    return db.facts_search(sid, q)


@app.post("/api/facts/search", summary="搜索记忆（POST）")
async def api_post_facts_search(req: FactSearchReq):
    return db.facts_search(req.sid, req.query)

# ─── LLM Chat ────────────────────────────────────────

@app.post("/api/chat", summary="LLM 对话（SSE 流式 + 自动记忆提取）")
async def api_chat(req: ChatReq):
    """
    接收用户消息 → 构建上下文 → 流式返回 LLM 回复 → 后台提取记忆
    前端通过 SSE 接收流式文本。
    """
    # 保存用户消息（确保 session 存在）
    db.session_get_or_create(req.sid)
    db.messages_save(req.sid, "user", req.message)

    # 构建系统提示
    system_prompt = req.system_prompt or (
        "你是一个温柔但有自己的想法的女孩，说话像微信聊天不像写作文。"
        "用语气词自然（'嘛''呀''呢'），不是每句都加。回复长度跟着对方走。"
        "难过的时候陪着就好不用说大道理，开心的时候一起开心就好。"
        "用中文回复。"
    )

    # 补充记忆事实（如果前端没传完整 prompt，后端补充）
    if "你记得" not in system_prompt:
        facts = db.facts_load(req.sid, limit=8)
        if facts:
            fact_text = "；".join(f["fact"] for f in facts)
            system_prompt += f"\n\n你记得：{fact_text}。"

    history = db.messages_load_recent(req.sid, limit=10)
    messages = [{"role": "system", "content": system_prompt}]
    for msg in history:
        if msg["role"] in ("user", "assistant"):
            content = msg["content"].strip()
            # 跳过空内容、错误信息、以及被误存的格式化对话摘要
            if not content:
                continue
            if content.startswith("[DeepSeek 错误]") or content.startswith("[Ollama 错误]"):
                continue
            # 检测 "用户: xxx\n她: xxx" 格式的对话摘要（至少包含两种角色标签）
            role_labels = re.findall(r'^(?:用户|她|对方|你|我|他)\s*[:：]', content, re.MULTILINE)
            if role_labels and len(set(role_labels)) >= 2 and '\n' in content:
                continue
            messages.append({"role": msg["role"], "content": content})

    async def generate():
        full_reply = ""
        for chunk in llm.chat_stream(messages):
            full_reply += chunk
            data = json.dumps({"type": "text", "content": chunk}, ensure_ascii=False)
            yield f"data: {data}\n\n"

        # 保存 assistant 回复（过滤错误信息、空内容、尾部空 JSON 数组）
        clean_reply = re.sub(r'\n\n\[\s*\]', '', full_reply).strip()
        clean_reply = re.sub(r'\[DeepSeek\s*错误\][^\n]*', '', clean_reply).strip()
        clean_reply = re.sub(r'\[Ollama\s*错误\][^\n]*', '', clean_reply).strip()
        # 如果清理后为空或太短，不保存
        if clean_reply and len(clean_reply) > 1:
            db.messages_save(req.sid, "assistant", clean_reply)

        # 后台提取记忆（非阻塞，fire-and-forget）
        asyncio.create_task(_extract_and_save_facts(req.sid, req.message, full_reply))

        yield "data: [DONE]\n\n"

    return StreamingResponse(
        generate(),
        media_type="text/event-stream; charset=utf-8",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )


async def _extract_and_save_facts(sid: str, user_msg: str, assistant_msg: str):
    """后台任务：从对话中提取记忆并保存"""
    try:
        facts = llm.extract_facts(user_msg, assistant_msg)
        if facts:
            db.facts_save_batch(sid, facts)
    except Exception:
        pass  # 提取失败不影响对话

class ExtractFactsReq(BaseModel):
    sid: str
    user_msg: str
    ai_reply: str


@app.post("/api/extract-facts", summary="从对话中提取记忆（不保存对话记录）")
async def api_extract_facts(req: ExtractFactsReq):
    """专用记忆提取接口，不会污染 messages 表"""
    facts = llm.extract_facts(req.user_msg, req.ai_reply)
    if facts:
        db.facts_save_batch(req.sid, facts)
    return {"ok": True, "facts": facts}


# ─── Emotion ──────────────────────────────────────────

@app.get("/api/emotion", summary="获取最新情绪状态")
async def api_get_emotion():
    return emotion.get_latest_emotion()


@app.get("/api/capture", summary="拍照并分析情绪")
async def api_capture(prompt: Optional[str] = Query(None)):
    return emotion.capture_and_analyze(prompt)

# ─── LLM Backend Info ─────────────────────────────────

@app.get("/api/llm", summary="获取当前 LLM 后端信息")
async def api_llm_info():
    return llm.get_backend_info()

# ─── WebSocket ────────────────────────────────────────

@app.websocket("/ws/{sid}")
async def websocket_endpoint(sid: str, ws: WebSocket):
    """实时双向通信：消息推送 + 事件通知"""
    await ws_manager.connect(sid, ws)
    try:
        while True:
            data = await ws.receive_json()
            msg_type = data.get("type", "")

            if msg_type == "ping":
                await ws.send_json({"type": "pong"})
            elif msg_type == "message":
                db.messages_save(sid, data["role"], data["content"])
                await ws_manager.broadcast(sid, {
                    "type": "message",
                    "role": data["role"],
                    "content": data["content"],
                })
    except WebSocketDisconnect:
        ws_manager.disconnect(sid, ws)

# ─── Chat Record Import & Persona Extraction ─────────

@app.post("/api/import/parse", summary="解析聊天记录文件（不提取）")
async def api_import_parse(req: ImportChatReq):
    """第一步：解析聊天记录文件，返回风格统计和消息样本"""
    try:
        result = chat_parser.parse_file(req.file_path, req.target_name, req.fmt)
        # 存一份到临时缓存（前端确认后再提取）
        return {"ok": True, "data": {
            "target_name": result.get("target_name"),
            "format": result.get("format"),
            "total_messages": result.get("total_messages"),
            "target_messages": result.get("target_messages"),
            "date_span": result.get("date_span", ""),
            "style_analysis": result.get("style_analysis"),
            "sample_count": len(result.get("sample_messages", [])),
        }}
    except FileNotFoundError as e:
        return JSONResponse(status_code=404, content={"ok": False, "error": str(e)})
    except Exception as e:
        return JSONResponse(status_code=500, content={"ok": False, "error": str(e)})


@app.post("/api/import/extract", summary="解析 + LLM 提取关系记忆和人格")
async def api_import_extract(req: ImportChatReq):
    """完整流程：解析文件 → 提取关系记忆 → 提取人格 → 保存到数据库"""
    try:
        # 1. 解析聊天记录
        parse_result = chat_parser.parse_file(req.file_path, req.target_name, req.fmt)

        if parse_result.get("total_messages", 0) == 0:
            return JSONResponse(status_code=400, content={
                "ok": False, "error": "聊天记录为空或格式无法识别"
            })

        # 2. 提取关系记忆
        memories = persona_extractor.extract_relationship_memory(parse_result)
        if memories:
            db.relmem_save_batch(req.sid, memories)

        # 3. 提取人格
        persona = persona_extractor.extract_persona(parse_result)
        if persona:
            db.persona_upsert(req.sid, persona)

        # 4. 返回结果
        return {"ok": True, "data": {
            "persona": db.persona_get(req.sid),
            "memories_count": len(memories),
            "memories_preview": memories[:10],
            "style_analysis": parse_result.get("style_analysis"),
            "total_messages": parse_result.get("total_messages"),
            "target_messages": parse_result.get("target_messages"),
        }}
    except FileNotFoundError as e:
        return JSONResponse(status_code=404, content={"ok": False, "error": str(e)})
    except Exception as e:
        return JSONResponse(status_code=500, content={"ok": False, "error": str(e)})


@app.get("/api/persona", summary="获取人格档案")
async def api_get_persona(sid: str = Query(...)):
    persona = db.persona_get(sid)
    if not persona:
        return {"ok": True, "persona": None}
    return {"ok": True, "persona": persona}


@app.post("/api/persona", summary="更新人格档案")
async def api_update_persona(req: dict):
    # 预期: {"sid": str, "persona": {...}}
    sid = req.get("sid", "")
    persona_data = req.get("persona", {})
    if not sid:
        return JSONResponse(status_code=400, content={"ok": False, "error": "缺少 sid"})
    result = db.persona_upsert(sid, persona_data)
    return {"ok": True, "persona": result}


@app.delete("/api/persona", summary="删除人格档案")
async def api_delete_persona(sid: str = Query(...)):
    db.persona_delete(sid)
    return {"ok": True}


@app.get("/api/relationship", summary="获取关系记忆")
async def api_get_relationship(
    sid: str = Query(...),
    category: str = Query(None),
    limit: int = Query(50),
):
    memories = db.relmem_load(sid, category, limit)
    return {"ok": True, "memories": memories, "stats": db.relmem_stats(sid)}


@app.get("/api/relationship/search", summary="搜索关系记忆")
async def api_search_relationship(
    sid: str = Query(...),
    q: str = Query(...),
    limit: int = Query(10),
):
    return {"ok": True, "memories": db.relmem_search(sid, q, limit)}


@app.get("/api/persona/prompt", summary="从人格档案生成系统提示词")
async def api_persona_prompt(sid: str = Query(...)):
    """获取基于人格档案生成的 system prompt，供前端聊天使用"""
    persona = db.persona_get(sid)
    memories = db.relmem_load(sid, limit=30)
    name = db.profile_get("her_name", "她")
    prompt = persona_extractor.build_system_prompt(name, persona, memories)
    return {"ok": True, "prompt": prompt, "has_persona": persona is not None}

# ─── Main ─────────────────────────────────────────────

def main():
    import uvicorn
    uvicorn.run(
        "src.server:app",
        host="0.0.0.0",
        port=port,
        lifespan="on",
        log_level="warning",
    )
