// Pure dashboard computation from a set of deals. No I/O, so it is unit-testable.
import { DAY, localDayKey, localDayStart } from './period.js';

export const AVG_DAYS_PER_MONTH = 30.4375;
export const LAGGARD_THRESHOLD = 0.9; // below 90% of plan-to-date = behind

const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const ts = (v) => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};

export function stageDirectoryId(categoryId) {
  return Number(categoryId) === 0 ? 'DEAL_STAGE' : `DEAL_STAGE_${Number(categoryId)}`;
}

/**
 * @param {object} input
 * @param {object[]} input.deals        deals (any superset; filtered here)
 * @param {{from:number,to:number,tz:number,label:string}} input.period
 * @param {number|null} input.categoryId funnel filter, null = all funnels
 * @param {{id:number,name:string}[]} input.categories  includes id 0 (main funnel)
 * @param {Record<string, object[]>} input.stagesByCategory  categoryId -> statuses
 * @param {{id:number,name?:string,lastName?:string}[]} input.users
 * @param {Record<string, number>} input.plans  userId -> monthly plan
 * @param {number} [input.now]
 */
export function computeDashboard({
  deals = [], period, categoryId = null, categories = [], stagesByCategory = {}, users = [], plans = {}, now = Date.now(),
}) {
  const { from, to, tz = 0 } = period;
  const inRange = (t) => t !== null && t >= from && t <= to;
  const inFunnel = (d) => categoryId === null || Number(d.categoryId ?? 0) === categoryId;

  // Stage lookup per funnel: statusId -> stage
  const stageMap = new Map();
  for (const [cat, stages] of Object.entries(stagesByCategory)) {
    const m = new Map();
    for (const s of stages || []) m.set(s.statusId, s);
    stageMap.set(Number(cat), m);
  }
  const stageOf = (d) => stageMap.get(Number(d.categoryId ?? 0))?.get(d.stageId) || null;
  const semanticsOf = (d) => {
    if (d.stageSemanticId) return d.stageSemanticId;
    const s = stageOf(d);
    return s?.semantics || (s?.extra?.SEMANTICS === 'success' ? 'S' : null);
  };
  const isWon = (d) => d.isWon === true || semanticsOf(d) === 'S';
  const isClosed = (d) => d.closed === true || d.closed === 'Y' || ['S', 'F'].includes(semanticsOf(d));

  const unique = new Map();
  for (const d of deals) if (d && d.id !== undefined) unique.set(d.id, d);
  const all = [...unique.values()].filter(inFunnel);

  // Cohort: deals created in the period. Revenue: won deals closed in the period.
  const cohort = all.filter((d) => inRange(ts(d.createdAt)));
  const revenueDeals = all.filter((d) => isWon(d) && isClosed(d) && inRange(ts(d.closedAt) ?? ts(d.updatedAt)));
  const wonInCohort = cohort.filter(isWon);
  const openInCohort = cohort.filter((d) => !isClosed(d));

  const sum = (list) => list.reduce((a, d) => a + num(d.amount), 0);
  const revenue = sum(revenueDeals);

  const currencies = {};
  for (const d of [...cohort, ...revenueDeals]) {
    const c = d.currency || d.currencyId;
    if (c) currencies[c] = (currencies[c] || 0) + 1;
  }
  const currency = Object.entries(currencies).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  const kpis = {
    openAmount: { value: sum(openInCohort), count: openInCohort.length, dealIds: openInCohort.map((d) => d.id) },
    revenue: { value: revenue, count: revenueDeals.length, dealIds: revenueDeals.map((d) => d.id) },
    conversion: {
      value: cohort.length ? wonInCohort.length / cohort.length : null,
      won: wonInCohort.length, total: cohort.length, dealIds: wonInCohort.map((d) => d.id),
    },
    avgCheck: { value: revenueDeals.length ? revenue / revenueDeals.length : null, count: revenueDeals.length, dealIds: revenueDeals.map((d) => d.id) },
  };

  // Funnel: cohort deals by current stage, per funnel in scope, in stage order.
  const catsInScope = categories
    .filter((c) => categoryId === null || Number(c.id) === categoryId)
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.id - b.id);
  const funnel = catsInScope.map((cat) => {
    const stages = [...(stagesByCategory[cat.id] || [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    const rows = stages.map((s) => ({
      statusId: s.statusId, name: s.name, color: s.color || null,
      semantics: s.semantics || (s.extra?.SEMANTICS === 'success' ? 'S' : null), count: 0, amount: 0, dealIds: [],
    }));
    const byId = new Map(rows.map((r) => [r.statusId, r]));
    for (const d of cohort) {
      if (Number(d.categoryId ?? 0) !== Number(cat.id)) continue;
      let row = byId.get(d.stageId);
      if (!row) {
        row = { statusId: d.stageId, name: `Unknown stage (${d.stageId})`, color: null, semantics: null, count: 0, amount: 0, dealIds: [] };
        byId.set(d.stageId, row);
        rows.push(row);
      }
      row.count += 1;
      row.amount += num(d.amount);
      row.dealIds.push(d.id);
    }
    return { categoryId: Number(cat.id), name: cat.name, stages: rows };
  });

  // Plan vs fact. Monthly plans are prorated to the elapsed part of the period.
  const planEnd = Math.min(to, Math.max(now, from));
  const planDays = Math.max(0, (planEnd - from + 1) / DAY);
  const userName = (u) => [u.name, u.lastName].filter(Boolean).join(' ') || `User #${u.id}`;
  const reps = new Map();
  for (const u of users) reps.set(Number(u.id), { id: Number(u.id), name: userName(u), fact: 0, dealIds: [] });
  for (const d of revenueDeals) {
    const id = Number(d.assignedById);
    if (!reps.has(id)) reps.set(id, { id, name: `User #${id}`, fact: 0, dealIds: [] });
    const r = reps.get(id);
    r.fact += num(d.amount);
    r.dealIds.push(d.id);
  }
  const repRows = [...reps.values()].map((r) => {
    const monthly = num(plans[r.id]);
    const plan = monthly > 0 ? (monthly * planDays) / AVG_DAYS_PER_MONTH : 0;
    const pct = plan > 0 ? r.fact / plan : null;
    return { ...r, monthlyPlan: monthly, plan, pct, laggard: pct !== null && pct < LAGGARD_THRESHOLD };
  }).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || b.fact - a.fact || a.name.localeCompare(b.name));

  // Daily revenue (by close date, viewer's local day) with running total.
  const chartEnd = Math.min(to, localDayStart(Math.max(now, from), tz) + DAY - 1);
  const days = [];
  const index = new Map();
  for (let t = from; t <= chartEnd; t += DAY) {
    const key = localDayKey(t, tz);
    if (index.has(key)) continue;
    index.set(key, days.length);
    days.push({ date: key, revenue: 0, cumulative: 0 });
  }
  for (const d of revenueDeals) {
    const i = index.get(localDayKey(ts(d.closedAt) ?? ts(d.updatedAt), tz));
    if (i !== undefined) days[i].revenue += num(d.amount);
  }
  let running = 0;
  for (const day of days) day.cumulative = running += day.revenue;

  // Deal rows for drill-down (only the ones referenced by a number on screen).
  const usersById = new Map(repRows.map((r) => [r.id, r.name]));
  const referenced = new Map();
  for (const d of [...cohort, ...revenueDeals]) {
    const s = stageOf(d);
    referenced.set(d.id, {
      id: d.id, title: d.title || `Deal #${d.id}`, amount: num(d.amount), currency: d.currency || d.currencyId || currency,
      stage: s?.name || d.stageId || '', categoryId: Number(d.categoryId ?? 0), assignedById: Number(d.assignedById),
      rep: usersById.get(Number(d.assignedById)) || `User #${d.assignedById}`, createdAt: d.createdAt || null, closedAt: d.closedAt || null,
      won: isWon(d), closed: isClosed(d),
    });
  }

  const factTotal = repRows.reduce((a, r) => a + r.fact, 0);
  return {
    period: { from: new Date(from).toISOString(), to: new Date(to).toISOString(), label: period.label },
    categoryId, currency, empty: cohort.length === 0 && revenueDeals.length === 0,
    kpis, funnel, reps: repRows, chart: days, deals: [...referenced.values()],
    checks: { factTotal, revenue, factMatchesRevenue: Math.abs(factTotal - revenue) < 0.005 },
  };
}
