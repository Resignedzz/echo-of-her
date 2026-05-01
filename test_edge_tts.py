import asyncio, edge_tts, sys, traceback
sys.stdout.reconfigure(encoding='utf-8')

async def test():
    try:
        c = edge_tts.Communicate('你好', 'zh-CN-XiaoxiaoNeural')
        buf = bytearray()
        async for chunk in c.stream():
            if chunk['type'] == 'audio':
                buf.extend(chunk['data'])
        print(f'OK: {len(buf)} bytes')
    except Exception as e:
        traceback.print_exc()

asyncio.run(test())
