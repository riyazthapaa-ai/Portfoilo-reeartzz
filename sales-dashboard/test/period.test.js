import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePeriod, parseCategory, InputError } from '../lib/period.js';
import { validatePlans } from '../lib/plans.js';

const now = Date.parse('2026-11-26T15:30:00Z'); // Thursday

test('presets resolve to inclusive local-day bounds', () => {
  const m = parsePeriod({ preset: 'month', tz: 0 }, now);
  assert.equal(new Date(m.from).toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(new Date(m.to).toISOString(), '2026-11-26T23:59:59.999Z');
  const w = parsePeriod({ preset: 'week', tz: 0 }, now);
  assert.equal(new Date(w.from).toISOString(), '2026-11-23T00:00:00.000Z'); // Monday
  const t = parsePeriod({ preset: 'today', tz: -180 }, now); // UTC+3
  assert.equal(new Date(t.from).toISOString(), '2026-11-25T21:00:00.000Z');
  assert.equal(new Date(t.to).toISOString(), '2026-11-26T20:59:59.999Z');
});

test('custom range is validated', () => {
  const c = parsePeriod({ preset: 'custom', from: '2026-01-01', to: '2026-01-31', tz: '0' }, now);
  assert.equal(new Date(c.to).toISOString(), '2026-01-31T23:59:59.999Z');
  for (const bad of [
    { preset: 'custom', from: '2026-02-30', to: '2026-03-01' },
    { preset: 'custom', from: '2026-03-02', to: '2026-03-01' },
    { preset: 'custom', from: '2024-01-01', to: '2026-01-01' },
    { preset: 'custom', from: '2026-01-01; DROP', to: '2026-01-02' },
    { preset: 'year' },
    { preset: 'month', tz: '9999' },
  ]) assert.throws(() => parsePeriod(bad, now), InputError);
});

test('funnel id and plans are validated', () => {
  assert.equal(parseCategory('all'), null);
  assert.equal(parseCategory('3'), 3);
  assert.throws(() => parseCategory('3 OR 1=1'), InputError);
  assert.deepEqual(validatePlans({ 1: '1000', 2: null, 3: 0 }), { 1: 1000 });
  assert.throws(() => validatePlans({ abc: 1 }), InputError);
  assert.throws(() => validatePlans({ 1: -5 }), InputError);
  assert.throws(() => validatePlans([1]), InputError);
});
