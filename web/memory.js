// Memory page logic
window.loadMemoryPage = async function() {
  await apiLoadMemory();
  renderMemoryStats();
  renderMemoryList();
  renderProfileList();
};

let _memFilter = 'all';
let _memSearch = '';

function renderMemoryStats() {
  const facts = window._memoryFacts || [];
  const profile = window._userProfile || [];
  const el = document.getElementById('memoryStats');
  if (!el) return;

  const catCounts = {};
  facts.forEach(f => { catCounts[f.category || 'other'] = (catCounts[f.category || 'other'] || 0) + 1; });

  el.innerHTML = `
    <div class="stat-card"><div class="stat-num">${facts.length}</div><div class="stat-label">记忆总数</div></div>
    <div class="stat-card"><div class="stat-num">${profile.length}</div><div class="stat-label">画像标签</div></div>
    <div class="stat-card"><div class="stat-num">${Object.keys(catCounts).length}</div><div class="stat-label">分类数</div></div>
    <div class="stat-card"><div class="stat-num">${facts.filter(f => f.importance >= 0.7).length}</div><div class="stat-label">重要记忆</div></div>
  `;
}

function renderMemoryList() {
  const facts = window._memoryFacts || [];
  const el = document.getElementById('memoryList');
  if (!el) return;

  let filtered = facts;
  if (_memFilter !== 'all') filtered = filtered.filter(f => (f.category || 'other') === _memFilter);
  if (_memSearch) filtered = filtered.filter(f => f.fact.includes(_memSearch));

  const catLabels = { identity: '身份', preference: '偏好', habit: '习惯', emotional: '情感', work: '工作', social: '社交', other: '其他' };

  if (filtered.length === 0) {
    el.innerHTML = '<div style="text-align:center;color:var(--text3);padding:40px;font-size:0.84rem">暂无记忆</div>';
    return;
  }

  el.innerHTML = filtered.map((f, i) => `
    <div class="memory-item">
      <span class="mem-cat">${catLabels[f.category] || f.category || '其他'}</span>
      <span class="mem-text">${f.fact}</span>
      <span class="mem-importance">${(f.importance || 0.5).toFixed(1)}</span>
      <button class="mem-delete" onclick="deleteMemory(${i})" title="删除">✕</button>
    </div>
  `).join('');
}

function renderProfileList() {
  const profile = window._userProfile || [];
  const el = document.getElementById('profileList');
  if (!el) return;

  if (profile.length === 0) {
    el.innerHTML = '<div style="color:var(--text3);font-size:0.8rem;padding:12px">暂无画像数据</div>';
    return;
  }

  el.innerHTML = profile.map(p => `
    <div class="profile-item">
      <span class="prof-key">${p.key}</span>
      <span class="prof-val">${p.value}</span>
    </div>
  `).join('');
}

window.deleteMemory = async function(index) {
  const facts = window._memoryFacts || [];
  if (index < 0 || index >= facts.length) return;

  // Find the actual index in the filtered list
  let filtered = facts;
  if (_memFilter !== 'all') filtered = filtered.filter(f => (f.category || 'other') === _memFilter);
  if (_memSearch) filtered = filtered.filter(f => f.fact.includes(_memSearch));

  const fact = filtered[index];
  if (!fact) return;

  try {
    await fetch('/api/facts', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sid: sessionId, fact: fact.fact })
    });
    window._memoryFacts = window._memoryFacts.filter(f => f !== fact);
    renderMemoryStats();
    renderMemoryList();
  } catch (e) {
    console.warn('delete memory fail:', e);
  }
};

// Search
document.getElementById('memorySearch')?.addEventListener('input', function() {
  _memSearch = this.value.trim();
  renderMemoryList();
});

// Filters
document.querySelectorAll('.filter-tag').forEach(btn => {
  btn.addEventListener('click', function() {
    document.querySelectorAll('.filter-tag').forEach(b => b.classList.remove('active'));
    this.classList.add('active');
    _memFilter = this.dataset.cat;
    renderMemoryList();
  });
});
