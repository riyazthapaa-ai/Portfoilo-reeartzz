import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLeads, resolveRep } from '../lib/leads.js';

const statuses = [
  { statusId: 'NEW', name: 'Unassigned', sort: 10 }, { statusId: 'IN_PROCESS', name: 'In Progress', sort: 20 },
  { statusId: 'CONVERTED', name: 'Good Lead', sort: 40, semantics: 'S' }, { statusId: 'JUNK', name: 'Junk Lead', sort: 50, semantics: 'F' },
];
const sources = [{ statusId: 'WEB', name: 'Website' }, { statusId: 'CALL', name: 'Call' }];
const users = [{ id: 1, name: 'Lex' }, { id: 7, name: 'Alex', lastName: 'Morgan' }];
const period = { from: Date.parse('2026-11-23T00:00:00.000Z'), to: Date.parse('2026-11-29T23:59:59.999Z'), label: 'This week' };
const lead = (id, o) => ({ id, title: `Lead ${id}`, currencyId: 'USD', ...o });
const leads = [
  lead(1, { assignedById: 7, stageId: 'NEW', sourceId: 'WEB', opportunity: 1000, createdTime: '2026-11-23T00:00:00.000Z' }),
  lead(2, { assignedById: 7, stageId: 'IN_PROCESS', sourceId: 'WEB', opportunity: 500, createdTime: '2026-11-25T10:00:00Z' }),
  lead(3, { assignedById: 7, stageId: 'JUNK', sourceId: 'CALL', opportunity: 0, createdTime: '2026-11-29T23:59:59.999Z' }),
  lead(4, { assignedById: 7, stageId: 'NEW', sourceId: 'WEB', opportunity: 900, createdTime: '2026-11-22T23:59:59.999Z' }), // before
  lead(5, { assignedById: 1, stageId: 'CONVERTED', opportunity: 300, createdTime: '2026-11-24T10:00:00Z' }), // other rep, no source
];

test('defaults to the rep named Alex, else the first user', () => {
  assert.equal(resolveRep(undefined, users), 7);
  assert.equal(resolveRep('', [{ id: 1, name: 'Lex' }]), 1);
  assert.equal(resolveRep('1', users), 1);
  assert.equal(resolveRep('all', users), null);
});

test('counts one rep\'s leads in the period by status and source', () => {
  const r = computeLeads({ leads, period, repId: 7, statuses, sources, users });
  assert.equal(r.rep.name, 'Alex Morgan');
  assert.equal(r.kpis.total, 3);
  assert.equal(r.kpis.value, 1500);
  assert.equal(r.kpis.active, 2);
  assert.equal(r.kpis.junk, 1);
  assert.deepEqual(r.byStatus.map((s) => [s.id, s.count]), [['NEW', 1], ['IN_PROCESS', 1], ['CONVERTED', 0], ['JUNK', 1]]);
  assert.deepEqual(r.bySource.map((s) => [s.name, s.count]), [['Website', 2], ['Call', 1]]);
  assert.deepEqual(r.leads.map((l) => l.id), [3, 2, 1]); // newest first; boundary leads included, lead 4 excluded
});

test('all reps and empty set', () => {
  const all = computeLeads({ leads, period, repId: null, statuses, sources, users });
  assert.equal(all.kpis.total, 4);
  assert.equal(all.kpis.converted, 1);
  assert.equal(all.bySource.find((s) => s.id === 'NONE').name, 'No source');
  const none = computeLeads({ leads: [], period, repId: 7, statuses, sources, users });
  assert.equal(none.empty, true);
  assert.equal(none.kpis.total, 0);
});
