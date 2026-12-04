// One-off import: loads data/source/tw-incidents-2026-raw.json (the embedded
// dataset scraped from an existing public incidents page) into the local
// incidents table. Existing rows are cleared and replaced on each run.

const path = require('node:path');
const fs = require('node:fs');
const { db, SECTOR_CODES, STATUS_CODES } = require('../db');

const SOURCE_PATH = path.join(__dirname, '..', 'data', 'source', 'tw-incidents-2026-raw.json');

function stripHtml(str) {
  return String(str || '').replace(/<[^>]+>/g, '');
}

// Source data embeds URLs that went through WordPress's content filter, which
// HTML-entity-encodes "&" to "&#038;" even inside query strings — decode it
// back so links actually work (e.g. "...&#038;stp=1" -> "...&stp=1").
function decodeAmp(str) {
  return String(str || '').replace(/&#0*38;|&amp;/g, '&');
}

function main() {
  const raw = JSON.parse(fs.readFileSync(SOURCE_PATH, 'utf8'));
  const events = raw.events || [];

  const now = new Date().toISOString();
  const insert = db.prepare(`
    INSERT INTO incidents (
      org, mono, sub_label, sector, status, mops_code, disclosed_date, date_label,
      summary, note, affected_count, chain_from, tile_font_size, sources_json, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('DELETE FROM incidents');

  let inserted = 0;
  let skipped = 0;
  for (const e of events) {
    const sector = SECTOR_CODES.has(e.sec) ? e.sec : 'other';
    const status = STATUS_CODES.has(e.st) ? e.st : 'investigating';
    if (!e.org || !e.d) { skipped += 1; continue; }

    const sources = (e.src || []).map(([label, url]) => ({ label: decodeAmp(label), url: decodeAmp(url) }));

    insert.run(
      stripHtml(e.org),
      stripHtml(e.mono || ''),
      stripHtml(e.sub || ''),
      sector,
      status,
      e.mops || '',
      e.d,
      e.lab || '',
      stripHtml(e.sum),
      stripHtml(e.note || ''),
      typeof e.aff === 'number' ? e.aff : null,
      e.chain || '',
      e.ts || '',
      JSON.stringify(sources),
      now,
      now
    );
    inserted += 1;
  }

  console.log(`匯入完成：共 ${inserted} 筆，略過 ${skipped} 筆（缺少必要欄位）。`);
  console.log(`資料來源彙整日期（generated）: ${raw.generated}`);
}

main();
