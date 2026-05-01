"""
Echo of Her — LLM 对话 & 记忆提取
支持 DeepSeek API (优先) 和 Ollama (备用)
"""
import json
import re
import urllib.request
import os

from .config import (
    LLM_BACKEND,
    DEEPSEEK_API_KEY,
    DEEPSEEK_BASE_URL,
    DEEPSEEK_MODEL,
    OLLAMA_HOST,
    OLLAMA_MODEL,
)


def _get_backend():
    """根据配置和环境自动选择后端"""
    if LLM_BACKEND == "deepseek" and DEEPSEEK_API_KEY:
        return "deepseek"
    if LLM_BACKEND == "ollama":
        return "ollama"
    # 自动降级
    if DEEPSEEK_API_KEY:
        return "deepseek"
    return "ollama"


# ═══════════════════════════════════════════════════════
# DeepSeek API (OpenAI 兼容格式)
# ═══════════════════════════════════════════════════════

def _deepseek_stream(messages: list[dict], model: str = None, temperature: float = 0.8):
    """流式调用 DeepSeek API，yield 每个 chunk 的 text"""
    model = model or DEEPSEEK_MODEL
    url = DEEPSEEK_BASE_URL.rstrip("/") + "/chat/completions"
    payload = json.dumps({
        "model": model,
        "messages": messages,
        "stream": True,
        "temperature": temperature,
        "max_tokens": 512,
    }).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {DEEPSEEK_API_KEY}",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            for raw_line in resp:
                line = raw_line.decode("utf-8", errors="replace").strip()
                if not line or not line.startswith("data: "):
                    continue
                data = line[6:]
                if data == "[DONE]":
                    return
                try:
                    chunk = json.loads(data)
                    delta = chunk.get("choices", [{}])[0].get("delta", {})
                    text = delta.get("content", "")
                    if text:
                        yield text
                except json.JSONDecodeError:
                    continue
    except Exception as e:
        yield f"[DeepSeek 错误] {e}"


def _deepseek_once(messages: list[dict], model: str = None, temperature: float = 0.1) -> str:
    """非流式调用 DeepSeek"""
    model = model or DEEPSEEK_MODEL
    url = DEEPSEEK_BASE_URL.rstrip("/") + "/chat/completions"
    payload = json.dumps({
        "model": model,
        "messages": messages,
        "stream": False,
        "temperature": temperature,
        "max_tokens": 512,
    }).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {DEEPSEEK_API_KEY}",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data["choices"][0]["message"]["content"]
    except Exception as e:
        print(f"  [LLM] DeepSeek non-stream error: {e}")
        return ""


# ═══════════════════════════════════════════════════════
# Ollama 本地
# ═══════════════════════════════════════════════════════

def _ollama_stream(messages: list[dict], model: str = None):
    """流式调用 Ollama"""
    model = model or OLLAMA_MODEL
    payload = json.dumps({
        "model": model,
        "messages": messages,
        "stream": True,
    }).encode("utf-8")

    req = urllib.request.Request(
        f"{OLLAMA_HOST}/api/chat",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            for raw_line in resp:
                line = raw_line.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                try:
                    chunk = json.loads(line)
                    text = chunk.get("message", {}).get("content", "")
                    if text:
                        yield text
                    if chunk.get("done"):
                        return
                except json.JSONDecodeError:
                    continue
    except Exception as e:
        yield f"[Ollama 错误] {e}"


def _ollama_once(messages: list[dict], model: str = None) -> str:
    """非流式调用 Ollama"""
    parts = list(_ollama_stream(messages, model))
    return "".join(parts)


# ═══════════════════════════════════════════════════════
# 统一接口
# ═══════════════════════════════════════════════════════

def chat_stream(messages: list[dict], model: str = None, temperature: float = 0.8):
    """流式调用 LLM，自动选择后端"""
    backend = _get_backend()
    if backend == "deepseek":
        yield from _deepseek_stream(messages, model, temperature)
    else:
        yield from _ollama_stream(messages, model)


def chat_once(messages: list[dict], model: str = None, temperature: float = 0.1) -> str:
    """非流式调用 LLM，自动选择后端"""
    backend = _get_backend()
    if backend == "deepseek":
        return _deepseek_once(messages, model, temperature)
    else:
        return _ollama_once(messages, model)


def get_backend_info():
    """返回当前后端信息"""
    backend = _get_backend()
    if backend == "deepseek":
        return {"backend": "deepseek", "model": DEEPSEEK_MODEL}
    else:
        return {"backend": "ollama", "model": OLLAMA_MODEL, "host": OLLAMA_HOST}


# ─── 记忆提取 ─────────────────────────────────────────

EXTRACT_PROMPT = (
    "你是一个记忆提取助手。根据以下对话，提取出关于用户的关键事实信息。\n"
    "只提取重要的、长期有价值的信息（如：名字、喜好、习惯、经历、关系等）。\n"
    "忽略闲聊和临时信息。\n"
    "严格以 JSON 数组格式返回，每个元素包含 fact（事实描述）和 category（类别，如 preference/experience/relationship/habit/personal）。\n"
    "如果没有值得记住的信息，返回空数组 []。\n"
    "只输出 JSON，不要输出其他内容。\n\n"
    "对话内容：\n{conversation}"
)


def extract_facts(user_msg: str, assistant_msg: str, model: str = None) -> list[dict]:
    """从一轮对话中提取记忆事实"""
    conversation = f"用户: {user_msg}\n她: {assistant_msg}"
    prompt = EXTRACT_PROMPT.format(conversation=conversation)

    result = chat_once(
        [{"role": "user", "content": prompt}],
        model=model,
        temperature=0.1,
    )

    result = result.strip()
    match = re.search(r'\[.*\]', result, re.DOTALL)
    if not match:
        return []

    try:
        facts = json.loads(match.group())
        if not isinstance(facts, list):
            return []
        valid = []
        for item in facts:
            if isinstance(item, dict) and "fact" in item:
                valid.append({
                    "fact": item["fact"],
                    "category": item.get("category", "general"),
                })
        return valid
    except json.JSONDecodeError:
        return []
