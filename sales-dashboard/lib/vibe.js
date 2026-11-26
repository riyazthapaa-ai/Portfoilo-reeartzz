// Minimal server-side Vibecode V1 client. The API key never leaves this process.

export class VibeError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Flattens { filter: { createdAt: { $gte: x } } } into filter[createdAt][$gte]=x.
export function toQuery(params = {}) {
  const out = new URLSearchParams();
  const walk = (prefix, value) => {
    if (value === undefined || value === null) return;
    if (typeof value === 'object' && !Array.isArray(value)) {
      for (const [k, v] of Object.entries(value)) walk(prefix ? `${prefix}[${k}]` : k, v);
    } else {
      out.append(prefix, Array.isArray(value) ? value.join(',') : String(value));
    }
  };
  walk('', params);
  return out.toString();
}

export function createClient({ baseUrl, apiKey, fetchImpl = globalThis.fetch, timeoutMs = 30_000 }) {
  if (!apiKey) throw new Error('VIBE_API_KEY is not set');
  const base = baseUrl.replace(/\/+$/, '');

  async function request(method, path, { query, body } = {}) {
    const qs = query ? toQuery(query) : '';
    const url = `${base}${path}${qs ? `?${qs}` : ''}`;
    const headers = { 'X-Api-Key': apiKey, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new VibeError(`Vibecode API unreachable (${err.name})`, { status: 502, code: 'UPSTREAM_UNREACHABLE' });
    }
    let json;
    try {
      json = await res.json();
    } catch {
      throw new VibeError(`Vibecode API returned non-JSON (HTTP ${res.status})`, { status: 502, code: 'UPSTREAM_BAD_RESPONSE' });
    }
    if (!res.ok || json.success === false) {
      const code = json?.error?.code || `HTTP_${res.status}`;
      throw new VibeError(json?.error?.message || `Vibecode API error ${code}`, { status: res.status, code });
    }
    return json;
  }

  /**
   * Collects every row of a list endpoint by walking an id cursor
   * (sort by id ascending, filter[>id]=<last id>) until hasMore is false.
   * Endpoints that accept no sort (e.g. departments) use plain offset paging.
   */
  async function listAll(path, { filter = {}, select, pageSize = 50, maxRows = 20_000, paging = 'cursor' } = {}) {
    const rows = [];
    if (paging === 'offset') {
      for (let offset = 0; ; offset += pageSize) {
        const json = await request('GET', path, { query: { filter, select, limit: pageSize, offset } });
        const page = Array.isArray(json.data) ? json.data : [];
        rows.push(...page);
        if (rows.length >= maxRows) throw new VibeError(`More than ${maxRows} rows`, { status: 422, code: 'TOO_MANY_ROWS' });
        if (!json.meta?.hasMore || page.length === 0) return rows;
      }
    }
    let afterId = null;
    for (;;) {
      const f = { ...filter };
      if (afterId !== null) f['>id'] = afterId;
      const json = await request('GET', path, {
        query: { filter: f, select, sort: 'id', limit: pageSize, withTotal: false },
      });
      const page = Array.isArray(json.data) ? json.data : [];
      rows.push(...page);
      if (rows.length >= maxRows) {
        throw new VibeError(`More than ${maxRows} rows in the selected period; narrow the period or funnel.`, {
          status: 422, code: 'TOO_MANY_ROWS',
        });
      }
      const meta = json.meta || {};
      if (!meta.hasMore || page.length === 0) break;
      const next = meta.nextAfterId ?? page[page.length - 1].id;
      if (next === undefined || next === afterId) break;
      afterId = next;
    }
    return rows;
  }

  return {
    get: (path, query) => request('GET', path, { query }),
    post: (path, body) => request('POST', path, { body }),
    listAll,
  };
}
