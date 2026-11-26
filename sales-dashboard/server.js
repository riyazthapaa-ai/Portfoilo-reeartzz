// Sales dashboard server: serves the UI and proxies all Vibecode API calls server-side.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, VibeError } from './lib/vibe.js';
import { computeDashboard, stageDirectoryId } from './lib/aggregate.js';
import { InputError, parseCategory, parsePeriod } from './lib/period.js';
import { createPlanStore } from './lib/plans.js';
import { computeLeads, resolveRep } from './lib/leads.js';
import { computeTasks } from './lib/tasks.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// Load .env (simple KEY=VALUE lines) without overriding the real environment.
const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim();
  }
}

const PORT = Number(process.env.PORT) || 3000;
const API_BASE = process.env.VIBE_API_BASE || 'https://vibecode.bitrix24.com/v1';
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');

const vibe = createClient({ baseUrl: API_BASE, apiKey: process.env.VIBE_API_KEY });
const plans = createPlanStore(DATA_DIR);

const DEAL_SELECT = ['id', 'title', 'amount', 'currency', 'stageId', 'stageSemanticId', 'categoryId', 'assignedById',
  'createdAt', 'closedAt', 'updatedAt', 'closed', 'isWon'];
const META_TTL = 5 * 60_000;
let metaCache = null;

async function loadMeta() {
  if (metaCache && Date.now() - metaCache.at < META_TTL) return metaCache.value;
  const [me, cats, users] = await Promise.all([
    vibe.get('/me'),
    vibe.get('/deal-categories'),
    vibe.listAll('/users', { filter: { active: true }, select: ['id', 'name', 'lastName', 'departmentId'] }),
  ]);
  const categories = [{ id: 0, name: 'General', sort: -1 },
    ...(cats.data || []).filter((c) => Number(c.id) !== 0).map((c) => ({ id: Number(c.id), name: c.name, sort: c.sort ?? 0 }))];
  // One request per funnel: $in on entityId is not supported.
  const stageLists = await Promise.all(categories.map((c) =>
    vibe.listAll('/statuses', { filter: { entityId: stageDirectoryId(c.id) } })));
  const stagesByCategory = Object.fromEntries(categories.map((c, i) => [c.id, stageLists[i]]));
  const [leadStatuses, leadSources, departments] = await Promise.all([
    vibe.listAll('/statuses', { filter: { entityId: 'STATUS' } }),
    vibe.listAll('/statuses', { filter: { entityId: 'SOURCE' } }),
    vibe.listAll('/departments', { paging: 'offset' }),
  ]);
  const value = { portal: me.data?.portal || null, categories, stagesByCategory, users, leadStatuses, leadSources, departments };
  metaCache = { at: Date.now(), value };
  return value;
}

async function dashboard(query) {
  const period = parsePeriod({ preset: query.get('preset') || 'month', from: query.get('from'), to: query.get('to'), tz: query.get('tz') });
  const categoryId = parseCategory(query.get('category'));
  const meta = await loadMeta();
  if (categoryId !== null && !meta.categories.some((c) => c.id === categoryId)) throw new InputError('unknown funnel');
  const range = { $gte: new Date(period.from).toISOString(), $lte: new Date(period.to).toISOString() };
  const base = categoryId === null ? {} : { categoryId };
  const [created, closed, planMap] = await Promise.all([
    vibe.listAll('/deals', { filter: { ...base, createdAt: range }, select: DEAL_SELECT }),
    vibe.listAll('/deals', { filter: { ...base, closedAt: range }, select: DEAL_SELECT }),
    plans.load(),
  ]);
  return {
    portal: meta.portal,
    ...computeDashboard({
      deals: [...created, ...closed], period, categoryId, categories: meta.categories,
      stagesByCategory: meta.stagesByCategory, users: meta.users, plans: planMap,
    }),
  };
}

const LEAD_SELECT = ['id', 'title', 'name', 'lastName', 'companyTitle', 'stageId', 'sourceId', 'opportunity', 'currencyId',
  'assignedById', 'createdTime'];

async function leadsReport(query) {
  const period = parsePeriod({ preset: query.get('preset') || 'week', from: query.get('from'), to: query.get('to'), tz: query.get('tz') });
  const rawRep = query.get('rep');
  if (rawRep && rawRep !== 'all' && !/^\d{1,9}$/.test(rawRep)) throw new InputError('rep must be a numeric user id or "all"');
  const meta = await loadMeta();
  const repId = resolveRep(rawRep, meta.users);
  const filter = { createdTime: { $gte: new Date(period.from).toISOString(), $lte: new Date(period.to).toISOString() } };
  if (repId !== null) filter.assignedById = repId;
  const leads = await vibe.listAll('/leads', { filter, select: LEAD_SELECT });
  return {
    portal: meta.portal,
    ...computeLeads({ leads, period, repId, statuses: meta.leadStatuses, sources: meta.leadSources, users: meta.users }),
  };
}

const TASK_SELECT = ['id', 'title', 'status', 'responsibleId', 'createdDate', 'deadline', 'closedDate'];

async function tasksReport(query) {
  const period = parsePeriod({ preset: query.get('preset') || 'month', from: query.get('from'), to: query.get('to'), tz: query.get('tz') });
  const meta = await loadMeta();
  const range = { $gte: new Date(period.from).toISOString(), $lte: new Date(period.to).toISOString() };
  const tasks = await vibe.listAll('/tasks', { filter: { createdDate: range }, select: TASK_SELECT });
  return {
    portal: meta.portal,
    ...computeTasks({ tasks, period, departments: meta.departments, users: meta.users }),
  };
}

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/leads': ['leads.html', 'text/html; charset=utf-8'],
  '/leads.js': ['leads.js', 'text/javascript; charset=utf-8'],
  '/tasks': ['tasks.html', 'text/html; charset=utf-8'],
  '/tasks.js': ['tasks.js', 'text/javascript; charset=utf-8'],
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readJson(req, limit = 256 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new InputError('request body too large');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new InputError('invalid JSON'); }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [file, type] = STATIC[url.pathname];
      return send(res, 200, await readFile(path.join(ROOT, 'public', file)), type);
    }
    if (req.method === 'GET' && url.pathname === '/healthz') return send(res, 200, { ok: true });
    if (req.method === 'GET' && url.pathname === '/api/meta') {
      const m = await loadMeta();
      return send(res, 200, {
        portal: m.portal,
        categories: m.categories.map(({ id, name }) => ({ id, name })),
        users: m.users.map((u) => ({ id: u.id, name: [u.name, u.lastName].filter(Boolean).join(' ') || `User #${u.id}` })),
        plans: await plans.load(),
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/tasks') return send(res, 200, await tasksReport(url.searchParams));
    if (req.method === 'GET' && url.pathname === '/api/leads') return send(res, 200, await leadsReport(url.searchParams));
    if (req.method === 'GET' && url.pathname === '/api/dashboard') return send(res, 200, await dashboard(url.searchParams));
    if (req.method === 'PUT' && url.pathname === '/api/plans') {
      const saved = await plans.save((await readJson(req)).plans);
      return send(res, 200, { plans: saved });
    }
    return send(res, 404, { error: 'Not found' });
  } catch (err) {
    if (err instanceof InputError) return send(res, 400, { error: err.message });
    if (err instanceof VibeError) {
      console.error(`Vibecode error ${err.code} (HTTP ${err.status}) on ${url.pathname}`);
      const status = err.status === 422 ? 422 : 502;
      return send(res, status, { error: err.message, code: err.code });
    }
    console.error('Unexpected error on', url.pathname, err?.stack || err);
    return send(res, 500, { error: 'Internal error' });
  }
});

server.listen(PORT, () => console.log(`Sales dashboard listening on :${PORT}`));
