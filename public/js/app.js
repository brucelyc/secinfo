(function () {
  const STATUS_ORDER = ['confirmed', 'investigating', 'cleared', 'claimed'];
  const STATUS_HEX = {
    confirmed: '#ff4b55',
    investigating: '#f6b40e',
    cleared: '#3cc7b4',
    claimed: '#a68bff',
  };

  const state = {
    sectorLabel: {},
    statusLabel: {},
    sectorsUsed: [], // [{code,label}] present in the full dataset
    allItems: [],
    period: 'all',
    status: 'all',
    sector: 'all',
    mopsOnly: false,
    newestFirst: true,
    q: '',
  };

  const dayMs = 86400000;
  const toDate = (s) => new Date(s + 'T00:00:00');
  const iso = (t) => {
    const d = new Date(t);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const fmtMD = (s) => `${parseInt(s.slice(5, 7), 10)}/${parseInt(s.slice(8, 10), 10)}`;
  const monthOf = (it) => parseInt(it.disclosed_date.slice(5, 7), 10);

  let YEAR, END, H2, daysBefore, endM;

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function monogram(it) {
    const s = (it.mono || it.org || '').trim();
    return s || '—';
  }
  function formatNumber(n) {
    return Number(n).toLocaleString('en-US');
  }

  const PERIODS = {
    all: { name: '全年', test: () => true },
    h1: { name: '上半年', test: (it) => it.disclosed_date < H2 },
    h2: { name: '下半年', test: (it) => it.disclosed_date >= H2 },
    d30: { name: '近 30 天', test: (it) => it.disclosed_date >= daysBefore(30) },
    d7: { name: '近 7 天', test: (it) => it.disclosed_date >= daysBefore(7) },
  };

  function inPeriod(it) { return PERIODS[state.period].test(it); }

  function matches(it) {
    if (!inPeriod(it)) return false;
    if (state.status !== 'all' && it.status !== state.status) return false;
    if (state.sector !== 'all' && it.sector !== state.sector) return false;
    if (state.mopsOnly && !it.mops_code) return false;
    if (state.q) {
      const hay = [it.org, it.sub_label, it.summary, it.note, it.mops_code, it.chain_from, state.sectorLabel[it.sector]]
        .join(' ').toLowerCase();
      if (!hay.includes(state.q)) return false;
    }
    return true;
  }

  async function loadMeta() {
    const res = await fetch('/api/meta');
    const meta = await res.json();
    for (const s of meta.sectors) state.sectorLabel[s.code] = s.label;
    for (const s of meta.statuses) state.statusLabel[s.code] = s.label;
  }

  async function loadAllItems() {
    const res = await fetch('/api/incidents?pageSize=500');
    const { items } = await res.json();
    state.allItems = items;

    const counts = {};
    for (const it of items) counts[it.sector] = (counts[it.sector] || 0) + 1;
    state.sectorsUsed = Object.keys(state.sectorLabel)
      .filter((code) => counts[code])
      .map((code) => ({ code, label: state.sectorLabel[code] }));

    const todayIso = iso(Date.now());
    YEAR = items.length ? items[0].disclosed_date.slice(0, 4) : String(new Date().getFullYear());
    // pick the year most items belong to (dataset year), default to current year
    const yearCounts = {};
    for (const it of items) yearCounts[it.disclosed_date.slice(0, 4)] = (yearCounts[it.disclosed_date.slice(0, 4)] || 0) + 1;
    YEAR = Object.keys(yearCounts).sort((a, b) => yearCounts[b] - yearCounts[a])[0] || String(new Date().getFullYear());
    END = todayIso.slice(0, 4) === YEAR ? todayIso : `${YEAR}-12-31`;
    H2 = `${YEAR}-07-01`;
    daysBefore = (n) => iso(toDate(END).getTime() - (n - 1) * dayMs);
    endM = parseInt(END.slice(5, 7), 10);

    document.getElementById('pillYear').textContent = YEAR;
    document.getElementById('pillEnd').textContent = fmtMD(END).replace('/', ' 月 ') + ' 日';
    document.getElementById('updatedAt').textContent = `資料更新：${new Date().toLocaleDateString('zh-TW')}`;
  }

  function buildPeriodChips() {
    const el = document.getElementById('periodChips');
    el.innerHTML = Object.keys(PERIODS).map((code) => `
      <button type="button" class="itl-chip" data-period="${code}" aria-pressed="${state.period === code}">${PERIODS[code].name}</button>
    `).join('');
    el.querySelectorAll('[data-period]').forEach((btn) => {
      btn.addEventListener('click', () => { state.period = btn.dataset.period; render(); });
    });
  }

  function buildStatusChips(baseCounts) {
    const el = document.getElementById('statusChips');
    const allCount = STATUS_ORDER.reduce((s, c) => s + (baseCounts[c] || 0), 0);
    el.innerHTML = `
      <button type="button" class="itl-chip" data-status="all" aria-pressed="${state.status === 'all'}">全部 <span class="n">${allCount}</span></button>
      ${STATUS_ORDER.map((code) => `
        <button type="button" class="itl-chip" data-status="${code}" aria-pressed="${state.status === code}">
          <i class="dot" style="background:${STATUS_HEX[code]}"></i>${state.statusLabel[code]} <span class="n">${baseCounts[code] || 0}</span>
        </button>
      `).join('')}
    `;
    el.querySelectorAll('[data-status]').forEach((btn) => {
      btn.addEventListener('click', () => { state.status = btn.dataset.status; render(); });
    });
  }

  function buildSectorChips(baseItems) {
    const counts = {};
    for (const it of baseItems) counts[it.sector] = (counts[it.sector] || 0) + 1;
    const el = document.getElementById('sectorChips');
    el.innerHTML = `
      <button type="button" class="itl-chip sm" data-sector="all" aria-pressed="${state.sector === 'all'}">全部 <span class="n">${baseItems.length}</span></button>
      ${state.sectorsUsed.map((s) => `
        <button type="button" class="itl-chip sm" data-sector="${s.code}" aria-pressed="${state.sector === s.code}">${s.label} <span class="n">${counts[s.code] || 0}</span></button>
      `).join('')}
    `;
    el.querySelectorAll('[data-sector]').forEach((btn) => {
      btn.addEventListener('click', () => { state.sector = btn.dataset.sector; render(); });
    });
  }

  function renderStats(baseItems) {
    const mopsCount = baseItems.filter((it) => it.mops_code).length;
    const confirmedCount = baseItems.filter((it) => it.status === 'confirmed').length;
    let big = null;
    for (const it of baseItems) {
      if (it.affected_count && (!big || it.affected_count > big.affected_count)) big = it;
    }
    const pn = PERIODS[state.period].name;
    const tiles = document.getElementById('statTiles');
    tiles.innerHTML = `
      <div class="itl-stat"><div class="v">${baseItems.length}</div><div class="k">${pn}事件數</div></div>
      <div class="itl-stat"><div class="v">${mopsCount}</div><div class="k">${pn}發布重訊（MOPS）</div></div>
      <div class="itl-stat confirmed"><div class="v">${confirmedCount}</div><div class="k">${pn}已確認資料遭讀取／擷取</div></div>
      ${big ? `<div class="itl-stat big"><div class="v">${formatNumber(big.affected_count)}</div><div class="k">${escapeHtml(big.org)} 單一事件最大可能影響人數</div></div>` : ''}
    `;
  }

  function monthsInYearUpTo(m) {
    return Array.from({ length: m }, (_, i) => i + 1);
  }
  function daysInMonth(year, month) { return new Date(parseInt(year, 10), month, 0).getDate(); }

  function computeAverages() {
    const h1Items = state.allItems.filter((it) => it.disclosed_date.startsWith(YEAR) && it.disclosed_date < H2);
    const h2Items = state.allItems.filter((it) => it.disclosed_date.startsWith(YEAR) && it.disclosed_date >= H2);
    if (END < H2) {
      const monthsElapsed = ((toDate(END) - toDate(`${YEAR}-01-01`)) / dayMs + 1) / 30.44;
      return { h1: h1Items.length, h2: null, a1: h1Items.length / monthsElapsed, a2: null };
    }
    const h2Months = ((toDate(END) - toDate(H2)) / dayMs + 1) / 30.44;
    const a1 = h1Items.length / 6;
    const a2 = h2Items.length / h2Months;
    return { h1: h1Items.length, h2: h2Items.length, a1, a2, h2Months };
  }

  function renderComparison(avg) {
    const box = document.getElementById('cmpBox');
    if (avg.h2 === null) {
      box.innerHTML = `
        <div class="itl-half"><div class="lbl">1/1–${fmtMD(END)}</div><div class="n">${avg.h1}<small>筆</small></div>
        <div class="avg">每月平均 <b>${avg.a1.toFixed(1)}</b> 筆</div></div>
      `;
      return;
    }
    const ratio = avg.a1 ? avg.a2 / avg.a1 : 0;
    box.innerHTML = `
      <div class="itl-half">
        <div class="lbl">上半年　1/1–6/30（6 個月）</div>
        <div class="n">${avg.h1}<small>筆</small></div>
        <div class="avg">每月平均 <b>${avg.a1.toFixed(1)}</b> 筆</div>
      </div>
      <div class="arrow" aria-hidden="true">→</div>
      <div class="itl-half h2">
        <div class="lbl">下半年　7/1–${fmtMD(END)}（${avg.h2Months.toFixed(1)} 個月）</div>
        <div class="n">${avg.h2}<small>筆</small></div>
        <div class="avg">每月平均 <b>${avg.a2.toFixed(1)}</b> 筆</div>
      </div>
      ${avg.a1 ? `<div class="itl-ratio${ratio < 1 ? ' down' : ''}"><div class="t">下半年月平均是上半年的</div><div class="x">${ratio.toFixed(1)} 倍</div></div>` : ''}
    `;
  }

  function renderChart(avg) {
    const months = monthsInYearUpTo(endM);
    const data = months.map((m) => {
      const row = { m, total: 0 };
      for (const code of STATUS_ORDER) {
        row[code] = state.allItems.filter((it) => it.disclosed_date.startsWith(YEAR) && monthOf(it) === m && it.status === code).length;
        row.total += row[code];
      }
      return row;
    });
    const max = Math.max(1, ...data.map((d) => d.total));
    const step = max > 40 ? 10 : 5;
    const ceil = Math.ceil(max / step) * step;
    const W = 1040, H = 230, Lp = 34, Rp = 8, T = 18, B = 30;
    const iw = W - Lp - Rp, ih = H - T - B;
    const bw = iw / Math.max(months.length, 6);
    const y = (v) => T + ih - (v / ceil) * ih;

    let grid = '';
    for (let v = 0; v <= ceil; v += step) {
      grid += `<line x1="${Lp}" x2="${W - Rp}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)" stroke-width="1"/>
        <text x="${Lp - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--faint)" font-family="Barlow Condensed, sans-serif">${v}</text>`;
    }

    const partial = endM === parseInt(END.slice(5, 7), 10) && parseInt(END.slice(8, 10), 10) < daysInMonth(YEAR, endM);

    let bars = '';
    data.forEach((d, i) => {
      const x = Lp + i * bw + bw * 0.2;
      const w = bw * 0.6;
      let acc = 0, rects = '';
      for (const code of STATUS_ORDER) {
        if (!d[code]) continue;
        const y0 = y(acc + d[code]);
        const h = y(acc) - y(acc + d[code]);
        rects += `<rect x="${x}" y="${y0}" width="${w}" height="${Math.max(h - 1, 0)}" rx="2" fill="${STATUS_HEX[code]}"/>`;
        acc += d[code];
      }
      const lab = (d.m === endM && partial) ? `${d.m}月*` : `${d.m}月`;
      bars += `<g class="bar" data-m="${d.m}" role="button" tabindex="0" aria-label="${d.m}月 ${d.total} 筆">
        <rect x="${Lp + i * bw}" y="${T}" width="${bw}" height="${ih}" fill="transparent"/>${rects}
        ${d.total ? `<text x="${x + w / 2}" y="${y(d.total) - 5}" text-anchor="middle" font-size="14" font-weight="700" fill="var(--ti)" font-family="Barlow Condensed, sans-serif">${d.total}</text>` : ''}
        <text x="${x + w / 2}" y="${H - 10}" text-anchor="middle" font-size="12.5" fill="var(--tm)">${lab}</text>
      </g>`;
    });

    const dash = (col) => `<svg width="26" height="8" aria-hidden="true"><line x1="0" x2="26" y1="4" y2="4" stroke="${col}" stroke-width="2" stroke-dasharray="6 5"/></svg>`;
    const avgLine = (x1, x2, val, col) => `<line x1="${x1}" x2="${x2}" y1="${y(val)}" y2="${y(val)}" stroke="${col}" stroke-width="2" stroke-dasharray="6 5"/>`;

    let overlay = '';
    let note = `<span>${dash('var(--tm)')} 上半年月均 <b>${avg.a1.toFixed(1)}</b></span>`;
    if (avg.a2 !== null) {
      const xh = Lp + 6 * bw, xe = Lp + months.length * bw;
      overlay = `<rect x="${xh}" y="${T - 8}" width="${xe - xh}" height="${ih + 8}" fill="var(--confirmed)" opacity="0.06"/>
        <line x1="${xh}" x2="${xh}" y1="${T - 8}" y2="${T + ih}" stroke="var(--rule)" stroke-width="1"/>`;
      bars = overlay + bars + avgLine(Lp + 4, xh - 4, avg.a1, 'var(--tm)') + avgLine(xh + 4, xe - 4, avg.a2, 'var(--confirmed)');
      note += `<span>${dash('var(--confirmed)')} 下半年月均 <b style="color:var(--confirmed)">${avg.a2.toFixed(1)}</b></span>`;
    } else {
      bars += avgLine(Lp + 4, Lp + months.length * bw - 4, avg.a1, 'var(--tm)');
    }
    for (const code of STATUS_ORDER) {
      note += `<span class="sw"><i style="background:${STATUS_HEX[code]}"></i>${state.statusLabel[code]}</span>`;
    }
    if (partial) note += `<span class="ft">* ${endM} 月統計至 ${fmtMD(END)}</span>`;

    const host = document.getElementById('chartHost');
    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${YEAR} 每月事件數">${grid}${bars}</svg><div class="itl-chartnote">${note}</div>`;

    host.querySelectorAll('.bar').forEach((bar) => {
      const jump = () => {
        state.period = 'all'; state.status = 'all'; state.sector = 'all'; state.mopsOnly = false; state.q = '';
        document.getElementById('searchInput').value = '';
        render();
        const target = document.getElementById(`itl-m${bar.dataset.m}`);
        if (target) target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      };
      bar.addEventListener('click', jump);
      bar.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); jump(); } });
    });
  }

  function cardHtml(it) {
    const tags = [];
    if (state.sectorLabel[it.sector]) tags.push(`<span class="itl-tag">${escapeHtml(state.sectorLabel[it.sector])}</span>`);
    if (it.mops_code) tags.push(`<span class="itl-tag mops">重訊 ${escapeHtml(it.mops_code)}</span>`);
    if (it.chain_from) tags.push(`<span class="itl-tag chain">經 ${escapeHtml(it.chain_from)}</span>`);
    if (it.affected_count) tags.push(`<span class="itl-tag aff">約 ${formatNumber(it.affected_count)} 人受影響</span>`);
    if (it.note) tags.push(`<span class="itl-tag note" data-note-for="${it.id}">有後續追蹤</span>`);

    const src = (it.sources || []).map((s) => `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.label || s.url)} ↗</a>`).join('');
    const dateHtml = it.date_label
      ? `<div class="date soft">${escapeHtml(it.date_label)}</div>`
      : `<div class="date">${fmtMD(it.disclosed_date)}</div>`;

    return `
      <article class="itl-row st-${it.status}" data-id="${it.id}">
        ${dateHtml}
        <div class="node"></div>
        <div class="itl-card">
          <div class="itl-tile"${it.tile_font_size ? ` style="font-size:${escapeHtml(it.tile_font_size)}"` : ''}>${escapeHtml(monogram(it))}</div>
          <div class="itl-body">
            <div class="itl-cardtop">
              <div class="itl-org">${escapeHtml(it.org)}${it.sub_label && it.sub_label !== it.org ? `<span class="sub">${escapeHtml(it.sub_label)}</span>` : ''}</div>
              <span class="itl-badge itl-b-${it.status}">${escapeHtml(state.statusLabel[it.status] || it.status)}</span>
            </div>
            <div class="itl-sum">${escapeHtml(it.summary)}</div>
            <div class="itl-meta">${tags.join('')}<span class="itl-src">${src}</span></div>
          </div>
        </div>
      </article>
    `;
  }

  function renderTimeline() {
    const items = state.allItems.filter(matches);
    const sorted = [...items].sort((a, b) => a.disclosed_date < b.disclosed_date ? -1 : a.disclosed_date > b.disclosed_date ? 1 : 0);
    if (state.newestFirst) sorted.reverse();

    const perMonth = {};
    for (const it of sorted) perMonth[monthOf(it)] = (perMonth[monthOf(it)] || 0) + 1;

    let html = '';
    let cur = 0;
    for (const it of sorted) {
      const m = monthOf(it);
      if (m !== cur) {
        cur = m;
        html += `<div class="itl-month" id="itl-m${m}"><h3><span class="m">${m}</span>月</h3><span class="cnt">${perMonth[m]} 筆</span></div>`;
      }
      html += cardHtml(it);
    }
    document.getElementById('timeline').innerHTML = html || '<div class="itl-empty">沒有符合條件的事件，換個篩選試試。</div>';

    const base = state.allItems.filter(inPeriod);
    const pn = PERIODS[state.period].name;
    const range = state.period === 'all' ? ''
      : state.period === 'h1' ? '（1/1–6/30）'
      : state.period === 'h2' ? `（7/1–${fmtMD(END)}）`
      : `（${fmtMD(daysBefore(state.period === 'd30' ? 30 : 7))}–${fmtMD(END)}）`;
    document.getElementById('shownLabel').textContent = `${pn}${range}：` +
      (items.length === base.length ? `共 ${base.length} 筆事件` : `顯示 ${items.length} / ${base.length} 筆事件`);

    document.getElementById('timeline').querySelectorAll('.itl-row').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        const item = state.allItems.find((it) => String(it.id) === row.dataset.id);
        if (item) openDetail(item);
      });
    });
  }

  function openDetail(item) {
    document.getElementById('detailOrg').textContent = item.org + (item.sub_label && item.sub_label !== item.org ? `（${item.sub_label}）` : '');
    const metaParts = [
      item.date_label || item.disclosed_date,
      state.sectorLabel[item.sector] || item.sector,
      state.statusLabel[item.status] || item.status,
    ];
    if (item.mops_code) metaParts.push(`股票代號 ${item.mops_code}`);
    if (item.affected_count) metaParts.push(`約 ${formatNumber(item.affected_count)} 人受影響`);
    if (item.chain_from) metaParts.push(`供應鏈來源：${item.chain_from}`);
    document.getElementById('detailMeta').textContent = metaParts.join(' ・ ');
    document.getElementById('detailSummary').textContent = item.summary || '（無摘要）';
    document.getElementById('detailNote').textContent = item.note ? `後續追蹤：${item.note}` : '';
    document.getElementById('detailNote').hidden = !item.note;

    const sourcesEl = document.getElementById('detailSources');
    sourcesEl.innerHTML = (item.sources || []).length
      ? item.sources.map((s) => `<li><a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.label || s.url)}</a></li>`).join('')
      : '<li style="color:var(--muted); list-style:none; margin-left:-18px;">（無來源連結）</li>';

    document.getElementById('detailOverlay').hidden = false;
  }

  function renderFootLegend() {
    document.getElementById('footLegend').innerHTML = STATUS_ORDER.map((code) => `
      <span><i class="itl-badge itl-b-${code}">${state.statusLabel[code]}</i></span>
    `).join('');
  }

  function render() {
    const base = state.allItems.filter(inPeriod);
    const baseCounts = {};
    for (const code of STATUS_ORDER) baseCounts[code] = base.filter((it) => it.status === code).length;

    buildPeriodChips();
    buildStatusChips(baseCounts);
    buildSectorChips(base);
    document.getElementById('mopsToggle').setAttribute('aria-pressed', String(state.mopsOnly));
    const sortBtn = document.getElementById('sortToggle');
    sortBtn.textContent = state.newestFirst ? '↓ 最新在前' : '↑ 最早在前';
    sortBtn.setAttribute('aria-label', state.newestFirst ? '排序：最新在前，按一下改為最早在前' : '排序：最早在前，按一下改為最新在前');

    renderStats(base);
    const avg = computeAverages();
    renderComparison(avg);
    renderChart(avg);
    renderTimeline();
  }

  document.getElementById('mopsToggle').addEventListener('click', () => { state.mopsOnly = !state.mopsOnly; render(); });
  document.getElementById('sortToggle').addEventListener('click', () => { state.newestFirst = !state.newestFirst; render(); });
  let searchDebounce;
  document.getElementById('searchInput').addEventListener('input', (e) => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => { state.q = e.target.value.trim().toLowerCase(); render(); }, 200);
  });

  document.getElementById('exportBtn').addEventListener('click', () => {
    const items = state.allItems.filter(matches);
    const payload = {
      exported_at: new Date().toISOString(),
      filters: {
        period: state.period, status: state.status, sector: state.sector,
        mopsOnly: state.mopsOnly, q: state.q,
      },
      total: items.length,
      items,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `incidents-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  document.getElementById('detailCloseBtn').addEventListener('click', () => { document.getElementById('detailOverlay').hidden = true; });
  document.getElementById('detailOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'detailOverlay') document.getElementById('detailOverlay').hidden = true;
  });

  if (!localStorage.getItem('cookie-consent')) document.getElementById('cookieBanner').hidden = false;
  document.getElementById('cookieAccept').addEventListener('click', () => {
    localStorage.setItem('cookie-consent', 'accepted');
    document.getElementById('cookieBanner').hidden = true;
  });
  document.getElementById('cookieSettings').addEventListener('click', () => {
    localStorage.setItem('cookie-consent', 'minimal');
    document.getElementById('cookieBanner').hidden = true;
  });

  window.addEventListener('resize', () => { /* svg scales via viewBox, no redraw needed */ });

  (async function init() {
    await loadMeta();
    await loadAllItems();
    renderFootLegend();
    render();
  })();
})();
