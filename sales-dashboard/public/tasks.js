// "Task completion by department" page. CRM strings are inserted with textContent only.

const $ = (id) => document.getElementById(id);
const tz = new Date().getTimezoneOffset();
const state = { preset: new URLSearchParams(location.search).get('preset') || 'month', from: '', to: '', data: null, dept: undefined };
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
const pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
const level = (v) => (v === null ? '' : v >= 0.75 ? 'lvl-good' : v >= 0.5 ? 'lvl-mid' : 'lvl-bad');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '—');
const STATUS_COLOR = { 1: '#9aa5b1', 2: '#9aa5b1', 3: '#2fc6f6', 4: '#ffa900', 5: '#7bb41f', 6: '#828b95', 7: '#e5484d' };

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

async function load() {
  const my = ++seq;
  const q = new URLSearchParams({ preset: state.preset, tz: String(tz) });
  if (state.preset === 'custom') { q.set('from', state.from); q.set('to', state.to); }
  document.body.classList.add('loading');
  try {
    const res = await fetch(`/api/tasks?${q}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    if (my !== seq) return;
    state.data = data;
    state.dept = undefined;
    $('error').hidden = true;
    render();
  } catch (err) {
    if (my !== seq) return;
    $('error').textContent = `Could not load tasks: ${err.message}`;
    $('error').hidden = false;
  } finally {
    if (my === seq) document.body.classList.remove('loading');
  }
}

function render() {
  const d = state.data;
  const t = d.team;
  $('periodLabel').textContent = d.period.label;
  const cards = [
    ['Team completion rate', pct(t.rate), `${d.period.label} · ${t.completed} of ${t.counted} tasks`,
      `Completed ÷ tasks created in ${d.period.label.toLowerCase()}\n= ${t.completed} ÷ ${t.counted}.\nDeferred and declined tasks (${t.excluded}) are left out.`],
    ['Completed', String(t.completed), `${t.awaiting} awaiting control`, 'Tasks in the Completed status. "Awaiting control" tasks are done by the assignee but not yet approved, so they are not counted as completed.'],
    ['Overdue', String(t.overdue), `${t.open} still open`, 'Open tasks (new, pending or in progress) whose deadline has passed.'],
    ['On-time rate', pct(t.onTimeRate), 'Of completed tasks', 'Completed tasks closed on or before their deadline ÷ all completed tasks.'],
  ];
  $('kpis').replaceChildren(...cards.map(([label, value, sub, help]) => {
    const info = el('span', { class: 'info', text: 'i', 'aria-label': help });
    bindTip(info, help);
    return el('div', { class: 'kpi' }, el('div', { class: 'label' }, el('span', { text: label }), info),
      el('div', { class: 'value', text: value }), el('div', { class: 'sub', text: sub }));
  }));

  $('empty').hidden = !d.empty;
  $('content').hidden = d.empty;
  if (d.empty) { $('emptyPeriod').textContent = d.period.label.toLowerCase(); return; }

  const withTasks = d.departments.filter((x) => x.total > 0);
  $('singleNote').hidden = withTasks.length > 1;
  $('singleNote').textContent = withTasks.length === 1
    ? `All tasks in this period belong to one department (${withTasks[0].name}). Add employees to other departments in Bitrix24 to compare teams.`
    : '';
  renderDepts();
  renderList();
}

function renderDepts() {
  $('deptBody').replaceChildren(...state.data.departments.map((x) => {
    const fill = el('div', { class: `fill ${level(x.rate)}` });
    fill.style.width = `${Math.max(0, (x.rate ?? 0) * 100)}%`;
    const active = state.dept === x.id;
    const row = el('button', {
      type: 'button', class: `dept${active ? ' active' : ''}`, disabled: !x.total,
      onclick: () => { state.dept = active ? undefined : x.id; renderDepts(); renderList(); },
    },
    el('span', { class: 'name' }, el('b', { text: x.name }), el('span', { text: `${x.members} ${x.members === 1 ? 'person' : 'people'} · ${x.total} tasks` })),
    el('div', { class: 'track' }, fill),
    el('span', { class: 'rate', text: pct(x.rate) }),
    el('span', { class: 'meta', text: x.total ? `${x.completed} of ${x.counted}` : 'no tasks' }),
    el('span', { class: `od${x.overdue ? ' bad' : ''}`, text: x.overdue ? `${x.overdue} overdue` : '—' }));
    const people = x.people.map((p) => `${p.name}: ${pct(p.rate)} (${p.completed}/${p.counted})`).join('\n');
    bindTip(row, `${x.name}\nCompletion ${pct(x.rate)} · on time ${pct(x.onTimeRate)}${people ? `\n\n${people}` : ''}`);
    return row;
  }));
}

function renderList() {
  const d = state.data;
  const dept = state.dept === undefined ? null : d.departments.find((x) => x.id === state.dept);
  const ids = dept ? new Set(dept.taskIds) : null;
  const rows = d.tasks.filter((t) => !ids || ids.has(t.id));
  $('listTitle').textContent = dept ? `Tasks · ${dept.name}` : 'Tasks';
  $('listCount').textContent = `${rows.length} tasks`;
  $('clearFilter').hidden = !dept;
  $('taskBody').replaceChildren(...rows.map((t) => {
    const link = d.portal
      ? el('a', { href: `https://${d.portal}/company/personal/user/${encodeURIComponent(t.responsibleId)}/tasks/task/view/${encodeURIComponent(t.id)}/`, target: '_blank', rel: 'noopener', text: t.title.replace(/^\[DEMO\]\s*/, '') })
      : el('span', { text: t.title });
    const dot = el('i');
    dot.style.background = STATUS_COLOR[t.status] || 'var(--muted)';
    return el('tr', {},
      el('td', {}, link, t.overdue ? el('span', { class: 'flag overdue', text: 'Overdue' }) : null, t.late ? el('span', { class: 'flag late', text: 'Late' }) : null),
      el('td', { text: t.responsible }),
      el('td', {}, el('span', { class: 'pill' }, dot, t.statusLabel)),
      el('td', { text: day(t.deadline) }),
      el('td', { text: t.closedDate && (t.status === 5 || t.status === 6) ? day(t.closedDate) : '—' }));
  }));
}

$('clearFilter').addEventListener('click', () => { state.dept = undefined; renderDepts(); renderList(); });
const isoDay = (dt) => new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
document.querySelectorAll('[data-preset]').forEach((b) => {
  b.classList.toggle('on', b.dataset.preset === state.preset);
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-preset]').forEach((x) => x.classList.toggle('on', x === b));
    const custom = b.dataset.preset === 'custom';
    $('customRange').hidden = !custom;
    if (custom) {
      if (!$('fromDate').value) { const n = new Date(); $('fromDate').value = isoDay(new Date(n.getFullYear(), n.getMonth(), 1)); $('toDate').value = isoDay(n); }
      return;
    }
    state.preset = b.dataset.preset;
    load();
  });
});
$('applyRange').addEventListener('click', () => {
  const from = $('fromDate').value;
  const to = $('toDate').value;
  if (!from || !to || to < from) { $('error').textContent = 'Choose a valid date range.'; $('error').hidden = false; return; }
  Object.assign(state, { preset: 'custom', from, to });
  load();
});

load();
