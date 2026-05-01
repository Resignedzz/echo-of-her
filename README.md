# Echo of Her
> 桌面 AI 伴侣 — 她的回响

一个基于 Electron + Python 的桌面悬浮伴侣应用。集成 3D 形象展示、语音对话 (TTS/STT)、AI 聊天、摄像头情绪感知、持久记忆系统。

## 技术栈

| 层 | 技术 |
|---|---|
| 桌面壳 | Electron (无边框悬浮窗 + 系统托盘) |
| 后端 | Python aiohttp (本地 HTTP 服务) |
| TTS | edge-tts (微软 Edge 在线语音合成) |
| STT | Web Speech API (浏览器原生语音识别) |
| LLM | Ollama (本地大模型，默认 qwen2.5:3b) |
| 3D | Three.js + ReadyPlayerMe |
| 情绪感知 | OpenCV + AutoGLM 图像识别 |
| 存储 | SQLite (对话历史、记忆事实、用户画像) |

## 快速开始

### 前置要求
- Python 3.8+
- Node.js 18+
- Ollama (可选，用于 AI 对话)

### 开发模式

```bash
# 1. 安装 Python 依赖
pip install edge-tts aiohttp opencv-python

# 2. 安装前端依赖
cd electron-app
npm install

# 3. 启动开发
npm start
```

### 打包

```bash
cd electron-app
npm run build
# 产出: dist/EchoOfHer.exe (便携版)
```

## 项目结构

```
echo-of-her/
├── README.md                  # 本文件
├── requirements.txt           # Python 依赖
├── assets/                    # 静态资源
│   ├── voice_samples/         # 语音样本 mp3
│   └── icons/                 # 应用图标
├── src/                       # Python 后端
│   ├── __init__.py
│   ├── main.py                # 入口
│   ├── server.py              # HTTP 服务器 + 路由
│   ├── db.py                  # SQLite 数据库层
│   ├── tts.py                 # Edge TTS 封装
│   ├── camera.py              # 摄像头拍照 + 情绪分析
│   └── config.py              # 配置常量
├── electron-app/              # Electron 壳
│   ├── main.js                # Electron 主进程
│   ├── preload.js             # 上下文桥接
│   └── package.json
├── web/                       # 前端页面
│   ├── index.html             # 主界面 (3D + 对话)
│   ├── choose_voice.html      # 音色选择
│   └── style.css              # 公共样式 (TODO: 拆分)
├── tools/                     # 开发工具脚本
│   ├── gen_samples.py         # 生成语音样本
│   └── list_voices.py         # 列出可用音色
└── echo.db                    # SQLite 数据库 (运行时生成)
```

## 功能模块

### 🗣️ 语音对话
- **语音合成**: edge-tts 支持 14+ 中英粤台音色
- **语音识别**: 浏览器原生 STT，句级缓冲优化
- **波形可视化**: Web Audio API 实时频谱

### 🤖 AI 对话
- 接入 Ollama 本地模型
- 系统提示词注入 (人设 + 情绪 + 记忆)
- 上下文窗口管理 (最近 20 轮)

### 🧠 记忆系统
- **Layer 1**: SQLite 持久存储对话历史
- **Layer 2**: LLM 自动提取用户事实 → 长期记忆
- **Layer 3**: 用户画像 (偏好、习惯等)
- 历史消息自动恢复

### 👁️ 情绪感知
- 定时摄像头拍照
- AutoGLM AI 分析表情、肢体语言
- 情绪注入 AI 上下文

### 🎭 3D 形象
- ReadyPlayerMe 在线创建
- Three.js 渲染 + 骨骼动画
- 说话/呼吸/情绪联动

## 配置

在 `src/config.py` 中修改：

```python
# LLM
OLLAMA_HOST = "http://localhost:11434"
OLLAMA_MODEL = "qwen2.5:3b"

# TTS
DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural"

# 情绪感知
EMOTION_CHECK_INTERVAL = 60  # 秒
```

## 许可

MIT
