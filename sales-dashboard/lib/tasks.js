// Pure "task completion by department" computation. No I/O, unit-tested.
//
// A task belongs to the department(s) of its responsible user. A user in several
// departments counts toward each of them; the team total counts every task once.

export const STATUS = { NEW: 1, PENDING: 2, IN_PROGRESS: 3, AWAITING_CONTROL: 4, COMPLETED: 5, DEFERRED: 6, DECLINED: 7 };
export const STATUS_LABEL = {
  1: 'New', 2: 'Pending', 3: 'In progress', 4: 'Awaiting control', 5: 'Completed', 6: 'Deferred', 7: 'Declined',
};
const OPEN = new Set([STATUS.NEW, STATUS.PENDING, STATUS.IN_PROGRESS]);
const EXCLUDED = new Set([STATUS.DEFERRED, STATUS.DECLINED]); // not counted in the completion rate

const ts = (v) => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? null : t;
};
const userName = (u) => [u?.name, u?.lastName].filter(Boolean).join(' ') || (u ? `User #${u.id}` : 'Unknown');
const deptIds = (u) => (Array.isArray(u?.departmentId) ? u.departmentId : u?.departmentId != null ? [u.departmentId] : []).map(Number);

function stats(list, now) {
  const counted = list.filter((t) => !EXCLUDED.has(Number(t.status)));
  const completed = counted.filter((t) => Number(t.status) === STATUS.COMPLETED);
  const onTime = completed.filter((t) => {
    const d = ts(t.deadline);
    const c = ts(t.closedDate);
    return d === null || (c !== null && c <= d);
  });
  const overdue = list.filter((t) => OPEN.has(Number(t.status)) && ts(t.deadline) !== null && ts(t.deadline) < now);
  return {
    total: list.length,
    counted: counted.length,
    completed: completed.length,
    awaiting: list.filter((t) => Number(t.status) === STATUS.AWAITING_CONTROL).length,
    open: list.filter((t) => OPEN.has(Number(t.status))).length,
    excluded: list.length - counted.length,
    overdue: overdue.length,
    rate: counted.length ? completed.length / counted.length : null,
    onTimeRate: completed.length ? onTime.length / completed.length : null,
    taskIds: list.map((t) => t.id),
  };
}

/**
 * @param {object} input
 * @param {object[]} input.tasks         tasks (any superset; filtered to createdDate in the period)
 * @param {{from:number,to:number,label:string}} input.period
 * @param {{id:number,name:string,parent?:number}[]} input.departments
 * @param {{id:number,name?:string,lastName?:string,departmentId?:number[]}[]} input.users
 * @param {number} [input.now]
 */
export function computeTasks({ tasks = [], period, departments = [], users = [], now = Date.now() }) {
  const { from, to } = period;
  const usersById = new Map(users.map((u) => [Number(u.id), u]));
  const unique = new Map();
  for (const t of tasks) if (t && t.id !== undefined) unique.set(t.id, t);
  const list = [...unique.values()].filter((t) => {
    const c = ts(t.createdDate);
    return c !== null && c >= from && c <= to;
  });

  const byDept = new Map(departments.map((d) => [Number(d.id), []]));
  const unassigned = [];
  for (const t of list) {
    const ids = deptIds(usersById.get(Number(t.responsibleId)));
    if (!ids.length) unassigned.push(t);
    for (const id of ids) {
      if (!byDept.has(id)) byDept.set(id, []);
      byDept.get(id).push(t);
    }
  }
  const deptName = new Map(departments.map((d) => [Number(d.id), d.name]));
  const memberCount = (id) => users.filter((u) => deptIds(u).includes(id)).length;

  const rows = [...byDept.entries()].map(([id, items]) => {
    const people = new Map();
    for (const t of items) {
      const uid = Number(t.responsibleId);
      if (!people.has(uid)) people.set(uid, []);
      people.get(uid).push(t);
    }
    return {
      id, name: deptName.get(id) || `Department #${id}`, members: memberCount(id), ...stats(items, now),
      people: [...people.entries()].map(([uid, ts_]) => ({ id: uid, name: userName(usersById.get(uid) || { id: uid }), ...stats(ts_, now) }))
        .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1)),
    };
  });
  if (unassigned.length) rows.push({ id: null, name: 'No department', members: 0, ...stats(unassigned, now), people: [] });
  rows.sort((a, b) => (b.total > 0) - (a.total > 0) || (b.rate ?? -1) - (a.rate ?? -1) || a.name.localeCompare(b.name));

  return {
    period: { from: new Date(from).toISOString(), to: new Date(to).toISOString(), label: period.label },
    empty: list.length === 0,
    team: stats(list, now),
    departments: rows,
    tasks: list
      .sort((a, b) => ts(b.createdDate) - ts(a.createdDate))
      .map((t) => {
        const deadline = ts(t.deadline);
        const closed = ts(t.closedDate);
        const status = Number(t.status);
        return {
          id: t.id,
          title: t.title || `Task #${t.id}`,
          responsibleId: Number(t.responsibleId),
          responsible: userName(usersById.get(Number(t.responsibleId)) || { id: t.responsibleId }),
          status,
          statusLabel: STATUS_LABEL[status] || `Status ${status}`,
          createdDate: t.createdDate || null,
          deadline: t.deadline || null,
          closedDate: t.closedDate || null,
          overdue: OPEN.has(status) && deadline !== null && deadline < now,
          late: status === STATUS.COMPLETED && deadline !== null && closed !== null && closed > deadline,
        };
      }),
  };
}
