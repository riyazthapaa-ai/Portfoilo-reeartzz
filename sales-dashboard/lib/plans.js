// Per-rep monthly sales plans, kept in the app's own JSON file (not in the CRM).
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { InputError } from './period.js';

export function createPlanStore(dataDir) {
  const file = path.join(dataDir, 'plans.json');

  async function load() {
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) {
      if (err.code === 'ENOENT') return {};
      throw err;
    }
  }

  async function save(input) {
    const clean = validatePlans(input);
    await mkdir(dataDir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(clean, null, 2), { mode: 0o600 });
    await rename(tmp, file);
    return clean;
  }

  return { load, save };
}

export function validatePlans(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('plans must be an object');
  const entries = Object.entries(input);
  if (entries.length > 5000) throw new InputError('too many plans');
  const clean = {};
  for (const [id, value] of entries) {
    if (!/^\d{1,9}$/.test(id)) throw new InputError(`invalid user id: ${String(id).slice(0, 20)}`);
    if (value === null || value === '') continue;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 1e13) throw new InputError(`invalid plan for user ${id}`);
    if (n > 0) clean[id] = Math.round(n * 100) / 100;
  }
  return clean;
}
