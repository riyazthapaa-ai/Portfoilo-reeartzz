export const categories = [{ id: 0, name: 'General', sort: -1 }, { id: 3, name: 'Wholesale', sort: 10 }];
const st = (statusId, name, sort, semantics = null) => ({ statusId, name, sort, semantics, color: '#39A8EF' });
export const stagesByCategory = {
  0: [st('NEW', 'New', 10), st('EXECUTING', 'In progress', 40), st('WON', 'Deal won', 60, 'S'), st('LOSE', 'Deal lost', 70, 'F')],
  3: [st('C3:NEW', 'New', 10), st('C3:WON', 'Won', 60, 'S'), st('C3:LOSE', 'Lost', 70, 'F')],
};
export const users = [{ id: 1, name: 'Anna', lastName: 'Lee' }, { id: 2, name: 'Bob', lastName: null }, { id: 3, name: 'Cleo' }];
// Period: Nov 1–30 2026, UTC
export const period = { from: Date.parse('2026-11-01T00:00:00.000Z'), to: Date.parse('2026-11-30T23:59:59.999Z'), tz: 0, label: 'Nov' };
export const now = Date.parse('2026-12-05T00:00:00Z'); // period fully elapsed
const deal = (id, o) => ({ id, title: `Deal ${id}`, categoryId: 0, currency: 'USD', closed: false, ...o });
export const deals = [
  deal(1, { amount: 1000, stageId: 'NEW', assignedById: 1, createdAt: '2026-11-02T10:00:00Z' }),
  deal(2, { amount: 500, stageId: 'EXECUTING', assignedById: 2, createdAt: '2026-11-03T10:00:00Z' }),
  deal(3, { amount: 2000, stageId: 'WON', stageSemanticId: 'S', closed: true, isWon: true, assignedById: 1, createdAt: '2026-11-04T10:00:00Z', closedAt: '2026-11-10T09:00:00Z' }),
  deal(4, { amount: 300, stageId: 'LOSE', stageSemanticId: 'F', closed: true, assignedById: 2, createdAt: '2026-11-05T10:00:00Z', closedAt: '2026-11-06T09:00:00Z' }),
  // created before the period, won inside it: counts for revenue, not for the cohort
  deal(5, { amount: 4000, stageId: 'WON', stageSemanticId: 'S', closed: true, assignedById: 2, createdAt: '2026-10-20T10:00:00Z', closedAt: '2026-11-15T12:00:00Z' }),
  // other funnel
  deal(6, { amount: 700, categoryId: 3, stageId: 'C3:WON', stageSemanticId: 'S', closed: true, assignedById: 3, createdAt: '2026-11-07T10:00:00Z', closedAt: '2026-11-08T10:00:00Z' }),
  // duplicate row (appears in both created and closed queries)
  deal(3, { amount: 2000, stageId: 'WON', stageSemanticId: 'S', closed: true, isWon: true, assignedById: 1, createdAt: '2026-11-04T10:00:00Z', closedAt: '2026-11-10T09:00:00Z' }),
];
