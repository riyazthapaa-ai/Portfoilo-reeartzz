import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient, toQuery } from '../lib/vibe.js';

function fakeApi(total, pageCap = 50) {
  const rows = Array.from({ length: total }, (_, i) => ({ id: i + 1 }));
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const u = new URL(url);
    calls.push({ url: u, headers: opts.headers });
    const after = Number(u.searchParams.get('filter[>id]') || 0);
    const limit = Math.min(Number(u.searchParams.get('limit')), pageCap);
    const page = rows.filter((r) => r.id > after).slice(0, limit);
    const hasMore = page.length > 0 && page.at(-1).id < total;
    return { ok: true, status: 200, json: async () => ({ success: true, data: page, meta: { hasMore, ...(hasMore ? { nextAfterId: page.at(-1).id } : {}) } }) };
  };
  return { fetchImpl, calls };
}

test('collects a set spanning several pages in full', async () => {
  const { fetchImpl, calls } = fakeApi(137);
  const client = createClient({ baseUrl: 'https://api.test/v1/', apiKey: 'k', fetchImpl });
  const rows = await client.listAll('/deals', { filter: { createdAt: { $gte: '2026-11-01T00:00:00.000Z' } } });
  assert.equal(rows.length, 137);
  assert.deepEqual(rows.map((r) => r.id), Array.from({ length: 137 }, (_, i) => i + 1));
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url.searchParams.get('filter[createdAt][$gte]'), '2026-11-01T00:00:00.000Z');
  assert.equal(calls[1].url.searchParams.get('filter[>id]'), '50');
  assert.equal(calls[0].url.searchParams.get('sort'), 'id');
  assert.equal(calls[0].headers['X-Api-Key'], 'k');
  assert.ok(!calls[0].url.toString().includes('k&'), 'key is not in the URL');
});

test('exact page multiple and empty set terminate', async () => {
  for (const n of [0, 50, 100]) {
    const { fetchImpl } = fakeApi(n);
    const client = createClient({ baseUrl: 'https://api.test/v1', apiKey: 'k', fetchImpl });
    assert.equal((await client.listAll('/deals')).length, n);
  }
});

test('surfaces API errors without leaking the key', async () => {
  const client = createClient({
    baseUrl: 'https://api.test/v1', apiKey: 'secret-key',
    fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ success: false, error: { code: 'SCOPE_DENIED', message: 'no crm' } }) }),
  });
  await assert.rejects(client.get('/deals'), (err) => err.code === 'SCOPE_DENIED' && !String(err.message).includes('secret-key'));
});

test('toQuery flattens nested filters', () => {
  assert.equal(decodeURIComponent(toQuery({ filter: { createdAt: { $gte: 'a' }, categoryId: 3 }, select: ['id', 'amount'] })),
    'filter[createdAt][$gte]=a&filter[categoryId]=3&select=id,amount');
});

test('offset paging for endpoints without sort', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    const u = new URL(url); urls.push(u);
    const off = Number(u.searchParams.get('offset'));
    const page = Array.from({ length: Math.max(0, Math.min(50, 70 - off)) }, (_, i) => ({ id: off + i + 1 }));
    return { ok: true, status: 200, json: async () => ({ success: true, data: page, meta: { hasMore: off + page.length < 70 } }) };
  };
  const client = createClient({ baseUrl: 'https://api.test/v1', apiKey: 'k', fetchImpl });
  const rows = await client.listAll('/departments', { paging: 'offset' });
  assert.equal(rows.length, 70);
  assert.equal(urls.length, 2);
  assert.equal(urls[0].searchParams.get('sort'), null);
});
