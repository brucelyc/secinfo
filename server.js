const express = require('express');
const session = require('express-session');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

const { db, ensureAdminUser, verifyUser, verifyUserId, updatePassword, SECTORS, STATUSES, SECTOR_CODES, STATUS_CODES } = require('./db');
const github = require('./github');

const PORT = process.env.PORT || 3000;

const SECRET_PATH = path.join(__dirname, 'data', '.session-secret');
let sessionSecret;
if (fs.existsSync(SECRET_PATH)) {
  sessionSecret = fs.readFileSync(SECRET_PATH, 'utf8');
} else {
  sessionSecret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_PATH, sessionSecret, { mode: 0o600 });
}

const generatedPassword = ensureAdminUser();
if (generatedPassword) {
  console.log('='.repeat(60));
  console.log('已建立初始管理員帳號');
  console.log('帳號: admin');
  console.log('密碼: ' + generatedPassword);
  console.log('請登入後盡快於資料庫中更換密碼。此密碼只會顯示這一次。');
  console.log('='.repeat(60));
}

const app = express();
app.use(express.json());
app.use(session({
  secret: sessionSecret,
  name: 'incidents.sid',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 8 },
}));

function requireAuth(req, res, next) {
  if (req.session && req.session.userId) return next();
  res.status(401).json({ error: '尚未登入' });
}

function parseSources(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function serializeRow(row) {
  return { ...row, sources: parseSources(row.sources_json) };
}

// ---- Auth API ----
app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: '請輸入帳號密碼' });
  }
  const user = verifyUser(username, password);
  if (!user) {
    return res.status(401).json({ error: '帳號或密碼錯誤' });
  }
  req.session.userId = user.id;
  req.session.username = user.username;
  res.json({ username: user.username });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/me', (req, res) => {
  if (req.session && req.session.userId) {
    res.json({ authenticated: true, username: req.session.username });
  } else {
    res.json({ authenticated: false });
  }
});

app.post('/api/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: '請輸入目前密碼與新密碼' });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: '新密碼至少需要 8 個字元' });
  }
  const user = verifyUserId(req.session.userId, currentPassword);
  if (!user) {
    return res.status(401).json({ error: '目前密碼不正確' });
  }
  updatePassword(user.id, newPassword);
  res.json({ ok: true });
});

// ---- Reference data ----
app.get('/api/meta', (req, res) => {
  res.json({ sectors: SECTORS, statuses: STATUSES });
});

// ---- Incidents query API (public) ----
app.get('/api/incidents', (req, res) => {
  const { status, sector, from, to, q, page = '1', pageSize = '20' } = req.query;

  const where = [];
  const params = [];

  if (status) {
    const statuses = String(status).split(',').filter((s) => STATUS_CODES.has(s));
    where.push(statuses.length ? `status IN (${statuses.map(() => '?').join(',')})` : '1=0');
    params.push(...statuses);
  }
  if (sector) {
    const sectors = String(sector).split(',').filter((s) => SECTOR_CODES.has(s));
    where.push(sectors.length ? `sector IN (${sectors.map(() => '?').join(',')})` : '1=0');
    params.push(...sectors);
  }
  if (from) {
    where.push('disclosed_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('disclosed_date <= ?');
    params.push(to);
  }
  if (q) {
    where.push('(org LIKE ? OR mono LIKE ? OR summary LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS count FROM incidents ${whereSql}`).get(...params).count;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const sizeNum = Math.min(500, Math.max(1, parseInt(pageSize, 10) || 20));
  const offset = (pageNum - 1) * sizeNum;

  const rows = db.prepare(`
    SELECT * FROM incidents ${whereSql}
    ORDER BY disclosed_date DESC, id DESC
    LIMIT ? OFFSET ?
  `).all(...params, sizeNum, offset);

  res.json({ total, page: pageNum, pageSize: sizeNum, items: rows.map(serializeRow) });
});

app.get('/api/incidents/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM incidents WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '找不到該事件' });
  res.json(serializeRow(row));
});

// ---- Monthly stats for the chart (public) ----
app.get('/api/stats/monthly', (req, res) => {
  const year = parseInt(req.query.year, 10) || new Date().getFullYear();
  const { sector } = req.query;

  const where = [`disclosed_date LIKE ?`];
  const params = [`${year}-%`];
  if (sector) {
    const sectors = String(sector).split(',').filter((s) => SECTOR_CODES.has(s));
    where.push(sectors.length ? `sector IN (${sectors.map(() => '?').join(',')})` : '1=0');
    params.push(...sectors);
  }

  const rows = db.prepare(`
    SELECT substr(disclosed_date, 6, 2) AS month, status, COUNT(*) AS count
    FROM incidents
    WHERE ${where.join(' AND ')}
    GROUP BY month, status
  `).all(...params);

  const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
  const statusCodes = STATUSES.map((s) => s.code);
  const data = months.map((m) => {
    const entry = { month: m };
    for (const code of statusCodes) entry[code] = 0;
    for (const r of rows) {
      if (r.month === m) entry[r.status] = r.count;
    }
    return entry;
  });

  res.json({ year, data });
});

function validateIncidentPayload(body) {
  const { org, sector, status, disclosed_date } = body || {};
  if (!org || !sector || !status || !disclosed_date) {
    return '請填寫必填欄位（機構名稱、產業別、狀態、揭露日期）';
  }
  if (!SECTOR_CODES.has(sector)) return '產業別代碼不正確';
  if (!STATUS_CODES.has(status)) return '狀態代碼不正確';
  if (body.sources && !Array.isArray(body.sources)) return '來源格式不正確';
  return null;
}

// ---- Admin write API (auth required) ----
app.post('/api/incidents', requireAuth, (req, res) => {
  const error = validateIncidentPayload(req.body);
  if (error) return res.status(400).json({ error });

  const { org, mono, sub_label, sector, status, mops_code, disclosed_date, date_label, summary, note, affected_count, chain_from, sources } = req.body;
  const now = new Date().toISOString();
  const sourcesJson = JSON.stringify((sources || []).filter((s) => s && s.url));

  const result = db.prepare(`
    INSERT INTO incidents (org, mono, sub_label, sector, status, mops_code, disclosed_date, date_label, summary, note, affected_count, chain_from, sources_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(org, mono || '', sub_label || '', sector, status, mops_code || '', disclosed_date, date_label || '', summary || '', note || '', affected_count || null, chain_from || '', sourcesJson, now, now);

  const row = db.prepare('SELECT * FROM incidents WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json(serializeRow(row));
});

app.put('/api/incidents/:id', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT * FROM incidents WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: '找不到該事件' });

  const error = validateIncidentPayload(req.body);
  if (error) return res.status(400).json({ error });

  const { org, mono, sub_label, sector, status, mops_code, disclosed_date, date_label, summary, note, affected_count, chain_from, sources } = req.body;
  const now = new Date().toISOString();
  const sourcesJson = JSON.stringify((sources || []).filter((s) => s && s.url));

  db.prepare(`
    UPDATE incidents
    SET org = ?, mono = ?, sub_label = ?, sector = ?, status = ?, mops_code = ?, disclosed_date = ?, date_label = ?, summary = ?, note = ?, affected_count = ?, chain_from = ?, sources_json = ?, updated_at = ?
    WHERE id = ?
  `).run(org, mono || '', sub_label || '', sector, status, mops_code || '', disclosed_date, date_label || '', summary || '', note || '', affected_count || null, chain_from || '', sourcesJson, now, req.params.id);

  const row = db.prepare('SELECT * FROM incidents WHERE id = ?').get(req.params.id);
  res.json(serializeRow(row));
});

app.delete('/api/incidents/:id', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT * FROM incidents WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: '找不到該事件' });
  db.prepare('DELETE FROM incidents WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

function buildExportPayload() {
  const rows = db.prepare('SELECT * FROM incidents ORDER BY id').all();
  return {
    exported_at: new Date().toISOString(),
    total: rows.length,
    items: rows.map(serializeRow),
  };
}

// ---- GitHub sync (admin only) ----
app.get('/api/github/status', requireAuth, (req, res) => {
  res.json({ configured: github.hasToken(), config: github.getConfig() });
});

app.post('/api/github/config', requireAuth, (req, res) => {
  const { owner, repo, branch, filePath } = req.body || {};
  if (!owner || !repo || !branch || !filePath) {
    return res.status(400).json({ error: '請填寫完整的 owner、repo、branch、檔案路徑' });
  }
  const config = github.saveConfig({ owner, repo, branch, filePath });
  res.json({ ok: true, config });
});

app.post('/api/github/token', requireAuth, (req, res) => {
  const { token } = req.body || {};
  if (!token || token.trim().length < 10) {
    return res.status(400).json({ error: '請輸入有效的 GitHub Token' });
  }
  github.saveToken(token);
  res.json({ ok: true });
});

app.delete('/api/github/token', requireAuth, (req, res) => {
  github.clearToken();
  res.json({ ok: true });
});

app.post('/api/github/export', requireAuth, async (req, res) => {
  try {
    const payload = buildExportPayload();
    const result = await github.exportToGitHub(payload);
    res.json({ ok: true, total: payload.total, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/github/import', requireAuth, async (req, res) => {
  try {
    const data = await github.importFromGitHub();
    const items = Array.isArray(data.items) ? data.items : [];
    const now = new Date().toISOString();

    const insert = db.prepare(`
      INSERT INTO incidents (
        org, mono, sub_label, sector, status, mops_code, disclosed_date, date_label,
        summary, note, affected_count, chain_from, tile_font_size, sources_json, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('DELETE FROM incidents');
    let imported = 0;
    for (const it of items) {
      if (!it.org || !it.disclosed_date || !SECTOR_CODES.has(it.sector) || !STATUS_CODES.has(it.status)) continue;
      const sourcesJson = JSON.stringify(Array.isArray(it.sources) ? it.sources : []);
      insert.run(
        it.org, it.mono || '', it.sub_label || '', it.sector, it.status, it.mops_code || '',
        it.disclosed_date, it.date_label || '', it.summary || '', it.note || '',
        it.affected_count || null, it.chain_from || '', it.tile_font_size || '',
        sourcesJson, it.created_at || now, it.updated_at || now
      );
      imported += 1;
    }
    res.json({ ok: true, imported, skipped: items.length - imported, exportedAt: data.exported_at });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`伺服器已啟動: http://localhost:${PORT}`);
});
