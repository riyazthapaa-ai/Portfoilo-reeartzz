// Period parsing and validation. All instants are epoch milliseconds (UTC);
// `tz` is the browser's Date#getTimezoneOffset() in minutes (positive west of UTC).

const DAY = 86_400_000;
const MAX_SPAN_DAYS = 366;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class InputError extends Error {}

export function parseTz(raw) {
  if (raw === undefined || raw === null || raw === '') return 0;
  if (!/^-?\d{1,3}$/.test(String(raw))) throw new InputError('tz must be an integer offset in minutes');
  const tz = Number(raw);
  if (tz < -840 || tz > 840) throw new InputError('tz out of range');
  return tz;
}

// Local midnight (in the viewer's zone) of the day containing `t`, as a UTC instant.
export function localDayStart(t, tz) {
  const local = t - tz * 60_000;
  return local - (((local % DAY) + DAY) % DAY) + tz * 60_000;
}

export function localDayKey(t, tz) {
  return new Date(t - tz * 60_000).toISOString().slice(0, 10);
}

function parseLocalDate(s, tz, field) {
  if (!DATE_RE.test(s)) throw new InputError(`${field} must be YYYY-MM-DD`);
  const t = Date.parse(`${s}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s) throw new InputError(`${field} is not a valid date`);
  return t + tz * 60_000;
}

/**
 * @returns {{preset:string, from:number, to:number, label:string}}
 *   `from` and `to` are inclusive bounds; `to` is the last millisecond of the final day.
 */
export function parsePeriod({ preset = 'month', from, to, tz: rawTz } = {}, now = Date.now()) {
  const tz = parseTz(rawTz);
  const today = localDayStart(now, tz);
  const endOfToday = today + DAY - 1;
  switch (preset) {
    case 'today':
      return { preset, tz, from: today, to: endOfToday, label: 'Today' };
    case 'week': {
      const dow = new Date(today - tz * 60_000).getUTCDay(); // 0 = Sunday
      const monday = today - ((dow + 6) % 7) * DAY;
      return { preset, tz, from: monday, to: endOfToday, label: 'This week' };
    }
    case 'month': {
      const d = new Date(today - tz * 60_000);
      const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) + tz * 60_000;
      return { preset, tz, from: first, to: endOfToday, label: 'This month' };
    }
    case 'custom': {
      if (!from || !to) throw new InputError('custom period needs from and to');
      const f = parseLocalDate(String(from), tz, 'from');
      const t = parseLocalDate(String(to), tz, 'to');
      if (t < f) throw new InputError('to must not be before from');
      if ((t - f) / DAY + 1 > MAX_SPAN_DAYS) throw new InputError(`period is limited to ${MAX_SPAN_DAYS} days`);
      return { preset, tz, from: f, to: t + DAY - 1, label: `${from} – ${to}` };
    }
    default:
      throw new InputError('preset must be today, week, month or custom');
  }
}

export function parseCategory(raw) {
  if (raw === undefined || raw === null || raw === '' || raw === 'all') return null;
  if (!/^\d{1,9}$/.test(String(raw))) throw new InputError('category must be a numeric funnel id or "all"');
  return Number(raw);
}

export { DAY };
