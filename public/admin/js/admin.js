const state = { page: 1, pageSize: 20, sectors: [], statuses: [], sectorLabel: {}, statusLabel: {} };

async function checkAuth() {
  const res = await fetch('/api/me');
  const data = await res.json();
  if (!data.authenticated) {
    window.location.href = 'login.html';
    return false;
  }
  document.getElementById('whoami').textContent = `已登入：${data.username}`;
  return true;
}

async function loadMeta() {
  const res = await fetch('/api/meta');
  const meta = await res.json();
  state.sectors = meta.sectors;
  state.statuses = meta.statuses;
  for (const s of meta.sectors) state.sectorLabel[s.code] = s.label;
  for (const s of meta.statuses) state.statusLabel[s.code] = s.label;

  const sectorSelect = document.getElementById('fSector');
  for (const s of meta.sectors) {
    const opt = document.createElement('option');
    opt.value = s.code; opt.textContent = s.label;
    sectorSelect.appendChild(opt);
  }
  const statusSelect = document.getElementById('fStatus');
  for (const st of meta.statuses) {
    const opt = document.createElement('option');
    opt.value = st.code; opt.textContent = st.label;
    statusSelect.appendChild(opt);
  }
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function truncate(str, n) {
  const s = String(str || '');
  return s.length > n ? s.slice(0, n) + '…' : s;
}

async function loadList() {
  const params = new URLSearchParams({ page: state.page, pageSize: state.pageSize });
  const res = await fetch(`/api/incidents?${params}`);
  const { total, items } = await res.json();

  const tbody = document.getElementById('tableBody');
  tbody.innerHTML = '';
  document.getElementById('emptyState').hidden = items.length > 0;

  for (const item of items) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${item.disclosed_date}</td>
      <td>${escapeHtml(item.org)}</td>
      <td>${escapeHtml(state.sectorLabel[item.sector] || item.sector)}</td>
      <td><span class="badge">${escapeHtml(state.statusLabel[item.status] || item.status)}</span></td>
      <td>${escapeHtml(truncate(item.summary, 30))}</td>
      <td>
        <button class="btn secondary" data-edit="${item.id}">編輯</button>
        <button class="btn danger" data-delete="${item.id}">刪除</button>
      </td>
    `;
    tbody.appendChild(tr);
  }

  tbody.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.addEventListener('click', () => openEditModal(parseInt(btn.dataset.edit, 10)));
  });
  tbody.querySelectorAll('[data-delete]').forEach((btn) => {
    btn.addEventListener('click', () => deleteIncident(parseInt(btn.dataset.delete, 10)));
  });

  const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  document.getElementById('pageInfo').textContent = `第 ${state.page} / ${totalPages} 頁（共 ${total} 筆）`;
  document.getElementById('prevPage').disabled = state.page <= 1;
  document.getElementById('nextPage').disabled = state.page >= totalPages;
}

function addSourceRow(label = '', url = '') {
  const list = document.getElementById('sourcesList');
  const row = document.createElement('div');
  row.className = 'source-row';
  row.innerHTML = `
    <input class="label-input" placeholder="來源名稱" value="${escapeHtml(label)}" />
    <input placeholder="https://" value="${escapeHtml(url)}" />
    <button type="button" class="btn secondary">移除</button>
  `;
  row.querySelector('button').addEventListener('click', () => row.remove());
  list.appendChild(row);
}

function collectSources() {
  return Array.from(document.querySelectorAll('#sourcesList .source-row')).map((row) => {
    const [labelInput, urlInput] = row.querySelectorAll('input');
    return { label: labelInput.value.trim(), url: urlInput.value.trim() };
  }).filter((s) => s.url);
}

function openAddModal() {
  document.getElementById('modalTitle').textContent = '新增事件';
  document.getElementById('incidentForm').reset();
  document.getElementById('incidentId').value = '';
  document.getElementById('sourcesList').innerHTML = '';
  document.getElementById('formError').textContent = '';
  document.getElementById('modalOverlay').hidden = false;
}

async function openEditModal(id) {
  const res = await fetch(`/api/incidents/${id}`);
  if (!res.ok) return;
  const item = await res.json();
  document.getElementById('modalTitle').textContent = '編輯事件';
  document.getElementById('incidentId').value = item.id;
  document.getElementById('fOrg').value = item.org;
  document.getElementById('fMono').value = item.mono || '';
  document.getElementById('fSubLabel').value = item.sub_label || '';
  document.getElementById('fSector').value = item.sector;
  document.getElementById('fStatus').value = item.status;
  document.getElementById('fDisclosedDate').value = item.disclosed_date;
  document.getElementById('fDateLabel').value = item.date_label || '';
  document.getElementById('fMopsCode').value = item.mops_code || '';
  document.getElementById('fAffectedCount').value = item.affected_count || '';
  document.getElementById('fChainFrom').value = item.chain_from || '';
  document.getElementById('fSummary').value = item.summary || '';
  document.getElementById('fNote').value = item.note || '';
  document.getElementById('sourcesList').innerHTML = '';
  for (const s of item.sources) addSourceRow(s.label, s.url);
  document.getElementById('formError').textContent = '';
  document.getElementById('modalOverlay').hidden = false;
}

function closeModal() {
  document.getElementById('modalOverlay').hidden = true;
}

async function deleteIncident(id) {
  if (!confirm('確定要刪除此事件嗎？此動作無法復原。')) return;
  const res = await fetch(`/api/incidents/${id}`, { method: 'DELETE' });
  if (res.ok) loadList();
  else alert('刪除失敗');
}

document.getElementById('addBtn').addEventListener('click', openAddModal);
document.getElementById('exportBtn').addEventListener('click', async () => {
  const res = await fetch('/api/incidents?pageSize=500');
  const { total, items } = await res.json();
  const payload = { exported_at: new Date().toISOString(), total, items };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `incidents-all-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});
document.getElementById('cancelBtn').addEventListener('click', closeModal);
document.getElementById('addSourceBtn').addEventListener('click', () => addSourceRow());
document.getElementById('modalOverlay').addEventListener('click', (e) => {
  if (e.target.id === 'modalOverlay') closeModal();
});

document.getElementById('incidentForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('incidentId').value;
  const affectedRaw = document.getElementById('fAffectedCount').value.trim();
  const payload = {
    org: document.getElementById('fOrg').value.trim(),
    mono: document.getElementById('fMono').value.trim(),
    sub_label: document.getElementById('fSubLabel').value.trim(),
    sector: document.getElementById('fSector').value,
    status: document.getElementById('fStatus').value,
    mops_code: document.getElementById('fMopsCode').value.trim(),
    disclosed_date: document.getElementById('fDisclosedDate').value,
    date_label: document.getElementById('fDateLabel').value.trim(),
    affected_count: affectedRaw ? parseInt(affectedRaw, 10) : null,
    chain_from: document.getElementById('fChainFrom').value.trim(),
    summary: document.getElementById('fSummary').value.trim(),
    note: document.getElementById('fNote').value.trim(),
    sources: collectSources(),
  };

  const url = id ? `/api/incidents/${id}` : '/api/incidents';
  const method = id ? 'PUT' : 'POST';
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (res.ok) {
    closeModal();
    loadList();
  } else {
    const data = await res.json().catch(() => ({}));
    document.getElementById('formError').textContent = data.error || '儲存失敗';
  }
});

document.getElementById('prevPage').addEventListener('click', () => {
  if (state.page > 1) { state.page -= 1; loadList(); }
});
document.getElementById('nextPage').addEventListener('click', () => {
  state.page += 1; loadList();
});

document.getElementById('changePasswordBtn').addEventListener('click', () => {
  document.getElementById('passwordForm').reset();
  document.getElementById('passwordError').textContent = '';
  document.getElementById('passwordOverlay').hidden = false;
});
document.getElementById('passwordCancelBtn').addEventListener('click', () => {
  document.getElementById('passwordOverlay').hidden = true;
});
document.getElementById('passwordOverlay').addEventListener('click', (e) => {
  if (e.target.id === 'passwordOverlay') document.getElementById('passwordOverlay').hidden = true;
});
document.getElementById('passwordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const currentPassword = document.getElementById('pCurrent').value;
  const newPassword = document.getElementById('pNew').value;
  const confirmPassword = document.getElementById('pConfirm').value;
  const errorEl = document.getElementById('passwordError');

  if (newPassword !== confirmPassword) {
    errorEl.textContent = '兩次輸入的新密碼不一致';
    return;
  }
  const res = await fetch('/api/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  if (res.ok) {
    document.getElementById('passwordOverlay').hidden = true;
    alert('密碼已更新，請重新登入。');
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = 'login.html';
  } else {
    const data = await res.json().catch(() => ({}));
    errorEl.textContent = data.error || '更新失敗';
  }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  window.location.href = 'login.html';
});

async function loadGithubStatus() {
  const res = await fetch('/api/github/status');
  const data = await res.json();
  document.getElementById('ghOwner').value = data.config.owner;
  document.getElementById('ghRepo').value = data.config.repo;
  document.getElementById('ghBranch').value = data.config.branch;
  document.getElementById('ghPath').value = data.config.filePath;
  document.getElementById('ghStatus').textContent = data.configured ? '✅ 已設定 Token' : '⚠️ 尚未設定 Token（匯出前需要先儲存）';
}

document.getElementById('ghSaveBtn').addEventListener('click', async () => {
  const errorEl = document.getElementById('ghError');
  errorEl.textContent = '';
  const configRes = await fetch('/api/github/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      owner: document.getElementById('ghOwner').value.trim(),
      repo: document.getElementById('ghRepo').value.trim(),
      branch: document.getElementById('ghBranch').value.trim(),
      filePath: document.getElementById('ghPath').value.trim(),
    }),
  });
  if (!configRes.ok) {
    const data = await configRes.json().catch(() => ({}));
    errorEl.textContent = data.error || '設定儲存失敗';
    return;
  }

  const tokenValue = document.getElementById('ghToken').value.trim();
  if (tokenValue) {
    const tokenRes = await fetch('/api/github/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tokenValue }),
    });
    if (!tokenRes.ok) {
      const data = await tokenRes.json().catch(() => ({}));
      errorEl.textContent = data.error || 'Token 儲存失敗';
      return;
    }
    document.getElementById('ghToken').value = '';
  }
  await loadGithubStatus();
});

document.getElementById('ghClearTokenBtn').addEventListener('click', async () => {
  if (!confirm('確定要清除已儲存的 GitHub Token 嗎？')) return;
  await fetch('/api/github/token', { method: 'DELETE' });
  await loadGithubStatus();
});

document.getElementById('ghExportBtn').addEventListener('click', async () => {
  const errorEl = document.getElementById('ghError');
  errorEl.textContent = '';
  const btn = document.getElementById('ghExportBtn');
  btn.disabled = true;
  try {
    const res = await fetch('/api/github/export', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) { errorEl.textContent = data.error || '匯出失敗'; return; }
    alert(`已匯出 ${data.total} 筆事件到 GitHub。`);
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('ghImportBtn').addEventListener('click', async () => {
  if (!confirm('從 GitHub 匯入會覆蓋目前資料庫裡所有的事件資料，且無法復原，確定要繼續嗎？')) return;
  const errorEl = document.getElementById('ghError');
  errorEl.textContent = '';
  const btn = document.getElementById('ghImportBtn');
  btn.disabled = true;
  try {
    const res = await fetch('/api/github/import', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) { errorEl.textContent = data.error || '匯入失敗'; return; }
    alert(`已從 GitHub 匯入 ${data.imported} 筆事件${data.skipped ? `（略過 ${data.skipped} 筆格式不符）` : ''}。`);
    state.page = 1;
    await loadList();
  } finally {
    btn.disabled = false;
  }
});

(async function init() {
  const ok = await checkAuth();
  if (!ok) return;
  await loadMeta();
  await loadList();
  await loadGithubStatus();
})();
