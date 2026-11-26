import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTasks } from '../lib/tasks.js';

const departments = [{ id: 1, name: 'Company' }, { id: 2, name: 'Sales' }, { id: 3, name: 'Support' }, { id: 4, name: 'Legal' }];
const users = [
  { id: 10, name: 'Ann', departmentId: [2] },
  { id: 11, name: 'Ben', departmentId: [3] },
  { id: 12, name: 'Cy', departmentId: [2, 3] }, // in two departments
  { id: 13, name: 'Dee' }, // no department
];
const period = { from: Date.parse('2026-11-01T00:00:00.000Z'), to: Date.parse('2026-11-30T23:59:59.999Z'), label: 'Nov' };
const now = Date.parse('2026-11-20T12:00:00Z');
const t = (id, responsibleId, status, o = {}) => ({ id, title: `T${id}`, responsibleId, status, createdDate: '2026-11-05T09:00:00Z', ...o });
const tasks = [
  t(1, 10, 5, { deadline: '2026-11-10T00:00:00Z', closedDate: '2026-11-09T00:00:00Z' }), // done on time
  t(2, 10, 5, { deadline: '2026-11-10T00:00:00Z', closedDate: '2026-11-12T00:00:00Z' }), // done late
  t(3, 10, 3, { deadline: '2026-11-15T00:00:00Z' }), // overdue
  t(4, 11, 5),
  t(5, 11, 2, { deadline: '2026-11-25T00:00:00Z' }), // open, not overdue
  t(6, 11, 6, { closedDate: '2026-11-08T00:00:00Z' }), // deferred: excluded from rate
  t(7, 12, 5),
  t(8, 13, 4), // awaiting control, no department
  t(9, 10, 5, { createdDate: '2026-10-31T23:59:59.999Z' }), // before the period
  t(10, 11, 5, { createdDate: '2026-11-30T23:59:59.999Z' }), // last ms: included
];

test('completion rate per department and team', () => {
  const r = computeTasks({ tasks, period, departments, users, now });
  assert.equal(r.empty, false);
  assert.equal(r.team.total, 9);
  assert.equal(r.team.excluded, 1);
  assert.equal(r.team.counted, 8);
  assert.equal(r.team.completed, 5);
  assert.equal(r.team.rate, 5 / 8);
  assert.equal(r.team.overdue, 1);
  assert.equal(r.team.awaiting, 1);
  assert.equal(r.team.onTimeRate, 4 / 5); // only task 2 was late

  const sales = r.departments.find((d) => d.name === 'Sales');
  assert.deepEqual([sales.total, sales.completed, sales.counted, sales.overdue, sales.members], [4, 3, 4, 1, 2]);
  assert.equal(sales.rate, 0.75);
  const support = r.departments.find((d) => d.name === 'Support');
  assert.deepEqual([support.total, support.counted, support.completed], [5, 4, 3]); // tasks 4,5,6,7,10; 6 deferred
  assert.equal(r.departments.find((d) => d.name === 'No department').total, 1);
  const legal = r.departments.find((d) => d.name === 'Legal');
  assert.equal(legal.total, 0);
  assert.equal(legal.rate, null);
  assert.equal(r.departments.at(-1).name === 'Legal' || r.departments.at(-1).name === 'Company', true); // empty ones last

  assert.equal(r.tasks.find((x) => x.id === 3).overdue, true);
  assert.equal(r.tasks.find((x) => x.id === 2).late, true);
  assert.equal(r.tasks.find((x) => x.id === 5).overdue, false);
});

test('empty set', () => {
  const r = computeTasks({ tasks: [], period, departments, users, now });
  assert.equal(r.empty, true);
  assert.equal(r.team.rate, null);
  assert.equal(r.departments.length, 4);
});
