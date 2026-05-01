// Settings page logic
window.initSettingsPage = function() {
  loadLLMSettings();
  loadTTSSettings();
  loadWindowSettings();
  initEmotionToggle();
  initOpacityRange();
};

// ── LLM Settings ──
async function loadLLMSettings() {
  try {
    const res = await fetch('/api/llm');
    if (!res.ok) return;
    const data = await res.json();
    const backend = document.getElementById('llmBackend');
    if (data.backend && backend) backend.value = data.backend;
    if (data.api_key) document.getElementById('apiKey').value = data.api_key;
    if (data.ollama_url) document.getElementById('ollamaUrl').value = data.ollama_url;
    if (data.model) document.getElementById('ollamaModel').value = data.model;
  } catch (e) {}

  // Backend toggle
  document.getElementById('llmBackend')?.addEventListener('change', function() {
    const isOllama = this.value === 'ollama';
    document.getElementById('apiKeyRow').style.display = isOllama ? 'none' : 'flex';
    document.getElementById('ollamaUrlRow').style.display = isOllama ? 'flex' : 'none';
    document.getElementById('ollamaModelRow').style.display = isOllama ? 'flex' : 'none';
  });
}

window.saveLLMSettings = async function() {
  const backend = document.getElementById('llmBackend').value;
  const statusEl = document.getElementById('llmStatus');
  statusEl.textContent = '保存中...';

  try {
    const body = { backend };
    if (backend === 'deepseek') {
      body.api_key = document.getElementById('apiKey').value;
    } else {
      body.ollama_url = document.getElementById('ollamaUrl').value;
      body.model = document.getElementById('ollamaModel').value;
    }
    const res = await fetch('/api/llm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (res.ok) statusEl.textContent = '✓ 已保存';
    else statusEl.textContent = '✕ 保存失败';
  } catch (e) {
    statusEl.textContent = '✕ 保存出错: ' + e.message;
  }
};

// ── TTS Settings ──
function loadTTSSettings() {
  const voice = localStorage.getItem('eoh_voice') || 'xiaoxiao';
  document.getElementById('ttsVoice').value = voice;
  document.getElementById('ttsVoice')?.addEventListener('change', function() {
    localStorage.setItem('eoh_voice', this.value);
    document.getElementById('voiceSelect').value = this.value;
  });
}

window.previewVoice = function() {
  const voice = document.getElementById('ttsVoice').value;
  localStorage.setItem('eoh_voice', voice);
  speak('你好呀，这是我试听的声音~');
};

// ── Emotion Settings ──
function initEmotionToggle() {
  document.getElementById('emotionToggle')?.addEventListener('change', function() {
    if (this.checked) {
      const interval = parseInt(document.getElementById('emotionInterval').value) || 60000;
      startEmotionMonitor(interval);
    } else {
      stopEmotionMonitor();
      document.getElementById('emotionBadge').textContent = '⏸ 已关闭';
    }
  });
}

// ── Window Settings ──
function loadWindowSettings() {
  document.getElementById('alwaysOnTop')?.addEventListener('change', async function() {
    try {
      const pinned = await window.electron?.ipcRenderer?.invoke('window-toggle-pin');
    } catch (e) {}
  });
}

function initOpacityRange() {
  const range = document.getElementById('opacityRange');
  const val = document.getElementById('opacityVal');
  range?.addEventListener('input', function() {
    val.textContent = this.value + '%';
    try {
      window.electron?.ipcRenderer?.invoke('window-toggle-opacity', this.value / 100);
    } catch (e) {}
  });
}

// ── Data Management ──
window.exportData = async function() {
  const statusEl = document.getElementById('dataStatus');
  statusEl.textContent = '导出中...';
  try {
    const [facts, profile, history] = await Promise.all([
      fetch('/api/facts?sid=' + sessionId).then(r => r.json()),
      fetch('/api/profile').then(r => r.json()),
      apiLoadHistory()
    ]);
    const data = { sessionId, facts, profile, history, exportTime: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'echo-of-her-export-' + Date.now() + '.json';
    a.click(); URL.revokeObjectURL(url);
    statusEl.textContent = '✓ 已导出';
  } catch (e) {
    statusEl.textContent = '✕ 导出失败: ' + e.message;
  }
};

window.clearAllData = async function() {
  const statusEl = document.getElementById('dataStatus');
  if (!confirm('确定要清除所有数据吗？此操作不可恢复。')) return;
  statusEl.textContent = '清除中...';
  try {
    await fetch('/api/facts', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sid: sessionId, fact: '__all__' })
    });
    window._memoryFacts = [];
    window._userProfile = [];
    statusEl.textContent = '✓ 已清除';
  } catch (e) {
    statusEl.textContent = '✕ 清除失败: ' + e.message;
  }
};
