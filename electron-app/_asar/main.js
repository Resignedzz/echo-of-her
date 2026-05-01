/**
 * Echo of Her — Electron 主进程
 * 桌面悬浮窗 + 内嵌 Python 服务器
 */

const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage } = require('electron');
const path = require('path');
const { spawn, execSync } = require('child_process');
const net = require('net');
const fs = require('fs');

// ─── 配置 ──────────────────────────────────────────────
const CONFIG = {
  width: 380,
  height: 560,
  minWidth: 300,
  minHeight: 400,
  alwaysOnTop: true,
  frame: false,          // 无边框
  transparent: true,      // 透明背景
  resizable: true,
  skipTaskbar: false,
  opacity: 0.97,
};

// ─── 全局状态 ──────────────────────────────────────────
let mainWindow = null;
let tray = null;
let pythonProcess = null;
let serverPort = null;

// ─── 找到 Python ──────────────────────────────────────
function findPython() {
  // 1. 便携 Python（U盘模式）— 优先级最高
  const portableChecks = [
    path.join(__dirname, 'python-embed', 'python.exe'),         // 开发目录
    path.join(process.resourcesPath, 'python-embed', 'python.exe'), // 打包后
  ];
  for (const exe of portableChecks) {
    if (fs.existsSync(exe)) return exe;
  }

  // 2. 系统环境变量
  const candidates = [
    process.env.PYTHON || '',
    process.env.PYTHON_PATH || '',
  ];
  // Windows 常见路径
  const drives = ['C', 'D', 'E', 'F'];
  for (const drive of drives) {
    candidates.push(`${drive}:\\python\\python.exe`);
    candidates.push(`${drive}:\\Python39\\python.exe`);
    candidates.push(`${drive}:\\Python310\\python.exe`);
    candidates.push(`${drive}:\\Python311\\python.exe`);
    candidates.push(`${drive}:\\Python312\\python.exe`);
  }

  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }

  // 3. 尝试 `where python`
  try {
    const where = execSync('where python', { encoding: 'utf8' }).trim().split('\n')[0];
    if (where) return where;
  } catch {}

  // 4. 尝试 `where python3`
  try {
    const where = execSync('where python3', { encoding: 'utf8' }).trim().split('\n')[0];
    if (where) return where;
  } catch {}

  return null;
}

// ─── 找空闲端口 ────────────────────────────────────────
function findFreePort(startPort = 17580) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(startPort, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
    server.on('error', () => {
      resolve(findFreePort(startPort + 1));
    });
  });
}

// ─── 等服务器就绪 ──────────────────────────────────────
function waitForServer(port, maxRetries = 30) {
  return new Promise((resolve, reject) => {
    let retries = 0;
    const check = () => {
      const req = net.request ? undefined : undefined;
      const socket = net.createConnection({ port, host: '127.0.0.1' }, () => {
        socket.destroy();
        resolve();
      });
      socket.on('error', () => {
        retries++;
        if (retries >= maxRetries) {
          reject(new Error('服务器启动超时'));
        } else {
          setTimeout(check, 300);
        }
      });
      socket.setTimeout(2000, () => {
        socket.destroy();
        retries++;
        if (retries >= maxRetries) {
          reject(new Error('服务器启动超时'));
        } else {
          setTimeout(check, 300);
        }
      });
    };
    check();
  });
}

// ─── 启动 Python 服务器 ──────────────────────────────
async function startServer() {
  const python = findPython();
  if (!python) {
    console.error('未找到 Python！请安装 Python 3.8+ 或将 python.exe 放到项目目录。');
    return false;
  }

  // 检查 edge_tts
  try {
    execSync(`"${python}" -c "import edge_tts"`, { stdio: 'pipe' });
  } catch {
    console.log('正在安装 edge_tts ...');
    execSync(`"${python}" -m pip install edge_tts --quiet`, { stdio: 'inherit' });
  }

  serverPort = await findFreePort();

  // 定位 server.py — 沿 exe 路径向上查找源码目录
  let scriptPath = null;
  let cwdPath = null;

  console.log('[Echo] resourcesPath:', process.resourcesPath);
  console.log('[Echo] app.getPath(exe):', app.getPath('exe'));

  // 从 exe 所在目录向上查找包含 web/ + src/ + server.py 的目录
  const exeDir = path.dirname(app.getPath('exe'));
  console.log('[Echo] exeDir:', exeDir);
  let searchDir = exeDir;
  for (let i = 0; i < 10; i++) {
    const candidate = path.join(searchDir, 'server.py');
    const webDir = path.join(searchDir, 'web');
    const srcDir = path.join(searchDir, 'src');
    console.log(`[Echo] checking: ${searchDir} web=${fs.existsSync(webDir)} src=${fs.existsSync(srcDir)} server=${fs.existsSync(candidate)}`);
    if (fs.existsSync(webDir) && fs.existsSync(srcDir) && fs.existsSync(candidate)) {
      scriptPath = candidate;
      cwdPath = searchDir;
      break;
    }
    const parent = path.dirname(searchDir);
    if (parent === searchDir) break;
    searchDir = parent;
  }

  // fallback: resources 目录
  if (!scriptPath) {
    scriptPath = path.join(process.resourcesPath, 'server.py');
    cwdPath = process.resourcesPath;
  }

  if (!scriptPath) {
    console.error('找不到 server.py');
    return false;
  }
  if (!cwdPath) cwdPath = path.dirname(scriptPath);

  console.log(`[Echo] Python: ${python}`);
  console.log(`[Echo] Server: ${scriptPath}`);
  console.log(`[Echo] Port: ${serverPort}`);

  pythonProcess = spawn(python, [scriptPath, String(serverPort)], {
    cwd: cwdPath,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env },
  });

  pythonProcess.stdout.on('data', (data) => {
    console.log(`[Server] ${data}`);
  });

  pythonProcess.stderr.on('data', (data) => {
    console.error(`[Server] ${data}`);
  });

  pythonProcess.on('exit', (code) => {
    console.log(`[Server] 进程退出 code=${code}`);
    pythonProcess = null;
  });

  try {
    await waitForServer(serverPort);
    console.log('[Echo] 服务器就绪');
    return true;
  } catch (e) {
    console.error(`[Echo] 服务器启动失败: ${e.message}`);
    return false;
  }
}

// ─── 创建托盘图标 ──────────────────────────────────────
function createTray() {
  // 生成默认图标（16x16 粉色圆点）
  const icon = nativeImage.createFromBuffer(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAABHNCSVQICAgIfAhkiAAAA' +
      'AlwSFlzAAAAbwAAAG8B8aLcQwAAABl0RVh0U29mdHdhcmUAd3d3Lmlua3NjYXBlLm9yZ5vuP' +
      'BoAAAFTSURBVDiNY/j//z8DAwMDw38GBgZGRkYGBlZmZmYWJiYGBgYGBkY2BkYWJmYGBgYW' +
      'BgZGdgYGBmY2FgZGBgYGBgYWdgZGdgYGBmY2BgYGBgZ2BgZGBgYGBgYWdgZGdgYGBmY2BgY' +
      'GBgZ2BgZGBgYGBgYWdgZGdgYGBmY2BgYGBgZ2BgZGBgYGBgYWdgZGdgYGBmY2BgYGBgZ2Bg' +
      'ZGBgYGBgYWdgZGdgYGBmY2BgYGBgZ2BgZGBgYGBgYWdgZGdgYGBmY2BgYGBgZ2BgZGBgYGB' +
      'gYWdgZGdgYGBmY2BgYGBgZ2BgZGBgYGBgYWdgZGdgYGBmY2BgYGBgZ2BgZGBgYGBgYWf4DA' +
      'wMDCxkYGBj8D8wMDD8wMjIyMjIzM/Pz8zOzM/J+/vx+/v7+//j4+Pj4+Pb29vb29vT09PT0' +
      '9Pn5+fn5+ff39/f39/b19XUDAwMDA9+vq6urq6uvr6+vr6+rq6uvr6+vn5+fn5+fn5+QIGBg' +
      'YGBkeGBgYGBj+C8wMDAwM/xrYGBgYGPwXmJgYGPxbYGD4nxkYGPwfMDD8XxiY+B8ZGPwPDA' +
      'z+C8z8fwRg2Mfi0sCAAALvklEQVQ4y2WQ227jNhCFRbdW7vu9Etk0s27YRu8uXIkSOH+Q/Z' +
      'JH+vBnH7HDt2zJIlS5YsWbJkyZIlS5YsWbJkyZIlS5YsWbJkyZIlS5YsWbL8NwzDV5f+qx+' +
      'ew3f//O3/Y3PDnbn//X3T7QK/vrvRzTQAAAABJRU5ErkJggg==',
      'base64'
    )
  );

  tray = new Tray(icon);
  tray.setToolTip('Echo of Her');

  const contextMenu = Menu.buildFromTemplate([
    { label: '💕 显示窗口', click: () => showWindow() },
    { label: '🔇 隐藏窗口', click: () => hideWindow() },
    { type: 'separator' },
    { label: '🔄 重启服务器', click: () => restartServer() },
    { type: 'separator' },
    { label: '❌ 退出', click: () => quitApp() },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => showWindow());
}

// ─── 创建主窗口 ──────────────────────────────────────
function createWindow() {
  const { width: screenWidth } = screen.getPrimaryDisplay().workAreaSize;

  mainWindow = new BrowserWindow({
    ...CONFIG,
    x: screenWidth - CONFIG.width - 20,  // 默认右上角
    y: 80,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${serverPort}/index.html`);

  // 窗口关闭时隐藏到托盘
  mainWindow.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      hideWindow();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ─── 窗口控制 ──────────────────────────────────────
function showWindow() {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
  }
}

function hideWindow() {
  if (mainWindow) {
    mainWindow.hide();
  }
}

async function restartServer() {
  console.log('[Echo] 重启服务器...');
  if (pythonProcess) {
    pythonProcess.kill();
    pythonProcess = null;
  }
  const ok = await startServer();
  if (ok && mainWindow) {
    mainWindow.loadURL(`http://127.0.0.1:${serverPort}/index.html`);
  }
}

function quitApp() {
  app.isQuitting = true;
  if (pythonProcess) {
    pythonProcess.kill();
  }
  if (mainWindow) {
    mainWindow.destroy();
  }
  app.quit();
}

// ─── IPC 通信 ──────────────────────────────────────
ipcMain.handle('window-minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.handle('window-close', () => {
  if (mainWindow) mainWindow.close(); // 会触发 hide
});

ipcMain.handle('window-toggle-pin', () => {
  if (mainWindow) {
    const pinned = !mainWindow.isAlwaysOnTop();
    mainWindow.setAlwaysOnTop(pinned);
    return pinned;
  }
  return false;
});

ipcMain.handle('window-toggle-opacity', (e, level) => {
  if (mainWindow) {
    mainWindow.setOpacity(level);
  }
});

ipcMain.handle('get-server-port', () => serverPort);

// ─── App 生命周期 ──────────────────────────────────
app.whenReady().then(async () => {
  const ok = await startServer();
  if (!ok) {
    // 尝试显示错误
    const errWin = new BrowserWindow({
      width: 400,
      height: 200,
      frame: false,
      transparent: true,
      webPreferences: { nodeIntegration: true },
    });
    errWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`
      <html><body style="display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:rgba(30,20,40,0.95);color:#ff8899;font-family:sans-serif;text-align:center;padding:20px;">
        <div><h2>😔 启动失败</h2><p>找不到 Python 或服务器启动失败</p><p style="font-size:12px;margin-top:10px;color:#888;">请确保已安装 Python 3.8+</p></div>
      </body></html>
    `)}`);
    return;
  }

  createWindow();
  createTray();
});

app.on('window-all-closed', () => {
  // 不退出，保持在托盘
});

app.on('before-quit', () => {
  app.isQuitting = true;
  if (pythonProcess) {
    pythonProcess.kill();
  }
});
