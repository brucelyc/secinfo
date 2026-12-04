const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

const DB_PATH = path.join(__dirname, 'data', 'incidents.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org TEXT NOT NULL,
    mono TEXT,
    sub_label TEXT,
    sector TEXT NOT NULL,
    status TEXT NOT NULL,
    mops_code TEXT,
    disclosed_date TEXT NOT NULL,
    date_label TEXT,
    summary TEXT,
    note TEXT,
    affected_count INTEGER,
    chain_from TEXT,
    tile_font_size TEXT,
    sources_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function ensureAdminUser() {
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
  if (existing) return null;

  const salt = crypto.randomBytes(16).toString('hex');
  const generatedPassword = crypto.randomBytes(9).toString('base64url');
  const hash = hashPassword(generatedPassword, salt);

  db.prepare('INSERT INTO users (username, salt, password_hash) VALUES (?, ?, ?)')
    .run('admin', salt, hash);

  return generatedPassword;
}

function verifyUser(username, password) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user) return null;
  const hash = hashPassword(password, user.salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.password_hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { id: user.id, username: user.username };
}

function verifyUserId(userId, password) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) return null;
  const hash = hashPassword(password, user.salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.password_hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { id: user.id, username: user.username };
}

function updatePassword(userId, newPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(newPassword, salt);
  db.prepare('UPDATE users SET salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, userId);
}

const SECTORS = [
  { code: 'gov', label: '政府機關' },
  { code: 'edu', label: '教育' },
  { code: 'med', label: '醫療／生技' },
  { code: 'fin', label: '金融' },
  { code: 'tech', label: '電子／半導體' },
  { code: 'mfg', label: '傳產製造' },
  { code: 'retail', label: '零售／電商' },
  { code: 'it', label: '資訊／電信' },
  { code: 'travel', label: '交通／觀光餐旅' },
  { code: 'other', label: '其他' },
];

const STATUSES = [
  { code: 'confirmed', label: '已確認' },
  { code: 'investigating', label: '調查中' },
  { code: 'cleared', label: '未發現外洩' },
  { code: 'claimed', label: '駭客單方聲稱' },
];

const SECTOR_CODES = new Set(SECTORS.map((s) => s.code));
const STATUS_CODES = new Set(STATUSES.map((s) => s.code));

module.exports = {
  db,
  ensureAdminUser,
  verifyUser,
  verifyUserId,
  updatePassword,
  hashPassword,
  SECTORS,
  STATUSES,
  SECTOR_CODES,
  STATUS_CODES,
};
