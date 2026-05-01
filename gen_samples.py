import asyncio, os, edge_tts

BASE = os.path.dirname(os.path.abspath(__file__))
SAMPLE = "你好呀，好久不见了，我一直在等你呢。"

VOICES = [
    ("xiaoxiao",  "zh-CN-XiaoxiaoNeural",       "温柔年轻女声（默认）"),
    ("xiaoyi",    "zh-CN-XiaoyiNeural",          "知性女声"),
    ("yunjian",   "zh-CN-YunjianNeural",         "沉稳男声"),
    ("yunxi",     "zh-CN-YunxiNeural",           "阳光男声"),
    ("yunxia",    "zh-CN-YunxiaNeural",          "少年男声"),
    ("yunyang",   "zh-CN-YunyangNeural",         "新闻播音男声"),
    ("xiaobei",   "zh-CN-liaoning-XiaobeiNeural","东北女声"),
    ("xiaoni",    "zh-CN-shaanxi-XiaoniNeural",  "陕西女声"),
    ("hiugaai",   "zh-HK-HiuGaaiNeural",        "粤语女声1"),
    ("iumaan",    "zh-HK-HiuMaanNeural",        "粤语女声2"),
    ("wanlung",   "zh-HK-WanLungNeural",        "粤语男声"),
    ("hsiaochen", "zh-TW-HsiaoChenNeural",       "台湾女声"),
    ("hsiaoyu",   "zh-TW-HsiaoYuNeural",         "台湾女声2"),
    ("yunjhe",    "zh-TW-YunJheNeural",          "台湾男声"),
]

async def gen():
    out = os.path.join(BASE, "voice_samples")
    os.makedirs(out, exist_ok=True)
    for key, voice, desc in VOICES:
        path = os.path.join(out, f"{key}.mp3")
        if os.path.exists(path):
            print(f"  skip {key} (exists)")
            continue
        print(f"  gen  {key:12s} → {desc}")
        comm = edge_tts.Communicate(SAMPLE, voice)
        with open(path, "wb") as f:
            async for chunk in comm.stream():
                if chunk["type"] == "audio":
                    f.write(chunk["data"])
    print(f"\n  Done! Files in: {out}")

asyncio.run(gen())
