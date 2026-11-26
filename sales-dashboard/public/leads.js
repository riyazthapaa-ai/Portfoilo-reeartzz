// "Leads by rep" page. CRM strings are inserted with textContent only.

const $ = (id) => document.getElementById(id);
const tz = new Date().getTimezoneOffset();
const params = new URLSearchParams(location.search);
const state = { preset: params.get('preset') || 'week', from: '', to: '', rep: params.get('rep') || '', data: null, filter: null };
let seq = 0;

function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined) n.append(c);
  return n;
}
const safeColor = (c) => (c && /^#[0-9a-f]{3,8}$/i.test(c) ? c : 'var(--accent)');
function money(v) {
  const cur = state.data?.currency;
  try {
    if (cur && /^[A-Z]{3}$/.test(cur)) return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(v);
  } catch { /* unknown code */ }
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(v);
}
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

const tip = $('tooltip');
function bindTip(node, text) {
  node.addEventListener('mouseenter', (e) => { tip.textContent = text; tip.hidden = false; move(e); });
  node.addEventListener('mousemove', move);
  node.addEventListener('mouseleave', () => { tip.hidden = true; });
}
function move(e) {
  tip.style.left = `${Math.max(8, Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8))}px`;
  tip.style.top = `${Math.max(8, Math.min(e.clientY + 14, innerHeight - tip.offsetHeight - 8))}px`;
}

async function api(path) {
  const res = await fetch(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

async function init() {
  const meta = await api('/api/meta');
  const sel = $('rep');
  sel.append(el('option', { value: 'all', text: 'All reps' }), ...meta.users.map((u) => el('option', { value: String(u.id), text: u.name })));
  document.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('on', b.dataset.preset === state.preset));
}

async function load() {
  const my = ++seq;
  const q = new URLSearchParams({ preset: state.preset, tz: String(tz) });
  if (state.rep) q.set('rep', state.rep);
  if (state.preset === 'custom') { q.set('from', state.from); q.set('to', state.to); }
  document.body.classList.add('loading');
  try {
    const data = await api(`/api/leads?${q}`);
    if (my !== seq) return;
    state.data = data;
    state.filter = null;
    $('rep').value = data.rep.id === null ? 'all' : String(data.rep.id);
    $('error').hidden = true;
    render();
  } catch (err) {
    if (my !== seq) return;
    $('error').textContent = `Could not load leads: ${err.message}`;
    $('error').hidden = false;
  } finally {
    if (my === seq) document.body.classList.remove('loading');
  }
}

function render() {
  const d = state.data;
  $('periodLabel').textContent = d.period.label;
  $('repName').textContent = d.rep.id === null ? 'All reps' : `Leads handled by ${d.rep.name}`;
  $('repSub').textContent = `${d.period.label} · ${d.kpis.total} lead${d.kpis.total === 1 ? '' : 's'}`;
  $('avatar').textContent = d.rep.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  const k = d.kpis;
  const cards = [
    ['Leads', String(k.total), `${d.period.label} · created and assigned`, 'Leads created in the period and assigned to this rep.'],
    ['Potential value', money(k.value), 'Sum of lead amounts', 'Sum of the "amount" field on these leads.'],
    ['In work', String(k.active), 'Not yet converted or junked', 'Leads in an open status: Unassigned, In Progress or Processed.'],
    ['Junk', String(k.junk), k.total ? `${Math.round((k.junk / k.total) * 100)}% of leads` : '—', 'Leads marked as junk in the period.'],
  ];
  $('kpis').replaceChildren(...cards.map(([label, value, sub, help]) => {
    const info = el('span', { class: 'info', text: 'i', 'aria-label': help });
    bindTip(info, help);
    return el('div', { class: 'kpi' }, el('div', { class: 'label' }, el('span', { text: label }), info),
      el('div', { class: 'value', text: value }), el('div', { class: 'sub', text: sub }));
  }));

  $('empty').hidden = !d.empty;
  $('content').hidden = d.empty;
  if (d.empty) {
    $('emptyRep').textContent = d.rep.name;
    $('emptyPeriod').textContent = d.period.label.toLowerCase();
    return;
  }
  renderBars('statusBody', d.byStatus, 'status');
  renderBars('sourceBody', d.bySource, 'source');
  renderList();
}

function renderBars(target, rows, kind) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  $(target).replaceChildren(...rows.map((r) => {
    const fill = el('div', { class: 'fill' });
    fill.style.width = `${(r.count / max) * 100}%`;
    fill.style.background = kind === 'status' ? safeColor(r.color) : 'var(--accent)';
    const active = state.filter && state.filter.kind === kind && state.filter.id === r.id;
    const b = el('button', {
      type: 'button', class: `stage${r.count ? '' : ' zero'}${active ? ' active' : ''}`, disabled: !r.count,
      onclick: () => { state.filter = active ? null : { kind, id: r.id, name: r.name }; renderBars('statusBody', state.data.byStatus, 'status'); renderBars('sourceBody', state.data.bySource, 'source'); renderList(); },
    }, el('span', { class: 'name', text: r.name }), el('div', { class: 'track' }, fill), el('span', { class: 'num', text: String(r.count) }));
    return b;
  }));
}

function renderList() {
  const d = state.data;
  const f = state.filter;
  const rows = d.leads.filter((l) => !f || (f.kind === 'status' ? l.statusId === f.id : l.sourceId === f.id));
  $('listCount').textContent = f ? `${rows.length} of ${d.leads.length} · ${f.name}` : `${rows.length} leads`;
  $('clearFilter').hidden = !f;
  $('leadsBody').replaceChildren(...rows.map((l) => {
    const name = [l.contact, l.company].filter(Boolean).join(' · ');
    const title = d.portal
      ? el('a', { href: `https://${d.portal}/crm/lead/details/${encodeURIComponent(l.id)}/`, target: '_blank', rel: 'noopener', text: name || l.title })
      : el('span', { text: name || l.title });
    const dot = el('i');
    dot.style.background = safeColor(l.statusColor);
    return el('tr', {},
      el('td', {}, title, el('div', { class: 'sub', text: l.title.replace(/^\[DEMO\]\s*/, '') })),
      el('td', {}, el('span', { class: 'pill' }, dot, l.status)),
      el('td', { text: l.source }),
      el('td', { class: 'num', text: money(l.amount) }),
      el('td', { text: when(l.createdAt) }));
  }));
}

$('clearFilter').addEventListener('click', () => { state.filter = null; render(); });
$('rep').addEventListener('change', (e) => { state.rep = e.target.value; load(); });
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
  if (!from || !to || to < from) { $('error').textContent = 'Choose a valid date range.'; $('error').hidden = false; return; }
  Object.assign(state, { preset: 'custom', from, to });
  load();
});

init().catch((err) => { $('error').textContent = `Could not load reps: ${err.message}`; $('error').hidden = false; }).finally(load);
