// Sales dashboard frontend. All data comes from this app's own /api; no keys here.
// Every user/CRM string is inserted with textContent (never innerHTML) to avoid XSS.

const $ = (id) => document.getElementById(id);
const state = { preset: 'month', from: '', to: '', category: 'all', funnelMode: 'count', data: null, meta: null };
const tz = new Date().getTimezoneOffset();
let reqSeq = 0;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined) node.append(c);
  return node;
}
const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

function money(v, compact = false) {
  if (v === null || v === undefined) return '—';
  const cur = state.data?.currency;
  const opts = compact ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 0 };
  try {
    if (cur && /^[A-Z]{3}$/.test(cur)) return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, ...opts }).format(v);
  } catch { /* unknown currency code */ }
  return new Intl.NumberFormat(undefined, opts).format(v);
}
const pct = (v) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(v < 0.1 && v > 0 ? 1 : 0)}%`);
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

// ---------- tooltip ----------
const tip = $('tooltip');
function bindTip(node, text) {
  node.addEventListener('mouseenter', (e) => { tip.textContent = typeof text === 'function' ? text() : text; tip.hidden = false; moveTip(e); });
  node.addEventListener('mousemove', moveTip);
  node.addEventListener('mouseleave', () => { tip.hidden = true; });
}
function moveTip(e) {
  const pad = 14;
  const x = Math.min(e.clientX + pad, window.innerWidth - tip.offsetWidth - 8);
  const y = Math.min(e.clientY + pad, window.innerHeight - tip.offsetHeight - 8);
  tip.style.left = `${Math.max(8, x)}px`;
  tip.style.top = `${Math.max(8, y)}px`;
}

// ---------- data ----------
async function api(path, opts) {
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

async function loadMeta() {
  state.meta = await api('/api/meta');
  const sel = $('funnel');
  for (const c of state.meta.categories) sel.append(el('option', { value: String(c.id), text: c.name }));
  if (state.meta.categories.length <= 1) sel.closest('label').title = 'Only one funnel exists in this account';
}

async function load() {
  const seq = ++reqSeq;
  const q = new URLSearchParams({ preset: state.preset, tz: String(tz), category: state.category });
  if (state.preset === 'custom') { q.set('from', state.from); q.set('to', state.to); }
  document.body.classList.add('loading');
  try {
    const data = await api(`/api/dashboard?${q}`);
    if (seq !== reqSeq) return; // a newer request superseded this one
    state.data = data;
    $('error').hidden = true;
    render();
  } catch (err) {
    if (seq !== reqSeq) return;
    $('error').textContent = `Could not load data: ${err.message}`;
    $('error').hidden = false;
  } finally {
    if (seq === reqSeq) document.body.classList.remove('loading');
  }
}

// ---------- render ----------
function render() {
  const d = state.data;
  const funnelName = state.category === 'all' ? 'All funnels' : $('funnel').selectedOptions[0]?.textContent;
  $('periodLabel').textContent = `${d.period.label} · ${funnelName}`;
  renderKpis(d);
  $('empty').hidden = !d.empty;
  $('content').hidden = d.empty;
  if (d.empty) {
    $('emptyPeriod').textContent = d.period.label.toLowerCase();
    $('emptyFunnel').textContent = state.category === 'all' ? '' : ` in “${funnelName}”`;
    return;
  }
  renderFunnel(d);
  renderReps(d);
  renderChart(d);
}

function renderKpis(d) {
  const p = d.period.label;
  const k = d.kpis;
  const cards = [
    { label: 'Open deal amount', value: money(k.openAmount.value), sub: `${p} · ${k.openAmount.count} open deals`,
      tip: `Sum of amounts of deals created in ${p.toLowerCase()} that are still open (not won or lost).`,
      drill: ['Open deals', k.openAmount.dealIds] },
    { label: 'Revenue', value: money(k.revenue.value), sub: `${p} · ${k.revenue.count} won deals`,
      tip: `Sum of amounts of deals moved to a won stage with a close date in ${p.toLowerCase()}.`,
      drill: ['Won deals (revenue)', k.revenue.dealIds] },
    { label: 'Deal-to-payment conversion', value: pct(k.conversion.value), sub: `${p} · ${k.conversion.won} of ${k.conversion.total} deals`,
      tip: `Conversion = won deals ÷ all deals created in ${p.toLowerCase()}\n= ${k.conversion.won} ÷ ${k.conversion.total}.\nDeals still open count as not converted yet.`,
      drill: ['Converted deals', k.conversion.dealIds] },
    { label: 'Average check', value: money(k.avgCheck.value), sub: `${p} · per won deal`,
      tip: `Average check = revenue ÷ number of won deals closed in ${p.toLowerCase()}\n= ${money(k.revenue.value)} ÷ ${k.avgCheck.count}.`,
      drill: ['Won deals (average check)', k.avgCheck.dealIds] },
  ];
  $('kpis').replaceChildren(...cards.map((c) => {
    const info = el('span', { class: 'info', 'aria-label': c.tip, text: 'i' });
    bindTip(info, c.tip);
    return el('button', { type: 'button', class: 'kpi', onclick: () => openDrill(c.drill[0], c.drill[1]) },
      el('div', { class: 'label' }, el('span', { text: c.label }), info),
      el('div', { class: 'value', text: c.value }),
      el('div', { class: 'sub', text: c.sub }));
  }));
}

function renderFunnel(d) {
  const mode = state.funnelMode;
  const all = d.funnel.flatMap((g) => g.stages);
  const max = Math.max(1, ...all.map((s) => (mode === 'count' ? s.count : s.amount)));
  const groups = d.funnel.map((g) => el('div', { class: 'funnel-group' },
    d.funnel.length > 1 ? el('h3', { text: g.name }) : null,
    g.stages.map((s) => {
      const v = mode === 'count' ? s.count : s.amount;
      const zero = s.count === 0;
      const fill = el('div', { class: 'fill' });
      fill.style.width = `${(v / max) * 100}%`;
      fill.style.background = s.color && /^#[0-9a-f]{3,8}$/i.test(s.color) ? s.color : 'var(--accent)';
      const row = el('button', {
        type: 'button', class: `stage${zero ? ' zero' : ''}`, disabled: zero,
        onclick: () => openDrill(`${g.name} · ${s.name}`, s.dealIds),
      },
      el('span', { class: 'name', text: s.name }),
      el('div', { class: 'track' }, fill),
      el('span', { class: 'num', text: mode === 'count' ? String(s.count) : money(s.amount, true) }));
      bindTip(row, `${s.name}\n${s.count} deals · ${money(s.amount)}`);
      return row;
    })));
  $('funnelBody').replaceChildren(...groups);
}

function renderReps(d) {
  const rows = d.reps.filter((r) => r.fact > 0 || r.monthlyPlan > 0 || d.reps.length <= 15);
  $('repsBody').replaceChildren(...rows.map((r) => {
    const bar = el('span', { class: 'pct-bar' }, el('i'));
    bar.firstChild.style.width = `${Math.min(100, (r.pct ?? 0) * 100)}%`;
    return el('tr', {
      class: r.laggard ? 'laggard' : '', tabindex: '0',
      onclick: () => openDrill(`${r.name} · won deals`, r.dealIds),
      onkeydown: (e) => { if (e.key === 'Enter') openDrill(`${r.name} · won deals`, r.dealIds); },
    },
    el('td', { text: r.name }),
    el('td', { class: 'num' + (r.plan ? '' : ' muted'), text: r.plan ? money(r.plan) : 'no plan' }),
    el('td', { class: 'num', text: money(r.fact) }),
    el('td', { class: 'num pct' }, r.pct === null ? el('span', { class: 'muted', text: '—' }) : [bar, pct(r.pct)]));
  }));
  const planTotal = d.reps.reduce((a, r) => a + r.plan, 0);
  $('planTotal').textContent = planTotal ? money(planTotal) : '—';
  $('factTotal').textContent = money(d.checks.factTotal);
  $('pctTotal').textContent = planTotal ? pct(d.checks.factTotal / planTotal) : '—';
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
}

function renderChart(d) {
  const box = $('chart');
  const days = d.chart;
  const W = Math.max(320, box.clientWidth || 800);
  const H = 280;
  const m = { t: 12, r: 64, b: 28, l: 64 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const maxBar = niceMax(Math.max(0, ...days.map((x) => x.revenue)));
  const maxCum = niceMax(days.at(-1)?.cumulative || 0);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Daily revenue and running total' });
  const axis = svgEl('g', { class: 'axis' });
  for (let i = 0; i <= 4; i++) {
    const y = m.t + ih - (ih * i) / 4;
    axis.append(svgEl('line', { class: 'grid-line', x1: m.l, x2: m.l + iw, y1: y, y2: y }));
    const l = svgEl('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end' }); l.textContent = money((maxBar * i) / 4, true);
    const r = svgEl('text', { x: m.l + iw + 8, y: y + 4 }); r.textContent = money((maxCum * i) / 4, true);
    axis.append(l, r);
  }
  const step = iw / Math.max(1, days.length);
  const labelEvery = Math.ceil(days.length / Math.max(1, Math.floor(iw / 64)));
  days.forEach((day, i) => {
    if (i % labelEvery === 0) {
      const t = svgEl('text', { x: m.l + step * i + step / 2, y: H - 8, 'text-anchor': 'middle' });
      t.textContent = new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
      axis.append(t);
    }
  });
  svg.append(axis);
  const bars = svgEl('g');
  days.forEach((day, i) => {
    const h = (day.revenue / maxBar) * ih;
    const bw = Math.max(1, Math.min(28, step * 0.7));
    const hit = svgEl('rect', { x: m.l + step * i, y: m.t, width: step, height: ih, fill: 'transparent' });
    const bar = svgEl('rect', { class: 'bar', x: m.l + step * i + (step - bw) / 2, y: m.t + ih - h, width: bw, height: Math.max(0, h), rx: 2 });
    const g = svgEl('g'); g.append(hit, bar);
    bindTip(g, `${day.date}\nRevenue: ${money(day.revenue)}\nRunning total: ${money(day.cumulative)}`);
    bars.append(g);
  });
  svg.append(bars);
  const pts = days.map((day, i) => `${m.l + step * i + step / 2},${m.t + ih - (day.cumulative / maxCum) * ih}`);
  if (pts.length) svg.append(svgEl('polyline', { class: 'cum', points: pts.join(' ') }));
  box.replaceChildren(svg);
}

// ---------- drill-down ----------
let drillRows = [];
let drillShown = 0;
function openDrill(title, ids) {
  const byId = new Map(state.data.deals.map((x) => [x.id, x]));
  drillRows = ids.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => b.amount - a.amount);
  drillShown = 0;
  $('drawerTitle').textContent = title;
  const total = drillRows.reduce((a, r) => a + r.amount, 0);
  $('drawerSub').textContent = `${drillRows.length} deals · ${money(total)} · ${state.data.period.label}`;
  $('drawerBody').replaceChildren();
  appendDrill();
  openPanel('drawer');
}
function appendDrill() {
  const portal = state.data.portal;
  const next = drillRows.slice(drillShown, drillShown + 200);
  drillShown += next.length;
  $('drawerBody').append(...next.map((r) => el('tr', {},
    el('td', {}, portal
      ? el('a', { href: `https://${portal}/crm/deal/details/${encodeURIComponent(r.id)}/`, target: '_blank', rel: 'noopener', text: r.title })
      : el('span', { text: r.title })),
    el('td', { text: r.stage }),
    el('td', { text: r.rep }),
    el('td', { class: 'num', text: money(r.amount) }),
    el('td', { text: shortDate(r.createdAt) }),
    el('td', { text: r.closed ? shortDate(r.closedAt) : '—' }))));
  if (!drillRows.length) $('drawerBody').append(el('tr', {}, el('td', { colspan: '6', class: 'muted', text: 'No deals behind this number.' })));
  $('moreDeals').hidden = drillShown >= drillRows.length;
}

// ---------- panels ----------
let lastFocus = null;
function openPanel(id) {
  lastFocus = document.activeElement;
  const p = $(id);
  p.classList.add('open');
  p.setAttribute('aria-hidden', 'false');
  p.querySelector('[data-close]').focus();
}
function closePanels() {
  document.querySelectorAll('.drawer.open').forEach((p) => { p.classList.remove('open'); p.setAttribute('aria-hidden', 'true'); });
  lastFocus?.focus?.();
}
document.querySelectorAll('.drawer').forEach((p) => {
  p.addEventListener('click', (e) => { if (e.target === p || e.target.closest('[data-close]')) closePanels(); });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanels(); });
$('moreDeals').addEventListener('click', appendDrill);

// ---------- settings ----------
$('openSettings').addEventListener('click', async () => {
  $('settingsStatus').textContent = '';
  try { state.meta = await api('/api/meta'); } catch { /* keep the last copy */ }
  const plans = state.meta?.plans || {};
  $('planInputs').replaceChildren(...(state.meta?.users || []).map((u) => el('label', {},
    el('span', { text: u.name }),
    el('input', { type: 'number', min: '0', step: '1', inputmode: 'decimal', name: String(u.id), value: plans[u.id] ?? '', placeholder: 'No plan' }))));
  openPanel('settings');
});
$('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const plans = {};
  for (const input of $('planInputs').querySelectorAll('input')) plans[input.name] = input.value === '' ? null : Number(input.value);
  $('settingsStatus').textContent = 'Saving…';
  try {
    await api('/api/plans', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plans }) });
    $('settingsStatus').textContent = 'Saved';
    closePanels();
    load();
  } catch (err) {
    $('settingsStatus').textContent = err.message;
  }
});

// ---------- filters ----------
const isoDay = (dt) => new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('[data-preset]').forEach((x) => x.classList.toggle('on', x === b));
  const custom = b.dataset.preset === 'custom';
  $('customRange').hidden = !custom;
  if (custom) {
    if (!$('fromDate').value) { const n = new Date(); $('fromDate').value = isoDay(new Date(n.getFullYear(), n.getMonth(), 1)); $('toDate').value = isoDay(n); }
    return;
  }
  state.preset = b.dataset.preset;
  load();
}));
$('applyRange').addEventListener('click', () => {
  const from = $('fromDate').value;
  const to = $('toDate').value;
  if (!from || !to || to < from) { $('error').textContent = 'Choose a valid date range (the end must not be before the start).'; $('error').hidden = false; return; }
  Object.assign(state, { preset: 'custom', from, to });
  load();
});
$('funnel').addEventListener('change', (e) => { state.category = e.target.value; load(); });
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
  state.funnelMode = b.dataset.mode;
  if (state.data && !state.data.empty) renderFunnel(state.data);
}));
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (state.data && !state.data.empty) renderChart(state.data); }, 150);
});

loadMeta().catch((err) => { $('error').textContent = `Could not load funnels: ${err.message}`; $('error').hidden = false; }).finally(load);
