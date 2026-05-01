"""
Echo of Her — Edge TTS 语音合成
"""
import asyncio
import base64
import re
import logging

import html as html_mod

import edge_tts

from .config import VOICES, DEFAULT_VOICE

log = logging.getLogger(__name__)

# ─── 情感映射 ──────────────────────────────────────────
EMOTION_MAP = {
    "happy":        ("cheerful",     "+5%",  "+2Hz", "+10%"),
    "sad":          ("sad",          "-5%",  "-1Hz", "-10%"),
    "thinking":     ("gentle",       "-5%",  "+1Hz", "+0%"),
    "neutral":      (None,           "+0%",  "+0Hz", "+0%"),
    "angry":        ("angry",        "+10%", "+3Hz", "+15%"),
    "fearful":      ("fearful",      "+5%",  "+2Hz", "+0%"),
    "calm":         ("calm",         "-10%", "-2Hz", "-10%"),
    "serious":      ("serious",      "-5%",  "+0Hz", "+0%"),
    "depressed":    ("depressed",    "-10%", "-2Hz", "-15%"),
    "embarrassed":  ("embarrassed",  "-5%",  "+3Hz", "+0%"),
    "affectionate": ("affectionate", "-5%",  "+1Hz", "+0%"),
    "cheerful":     ("cheerful",     "+5%",  "+2Hz", "+10%"),
}


def build_ssml(text: str, voice: str, mood: str = "neutral") -> str:
    style, rate, pitch, volume = EMOTION_MAP.get(mood, EMOTION_MAP["neutral"])
    # 转义 XML 特殊字符，防止 SSML 解析失败
    safe_text = html_mod.escape(text)
    if style:
        return (
            f'<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" '
            f'xmlns:mstts="http://www.w3.org/2001/mstts">'
            f'<voice name="{voice}">'
            f'<mstts:express-as style="{style}" styledegree="1.2">'
            f'<prosody rate="{rate}" pitch="{pitch}" volume="{volume}">'
            f'{safe_text}'
            f'</prosody>'
            f'</mstts:express-as>'
            f'</voice></speak>'
        )
    return (
        f'<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis">'
        f'<voice name="{voice}">'
        f'<prosody rate="{rate}" pitch="{pitch}" volume="{volume}">'
        f'{safe_text}'
        f'</prosody>'
        f'</voice></speak>'
    )


async def synthesize(text: str, voice: str, mood: str = "neutral") -> bytes:
    ssml = build_ssml(text, voice, mood)
    communicate = edge_tts.Communicate(ssml, voice)
    buf = bytearray()
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            buf.extend(chunk["data"])
    if not buf:
        raise ValueError(f"No audio received for: {text[:50]}")
    return bytes(buf)


def split_sentences(text: str) -> list:
    parts = re.split(r'(?<=[。！？!?…~；;，,、\n])', text)
    sentences = []
    buf = ""
    for p in parts:
        p = p.strip()
        if not p:
            continue
        buf += p
        if len(buf) >= 4 or re.search(r'[。！？!?…]$', buf):
            sentences.append(buf)
            buf = ""
    if buf.strip():
        if sentences:
            sentences[-1] += buf
        else:
            sentences.append(buf)
    return sentences if sentences else [text]


async def tts_stream_sentences(text: str, voice: str, mood: str = "neutral"):
    """异步生成器：逐句合成 mp3，yield base64 编码的音频块 + 元数据"""
    sentences = split_sentences(text)
    for i, sent in enumerate(sentences):
        try:
            audio = await asyncio.wait_for(
                synthesize(sent, voice, mood=mood),
                timeout=15.0
            )
            yield {
                "index": i,
                "total": len(sentences),
                "sentence": sent,
                "audio": base64.b64encode(audio).decode("ascii"),
                "done": i == len(sentences) - 1,
            }
        except Exception as e:
            log.warning(f"TTS failed for sentence {i}: {e}")
            yield {
                "index": i,
                "total": len(sentences),
                "sentence": sent,
                "error": str(e),
                "done": i == len(sentences) - 1,
            }


def resolve_voice(voice_name: str) -> str:
    """将简称（如 xiaoxiao）解析为完整 voice name"""
    return VOICES.get(voice_name, voice_name or DEFAULT_VOICE)
