import { checkSiteSetting, isSiteSetting } from './website.js';
import { HttpError, NUMBER_SETTINGS, addDays, addYear, all, audit, bad, date, dateTime, dmy, email, euro, id, int, irishNow, json, notify, now, oneOf, optional, price, settings, text, today } from './util.js';
import { BALANCE, IS_MEMBER, RESERVED, charge, claimPlace, findOrCreatePerson, gameNote, insertPayment, ledgerRow, live, manualPayment, nextTerm, shares, syncAll, watchNumbers } from './payments.js';
import { EXTRAS, allowed, codeHash, isAdminPassword, newCode, playerToken } from './auth.js';
import { AVATAR, ageOf, profileOf, profileWork, readProfile } from './profile.js';
import { refund } from './sumup.js';
import { autoTeams, teamNames, teamsFor } from './teams.js';
import { POSITIONS } from './public.js';
import { placeFields, whereIs } from './places.js';
import { exportGames, historyOf } from './records.js';
import { lineupReady } from './matchday.js';

export const MANUAL = ['cash', 'bank', 'link', 'wix'];
const METHODS = ['sumup', 'demo', 'sheet', ...MANUAL];
const KINDS = ['football', 'badminton', 'membership', 'jersey', 'other'];
const isCaptain = (ctx) => ctx.user.role === 'captain';
/** The Super Admin, or a Captain/Coach login with this switched on. */
const has = (ctx, extra) => allowed(ctx.user, extra);
export const pastDate = (v, label) => { if (date(v, label) > today()) throw bad(`${label} can't be in the future.`); return v; };

/* ---------- Sessions ---------- */
const EVENTS = ['tournament', 'women', 'social', 'badminton', 'cricket', 'hike', 'other'];
function sessionFields(d) {
  const f = {
    sport: oneOf(d.sport, ['football', 'badminton', 'other'], 'Sport'), event: d.event ? oneOf(d.event, EVENTS, 'Type of event') : null, event_label: d.event === 'other' ? optional(d.event_label, 'Kind of event', 40) : null, about: optional(d.about, 'Details', 600), title: text(d.title, 'Title', 80),
    starts_at: dateTime(d.starts_at, 'Start'), ends_at: dateTime(d.ends_at, 'End'), venue: text(d.venue, 'Place', 160), ...placeFields(d),
    pricing: oneOf(d.pricing, ['split', 'fixed'], 'Pricing'), price_cents: price(d.price_cents), pitch_cost_cents: int(d.pitch_cost_cents, 'Pitch cost in cents', 0, 1000000),
    capacity: int(d.capacity, 'Maximum players', 1, 200), min_players: int(d.min_players ?? 1, 'Players needed', 1, 200),
  };
  if (f.event) f.pricing = 'fixed'; // everyone knows the price of an event when they sign up
  if (f.min_players > f.capacity) throw bad('Players needed can\'t be more than the maximum players.');
  if (f.ends_at <= f.starts_at) throw bad('The end must be after the start.');
  return f;
}
const PAYING = `b.session_id = s.id AND b.status = 'confirmed' AND b.free = 0 AND b.attended IS NOT 0`;
/** How much of a place is still unpaid: what the player owes the club overall, up to the price of the place. */
const OWING = `MIN(b.price_cents, MAX(0, ${RESERVED('b.person_id')} - ${BALANCE('b.person_id')}))`;
const SESSION_SQL = `SELECT s.*,
  (SELECT COUNT(*) FROM bookings b WHERE b.session_id = s.id AND b.status = 'confirmed') players,
  (SELECT COUNT(*) FROM bookings b WHERE b.session_id = s.id AND b.status = 'pending' AND b.hold_until > ?1) held,
  (SELECT COALESCE(-SUM(l.amount_cents), 0) FROM ledger l JOIN bookings b ON b.id = l.booking_id WHERE b.session_id = s.id) charged_cents,
  (SELECT COALESCE(SUM(e.amount_cents), 0) FROM expenses e WHERE e.session_id = s.id) cost_cents,
  CASE WHEN s.event IS NOT NULL AND s.status != 'cancelled' THEN (SELECT COALESCE(SUM(b.price_cents), 0) FROM bookings b WHERE ${PAYING}) END expected_cents,
  CASE WHEN s.event IS NOT NULL AND s.status != 'cancelled' THEN (SELECT COALESCE(SUM(b.price_cents - ${OWING}), 0) FROM bookings b WHERE ${PAYING}) END collected_cents
  FROM sessions s`;
/** Captains set a game's price and pitch cost, but what comes in and goes out stays with the Super Admin. */
const forUser = (ctx, s) => { s.where = whereIs(s); delete s.teams; if (!has(ctx, 'money')) { delete s.charged_cents; delete s.cost_cents; delete s.expected_cents; delete s.collected_cents; } return s; };
export const listSessions = async (ctx) => json((await all(ctx.env.DB.prepare(`${SESSION_SQL} ORDER BY s.starts_at DESC LIMIT 300`).bind(now()))).map((s) => forUser(ctx, s)));
export const findSession = async (db, sessionId) => {
  const s = await db.prepare(`${SESSION_SQL} WHERE s.id = ?2`).bind(now(), sessionId).first();
  if (!s) throw new HttpError(404, 'Session not found.');
  return s;
};
const unsettled = (s) => { if (s.settled_at) throw new HttpError(409, 'This game has been charged. Undo the charge first.'); return s; };

export async function createSessions(ctx) {
  const { env: { DB: db }, data } = ctx;
  const f = sessionFields(data);
  const weeks = int(data.weeks ?? 1, 'Number of weeks', 1, 26);
  const confirmed = data.confirmed === true ? now() : null;
  const shift = (t, w) => addDays(t.slice(0, 10), w * 7) + t.slice(10);
  const work = Array.from({ length: weeks }, (_, w) => db.prepare(`INSERT INTO sessions (event, event_label, about, id, sport, title, starts_at, ends_at, venue, eircode, lat, lng, map_url, pricing, price_cents, pitch_cost_cents, capacity, min_players, confirmed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(f.event, f.event_label, f.about, id(), f.sport, f.title, shift(f.starts_at, w), shift(f.ends_at, w), f.venue, f.eircode, f.lat, f.lng, f.map_url, f.pricing, f.price_cents, f.pitch_cost_cents, f.capacity, f.min_players, confirmed, now()));
  // A game added by hand takes that date, so the weekly games don't add another one.
  const fill = db.prepare(`UPDATE sessions SET slot = substr(starts_at, 1, 10) WHERE slot IS NULL AND source = 'web' AND sport = 'football' AND event IS NULL AND status != 'cancelled' AND starts_at >= ?1
    AND NOT EXISTS (SELECT 1 FROM sessions o WHERE o.id != sessions.id AND (o.slot = substr(sessions.starts_at, 1, 10) OR (o.slot IS NULL AND o.rowid < sessions.rowid AND substr(o.starts_at, 1, 10) = substr(sessions.starts_at, 1, 10))))`).bind(today());
  await db.batch([...work, fill, audit(ctx, 'Session added', `${gameNote(f)}, ${euro(f.price_cents)}${weeks > 1 ? `, repeated for ${weeks} weeks` : ''}`)]);
  return json({ created: weeks }, 201);
}

export async function getSession(ctx) {
  const db = ctx.env.DB;
  const s = await findSession(db, ctx.id);
  const roster = await all(db.prepare(`SELECT b.id, b.person_id, trim(b.name) name, b.status, b.attended, b.free, b.price_cents, pe.position, pe.rating, pe.phone, pe.is_new, ${BALANCE('pe.id')} balance,
    (SELECT -l.amount_cents FROM ledger l WHERE l.booking_id = b.id) charged_cents, p.id payment_id, p.amount_cents paid_cents, p.refunded_cents, p.method,
    CASE WHEN b.free = 0 AND b.status = 'confirmed' AND s.status != 'cancelled' THEN ${OWING} ELSE 0 END owing_cents,
    -- what can go back if this player leaves, or because the game is cancelled: never more than they paid, less what they owe elsewhere
    CASE WHEN p.wallet = 1 AND p.status IN ('paid','partly_refunded') THEN MAX(0, MIN(p.amount_cents - p.refunded_cents, ${BALANCE('pe.id')} - ${RESERVED('pe.id')}
      + CASE WHEN s.status != 'cancelled' AND s.settled_at IS NULL AND b.free = 0 AND b.status = 'confirmed' THEN b.price_cents ELSE 0 END)) ELSE 0 END refundable_cents
    FROM bookings b JOIN people pe ON pe.id = b.person_id JOIN sessions s ON s.id = b.session_id LEFT JOIN payments p ON p.id = b.payment_id WHERE b.session_id = ?1 AND (b.status = 'confirmed' OR (b.status = 'pending' AND b.hold_until > ?2)) ORDER BY b.status, b.created_at`).bind(s.id, now()));
  const t = teamsFor(s, roster.filter((r) => r.status === 'confirmed').map(({ id: pid, name, position, rating }) => ({ id: pid, name, position, rating })));
  if (!has(ctx, 'money')) for (const r of roster) for (const k of ['balance', 'charged_cents', 'price_cents', 'free', 'payment_id', 'paid_cents', 'refunded_cents', 'method', 'refundable_cents', 'owing_cents']) delete r[k];
  if (!has(ctx, 'players')) for (const r of roster) delete r.phone;
  // What was spent on this game. A Captain/Coach sees what they can add to: the list, not the club's other money.
  const costs = await all(db.prepare('SELECT id, spent_on, category, description, amount_cents, paid_by, paid_to, to_pay, note, added_by FROM expenses WHERE session_id = ? ORDER BY spent_on, created_at').bind(s.id));
  const c = await settings(db);
  // Whether the website shows the teams right now, and whether that is because every confirmed game shows them.
  return json({ ...forUser(ctx, s), roster, costs, teams: t.teams, teams_auto: t.auto, teams_shown: lineupReady(s, roster.filter((r) => r.status === 'confirmed').length, c), teams_always: c.teams_on_confirm !== '0' });
}

export async function updateSession(ctx) {
  const { env: { DB: db }, data } = ctx;
  const old = unsettled(await findSession(db, ctx.id));
  const f = sessionFields({ ...data, min_players: data.min_players ?? old.min_players });
  const status = oneOf(data.status, ['open', 'closed', 'cancelled'], 'Status');
  if (f.capacity < old.players + old.held) throw bad(`${old.players + old.held} places are already taken, so the maximum can't be lower than that.`);
  const changes = [];
  if (old.price_cents !== f.price_cents) changes.push(`price ${euro(old.price_cents)} to ${euro(f.price_cents)}`);
  if (old.pitch_cost_cents !== f.pitch_cost_cents) changes.push(`pitch cost ${euro(old.pitch_cost_cents)} to ${euro(f.pitch_cost_cents)}`);
  if (old.venue !== f.venue) changes.push(`place ${old.venue} to ${f.venue}`);
  if (old.status !== status) changes.push(`status ${old.status} to ${status}`);
  await db.batch([
    db.prepare('UPDATE sessions SET event=?, event_label=?, about=?, sport=?, title=?, starts_at=?, ends_at=?, venue=?, eircode=?, lat=?, lng=?, map_url=?, pricing=?, price_cents=?, pitch_cost_cents=?, capacity=?, min_players=?, status=? WHERE id=?')
      .bind(f.event, f.event_label, f.about, f.sport, f.title, f.starts_at, f.ends_at, f.venue, f.eircode, f.lat, f.lng, f.map_url, f.pricing, f.price_cents, f.pitch_cost_cents, f.capacity, f.min_players, status, old.id),
    audit(ctx, 'Session changed', `${gameNote(f)}${changes.length ? `: ${changes.join(', ')}` : ''}`),
    // Refunds are the Super Admin's job, so they have to hear about it.
    ...(isCaptain(ctx) && status === 'cancelled' && old.status !== 'cancelled' ? [notify(db, 'cancelled', `${ctx.who} cancelled ${gameNote(f)}.${old.players ? ` ${old.players} ${old.players === 1 ? 'person was' : 'people were'} signed up: open it to refund anyone who paid.` : ''}`)] : []),
  ]);
  await watchNumbers(db, old.id);
  return json({ ok: true });
}

/** The pitch is booked, so the game goes ahead. Or not after all: back to collecting players. */
export async function confirmSession(ctx) {
  const { env: { DB: db }, data } = ctx;
  const s = unsettled(await findSession(db, ctx.id));
  if (s.status === 'cancelled') throw new HttpError(409, 'This game is cancelled.');
  const yes = data.confirmed !== false;
  const pitch = data.pitch_cost_cents === undefined ? s.pitch_cost_cents : int(data.pitch_cost_cents, 'Pitch cost in cents', 0, 1000000);
  await db.batch([
    db.prepare('UPDATE sessions SET confirmed_at = ?, pitch_cost_cents = ? WHERE id = ?').bind(yes ? s.confirmed_at || now() : null, pitch, s.id),
    audit(ctx, yes ? 'Game confirmed' : 'Game no longer confirmed', `${gameNote(s)}, ${s.players} ${s.players === 1 ? 'player' : 'players'}`),
  ]);
  return json({ ok: true });
}

/** Another day or time. Everyone stays signed up, and the website says where the game moved from. */
export async function moveSession(ctx) {
  const { env: { DB: db }, data } = ctx;
  const s = unsettled(await findSession(db, ctx.id));
  if (s.status === 'cancelled') throw new HttpError(409, 'This game is cancelled.');
  const starts = dateTime(data.starts_at, 'Start'), ends = dateTime(data.ends_at, 'End');
  if (ends <= starts) throw bad('The end must be after the start.');
  if (starts <= irishNow()) throw bad('Choose a time in the future.');
  if (starts === s.starts_at && ends === s.ends_at) throw bad('That is when the game already is.');
  const from = s.moved_from || s.starts_at;
  const venue = data.venue === undefined ? null : text(data.venue, 'Place', 160);
  const elsewhere = venue !== null && venue !== s.venue; // the old pin and Eircode belong to the old place
  await db.batch([
    db.prepare(`UPDATE sessions SET starts_at = ?1, ends_at = ?2, moved_from = ?3, confirmed_at = ?4, venue = ?5${elsewhere ? ', eircode = NULL, lat = NULL, lng = NULL, map_url = NULL' : ''} WHERE id = ?6`)
      .bind(starts, ends, from === starts ? null : from, data.confirmed === true ? s.confirmed_at || now() : null, venue ?? s.venue, s.id),
    audit(ctx, 'Game moved', `${s.title}: ${dmy(s.starts_at)} ${s.starts_at.slice(11)} to ${dmy(starts)} ${starts.slice(11)}`),
  ]);
  await watchNumbers(db, s.id);
  return json({ ok: true });
}

/** Put players on the list: people already known, or one new name. */
export async function addPlayers(ctx) {
  const { env: { DB: db }, data } = ctx;
  const s = unsettled(await findSession(db, ctx.id));
  const people = [];
  if (Array.isArray(data.person_ids)) {
    if (!data.person_ids.length || data.person_ids.length > 60) throw bad('Choose up to 60 players.');
    for (const pid of data.person_ids) people.push(await findPerson(db, pid));
  } else {
    const { person, created } = await findOrCreatePerson(db, { name: text(data.name, 'Name', 80), email: data.email ? email(data.email) : null, phone: optional(data.phone, 'Phone', 30), position: data.position ? oneOf(data.position, POSITIONS, 'Position') : 'ANY' });
    if (created && isCaptain(ctx)) await notify(db, 'new_player', `${ctx.who} added a new player: ${person.name}.`, person.id).run();
    people.push(person);
  }
  const { discount_pct: discount } = await settings(db);
  let added = 0;
  for (const p of people) {
    if (await db.prepare(`SELECT 1 FROM bookings WHERE session_id = ? AND person_id = ? AND status = 'confirmed'`).bind(s.id, p.id).first()) {
      if (people.length === 1) throw new HttpError(409, `${p.name.trim()} is already on the list.`);
      continue;
    }
    const member = (await db.prepare(`SELECT ${IS_MEMBER('p', '?2')} m FROM people p WHERE p.id = ?1`).bind(p.id, s.starts_at.slice(0, 10)).first()).m;
    const free = data.free === true && has(ctx, 'money');
    const r = await claimPlace(db, { sessionId: s.id, personId: p.id, name: p.name.trim(), status: 'confirmed', free, price: free ? 0 : Math.round(member ? s.price_cents * (1 - discount / 100) : s.price_cents) }).run();
    if (!r.meta.changes) throw new HttpError(409, s.status === 'cancelled' ? 'This session is cancelled.' : `This session is full${added ? `. ${added} added` : ''}. Raise the maximum first.`);
    added++;
  }
  await watchNumbers(db, s.id);
  await audit(ctx, 'Players added', `${gameNote(s)}: ${people.map((p) => p.name.trim()).join(', ')}`).run();
  return json({ added }, 201);
}

export async function updateBooking(ctx) {
  const { env: { DB: db }, data } = ctx;
  const b = await db.prepare(`SELECT b.*, s.title, s.starts_at, s.settled_at FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.id = ?`).bind(ctx.id).first();
  if (!b || b.status !== 'confirmed') throw new HttpError(404, 'Player not found.');
  unsettled(b);
  if (data.remove === true) {
    await db.batch([db.prepare(`UPDATE bookings SET status = 'cancelled' WHERE id = ?`).bind(b.id), audit(ctx, 'Player removed', `${b.name}, ${gameNote(b)}`)]);
    await watchNumbers(db, b.session_id);
  } else {
    if (![null, true, false].includes(data.attended)) throw bad('Attendance is not valid.');
    await db.prepare('UPDATE bookings SET attended = ? WHERE id = ?').bind(data.attended === null ? null : Number(data.attended), b.id).run();
  }
  return json({ ok: true });
}

/** Save teams made by hand, go back to automatic ones, or suggest a fresh mix. */
export async function saveTeams(ctx) {
  const { env: { DB: db }, data } = ctx;
  const s = await findSession(db, ctx.id);
  const roster = await all(db.prepare(`SELECT b.id, trim(b.name) name, pe.position, pe.rating FROM bookings b JOIN people pe ON pe.id = b.person_id WHERE b.session_id = ? AND b.status = 'confirmed' ORDER BY b.created_at`).bind(s.id));
  if (data.suggest) {
    const list = autoTeams(roster, int(data.count ?? 2, 'Number of teams', 2, 4), Math.random);
    return json({ teams: list.map((players, i) => ({ name: teamNames[i], players })) });
  }
  let saved = null;
  if (data.teams !== null) {
    if (!Array.isArray(data.teams) || data.teams.length < 2 || data.teams.length > 4) throw bad('Make between 2 and 4 teams.');
    const known = new Set(roster.map((r) => r.id));
    const seen = new Set();
    saved = data.teams.map((t) => ({ name: text(t?.name, 'Team name', 30), ids: (Array.isArray(t.ids) ? t.ids : []).filter((x) => known.has(x) && !seen.has(x) && seen.add(x)) }));
  }
  const published = data.published === true ? 1 : 0;
  await db.batch([
    db.prepare('UPDATE sessions SET teams = ?, teams_published = ? WHERE id = ?').bind(saved && JSON.stringify(saved), published, s.id),
    audit(ctx, published ? 'Teams published' : saved ? 'Teams saved' : 'Teams set to automatic', gameNote(s)),
  ]);
  return json({ ok: true });
}

export async function settle(ctx) {
  const { env: { DB: db }, data } = ctx;
  const s = unsettled(await findSession(db, ctx.id));
  if (s.status === 'cancelled') throw new HttpError(409, 'This session is cancelled, so nobody is charged.');
  if (!s.confirmed_at) throw new HttpError(409, 'Confirm this game before charging players.');
  const terms = {
    pitch: int(data.pitch_cost_cents, 'Pitch cost in cents', 0, 1000000), surcharge: int(data.surcharge_pct, 'Card fee percentage', 0, 100),
    discount: int(data.discount_pct, 'Member discount', 0, 100), extra: int(data.extra ?? 0, 'Extra people', 0, 50),
  };
  if (s.pricing === 'split' && !terms.pitch) throw bad('Enter the pitch cost to share it.');
  if (data.preview === true) return json({ shares: await shares(db, s, terms) });
  if (s.starts_at.slice(0, 10) > today()) throw new HttpError(409, 'This game hasn’t been played yet.');
  const list = await charge(db, s, terms);
  await audit(ctx, 'Game charged', `${gameNote(s)}: ${list.length} players, ${euro(list.reduce((t, r) => t + r.cents, 0))}`).run();
  return json({ charged: list.length });
}
export async function unsettle(ctx) {
  const db = ctx.env.DB;
  const s = await findSession(db, ctx.id);
  if (!s.settled_at) throw new HttpError(409, 'This game has not been charged.');
  await db.batch([
    db.prepare(`DELETE FROM ledger WHERE kind = 'game' AND booking_id IN (SELECT id FROM bookings WHERE session_id = ?)`).bind(s.id),
    db.prepare('DELETE FROM expenses WHERE id = ?').bind(`pitch-${s.id}`),
    db.prepare(`UPDATE sessions SET settled_at = NULL, settle_note = 'hold' WHERE id = ?`).bind(s.id),
    audit(ctx, 'Charge undone', gameNote(s)),
  ]);
  return json({ ok: true });
}

/* ---------- Payments ---------- */
function paymentFilter(url) {
  const q = url.searchParams;
  const where = [];
  const args = [];
  const add = (sql, ...v) => { where.push(sql); args.push(...v); };
  if (q.get('from')) add('COALESCE(paid_on, substr(created_at,1,10)) >= ?', date(q.get('from'), 'From'));
  if (q.get('to')) add('COALESCE(paid_on, substr(created_at,1,10)) <= ?', date(q.get('to'), 'To'));
  if (q.get('kind')) add('kind = ?', oneOf(q.get('kind'), KINDS, 'Type'));
  if (q.get('method')) add('method = ?', oneOf(q.get('method'), METHODS, 'Method'));
  if (q.get('unfinished') !== '1') add(`status NOT IN ('pending','expired')`);
  if (q.get('search')) {
    const like = `%${q.get('search').slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`;
    add(`(payer_name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR person_id IN (SELECT id FROM people WHERE email LIKE ? ESCAPE '\\'))`, like, like, like);
  }
  return [where.length ? `WHERE ${where.join(' AND ')}` : '', args];
}
const PAYMENT_COLS = `payments.id, person_id, payer_name, (SELECT email FROM people WHERE id = person_id) email, kind, description, amount_cents, fee_cents, refunded_cents, wallet, status, method, created_at, paid_on`;
export async function listPayments({ env, url }) {
  const [where, args] = paymentFilter(url);
  const [rows, total] = await env.DB.batch([
    env.DB.prepare(`SELECT ${PAYMENT_COLS} FROM payments ${where} ORDER BY COALESCE(paid_on, substr(created_at,1,10)) DESC, created_at DESC LIMIT 200`).bind(...args),
    env.DB.prepare(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN paid_on IS NOT NULL THEN amount_cents - refunded_cents END), 0) sum FROM payments ${where}`).bind(...args),
  ]);
  return json({ rows: rows.results, count: total.results[0].n, total_cents: total.results[0].sum });
}
/** Money received outside the website. With a player, it goes on their balance; otherwise it is general income. */
export async function addPayment(ctx) {
  const { env: { DB: db }, data } = ctx;
  const person = data.person_id ? await findPerson(db, data.person_id) : null;
  const p = {
    personId: person?.id, wallet: Boolean(person), name: person ? person.name.trim() : text(data.name, 'Name', 80), kind: person ? 'football' : oneOf(data.kind, ['football', 'badminton', 'other'], 'Type'),
    description: person ? optional(data.description, 'Note', 160) || 'Payment to balance' : text(data.description, 'Description', 160),
    amount: int(data.amount_cents, 'Amount in cents', 1, 10000000), method: oneOf(data.method, MANUAL, 'Method'), paidOn: pastDate(data.paid_on, 'Date'),
  };
  await db.batch([...manualPayment(db, p), audit(ctx, 'Payment added', `${p.name}, ${p.description}, ${euro(p.amount)} ${p.method}`)]);
  return json({ ok: true }, 201);
}

export async function refundPayment(ctx) {
  const { env, data } = ctx;
  const db = env.DB;
  const p = await db.prepare('SELECT * FROM payments WHERE id = ?').bind(ctx.id).first();
  if (!p || !['paid', 'partly_refunded'].includes(p.status)) throw new HttpError(409, 'This payment can’t be refunded.');
  const amount = int(data.amount_cents, 'Refund in cents', 1, p.amount_cents - p.refunded_cents);
  if (p.method === 'sumup' && !live(env)) throw new HttpError(503, 'SumUp is not connected.');
  if (p.method === 'sumup' && !p.transaction_id) throw new HttpError(409, 'SumUp has no charge for this payment.');
  // Record it first, and only if nothing changed since it was read, so a double click can't refund twice.
  const total = p.refunded_cents + amount;
  const state = total >= p.amount_cents ? 'refunded' : 'partly_refunded';
  const claim = await db.prepare(`UPDATE payments SET refunded_cents = ?, status = ? WHERE id = ? AND refunded_cents = ? AND status = ?`).bind(total, state, p.id, p.refunded_cents, p.status).run();
  if (!claim.meta.changes) throw new HttpError(409, 'This payment was just changed. Reload and check it.');
  let unsure = false;
  if (p.method === 'sumup') {
    try { await refund(env, p.transaction_id, amount); } catch (e) {
      if (!e.unknown) {
        await db.prepare('UPDATE payments SET refunded_cents = ?, status = ? WHERE id = ?').bind(p.refunded_cents, p.status, p.id).run();
        throw e;
      }
      unsure = true;
    }
  }
  const work = [db.prepare('INSERT INTO refunds VALUES (?, ?, ?, ?, ?)').bind(id(), p.id, amount, today(), now()), audit(ctx, 'Refund', `${p.payer_name}, ${p.description}, ${euro(amount)} (${p.method})`)];
  if (p.wallet) work.push(ledgerRow(db, { personId: p.person_id, amount: -amount, kind: 'refund', paymentId: p.id, note: 'Money returned' }));
  if (state === 'refunded') work.push(...['memberships', 'orders'].map((t) => db.prepare(`UPDATE ${t} SET status = 'cancelled' WHERE payment_id = ?`).bind(p.id)));
  if (unsure) work.push(notify(db, 'problem', `SumUp did not confirm the ${euro(amount)} refund to ${p.payer_name}. It is recorded here, so check in SumUp that it went out.`, p.person_id));
  await db.batch(work);
  return json({ ok: true, warning: unsure ? 'SumUp did not confirm this refund. Check it in SumUp before trying again.' : null });
}

/* ---------- Players ---------- */
export const findPerson = async (db, personId) => {
  const p = await db.prepare('SELECT * FROM people WHERE id = ?').bind(String(personId)).first();
  if (!p) throw new HttpError(404, 'Player not found.');
  return p;
};
const PLAYED = `FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.person_id = pe.id AND b.status = 'confirmed' AND s.status != 'cancelled' AND substr(s.starts_at,1,10) <= ?1 AND COALESCE(b.attended, 1) = 1`;
// People who started a sign-up on the website but never paid or played are left out.
const PEOPLE_SQL = `SELECT pe.id, trim(pe.name) name, pe.email, pe.phone, pe.position, pe.position_chosen, pe.rating, pe.coach_note, pe.member_flag, pe.is_new, pe.archived, pe.birth_day, pe.birth_month, pe.birth_year, pe.gender, pe.size, pe.interests, pe.show_on_site, ${AVATAR('pe.id')}, m.plan_id, m.starts_on, m.ends_on,
  ${IS_MEMBER('pe', '?1')} member, ${BALANCE('pe.id')} balance, ${RESERVED('pe.id')} reserved, (SELECT COUNT(*) ${PLAYED}) games, (SELECT MAX(substr(s.starts_at,1,10)) ${PLAYED}) last_played,
  (SELECT COALESCE(SUM(amount_cents - refunded_cents), 0) FROM payments p WHERE p.person_id = pe.id AND p.paid_on IS NOT NULL) spent_cents
  FROM people pe LEFT JOIN memberships m ON m.id = (SELECT id FROM memberships x WHERE x.person_id = pe.id AND x.status = 'active' ORDER BY (x.starts_on <= ?1 AND x.ends_on >= ?1) DESC, x.ends_on DESC LIMIT 1)
  WHERE pe.is_new = 0 OR EXISTS (SELECT 1 FROM bookings b WHERE b.person_id = pe.id AND b.status = 'confirmed') OR EXISTS (SELECT 1 FROM payments p WHERE p.person_id = pe.id AND p.paid_on IS NOT NULL)
    OR EXISTS (SELECT 1 FROM poll_answers a WHERE a.person_id = pe.id)
  ORDER BY pe.name COLLATE NOCASE`;
export async function listPeople(ctx) {
  let rows = await all(ctx.env.DB.prepare(PEOPLE_SQL).bind(today()));
  // Without Players: just enough to pick someone for a game. Without Money: nothing about what anyone paid or owes.
  if (!has(ctx, 'players')) rows = rows.filter((p) => !p.archived).map(({ id: pid, name, position, position_chosen, rating, coach_note, games, last_played, is_new, balance, reserved, member }) => ({ id: pid, name, position, position_chosen, rating, coach_note, games, last_played, is_new, ...(has(ctx, 'money') ? { balance, reserved, member } : {}) }));
  else if (!has(ctx, 'money')) for (const p of rows) for (const k of MONEY_KEYS) delete p[k];
  return json({ today: today(), rows });
}
const MONEY_KEYS = ['balance', 'reserved', 'spent_cents'];
export async function getPerson(ctx) {
  const { env, id: personId } = ctx;
  const p = await findPerson(env.DB, personId);
  if (!has(ctx, 'money')) {
    const h = await historyOf(env.DB, p.id);
    p.avatar = (await env.DB.prepare('SELECT id FROM avatars WHERE person_id = ?').bind(p.id).first())?.id;
    const plain = (list, ...drop) => list.map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !drop.includes(k))));
    return json({ ...p, ...profileOf(p), games: plain(h.games, 'charged_cents', 'free'), memberships: plain(h.memberships, 'amount_cents'), orders: plain(h.orders, 'amount_cents') });
  }
  p.avatar = (await env.DB.prepare('SELECT id FROM avatars WHERE person_id = ?').bind(p.id).first())?.id;
  return json({ ...p, ...profileOf(p), ledger: await all(env.DB.prepare('SELECT amount_cents, kind, note, on_date FROM ledger WHERE person_id = ? ORDER BY on_date DESC, created_at DESC LIMIT 200').bind(p.id)), ...(await historyOf(env.DB, p.id)) });
}
export async function addPerson(ctx) {
  const { env: { DB: db }, data } = ctx;
  const profile = readProfile(data);
  const { person, created } = await findOrCreatePerson(db, { name: text(data.name, 'Name', 80), email: data.email ? email(data.email) : null, phone: optional(data.phone, 'Phone', 30), position: oneOf(data.position, POSITIONS, 'Position') });
  if (!created) throw new HttpError(409, `${person.name.trim()} is already in the list.`);
  await db.batch([...profileWork(db, person.id, profile), audit(ctx, 'Player added', person.name)]);
  return json({ id: person.id }, 201);
}
/** Change only the fields that were sent. A Captain/Coach may change position and rating, for the teams. */
export async function updatePerson(ctx) {
  const { env: { DB: db }, data } = ctx;
  const p = await findPerson(db, ctx.id);
  let set = {}, avatar;
  if ('position' in data) set.position = oneOf(data.position, POSITIONS, 'Position');
  if ('rating' in data) set.rating = int(data.rating, 'Rating', 1, 5);
  if ('coach_note' in data) set.coach_note = optional(data.coach_note, 'The note', 400);
  // The member discount changes what people pay, so it goes with Money. Anything a login may not change is left as it was.
  if ('member_flag' in data && has(ctx, 'money')) { if (typeof data.member_flag !== 'boolean') throw bad('That change is not valid.'); set.member_flag = Number(data.member_flag); }
  if (has(ctx, 'players')) {
    if ('name' in data) set.name = text(data.name, 'Name', 80);
    if ('email' in data) set.email = data.email ? email(data.email) : null;
    if ('phone' in data) set.phone = optional(data.phone, 'Phone', 30);
    for (const k of ['archived', 'is_new']) if (k in data) { if (typeof data[k] !== 'boolean') throw bad('That change is not valid.'); set[k] = Number(data[k]); }
    const more = readProfile(data);
    set = { ...set, ...more.set };
    avatar = more.avatar;
  }
  const keys = Object.keys(set);
  if (!keys.length && avatar === undefined) throw bad('Nothing to change.');
  if (set.email && await db.prepare('SELECT 1 FROM people WHERE email = ? AND id != ?').bind(set.email, p.id).first()) throw new HttpError(409, 'Another player already has that email. You can merge them instead.');
  await db.batch([
    ...profileWork(db, p.id, { set, avatar }),
    audit(ctx, 'Player changed', `${p.name.trim()}: ${[...new Set([...keys.map((k) => ({ member_flag: 'member discount', is_new: 'checked', birth_day: 'birthday', birth_month: 'birthday', birth_year: 'birthday', interests: 'sports', adult_at: '18 or over', show_on_site: set.show_on_site ? 'shown on the website' : 'not shown on the website' }[k] || k)), ...(avatar === undefined ? [] : ['avatar'])])].join(', ')}`),
  ]);
  return json({ ok: true });
}
export async function updatePositions(ctx) {
  const { env: { DB: db }, data } = ctx;
  if (!Array.isArray(data.rows) || !data.rows.length || data.rows.length > 300) throw bad('Send up to 300 players.');
  const work = data.rows.map((r) => db.prepare('UPDATE people SET position = ?, rating = COALESCE(?, rating) WHERE id = ?').bind(oneOf(r?.position, POSITIONS, 'Position'), r.rating ? int(r.rating, 'Rating', 1, 5) : null, String(r.id)));
  await db.batch([...work, audit(ctx, 'Positions updated', `${work.length} players`)]);
  return json({ updated: work.length });
}
export async function adjustBalance(ctx) {
  const { env: { DB: db }, data } = ctx;
  const p = await findPerson(db, ctx.id);
  const amount = int(data.amount_cents, 'Amount in cents', -1000000, 1000000);
  if (!amount) throw bad('Enter an amount.');
  const note = text(data.note, 'Reason', 160);
  await db.batch([ledgerRow(db, { personId: p.id, amount, kind: 'adjustment', note }), audit(ctx, 'Balance corrected', `${p.name.trim()}, ${amount > 0 ? '+' : ''}${euro(amount)}: ${note}`)]);
  return json({ ok: true });
}
export async function personLink(ctx) {
  const { env, data, url } = ctx;
  const p = await findPerson(env.DB, ctx.id);
  if (data.renew === true) {
    p.link_version++;
    await env.DB.batch([env.DB.prepare('UPDATE people SET link_version = ? WHERE id = ?').bind(p.link_version, p.id), audit(ctx, 'Private link replaced', p.name.trim())]);
  }
  // After the # so the browser never sends it to a server or another site.
  return json({ link: `${url.origin}/pages/play.html#me=${await playerToken(env, p)}` });
}
/** The same person twice: move everything from `ctx.id` to `into`, then remove the duplicate. */
export async function mergePeople(ctx) {
  const { env: { DB: db }, data } = ctx;
  const from = await findPerson(db, ctx.id);
  const into = await findPerson(db, data.into);
  if (from.id === into.id) throw bad('Choose a different player.');
  await db.batch([
    ...['bookings', 'payments', 'ledger', 'memberships', 'orders', 'notifications'].map((t) => db.prepare(`UPDATE ${t} SET person_id = ? WHERE person_id = ?`).bind(into.id, from.id)),
    // When both answered the same date, the kept player's answer stands.
    db.prepare('UPDATE OR IGNORE poll_answers SET person_id = ? WHERE person_id = ?').bind(into.id, from.id),
    db.prepare('DELETE FROM poll_answers WHERE person_id = ?').bind(from.id),
    db.prepare('UPDATE OR IGNORE avatars SET person_id = ? WHERE person_id = ?').bind(into.id, from.id),
    db.prepare('DELETE FROM avatars WHERE person_id = ?').bind(from.id),
    db.prepare('DELETE FROM people WHERE id = ?').bind(from.id),
    db.prepare(`UPDATE people SET email = COALESCE(email, ?), phone = COALESCE(phone, ?), position = CASE position WHEN 'ANY' THEN ? ELSE position END, position_chosen = MAX(position_chosen, ?), member_flag = MAX(member_flag, ?) WHERE id = ?`).bind(from.email, from.phone, from.position, from.position_chosen, from.member_flag, into.id),
    ...profileWork(db, into.id, { set: Object.fromEntries((into.birth_year ? [] : ['birth_day', 'birth_month', 'birth_year']).concat('gender', 'size', 'interests', 'adult_at', 'show_on_site').map((k) => [k, from[k]])) }, { onlyBlanks: true }),
    audit(ctx, 'Players merged', `${from.name.trim()} into ${into.name.trim()}`),
  ]);
  return json({ ok: true });
}

/* ---------- Prices and settings ---------- */
export const listPlans = async ({ env }) => json(await all(env.DB.prepare('SELECT * FROM plans ORDER BY sort')));
const itemFields = (d) => {
  if (typeof d.active !== 'boolean') throw bad('Availability is not valid.');
  return [text(d.name, 'Name', 60), text(d.description, 'Description', 200), int(d.price_cents, 'Price in cents', 100, 100000), Number(d.active)];
};
export async function updatePlan(ctx) {
  const db = ctx.env.DB;
  const old = await db.prepare('SELECT * FROM plans WHERE id = ?').bind(ctx.id).first();
  if (!old) throw new HttpError(404, 'Plan not found.');
  const f = itemFields(ctx.data);
  await db.batch([db.prepare('UPDATE plans SET name = ?, description = ?, price_cents = ?, active = ? WHERE id = ?').bind(...f, old.id), audit(ctx, 'Plan changed', `${f[0]}: ${euro(old.price_cents)} to ${euro(f[2])}, ${f[3] ? 'on sale' : 'hidden'}`)]);
  return json({ ok: true });
}
export async function addPlan(ctx) {
  const db = ctx.env.DB;
  const f = itemFields(ctx.data);
  await db.batch([db.prepare('INSERT INTO plans (id, name, description, price_cents, active, sort) SELECT ?, ?, ?, ?, ?, COALESCE(MAX(sort), 0) + 1 FROM plans').bind(`plan-${id().slice(0, 8)}`, ...f), audit(ctx, 'Plan added', `${f[0]}, ${euro(f[2])}`)]);
  return json({ ok: true }, 201);
}
export const listProducts = async ({ env }) => json(await all(env.DB.prepare('SELECT * FROM products')));
export async function updateProduct(ctx) {
  const db = ctx.env.DB;
  const old = await db.prepare('SELECT * FROM products WHERE id = ?').bind(ctx.id).first();
  if (!old) throw new HttpError(404, 'Item not found.');
  const f = itemFields(ctx.data);
  const sizes = text(ctx.data.sizes, 'Sizes', 120).split(',').map((x) => x.trim()).filter(Boolean).join(',');
  if (!sizes) throw bad('Enter at least one size.');
  await db.batch([db.prepare('UPDATE products SET name = ?, description = ?, price_cents = ?, active = ?, sizes = ? WHERE id = ?').bind(...f, sizes, old.id), audit(ctx, 'Jersey changed', `${euro(old.price_cents)} to ${euro(f[2])}, sizes ${sizes}, ${f[3] ? 'on sale' : 'hidden'}`)]);
  return json({ ok: true });
}
const LIMITS = { owe_limit_cents: 20000, cancel_hours: 168, surcharge_pct: 100, discount_pct: 100, fee_pct: 20, auto_charge_hours: 168, teams_hours: 72 };
export const getSettings = async ({ env }) => json({ ...await settings(env.DB), sumup: live(env) });
/** A Captain/Coach with Website may change what the website says; the club's rules and prices stay with the Super Admin. */
export async function updateSettings(ctx) {
  const db = ctx.env.DB;
  const old = await settings(db);
  const work = [];
  const changed = [];
  for (const [k, v] of Object.entries(ctx.data)) {
    if (!(k in old)) throw bad('That setting does not exist.');
    if (ctx.user.role !== 'admin' && !((isSiteSetting(k) || k === 'whatsapp') && has(ctx, 'website'))) throw new HttpError(403, 'Only the Super Admin can change that.');
    let value = v;
    if (isSiteSetting(k)) value = checkSiteSetting(k, v);
    else if (k === 'fee_pct') { if (typeof v !== 'number' || !(v >= 0 && v <= 20)) throw bad('The SumUp fee must be between 0 and 20%.'); }
    else if (NUMBER_SETTINGS.includes(k)) int(v, 'That number', 0, LIMITS[k]);
    else { value = text(v, 'Link', 300); if (!/^https:\/\/[^\s"'<>]+$/.test(value)) throw bad('Links must start with https://'); }
    if (value !== old[k]) { changed.push(`${k.replace(/_(cents|pct)$/, '').replace(/_/g, ' ')}: ${old[k] === '' ? 'nothing' : old[k]} to ${value === '' ? 'nothing' : value}`); work.push(db.prepare('UPDATE settings SET value = ? WHERE key = ?').bind(String(value), k)); }
  }
  if (work.length) await db.batch([...work, audit(ctx, 'Settings changed', changed.join(', '))]);
  return json({ ok: true });
}

/* ---------- Captain/Coach logins, alerts, activity ---------- */
const canList = (v) => { if (!Array.isArray(v) || v.some((x) => !EXTRAS.includes(x))) throw bad('That permission is not valid.'); return EXTRAS.filter((x) => v.includes(x)); };
const CAN_WORDS = { players: 'players', money: 'money', website: 'website' };
const canText = (list) => (list.length ? `games, events, ${list.map((x) => CAN_WORDS[x]).join(', ')}` : 'games and events only');
export const listStaff = async ({ env }) => json((await all(env.DB.prepare('SELECT id, name, can, created_at FROM staff ORDER BY name'))).map((s) => ({ ...s, can: s.can.split(',').filter(Boolean) })));
/** Choose what a Captain/Coach login can do. It applies the next time they open a page: nobody has to sign in again. */
export async function setStaffCan(ctx) {
  const db = ctx.env.DB;
  const s = await db.prepare('SELECT * FROM staff WHERE id = ?').bind(ctx.id).first();
  if (!s) throw new HttpError(404, 'Login not found.');
  const can = canList(ctx.data.can);
  await db.batch([db.prepare('UPDATE staff SET can = ? WHERE id = ?').bind(can.join(','), s.id), audit(ctx, 'Captain/Coach permissions changed', `${s.name}: ${canText(can)}`)]);
  return json({ ok: true });
}
export async function addStaff(ctx) {
  const { env, data } = ctx;
  const name = text(data.name, 'Name', 60);
  const { hash, code } = await staffPassword(env, data.password);
  const can = 'can' in data ? canList(data.can) : [];
  await env.DB.batch([env.DB.prepare('INSERT INTO staff (id, name, code_hash, created_at, can) VALUES (?, ?, ?, ?, ?)').bind(id(), name, hash, now(), can.join(',')), audit(ctx, 'Captain/Coach login added', `${name}: ${canText(can)}`)]);
  return json({ code }, 201); // a made-up password is shown once; only a hash is kept
}
/** The password the Super Admin chose, or a made-up one when none is given. */
async function staffPassword(env, chosen) {
  if (chosen === undefined || chosen === null || chosen === '') { const code = newCode(); return { code, hash: await codeHash(env, code) }; }
  const s = String(chosen).trim();
  if (s.length < 12 || s.length > 200) throw bad('Use at least 12 characters for the password.');
  if (await isAdminPassword(env, s)) throw bad('Choose a different password from the Super Admin’s.');
  const hash = await codeHash(env, s);
  if (await env.DB.prepare('SELECT 1 FROM staff WHERE code_hash = ?').bind(hash).first()) throw new HttpError(409, 'Another Captain/Coach login already uses that password.');
  return { code: null, hash };
}
/** A new password. The login gets a new id, so anyone signed in with the old one is signed out. */
export async function updateStaff(ctx) {
  const { env, data } = ctx;
  const s = await env.DB.prepare('SELECT * FROM staff WHERE id = ?').bind(ctx.id).first();
  if (!s) throw new HttpError(404, 'Login not found.');
  const { hash, code } = await staffPassword(env, data.password);
  await env.DB.batch([env.DB.prepare('UPDATE staff SET id = ?, code_hash = ? WHERE id = ?').bind(id(), hash, s.id), audit(ctx, 'Captain/Coach password changed', s.name)]);
  return json({ code });
}
export async function removeStaff(ctx) {
  const db = ctx.env.DB;
  const s = await db.prepare('SELECT * FROM staff WHERE id = ?').bind(ctx.id).first();
  if (!s) throw new HttpError(404, 'Login not found.');
  await db.batch([db.prepare('DELETE FROM staff WHERE id = ?').bind(s.id), audit(ctx, 'Captain/Coach login removed', s.name)]);
  return json({ ok: true });
}
export async function listNotifications({ env }) {
  const [rows, n] = await env.DB.batch([
    env.DB.prepare(`SELECT n.*, pe.is_new FROM notifications n LEFT JOIN people pe ON pe.id = n.person_id ORDER BY n.at DESC LIMIT 60`),
    env.DB.prepare('SELECT COUNT(*) n FROM notifications WHERE is_read = 0'),
  ]);
  return json({ rows: rows.results, unread: n.results[0].n });
}
export async function readNotifications({ env }) {
  await env.DB.prepare('UPDATE notifications SET is_read = 1 WHERE is_read = 0').run();
  return json({ ok: true });
}
export const listAudit = async ({ env }) => json(await all(env.DB.prepare('SELECT at, who, action, detail FROM audit ORDER BY id DESC LIMIT 100')));
export async function checkPayments({ env }) { await syncAll(env); return json({ ok: true }); }

/* ---------- Export ---------- */
/** Names come from the public, so stop spreadsheets treating them as formulas. */
const cell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
const csv = (rows) => {
  const head = Object.keys(rows[0] || { 'No records': 1 });
  return '\ufeff' + [head.map(cell).join(','), ...rows.map((r) => head.map((h) => cell(r[h])).join(','))].join('\r\n');
};
const birthday = (p) => (p.birth_day ? `${p.birth_day}/${p.birth_month}` : null);
export async function exportCsv(ctx) {
  const { env, url, id: what } = ctx;
  // The players list needs Players; every other sheet is about money.
  if (!has(ctx, what === 'people' ? 'players' : 'money')) throw new HttpError(403, 'Your login can’t do this. Ask the Super Admin to switch it on.');
  const money = has(ctx, 'money');
  let rows;
  if (what === 'payments') {
    const [where, args] = paymentFilter(url);
    rows = (await all(env.DB.prepare(`SELECT ${PAYMENT_COLS} FROM payments ${where} ORDER BY COALESCE(paid_at, created_at) DESC`).bind(...args)))
      .map((p) => ({ Date: p.paid_on || p.created_at.slice(0, 10), Name: p.payer_name, Email: p.email, Type: p.kind, Description: p.description, 'Amount (EUR)': p.amount_cents / 100, 'Refunded (EUR)': p.refunded_cents / 100, 'Estimated card fee (EUR)': p.fee_cents / 100, Status: p.status, Method: p.method, Reference: p.id }));
  } else if (what === 'people') {
    rows = (await all(env.DB.prepare(PEOPLE_SQL).bind(today())))
      .map((p) => ({ Name: p.name, ...(money ? { 'Balance (EUR)': p.balance / 100 } : {}), Position: p.position, Rating: p.rating, Member: p.member ? 'yes' : 'no', Email: p.email, Phone: p.phone, Birthday: birthday(p), Age: ageOf(p), Gender: p.gender, Size: p.size, Sports: p.interests, Plan: p.plan_id, 'Member until': p.ends_on, Games: p.games, 'Last played': p.last_played, ...(money ? { 'Total paid (EUR)': p.spent_cents / 100 } : {}) }));
  } else if (what === 'games') {
    rows = await exportGames({ env, url });
  } else if (what === 'costs') {
    rows = (await all(env.DB.prepare('SELECT * FROM expenses ORDER BY spent_on DESC, created_at DESC')))
      .map((e) => ({ Date: e.spent_on, Category: e.category, Description: e.description, 'Paid to': e.paid_to, 'Paid by': e.paid_by, Method: e.method, 'Amount (EUR)': e.amount_cents / 100, Status: e.to_pay ? 'still to pay' : 'paid', 'Receipt or invoice': e.receipt_ref, Note: e.note, 'Added by': e.added_by }));
  } else if (what === 'memberships') {
    rows = (await all(env.DB.prepare(`SELECT trim(pe.name) name, pe.email, pe.phone, pe.birth_day, pe.birth_month, pe.birth_year, pe.gender, pe.size, pe.interests, pl.name plan, m.starts_on, m.ends_on, m.status, p.amount_cents, p.method FROM memberships m JOIN people pe ON pe.id = m.person_id JOIN plans pl ON pl.id = m.plan_id LEFT JOIN payments p ON p.id = m.payment_id WHERE m.status != 'pending' AND m.starts_on IS NOT NULL ORDER BY m.ends_on DESC`)))
      .map((m) => ({ Name: m.name, Email: m.email, Phone: m.phone, Birthday: birthday(m), Age: ageOf(m), Gender: m.gender, Size: m.size, Sports: m.interests, Plan: m.plan, From: m.starts_on, Until: m.ends_on, Status: m.status, 'Paid (EUR)': m.amount_cents === null ? '' : m.amount_cents / 100, Method: m.method }));
  } else if (what === 'jerseys') {
    rows = (await all(env.DB.prepare(`SELECT trim(pe.name) name, o.size, o.print_name, o.print_number, o.status, p.amount_cents, p.refunded_cents, p.method, p.paid_on FROM orders o JOIN people pe ON pe.id = o.person_id JOIN payments p ON p.id = o.payment_id WHERE p.paid_on IS NOT NULL ORDER BY o.created_at DESC`)))
      .map((o) => ({ Date: o.paid_on, Name: o.name, Size: o.size, 'Name on back': o.print_name, Number: o.print_number, Status: o.status, 'Paid (EUR)': o.amount_cents / 100, 'Refunded (EUR)': o.refunded_cents / 100, Method: o.method }));
  } else if (what === 'participation') {
    rows = (await all(env.DB.prepare(`SELECT s.starts_at, s.title, s.sport, s.venue, trim(b.name) name, b.attended, b.free, (SELECT -l.amount_cents FROM ledger l WHERE l.booking_id = b.id) cents FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.status = 'confirmed' ORDER BY s.starts_at DESC, b.created_at`)))
      .map((b) => ({ Date: b.starts_at.slice(0, 10), Session: b.title, Sport: b.sport, Venue: b.venue, Player: b.name, Attended: b.attended === null ? '' : b.attended ? 'yes' : 'no', 'Charged (EUR)': b.cents === null ? '' : b.cents / 100 }));
  } else if (what === 'balances') {
    rows = (await all(env.DB.prepare('SELECT l.on_date, trim(pe.name) name, l.kind, l.note, l.amount_cents FROM ledger l JOIN people pe ON pe.id = l.person_id ORDER BY l.on_date DESC, l.created_at DESC')))
      .map((l) => ({ Date: l.on_date, Player: l.name, Type: l.kind, Note: l.note, 'Amount (EUR)': l.amount_cents / 100 }));
  } else throw new HttpError(404, 'Not found.');
  return new Response(csv(rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="basci-${what}-${today()}.csv"` } });
}
