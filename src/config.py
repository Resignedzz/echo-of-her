"""
Echo of Her — 配置（唯一来源）
"""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

# 自动加载 .env（如果存在）
_env_file = BASE_DIR / ".env"
if _env_file.exists():
    for line in _env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key not in os.environ:
            os.environ[key] = value
DB_PATH = BASE_DIR / "echo.db"
ASSETS_DIR = BASE_DIR / "assets"
VOICE_SAMPLES_DIR = ASSETS_DIR / "voice_samples"

# ─── TTS ──────────────────────────────────────────────
DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural"

VOICES = {
    "xiaoxiao": "zh-CN-XiaoxiaoNeural",
    "xiaoyi":   "zh-CN-XiaoyiNeural",
    "xiaomeng": "zh-CN-XiaomengNeural",
    "xiaorui":  "zh-CN-XiaoruiNeural",
    "xiaoshu":  "zh-CN-XiaoshuangNeural",
}

# ─── LLM ──────────────────────────────────────────────
# 优先级: DeepSeek API > Ollama 本地
LLM_BACKEND = os.getenv("LLM_BACKEND", "deepseek")  # "deepseek" | "ollama"

# DeepSeek
DEEPSEEK_API_KEY = os.getenv("DEEPSEEK_API_KEY", "")
DEEPSEEK_BASE_URL = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com/v1")
DEEPSEEK_MODEL = os.getenv("DEEPSEEK_MODEL", "deepseek-chat")

# Ollama (本地备用)
OLLAMA_HOST = os.getenv("OLLAMA_HOST", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:3b")

# ─── 摄像头 ──────────────────────────────────────────
CAPTURE_WIDTH = 1280
CAPTURE_HEIGHT = 720
CAPTURE_FILE = str(BASE_DIR / "assets" / "_capture.jpg")
EMOTION_CHECK_INTERVAL = 60

# ─── AutoGLM API ──────────────────────────────────────
AUTOGLM_TOKEN_URL = os.getenv(
    "AUTOGLM_TOKEN_URL", "http://127.0.0.1:18432/get_token"
)
AUTOGLM_APPID = os.getenv("AUTOGLM_APPID", "100003")
AUTOGLM_SECRET = os.getenv("AUTOGLM_SECRET", "38d2391985e2369a5fb8227d8e6cd5e5")
AUTOGLM_UPLOAD_API = "https://autoglm-api.zhipuai.cn/agentdr/v1/assistant/upload-mix"
AUTOGLM_RECOG_API = "https://autoglm-api.zhipuai.cn/agentdr/v1/assistant/skills/image-recognition"
