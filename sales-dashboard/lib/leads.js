// Pure "leads handled by a rep" computation. No I/O, unit-tested.

const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const ts = (v) => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? null : t;
};
export const userName = (u) => [u?.name, u?.lastName].filter(Boolean).join(' ') || (u ? `User #${u.id}` : 'Unknown');

/**
 * Picks the rep to show: an explicit numeric id, "all", or by default the user named
 * "Alex" when one exists, else the first active user.
 */
export function resolveRep(raw, users) {
  if (raw === 'all') return null;
  if (raw !== undefined && raw !== null && raw !== '') return Number(raw);
  const alex = users.find((u) => /^alex(ander)?$/i.test(String(u.name || '').trim()));
  return Number((alex || users[0])?.id ?? NaN) || null;
}

/**
 * @param {object} input
 * @param {object[]} input.leads  leads (any superset; filtered here)
 * @param {{from:number,to:number,label:string}} input.period
 * @param {number|null} input.repId  null = all reps
 * @param {object[]} input.statuses  STATUS directory (statusId, name, sort, semantics, color)
 * @param {object[]} input.sources   SOURCE directory (statusId, name)
 * @param {object[]} input.users
 */
export function computeLeads({ leads = [], period, repId = null, statuses = [], sources = [], users = [] }) {
  const { from, to } = period;
  const statusById = new Map(statuses.map((s) => [s.statusId, s]));
  const sourceById = new Map(sources.map((s) => [s.statusId, s]));
  const usersById = new Map(users.map((u) => [Number(u.id), u]));

  const unique = new Map();
  for (const l of leads) if (l && l.id !== undefined) unique.set(l.id, l);
  const list = [...unique.values()].filter((l) => {
    const t = ts(l.createdTime ?? l.createdAt);
    return t !== null && t >= from && t <= to && (repId === null || Number(l.assignedById) === repId);
  });

  const statusOf = (l) => l.stageId ?? l.statusId;
  const semantics = (l) => statusById.get(statusOf(l))?.semantics || null;

  const byStatus = [...statuses].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)).map((s) => ({
    id: s.statusId, name: s.name, color: s.color || null, semantics: s.semantics || null, count: 0, amount: 0, leadIds: [],
  }));
  const statusRow = new Map(byStatus.map((r) => [r.id, r]));
  const sourceRow = new Map();
  for (const l of list) {
    const sid = statusOf(l);
    let row = statusRow.get(sid);
    if (!row) {
      row = { id: sid, name: `Unknown (${sid})`, color: null, semantics: null, count: 0, amount: 0, leadIds: [] };
      statusRow.set(sid, row);
      byStatus.push(row);
    }
    row.count += 1;
    row.amount += num(l.opportunity ?? l.amount);
    row.leadIds.push(l.id);

    const src = l.sourceId || 'NONE';
    if (!sourceRow.has(src)) sourceRow.set(src, { id: src, name: sourceById.get(src)?.name || (src === 'NONE' ? 'No source' : src), count: 0, leadIds: [] });
    const s = sourceRow.get(src);
    s.count += 1;
    s.leadIds.push(l.id);
  }

  const active = list.filter((l) => !semantics(l));
  const converted = list.filter((l) => semantics(l) === 'S');
  const junk = list.filter((l) => semantics(l) === 'F');
  const currency = list.find((l) => l.currencyId || l.currency)?.currencyId || list.find((l) => l.currency)?.currency || null;

  const rows = list
    .sort((a, b) => ts(b.createdTime ?? b.createdAt) - ts(a.createdTime ?? a.createdAt))
    .map((l) => ({
      id: l.id,
      title: l.title || `Lead #${l.id}`,
      contact: [l.name, l.lastName].filter(Boolean).join(' ') || null,
      company: l.companyTitle || null,
      status: statusById.get(statusOf(l))?.name || statusOf(l) || '',
      statusId: statusOf(l),
      statusColor: statusById.get(statusOf(l))?.color || null,
      source: sourceRow.get(l.sourceId || 'NONE')?.name || '',
      sourceId: l.sourceId || 'NONE',
      amount: num(l.opportunity ?? l.amount),
      currency: l.currencyId || l.currency || currency,
      rep: userName(usersById.get(Number(l.assignedById)) || { id: l.assignedById }),
      createdAt: l.createdTime ?? l.createdAt ?? null,
    }));

  return {
    period: { from: new Date(from).toISOString(), to: new Date(to).toISOString(), label: period.label },
    rep: repId === null ? { id: null, name: 'All reps' } : { id: repId, name: userName(usersById.get(repId) || { id: repId }) },
    currency,
    empty: list.length === 0,
    kpis: {
      total: list.length,
      value: list.reduce((a, l) => a + num(l.opportunity ?? l.amount), 0),
      active: active.length,
      converted: converted.length,
      junk: junk.length,
    },
    byStatus,
    bySource: [...sourceRow.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    leads: rows,
  };
}
