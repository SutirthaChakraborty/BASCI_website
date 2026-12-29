import { addDays, bad, date, json, today } from './util.js';
import { IS_MEMBER } from './payments.js';

const KINDS = ['football', 'badminton', 'membership', 'jersey', 'other'];
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

async function money(db, from, to) {
  const [pay, back, spent] = await db.batch([
    db.prepare('SELECT paid_on d, kind, method, SUM(amount_cents) cents, SUM(fee_cents) fees, COUNT(*) n FROM payments WHERE paid_on BETWEEN ? AND ? GROUP BY 1, 2, 3').bind(from, to),
    db.prepare('SELECT r.refunded_on d, SUM(r.amount_cents) cents FROM refunds r WHERE r.refunded_on BETWEEN ? AND ? GROUP BY 1').bind(from, to),
    db.prepare('SELECT spent_on d, category, SUM(amount_cents) cents FROM expenses WHERE spent_on BETWEEN ? AND ? GROUP BY 1, 2').bind(from, to),
  ]);
  const sum = (rows, key = 'cents') => rows.reduce((t, r) => t + r[key], 0);
  const income = sum(pay.results), refunds = sum(back.results), fees = sum(pay.results, 'fees'), expenses = sum(spent.results);
  return { pay: pay.results, back: back.results, spent: spent.results, totals: { income, refunds, fees, expenses, net: income - refunds - fees - expenses, payments: sum(pay.results, 'n') } };
}

/** One row per confirmed place in a session that has taken place. */
const places = async (db, from, to) => (await db.prepare(`
  SELECT s.id, s.sport, s.title, s.starts_at, s.capacity, s.source, trim(b.name) name, b.attended, b.person_id who
  FROM sessions s LEFT JOIN bookings b ON b.session_id = s.id AND b.status = 'confirmed'
  WHERE s.status != 'cancelled' AND substr(s.starts_at, 1, 10) BETWEEN ? AND ? ORDER BY s.starts_at`).bind(from, to).all()).results;

function participation(rows) {
  const sessions = new Map(), players = new Map();
  let marked = 0, missed = 0, filled = 0;
  for (const r of rows) {
    if (!sessions.has(r.id)) sessions.set(r.id, { id: r.id, sport: r.sport, title: r.title, starts_at: r.starts_at, capacity: r.capacity, source: r.source, players: 0 });
    if (r.name === null) continue;
    filled++;
    sessions.get(r.id).players++;
    const p = players.get(r.who) || { name: r.name, games: 0, last: '' };
    p.games++;
    p.last = r.starts_at.slice(0, 10);
    players.set(r.who, p);
    if (r.attended !== null) { marked++; if (!r.attended) missed++; }
  }
  const list = [...sessions.values()];
  // The old spreadsheet never recorded how many places a game had, so those games don't count here.
  const web = list.filter((s) => s.source === 'web');
  const capacity = web.reduce((t, s) => t + s.capacity, 0);
  return { list, players, totals: {
    sessions: list.length, places: filled, players: players.size,
    average: list.length ? filled / list.length : null, fill: capacity ? web.reduce((t, s) => t + s.players, 0) / capacity : null, no_show: marked ? missed / marked : null,
  } };
}

export async function insights({ env, url }) {
  const db = env.DB;
  const t = today();
  const to = date(url.searchParams.get('to') || t, 'To');
  let from = url.searchParams.get('from');
  const allTime = !from;
  if (allTime) {
    const first = await db.prepare(`SELECT MIN(d) d FROM (SELECT MIN(paid_on) d FROM payments UNION ALL SELECT MIN(spent_on) FROM expenses UNION ALL SELECT substr(MIN(starts_at),1,10) FROM sessions)`).first();
    from = first.d && first.d < to ? first.d : to;
  }
  date(from, 'From');
  if (from > to) throw bad('The start date must be before the end date.');
  const span = days(from, to) + 1;
  const lastPlayed = to < t ? to : t; // sessions still to come don't count as participation

  const cur = await money(db, from, to);
  const part = participation(await places(db, from, lastPlayed));
  let previous = null;
  if (!allTime) {
    const pTo = addDays(from, -1), pFrom = addDays(from, -span);
    previous = { ...(await money(db, pFrom, pTo)).totals, ...participation(await places(db, pFrom, pTo)).totals };
  }

  // Weekly columns (Monday to Sunday) for ranges up to about a quarter, otherwise monthly.
  const unit = span <= 100 ? 'week' : 'month';
  const bucket = (d) => (unit === 'month' ? d.slice(0, 7) : addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7)));
  const series = new Map();
  for (let d = from; d <= to; d = addDays(d, 1)) if (!series.has(bucket(d))) series.set(bucket(d), { key: bucket(d), football: 0, badminton: 0, membership: 0, jersey: 0, other: 0, refunds: 0, fees: 0, expenses: 0 });
  for (const r of cur.pay) { const b = series.get(bucket(r.d)); b[r.kind] += r.cents; b.fees += r.fees; }
  for (const r of cur.back) series.get(bucket(r.d)).refunds += r.cents;
  for (const r of cur.spent) series.get(bucket(r.d)).expenses += r.cents;

  const group = (rows, key) => Object.entries(rows.reduce((o, r) => ({ ...o, [r[key]]: (o[r[key]] || 0) + r.cents }), {})).map(([name, cents]) => ({ name, cents })).sort((a, b) => b.cents - a.cents);

  const [firsts, mem, lapsed, owed, active] = await db.batch([
    db.prepare(`SELECT b.person_id who, MIN(substr(s.starts_at,1,10)) d FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.status = 'confirmed' AND s.status != 'cancelled' GROUP BY 1`),
    db.prepare(`SELECT m.plan_id, pl.name plan, pe.name, pe.email, m.ends_on,
      EXISTS (SELECT 1 FROM memberships n WHERE n.person_id = m.person_id AND n.status = 'active' AND n.starts_on > m.ends_on) renewed
      FROM memberships m JOIN people pe ON pe.id = m.person_id JOIN plans pl ON pl.id = m.plan_id WHERE m.status = 'active' AND ?1 BETWEEN m.starts_on AND m.ends_on ORDER BY m.ends_on`).bind(t),
    db.prepare(`SELECT trim(b.name) name, COUNT(*) games, MAX(substr(s.starts_at,1,10)) last FROM bookings b JOIN sessions s ON s.id = b.session_id
      WHERE b.status = 'confirmed' AND s.status != 'cancelled' AND substr(s.starts_at,1,10) <= ?1 GROUP BY b.person_id
      HAVING games >= 3 AND last < ?2 ORDER BY last DESC LIMIT 10`).bind(t, addDays(t, -42)),
    db.prepare(`SELECT pe.id, trim(pe.name) name, SUM(l.amount_cents) balance FROM ledger l JOIN people pe ON pe.id = l.person_id GROUP BY pe.id`),
    db.prepare(`SELECT COUNT(*) n FROM people pe WHERE ${IS_MEMBER('pe', '?1')}`).bind(t),
  ]);
  const firstGame = new Map(firsts.results.map((r) => [r.who, r.d]));
  const people = [...part.players.entries()];
  const freq = [['1 game', 1, 1], ['2–3 games', 2, 3], ['4–6 games', 4, 6], ['7 or more', 7, Infinity]].map(([label, lo, hi]) => ({ label, players: people.filter(([, p]) => p.games >= lo && p.games <= hi).length }));
  const members = mem.results;
  const debts = owed.results.filter((r) => r.balance < 0).sort((a, b) => a.balance - b.balance);

  return json({
    from, to, unit, today: t, totals: { ...cur.totals, ...part.totals, members: active.results[0].n }, previous,
    series: [...series.values()], kinds: KINDS.map((k) => ({ name: k, cents: cur.pay.filter((r) => r.kind === k).reduce((s, r) => s + r.cents, 0) })),
    methods: group(cur.pay, 'method'), expense_categories: group(cur.spent, 'category'),
    sessions: part.list, frequency: freq, new_players: people.filter(([who]) => firstGame.get(who) >= from).length,
    top_players: people.map(([, p]) => p).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)).slice(0, 10),
    lapsed: lapsed.results,
    balances: { owed: -debts.reduce((n, r) => n + r.balance, 0), debtors: debts.length, credit: owed.results.reduce((n, r) => n + Math.max(0, r.balance), 0), top: debts.slice(0, 10) },
    members_by_plan: [...new Set(members.map((m) => m.plan))].map((plan) => ({ name: plan, count: members.filter((m) => m.plan === plan).length })),
    expiring: members.filter((m) => m.ends_on <= addDays(t, 45) && !m.renewed).map(({ name, email, plan, ends_on }) => ({ name, email, plan, ends_on })),
  });
}
