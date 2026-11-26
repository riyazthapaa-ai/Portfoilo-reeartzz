import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDashboard, AVG_DAYS_PER_MONTH } from '../lib/aggregate.js';
import { categories, stagesByCategory, users, period, now, deals } from './fixtures.js';

const base = { categories, stagesByCategory, users, period, now };

test('computes KPIs, funnel and plan/fact from a deal fixture', () => {
  const plans = { 1: 2000, 2: 10000 };
  const r = computeDashboard({ ...base, deals, plans, categoryId: null });
  // cohort = deals 1,2,3,4,6 (5 created in October)
  assert.equal(r.kpis.openAmount.value, 1500);
  assert.equal(r.kpis.openAmount.count, 2);
  assert.equal(r.kpis.revenue.value, 2000 + 4000 + 700);
  assert.equal(r.kpis.revenue.count, 3);
  assert.equal(r.kpis.conversion.won, 2);
  assert.equal(r.kpis.conversion.total, 5);
  assert.equal(r.kpis.conversion.value, 0.4);
  assert.equal(r.kpis.avgCheck.value, 6700 / 3);
  assert.equal(r.currency, 'USD');
  assert.equal(r.empty, false);

  const general = r.funnel.find((g) => g.categoryId === 0);
  assert.deepEqual(general.stages.map((s) => [s.statusId, s.count, s.amount]),
    [['NEW', 1, 1000], ['EXECUTING', 1, 500], ['WON', 1, 2000], ['LOSE', 1, 300]]);
  assert.deepEqual(r.funnel.find((g) => g.categoryId === 3).stages.find((s) => s.statusId === 'C3:WON').dealIds, [6]);

  const anna = r.reps.find((x) => x.id === 1);
  const bob = r.reps.find((x) => x.id === 2);
  const cleo = r.reps.find((x) => x.id === 3);
  assert.equal(anna.fact, 2000);
  assert.equal(bob.fact, 4000);
  assert.equal(cleo.fact, 700);
  assert.ok(Math.abs(anna.plan - (2000 * 30) / AVG_DAYS_PER_MONTH) < 1e-6);
  assert.ok(anna.pct > 1); // 2000 of ~1971 plan
  assert.equal(anna.laggard, false);
  assert.equal(cleo.pct, null);
  assert.equal(bob.laggard, true); // 4000 of ~9856
  assert.deepEqual(r.reps.map((x) => x.id), [1, 2, 3]); // sorted by completion %, no plan last

  // Sum of per-rep fact equals total revenue.
  assert.equal(r.checks.factTotal, r.kpis.revenue.value);
  assert.equal(r.checks.factMatchesRevenue, true);

  // Daily chart: 30 days, running total ends at revenue.
  assert.equal(r.chart.length, 30);
  assert.equal(r.chart.find((d) => d.date === '2026-11-15').revenue, 4000);
  assert.equal(r.chart.at(-1).cumulative, 6700);

  // Drill-down rows exist for every referenced id.
  const ids = new Set(r.deals.map((d) => d.id));
  for (const id of [...r.kpis.revenue.dealIds, ...r.kpis.openAmount.dealIds]) assert.ok(ids.has(id));
});

test('funnel filter restricts every block', () => {
  const r = computeDashboard({ ...base, deals, plans: {}, categoryId: 3 });
  assert.equal(r.kpis.revenue.value, 700);
  assert.equal(r.kpis.conversion.total, 1);
  assert.equal(r.funnel.length, 1);
  assert.equal(r.checks.factTotal, 700);
  assert.equal(r.chart.at(-1).cumulative, 700);
});

test('does not crash on an empty set and flags the empty state', () => {
  const r = computeDashboard({ ...base, deals: [], plans: { 1: 1000 }, categoryId: null });
  assert.equal(r.empty, true);
  assert.equal(r.kpis.revenue.value, 0);
  assert.equal(r.kpis.conversion.value, null);
  assert.equal(r.kpis.avgCheck.value, null);
  assert.equal(r.chart.length, 30);
  assert.equal(r.reps.find((x) => x.id === 1).pct, 0);
  const minimal = computeDashboard({ period });
  assert.equal(minimal.empty, true);
  assert.deepEqual(minimal.funnel, []);
});

test('deal on the first and last millisecond of the range lands in the period', () => {
  const edge = [
    { id: 10, amount: 1, stageId: 'NEW', categoryId: 0, assignedById: 1, createdAt: '2026-11-01T00:00:00.000Z' },
    { id: 11, amount: 1, stageId: 'NEW', categoryId: 0, assignedById: 1, createdAt: '2026-11-30T23:59:59.999Z' },
    { id: 12, amount: 1, stageId: 'NEW', categoryId: 0, assignedById: 1, createdAt: '2026-10-31T23:59:59.999Z' },
    { id: 13, amount: 1, stageId: 'NEW', categoryId: 0, assignedById: 1, createdAt: '2026-12-01T00:00:00.000Z' },
    { id: 14, amount: 5, stageId: 'WON', stageSemanticId: 'S', closed: true, categoryId: 0, assignedById: 1, createdAt: '2026-10-01T00:00:00Z', closedAt: '2026-11-30T23:59:59.999Z' },
    { id: 15, amount: 7, stageId: 'WON', stageSemanticId: 'S', closed: true, categoryId: 0, assignedById: 1, createdAt: '2026-10-01T00:00:00Z', closedAt: '2026-12-01T00:00:00.000Z' },
  ];
  const r = computeDashboard({ ...base, deals: edge, plans: {}, categoryId: null });
  assert.deepEqual(r.kpis.openAmount.dealIds.sort(), [10, 11]);
  assert.deepEqual(r.kpis.revenue.dealIds, [14]);
  assert.equal(r.chart.at(-1).date, '2026-11-30');
  assert.equal(r.chart.at(-1).revenue, 5);
});
