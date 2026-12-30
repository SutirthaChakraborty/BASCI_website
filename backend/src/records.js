// The club's records: the game log, each player's history, memberships, jersey orders, costs and payments typed in by hand.
import { HttpError, addYear, all, audit, bad, date, dateTime, dmy, email, euro, id, int, irishNow, json, notify, now, oneOf, optional, text, today } from './util.js';
import { findOrCreatePerson, gameNote, insertPayment, nextTerm } from './payments.js';
import { MANUAL, findPerson, findSession, pastDate } from './admin.js';
import { AVATAR, profileOf, profileWork, readProfile } from './profile.js';
import { allowed } from './auth.js';

/* ---------- Game log ---------- */
const LOG_SQL = `SELECT s.id, s.title, s.sport, s.event, s.event_label, s.starts_at, s.ends_at, s.venue, s.source, s.status, s.note, s.settled_at, s.pitch_cost_cents, s.confirmed_at,
  (SELECT COUNT(*) FROM bookings b WHERE b.session_id = s.id AND b.status = 'confirmed' AND COALESCE(b.attended, 1) = 1) played,
  (SELECT COUNT(*) FROM bookings b WHERE b.session_id = s.id AND b.status = 'confirmed' AND b.attended = 0) no_shows,
  (SELECT COALESCE(-SUM(l.amount_cents), 0) FROM ledger l JOIN bookings b ON b.id = l.booking_id WHERE b.session_id = s.id) charged_cents,
  (SELECT e.amount_cents FROM expenses e WHERE e.id = 'pitch-' || s.id) pitch_paid_cents,
  (SELECT COALESCE(SUM(e.amount_cents), 0) FROM expenses e WHERE e.session_id = s.id AND e.id != 'pitch-' || s.id) other_cents
  FROM sessions s WHERE substr(s.starts_at, 1, 10) BETWEEN ?1 AND ?2 AND s.ends_at <= ?3 AND (s.confirmed_at IS NOT NULL OR s.status = 'cancelled') ORDER BY s.starts_at DESC`;
/** Imported games have no times: they were saved as lasting the whole day. */
const minutes = (s) => (s.starts_at.endsWith('T00:00') && s.ends_at.endsWith('T23:59') ? null : Math.round((Date.parse(s.ends_at + 'Z') - Date.parse(s.starts_at + 'Z')) / 60000));
async function logRows(db, url) {
  const from = date(url.searchParams.get('from') || '2000-01-01', 'From');
  const to = date(url.searchParams.get('to') || today(), 'To');
  return (await all(db.prepare(LOG_SQL).bind(from, to, irishNow()))).map((s) => ({ ...s, minutes: minutes(s), venue: s.venue === 'Not recorded' ? null : s.venue }));
}
export async function gameLog({ env: { DB: db }, url }) {
  const games = await logRows(db, url);
  const ids = new Set(games.map((g) => g.id));
  const places = (await all(db.prepare(`SELECT b.session_id, b.person_id, trim(pe.name) name, b.attended FROM bookings b JOIN people pe ON pe.id = b.person_id WHERE b.status = 'confirmed'`))).filter((p) => ids.has(p.session_id));
  return json({ games, places });
}
export async function exportGames({ env, url }) {
  return (await logRows(env.DB, url)).map((g) => ({ Date: g.starts_at.slice(0, 10), Game: g.title, Sport: g.sport, Place: g.venue, Starts: g.minutes === null ? '' : g.starts_at.slice(11), Ends: g.minutes === null ? '' : g.ends_at.slice(11), 'Hours booked': g.minutes === null ? '' : g.minutes / 60, Played: g.played, 'No-shows': g.no_shows,
    'Pitch cost (EUR)': (g.pitch_paid_cents ?? 0) / 100, 'Other costs (EUR)': g.other_cents / 100, 'Charged to players (EUR)': g.charged_cents / 100, Status: g.status === 'cancelled' ? 'cancelled' : g.settled_at ? 'charged' : 'not charged', Note: g.note }));
}
/** Correct the record of a game without touching anyone's balance. */
export async function updateRecord(ctx) {
  const { env: { DB: db }, data } = ctx;
  const s = await findSession(db, ctx.id);
  if (s.starts_at.slice(0, 10) > today()) throw new HttpError(409, 'This game hasn’t been played yet. Use Edit game instead.');
  const starts = dateTime(`${s.starts_at.slice(0, 10)}T${data.start}`, 'Start'), ends = dateTime(`${s.ends_at.slice(0, 10)}T${data.end}`, 'End');
  if (ends <= starts) throw bad('The end must be after the start.');
  const venue = text(data.venue, 'Place', 160);
  await db.batch([
    db.prepare(`UPDATE sessions SET venue = ?1, starts_at = ?2, ends_at = ?3, note = ?4${venue !== s.venue ? ', eircode = NULL, lat = NULL, lng = NULL, map_url = NULL' : ''} WHERE id = ?5`).bind(venue, starts, ends, optional(data.note, 'Note', 300), s.id),
    audit(ctx, 'Game record changed', `${gameNote(s)}: ${venue}, ${starts.slice(11)} to ${ends.slice(11)}`),
  ]);
  return json({ ok: true });
}
/** The old spreadsheet had no places or times. Fill them in for every game on one weekday that is still missing them. */
export async function fillRecords(ctx) {
  const { env: { DB: db }, data } = ctx;
  const weekday = int(data.weekday, 'Day', 0, 6);
  const venue = text(data.venue, 'Place', 160);
  const [start, end] = [data.start, data.end].map((t) => dateTime(`2026-01-01T${t}`, 'Time').slice(11));
  if (end <= start) throw bad('The end must be after the start.');
  const r = await db.batch([
    db.prepare(`UPDATE sessions SET venue = ?1, starts_at = substr(starts_at, 1, 10) || 'T' || ?2, ends_at = substr(ends_at, 1, 10) || 'T' || ?3
      WHERE source = 'sheet' AND venue = 'Not recorded' AND CAST(strftime('%w', substr(starts_at, 1, 10)) AS INTEGER) = ?4`).bind(venue, start, end, weekday),
    audit(ctx, 'Old games filled in', `${['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][weekday]}: ${venue}, ${start} to ${end}`),
  ]);
  return json({ changed: r[0].meta.changes });
}

/* ---------- One player ---------- */
export const historyOf = async (db, personId) => {
  const [games, terms, orders] = await db.batch([
    db.prepare(`SELECT s.id, s.title, s.starts_at, s.venue, s.status, b.attended, b.free, (SELECT -l.amount_cents FROM ledger l WHERE l.booking_id = b.id) charged_cents
      FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.person_id = ? AND b.status = 'confirmed' ORDER BY s.starts_at DESC`).bind(personId),
    db.prepare(`SELECT m.id, pl.name plan, m.starts_on, m.ends_on, m.status, p.amount_cents FROM memberships m JOIN plans pl ON pl.id = m.plan_id LEFT JOIN payments p ON p.id = m.payment_id WHERE m.person_id = ? AND m.status != 'pending' AND m.starts_on IS NOT NULL ORDER BY m.starts_on DESC`).bind(personId),
    db.prepare(`SELECT o.id, o.size, o.print_name, o.print_number, o.status, p.amount_cents, p.paid_on FROM orders o JOIN payments p ON p.id = o.payment_id WHERE o.person_id = ? AND p.paid_on IS NOT NULL ORDER BY o.created_at DESC`).bind(personId),
  ]);
  return { games: games.results.map((g) => ({ ...g, venue: g.venue === 'Not recorded' ? null : g.venue })), memberships: terms.results, orders: orders.results };
};

/* ---------- Memberships ---------- */
export const listMemberships = async ({ env }) => json({
  today: today(),
  rows: (await all(env.DB.prepare(`SELECT m.id, m.person_id, m.plan_id, m.status, m.starts_on, m.ends_on, trim(pe.name) name, pe.email, pe.birth_day, pe.birth_month, pe.birth_year, pe.gender, pe.size, pe.interests, pe.show_on_site, ${AVATAR('pe.id')}, pl.name plan, p.amount_cents, p.refunded_cents, p.method, p.paid_on
    FROM memberships m JOIN people pe ON pe.id = m.person_id JOIN plans pl ON pl.id = m.plan_id LEFT JOIN payments p ON p.id = m.payment_id
    WHERE m.status != 'pending' AND m.starts_on IS NOT NULL ORDER BY m.ends_on DESC LIMIT 500`))).map(({ birth_year, ...m }) => ({ ...m, ...profileOf({ ...m, birth_year }) })),
  // Given the discount by hand, with no plan or dates (mostly from the old spreadsheet).
  undated: await all(env.DB.prepare(`SELECT id, trim(name) name, show_on_site, ${AVATAR('pe.id')} FROM people pe WHERE member_flag = 1 AND archived = 0 AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.person_id = pe.id AND m.status = 'active' AND m.ends_on >= ?) ORDER BY name COLLATE NOCASE`).bind(today())),
});
/** Add a member who paid by cash or bank, or an existing member with their original start date. */
export async function addMembership(ctx) {
  const { env: { DB: db }, data } = ctx;
  const plan = await db.prepare('SELECT * FROM plans WHERE id = ?').bind(text(data.plan_id, 'Plan')).first();
  if (!plan) throw bad('Plan is not valid.');
  const from = pastDate(data.starts_on, 'Start date');
  const method = oneOf(data.method, MANUAL, 'Method');
  const amount = int(data.amount_cents, 'Amount in cents', 0, 100000);
  if (addYear(from) <= today()) throw bad('That membership would already have ended.');
  const profile = readProfile(data);
  if (!profile.set.adult_at) throw bad('Members must be 18 or over. Confirm that they are.');
  const person = data.person_id ? await findPerson(db, data.person_id) : (await findOrCreatePerson(db, { name: text(data.name, 'Name', 80), email: data.email ? email(data.email) : null, phone: optional(data.phone, 'Phone', 30) })).person;
  const [start, end] = await nextTerm(db, person.id, from);
  const paymentId = amount ? id() : null; // 0: the payment is already recorded, or there was none
  await db.batch([
    ...(amount ? [insertPayment(db, { id: paymentId, personId: person.id, name: person.name.trim(), kind: 'membership', description: `${plan.name} (12 months)`, amount, status: 'paid', method, paidOn: from })] : []),
    db.prepare(`INSERT INTO memberships (id, person_id, plan_id, payment_id, status, starts_on, ends_on, created_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)`).bind(id(), person.id, plan.id, paymentId, start, end, now()),
    ...profileWork(db, person.id, profile),
    audit(ctx, 'Member added', `${person.name.trim()}, ${plan.name}, ${dmy(start)} to ${dmy(end)}, ${amount ? `${euro(amount)} ${method}` : 'no payment recorded'}`),
  ]);
  return json({ starts_on: start, ends_on: end }, 201);
}
/** Change the plan or dates, end a membership, or bring an ended one back. Money is not touched. */
export async function updateMembership(ctx) {
  const { env: { DB: db }, data } = ctx;
  const m = await db.prepare(`SELECT m.*, trim(pe.name) name FROM memberships m JOIN people pe ON pe.id = m.person_id WHERE m.id = ? AND m.status != 'pending'`).bind(ctx.id).first();
  if (!m) throw new HttpError(404, 'Membership not found.');
  const plan = await db.prepare('SELECT * FROM plans WHERE id = ?').bind(text(data.plan_id, 'Plan')).first();
  if (!plan) throw bad('Plan is not valid.');
  const starts = date(data.starts_on, 'Start date'), ends = date(data.ends_on, 'End date');
  if (ends < starts) throw bad('The end must be after the start.');
  if (ends > addYear(addYear(starts))) throw bad('A membership can last two years at most. Check the dates.');
  const status = oneOf(data.status, ['active', 'cancelled'], 'Status');
  await db.batch([
    db.prepare('UPDATE memberships SET plan_id = ?, starts_on = ?, ends_on = ?, status = ? WHERE id = ?').bind(plan.id, starts, ends, status, m.id),
    audit(ctx, 'Membership changed', `${m.name}, ${plan.name}, ${dmy(starts)} to ${dmy(ends)}${status === 'cancelled' ? ', ended' : ''}`),
  ]);
  return json({ ok: true });
}

/* ---------- Jerseys ---------- */
const orderFields = async (db, data, productId, current = null) => {
  const item = await db.prepare('SELECT * FROM products WHERE id = ?').bind(productId).first();
  if (!item) throw bad('Item is not valid.');
  return { item, size: oneOf(data.size, [...item.sizes.split(','), current].filter(Boolean), 'Size'), name: optional(data.print_name, 'Name on the back', 14), number: data.print_number === '' || data.print_number == null ? null : String(int(Number(data.print_number), 'Number', 0, 99)) };
};
export const listOrders = async ({ env }) => json(await all(env.DB.prepare(`SELECT o.*, trim(pe.name) name, pe.phone, pe.email, p.amount_cents, p.refunded_cents, p.method, p.paid_on, pr.name product FROM orders o JOIN people pe ON pe.id = o.person_id JOIN payments p ON p.id = o.payment_id JOIN products pr ON pr.id = o.product_id
  WHERE o.status != 'pending' AND p.paid_on IS NOT NULL ORDER BY o.created_at DESC LIMIT 500`)));
/** A jersey paid for outside the website. */
export async function addOrder(ctx) {
  const { env: { DB: db }, data } = ctx;
  const f = await orderFields(db, data, 'jersey');
  const amount = int(data.amount_cents, 'Amount in cents', 1, 100000), method = oneOf(data.method, MANUAL, 'Method'), paidOn = pastDate(data.paid_on, 'Date');
  const person = data.person_id ? await findPerson(db, data.person_id) : (await findOrCreatePerson(db, { name: text(data.name, 'Name', 80) })).person;
  const paymentId = id();
  await db.batch([
    insertPayment(db, { id: paymentId, personId: person.id, name: person.name.trim(), kind: 'jersey', description: `${f.item.name}, size ${f.size}`, amount, status: 'paid', method, paidOn }),
    db.prepare(`INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, 'ordered', ?)`).bind(id(), person.id, paymentId, f.item.id, f.size, f.name, f.number, now()),
    audit(ctx, 'Jersey order added', `${person.name.trim()}, size ${f.size}, ${euro(amount)} ${method}`),
  ]);
  return json({ ok: true }, 201);
}
export async function updateOrder(ctx) {
  const { env: { DB: db }, data } = ctx;
  const o = await db.prepare(`SELECT o.*, trim(pe.name) name FROM orders o JOIN people pe ON pe.id = o.person_id WHERE o.id = ? AND o.status IN ('ordered','ready','delivered')`).bind(ctx.id).first();
  if (!o) throw new HttpError(404, 'Order not found.');
  const status = oneOf(data.status ?? o.status, ['ordered', 'ready', 'delivered'], 'Status');
  const f = 'size' in data ? await orderFields(db, data, o.product_id, o.size) : { size: o.size, name: o.print_name, number: o.print_number };
  await db.batch([db.prepare('UPDATE orders SET status = ?, size = ?, print_name = ?, print_number = ? WHERE id = ?').bind(status, f.size, f.name, f.number, o.id), audit(ctx, 'Jersey order', `${o.name}, size ${f.size}: ${status}`)]);
  return json({ ok: true });
}

/* ---------- Costs ---------- */
export const listExpenses = async ({ env }) => json(await all(env.DB.prepare(`SELECT e.*, s.title session_title, s.starts_at session_starts FROM expenses e LEFT JOIN sessions s ON s.id = e.session_id ORDER BY spent_on DESC, e.created_at DESC LIMIT 1000`)));
async function expenseFields(db, d) {
  if (d.session_id) await findSession(db, d.session_id);
  return {
    spent_on: pastDate(d.spent_on, 'Date'), category: text(d.category, 'Category', 40), description: text(d.description, 'Description', 160), amount_cents: int(d.amount_cents, 'Amount in cents', 1, 10000000), session_id: d.session_id || null,
    paid_to: optional(d.paid_to, 'Paid to', 80), paid_by: optional(d.paid_by, 'Paid by', 80), method: d.method ? oneOf(d.method, ['card', 'cash', 'bank'], 'Method') : null, to_pay: d.to_pay === true ? 1 : 0,
    note: optional(d.note, 'Note', 400), receipt_ref: optional(d.receipt_ref, 'Receipt or invoice number', 60),
  };
}
export async function addExpense(ctx) {
  const db = ctx.env.DB;
  const e = { ...await expenseFields(db, ctx.data), added_by: ctx.who || 'Super Admin' };
  // Without Money, a Captain/Coach can only say what they spent on one of their games. The Super Admin sees it and pays them back.
  const captain = !allowed(ctx.user, 'money');
  if (captain) {
    if (!e.session_id) throw bad('Choose the game or event this was for.');
    Object.assign(e, { to_pay: 1, paid_by: e.paid_by || ctx.who });
  }
  const keys = Object.keys(e);
  await db.batch([
    db.prepare(`INSERT INTO expenses (id, created_at, ${keys.join(', ')}) VALUES (?, ?, ${keys.map(() => '?').join(', ')})`).bind(id(), now(), ...Object.values(e)),
    audit(ctx, 'Expense added', `${e.category}, ${e.description}, ${euro(e.amount_cents)}`),
    captain ? notify(db, 'cost', `${ctx.who} added a cost to pay back: ${e.description}, ${euro(e.amount_cents)}.`) : null,
  ].filter(Boolean));
  return json({ ok: true }, 201);
}
const findExpense = async (db, expenseId) => {
  const e = await db.prepare('SELECT * FROM expenses WHERE id = ?').bind(expenseId).first();
  if (!e) throw new HttpError(404, 'Expense not found.');
  return e;
};
export async function updateExpense(ctx) {
  const db = ctx.env.DB;
  const old = await findExpense(db, ctx.id);
  const e = await expenseFields(db, ctx.data);
  if (old.id.startsWith('pitch-')) e.session_id = old.session_id; // it belongs to its game
  await db.batch([
    db.prepare(`UPDATE expenses SET ${Object.keys(e).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(e), old.id),
    audit(ctx, 'Expense changed', `${e.category}, ${e.description}, ${old.amount_cents === e.amount_cents ? '' : `${euro(old.amount_cents)} to `}${euro(e.amount_cents)}${old.to_pay && !e.to_pay ? ', now paid' : ''}`),
  ]);
  return json({ ok: true });
}
export async function deleteExpense(ctx) {
  const db = ctx.env.DB;
  const e = await findExpense(db, ctx.id);
  if (e.id.startsWith('pitch-')) throw new HttpError(409, 'This cost came from charging a game. Undo the charge on that session instead.');
  await db.batch([db.prepare('DELETE FROM expenses WHERE id = ?').bind(e.id), audit(ctx, 'Expense deleted', `${e.category}, ${e.description}, ${euro(e.amount_cents)}`)]);
  return json({ ok: true });
}

/* ---------- Payments typed in by hand ---------- */
/** Card payments made on the website are SumUp's record, so only refunds can change those. */
async function handTyped(db, paymentId) {
  const p = await db.prepare('SELECT * FROM payments WHERE id = ?').bind(paymentId).first();
  if (!p) throw new HttpError(404, 'Payment not found.');
  if (![...MANUAL, 'sheet'].includes(p.method)) throw new HttpError(409, 'Card payments made on the website can’t be changed. You can refund them.');
  if (p.refunded_cents) throw new HttpError(409, 'Part of this payment has been refunded, so it can’t be changed.');
  return p;
}
export async function updatePayment(ctx) {
  const { env: { DB: db }, data } = ctx;
  const p = await handTyped(db, ctx.id);
  const amount = int(data.amount_cents, 'Amount in cents', 1, 10000000), on = pastDate(data.paid_on, 'Date'), description = text(data.description, 'Note', 160);
  const method = p.method === 'sheet' && data.method === 'sheet' ? 'sheet' : oneOf(data.method, MANUAL, 'Method');
  await db.batch([
    db.prepare('UPDATE payments SET amount_cents = ?, paid_on = ?, description = ?, method = ? WHERE id = ?').bind(amount, on, description, method, p.id),
    db.prepare(`UPDATE ledger SET amount_cents = ?, on_date = ?, note = ? WHERE payment_id = ? AND kind = 'payment'`).bind(amount, on, description, p.id),
    audit(ctx, 'Payment changed', `${p.payer_name}, ${euro(p.amount_cents)} to ${euro(amount)}, ${dmy(on)}`),
  ]);
  return json({ ok: true });
}
export async function deletePayment(ctx) {
  const db = ctx.env.DB;
  const p = await handTyped(db, ctx.id);
  if (await db.prepare('SELECT 1 FROM orders WHERE payment_id = ?1 UNION SELECT 1 FROM memberships WHERE payment_id = ?1 UNION SELECT 1 FROM bookings WHERE payment_id = ?1').bind(p.id).first()) throw new HttpError(409, 'This paid for a membership, jersey or game. Refund it instead, so both stay in step.');
  await db.batch([
    db.prepare('DELETE FROM ledger WHERE payment_id = ?').bind(p.id), db.prepare('DELETE FROM payments WHERE id = ?').bind(p.id),
    audit(ctx, 'Payment deleted', `${p.payer_name}, ${p.description}, ${euro(p.amount_cents)} ${p.method}, ${dmy(p.paid_on)}`),
  ]);
  return json({ ok: true });
}
