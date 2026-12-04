const fs = require('node:fs');
const path = require('node:path');

const CONFIG_PATH = path.join(__dirname, 'data', '.github-config.json');
const TOKEN_PATH = path.join(__dirname, 'data', '.github-token');

const DEFAULT_CONFIG = {
  owner: 'brucelyc',
  repo: 'secinfo',
  branch: 'main',
  filePath: 'data/incidents.json',
};

function getConfig() {
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) };
    } catch {
      return DEFAULT_CONFIG;
    }
  }
  return DEFAULT_CONFIG;
}

function saveConfig(cfg) {
  const merged = { ...getConfig(), ...cfg };
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(merged, null, 2), { mode: 0o600 });
  return merged;
}

function hasToken() {
  return fs.existsSync(TOKEN_PATH) && fs.readFileSync(TOKEN_PATH, 'utf8').trim().length > 0;
}

function saveToken(token) {
  fs.mkdirSync(path.dirname(TOKEN_PATH), { recursive: true });
  fs.writeFileSync(TOKEN_PATH, token.trim(), { mode: 0o600 });
}

function clearToken() {
  if (fs.existsSync(TOKEN_PATH)) fs.unlinkSync(TOKEN_PATH);
}

function getToken() {
  if (!hasToken()) return null;
  return fs.readFileSync(TOKEN_PATH, 'utf8').trim();
}

function apiHeaders(token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'incidents-app',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function getExistingFile(cfg, token) {
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encodeURI(cfg.filePath)}?ref=${encodeURIComponent(cfg.branch)}`;
  const res = await fetch(url, { headers: apiHeaders(token) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub API 錯誤（讀取現有檔案）：${res.status} ${await res.text()}`);
  return res.json();
}

async function exportToGitHub(dataObject) {
  const cfg = getConfig();
  const token = getToken();
  if (!token) throw new Error('尚未設定 GitHub Token');

  const existing = await getExistingFile(cfg, token);
  const content = Buffer.from(JSON.stringify(dataObject, null, 2), 'utf8').toString('base64');

  const commitIdentity = {
    name: cfg.owner,
    email: `${cfg.owner}@users.noreply.github.com`,
  };

  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encodeURI(cfg.filePath)}`;
  const body = {
    message: `匯出事件資料 - ${new Date().toISOString()}`,
    content,
    branch: cfg.branch,
    author: commitIdentity,
    committer: commitIdentity,
  };
  if (existing) body.sha = existing.sha;

  const res = await fetch(url, {
    method: 'PUT',
    headers: { ...apiHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`GitHub API 錯誤（寫入檔案）：${res.status} ${await res.text()}`);
  const json = await res.json();
  return {
    commitUrl: json.commit && json.commit.html_url,
    htmlUrl: json.content && json.content.html_url,
  };
}

async function importFromGitHub() {
  const cfg = getConfig();
  const token = getToken();
  const existing = await getExistingFile(cfg, token);
  if (!existing) throw new Error('GitHub 上找不到匯出的檔案，請先匯出一次');
  const decoded = Buffer.from(existing.content, 'base64').toString('utf8');
  return JSON.parse(decoded);
}

module.exports = {
  getConfig,
  saveConfig,
  hasToken,
  saveToken,
  clearToken,
  exportToGitHub,
  importFromGitHub,
};
