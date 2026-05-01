import asyncio, json
import edge_tts

async def main():
    voices = await edge_tts.list_voices()
    zh = [v for v in voices if v["Locale"].startswith("zh")]
    for v in zh:
        name = v["ShortName"]
        locale = v["Locale"]
        gender = v.get("Gender", "?")
        vtype = v.get("VoiceType", "?")
        print(f"{name:40s} {locale:10s} {gender:6s} {vtype}")

asyncio.run(main())
