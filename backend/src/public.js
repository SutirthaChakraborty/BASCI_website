import { HttpError, all, bad, clientIp, email, euro, id, int, irishNow, json, notify, now, oneOf, optional, rateLimit, settings, text } from './util.js';
import { IS_MEMBER, announceNewPlayer, balances, claimPlace, demoAllowed, expire, findOrCreatePerson, fulfil, gameNote, mustTakePayments, startCheckout, sync, takesPayments, watchNumbers } from './payments.js';
import { playerToken, readPlayer } from './auth.js';
import { teamsFor } from './teams.js';
import { whereIs } from './places.js';
import { AVATAR, profileOf, profileWork, readProfile } from './profile.js';
import { clubCard, lineupReady } from './matchday.js';
import { resolvePlan } from './drills.js';
import { weatherFor } from './extras.js';

export const POSITIONS = ['GK', 'DEF', 'MID', 'FWD', 'ANY'];
const MIN_CARD = 100; // smallest card payment, in cents
const LIVE = `(b.status = 'confirmed' OR (b.status = 'pending' AND b.hold_until > ?1))`;
const first = (name) => name.trim().split(' ')[0];
const irishIn = (hours) => irishNow(new Date(Date.now() + hours * 3600000));

export const plans = async ({ env }) => json(await all(env.DB.prepare('SELECT id, name, description, price_cents FROM plans WHERE active = 1 ORDER BY sort')));

export async function club({ env, url }) {
  const s = await settings(env.DB);
  const products = await all(env.DB.prepare('SELECT id, name, description, price_cents, sizes FROM products WHERE active = 1'));
  return json({ payments: takesPayments(env, url), whatsapp: s.whatsapp, cancel_hours: s.cancel_hours, products: products.map((p) => ({ ...p, sizes: p.sizes.split(',') })) });
}

export async function sessions({ env }) {
  const [list, players] = await env.DB.batch([
    env.DB.prepare(`SELECT s.*, (SELECT COUNT(*) FROM bookings b WHERE b.session_id = s.id AND ${LIVE}) taken
      FROM sessions s WHERE s.status != 'cancelled' AND s.ends_at > ?2
        -- every event, however far ahead, and the next 24 games
        AND (s.event IS NOT NULL OR s.id IN (SELECT g.id FROM sessions g WHERE g.event IS NULL AND g.status != 'cancelled' AND g.ends_at > ?2 ORDER BY g.starts_at LIMIT 24)) ORDER BY s.starts_at LIMIT 100`).bind(now(), irishNow()),
    env.DB.prepare(`SELECT b.id, b.session_id, b.name, b.hide_name, pe.position, pe.rating FROM bookings b JOIN sessions s ON s.id = b.session_id JOIN people pe ON pe.id = b.person_id
      WHERE b.status = 'confirmed' AND s.status != 'cancelled' AND s.ends_at > ? ORDER BY b.created_at`).bind(irishNow()),
  ]);
  const c = await settings(env.DB);
  const weather = c.show_weather === '0' ? new Map() : await weatherFor(env.DB, list.results);
  // Only first names and positions ever leave the server here: no full names, contacts, balances or ratings.
  return json(list.results.map((s) => {
    const mine = players.results.filter((p) => p.session_id === s.id);
    const shown = (p) => ({ name: p.hide_name ? null : first(p.name), position: p.position });
    const ready = lineupReady(s, mine.length, c);
    const plan = s.training ? resolvePlan(s) : null;
    return {
      id: s.id, sport: s.sport, event: s.event, event_label: s.event_label, about: s.about, title: s.title, starts_at: s.starts_at, ends_at: s.ends_at, venue: s.venue, where: whereIs(s), price_cents: s.price_cents, pricing: s.pricing,
      capacity: s.capacity, taken: s.taken, open: s.status === 'open' && s.starts_at > irishNow(), confirmed: Boolean(s.confirmed_at), needed: s.min_players, moved_from: s.moved_from, players: mine.map(shown),
      teams: ready ? teamsFor(s, mine).teams.map((t) => ({ name: t.name, players: t.players.map(shown) })) : null,
      training: Boolean(s.training), plan: plan ? { minutes: plan.minutes, parts: plan.parts.map(({ id: _id, ...d }) => d) } : null, weather: weather.get(s.id) || null,
    };
  }));
}

/** Members who agreed to be shown: first name, avatar, sports and the year they joined. Nothing else leaves the server. */
export async function members({ env }) {
  const rows = await all(env.DB.prepare(`SELECT pe.name, pe.interests, ${AVATAR('pe.id')}, (SELECT MIN(m.starts_on) FROM memberships m WHERE m.person_id = pe.id AND m.starts_on IS NOT NULL) since,
    (SELECT MAX(m.created_at) FROM memberships m WHERE m.person_id = pe.id AND m.status = 'active') latest
    FROM people pe WHERE pe.show_on_site = 1 AND pe.archived = 0 AND ${IS_MEMBER('pe', '?1')} ORDER BY latest DESC, pe.created_at DESC LIMIT 300`).bind(irishNow().slice(0, 10)));
  return json(rows.map((p) => ({ name: first(p.name), avatar: p.avatar, interests: p.interests ? p.interests.split(',') : [], since: p.since ? p.since.slice(0, 4) : null })));
}

/* ---------- The player's own page ---------- */
const mustBePlayer = async (request, env) => {
  const p = await readPlayer(request, env);
  if (!p) throw new HttpError(401, 'This private link no longer works. Ask the club for a new one.');
  return p;
};
export async function me({ request, env }) {
  const db = env.DB;
  const p = await mustBePlayer(request, env);
  const c = await settings(db);
  const [bal, member, ledger, bookings, term, calledOff, answers] = await Promise.all([
    balances(db, p.id),
    db.prepare(`SELECT ${IS_MEMBER('p', '?2')} m FROM people p WHERE p.id = ?1`).bind(p.id, irishNow().slice(0, 10)).first(),
    all(db.prepare('SELECT amount_cents, kind, note, on_date FROM ledger WHERE person_id = ? ORDER BY on_date DESC, created_at DESC LIMIT 60').bind(p.id)),
    all(db.prepare(`SELECT b.id, b.session_id, b.status, b.price_cents, s.starts_at, s.moved_from, pay.checkout_url FROM bookings b JOIN sessions s ON s.id = b.session_id LEFT JOIN payments pay ON pay.id = b.payment_id
      WHERE b.person_id = ?2 AND ${LIVE} AND s.status != 'cancelled' AND s.starts_at > ?3`).bind(now(), p.id, irishNow())),
    db.prepare(`SELECT MAX(ends_on) e FROM memberships WHERE person_id = ? AND status = 'active'`).bind(p.id).first(),
    all(db.prepare(`SELECT s.title, s.starts_at FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.person_id = ? AND b.status = 'confirmed' AND s.status = 'cancelled' AND s.starts_at > ? ORDER BY s.starts_at`).bind(p.id, irishIn(-48))),
    all(db.prepare('SELECT date_id, answer FROM poll_answers WHERE person_id = ?').bind(p.id)),
  ]);
  const games = (await db.prepare(`SELECT COUNT(*) n FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.person_id = ? AND b.status = 'confirmed' AND s.status != 'cancelled' AND s.starts_at < ? AND COALESCE(b.attended, 1) = 1`).bind(p.id, irishNow()).first()).n;
  return json({
    name: p.name.trim(), position: p.position, ask_position: p.position === 'ANY' && !p.position_chosen, phone: p.phone, email: p.email, member: Boolean(member.m), member_until: term.e, discount_pct: member.m ? c.discount_pct : 0,
    ...profileOf({ ...p, avatar: (await db.prepare('SELECT id FROM avatars WHERE person_id = ?').bind(p.id).first())?.id }),
    ...bal, can_owe_cents: p.is_new ? 0 : c.owe_limit_cents, games, ledger, called_off: calledOff, answers: Object.fromEntries(answers.map((a) => [a.date_id, a.answer])),
    bookings: bookings.map((b) => ({ ...b, can_cancel: b.status === 'pending' || Boolean(b.moved_from) || b.starts_at > irishIn(c.cancel_hours) })),
    card: await clubCard(db, p, c),
  });
}
export async function updateMe({ request, env, data }) {
  const p = await mustBePlayer(request, env);
  const mail = data.email ? email(data.email) : p.email;
  if (mail !== p.email && await env.DB.prepare('SELECT 1 FROM people WHERE email = ? AND id != ?').bind(mail, p.id).first()) throw new HttpError(409, 'That email is already used by another player. Ask the club to join the two records.');
  const profile = readProfile(data);
  const set = { ...profile.set, email: mail };
  if ('position' in data) Object.assign(set, { position: oneOf(data.position, POSITIONS, 'Position'), position_chosen: 1 });
  if ('phone' in data) set.phone = optional(data.phone, 'Phone', 30);
  await env.DB.batch(profileWork(env.DB, p.id, { set, avatar: profile.avatar }));
  return json({ ok: true });
}

/** Who is acting: the player whose private link is on this device, or the person named in the form. */
export async function whoIs({ request, env, data }) {
  const known = await readPlayer(request, env);
  if (known) return { person: known, known: true, created: false };
  const found = await findOrCreatePerson(env.DB, {
    name: text(data.name, 'Name', 80), email: email(data.email), phone: optional(data.phone, 'Phone', 30), position: data.position ? oneOf(data.position, POSITIONS, 'Position') : null,
  }, { fromWebsite: true });
  return { ...found, known: false };
}
// A brand new player gets their private link at once. For an existing email it is never handed out, because anyone could type it.
export const withToken = async (env, who, out) => json(who.created ? { ...out, token: await playerToken(env, who.person) } : out);

export async function book(ctx) {
  const { request, env, url, data } = ctx;
  const db = env.DB;
  await rateLimit(db, `checkout:${clientIp(request)}`, 20, 30);
  const s = await db.prepare('SELECT * FROM sessions WHERE id = ?').bind(text(data.session_id, 'Session')).first();
  if (!s || s.status !== 'open' || s.starts_at <= irishNow()) throw new HttpError(409, 'Booking for this session is closed.');
  if (s.price_cents > 0 && !(await readPlayer(request, env))) mustTakePayments(env, url);
  const who = await whoIs(ctx);
  const { person, known } = who;
  const mine = await db.prepare(`SELECT b.status, p.checkout_url FROM bookings b LEFT JOIN payments p ON p.id = b.payment_id WHERE b.session_id = ?2 AND b.person_id = ?3 AND ${LIVE}`).bind(now(), s.id, person.id).first();
  if (mine?.status === 'confirmed') throw new HttpError(409, 'You are already on the list for this session.');
  if (mine?.checkout_url) return withToken(env, who, { url: mine.checkout_url }); // carry on with the unfinished payment

  const c = await settings(db);
  const isMember = (await db.prepare(`SELECT ${IS_MEMBER('p', '?2')} m FROM people p WHERE p.id = ?1`).bind(person.id, s.starts_at.slice(0, 10)).first()).m;
  const price = Math.round(isMember ? s.price_cents * (1 - c.discount_pct / 100) : s.price_cents);
  const place = (paymentId, holdUntil) => claimPlace(db, { sessionId: s.id, personId: person.id, paymentId, name: person.name.trim(), hideName: data.hide_name === true, status: paymentId ? 'pending' : 'confirmed', holdUntil, price });
  // Only someone using their own private link may spend a balance or pay later.
  const available = known ? (await balances(db, person.id)).available : 0;
  // Until a game is confirmed, a place counts only once it is paid for, so the admin can rely on the number. Events are always paid up front.
  const allowed = price === 0 || (known && available - price >= -(person.is_new || !s.confirmed_at || s.event ? 0 : c.owe_limit_cents));
  const least = Math.max(MIN_CARD, allowed ? 0 : price - available);
  if (data.amount_cents === undefined && allowed) {
    if (!(await place().run()).meta.changes) throw new HttpError(409, 'Sorry, the last place has just been taken.');
    await announceNewPlayer(db, person.id);
    await watchNumbers(db, s.id);
    return withToken(env, who, { booked: true });
  }
  const amount = data.amount_cents === undefined ? least : int(data.amount_cents, 'Amount', 1, 50000);
  if (amount < least) throw bad(`Pay at least ${euro(least)} to join this session.`);
  return withToken(env, who, { url: await startCheckout(env, url, { personId: person.id, name: person.name.trim(), kind: s.sport, description: gameNote(s), amount, wallet: true }, place) });
}

export async function cancelBooking({ request, env, id: bookingId }) {
  const db = env.DB;
  const p = await mustBePlayer(request, env);
  const b = await db.prepare(`SELECT b.*, s.title, s.starts_at, s.moved_from, s.settled_at FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.id = ? AND b.person_id = ? AND b.status != 'cancelled'`).bind(bookingId, p.id).first();
  if (!b || b.settled_at) throw new HttpError(404, 'Booking not found.');
  const { cancel_hours: hours } = await settings(db);
  // Someone who signed up for another day may leave at any time before the start.
  if (b.status === 'confirmed' && b.starts_at <= irishIn(b.moved_from ? 0 : hours)) throw new HttpError(409, `It’s less than ${hours} hours to the game. Please message the club.`);
  // Dropping the payment link means a payment finished later goes to their balance and doesn't bring the place back.
  await db.prepare(`UPDATE bookings SET status = 'cancelled', payment_id = CASE status WHEN 'pending' THEN NULL ELSE payment_id END WHERE id = ?`).bind(b.id).run();
  await watchNumbers(db, b.session_id);
  if (b.status === 'confirmed') await notify(db, 'cancelled', `${p.name.trim()} can no longer play ${gameNote(b)}. Their place is open again.`, p.id).run();
  return json({ ok: true });
}

export async function topUp({ request, env, url, data }) {
  await rateLimit(env.DB, `checkout:${clientIp(request)}`, 20, 30);
  const p = await mustBePlayer(request, env);
  return json({ url: await startCheckout(env, url, { personId: p.id, name: p.name.trim(), kind: 'football', description: 'Balance top-up', amount: int(data.amount_cents, 'Amount in cents', MIN_CARD, 50000), wallet: true }) });
}

const unfinished = (db, personId, kind, description) => db.prepare(`SELECT checkout_url url FROM payments WHERE person_id = ? AND kind = ? AND description = ? AND status = 'pending' AND expires_at > ? AND checkout_url IS NOT NULL`).bind(personId, kind, description, now()).first();
export async function join(ctx) {
  const { request, env, url, data } = ctx;
  const db = env.DB;
  await rateLimit(db, `checkout:${clientIp(request)}`, 20, 30);
  const plan = await db.prepare('SELECT * FROM plans WHERE id = ? AND active = 1').bind(text(data.plan_id, 'Plan')).first();
  if (!plan) throw new HttpError(409, 'That plan is not available.');
  mustTakePayments(env, url);
  const profile = readProfile(data, { complete: true });
  const who = await whoIs(ctx);
  const own = who.known || who.created;
  const details = JSON.stringify({ ...profile, own });
  const description = `${plan.name} (12 months)`;
  const open = await unfinished(db, who.person.id, 'membership', description);
  if (open && own) await db.prepare(`UPDATE memberships SET details = ? WHERE person_id = ? AND plan_id = ? AND status = 'pending' AND payment_id IN (SELECT id FROM payments WHERE status = 'pending')`).bind(details, who.person.id, plan.id).run();
  return withToken(env, who, open || { url: await startCheckout(env, url, { personId: who.person.id, name: who.person.name.trim(), kind: 'membership', description, amount: plan.price_cents },
    (paymentId) => db.prepare(`INSERT INTO memberships (id, person_id, plan_id, payment_id, status, created_at, details) VALUES (?, ?, ?, ?, 'pending', ?, ?)`).bind(id(), who.person.id, plan.id, paymentId, now(), details)) });
}
export async function order(ctx) {
  const { request, env, url, data } = ctx;
  const db = env.DB;
  await rateLimit(db, `checkout:${clientIp(request)}`, 20, 30);
  const item = await db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').bind(text(data.product_id, 'Item')).first();
  if (!item) throw new HttpError(409, 'That item is not available.');
  mustTakePayments(env, url);
  const size = oneOf(data.size, item.sizes.split(','), 'Size');
  const printName = optional(data.print_name, 'Name on the back', 14);
  const number = optional(data.print_number, 'Number', 2);
  if (number && !/^\d{1,2}$/.test(number)) throw bad('Choose a number from 0 to 99.');
  const who = await whoIs(ctx);
  const description = `${item.name}, size ${size}${printName || number ? ` (${[printName, number].filter(Boolean).join(' ')})` : ''}`;
  const open = await unfinished(db, who.person.id, 'jersey', description);
  return withToken(env, who, open || { url: await startCheckout(env, url, { personId: who.person.id, name: who.person.name.trim(), kind: 'jersey', description, amount: item.price_cents },
    (paymentId) => db.prepare(`INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`).bind(id(), who.person.id, paymentId, item.id, size, printName, number, now())) });
}

/* ---------- Payment results ---------- */
export async function paymentStatus({ env, url }) {
  const find = () => env.DB.prepare('SELECT * FROM payments WHERE id = ?').bind(url.searchParams.get('ref') || '').first();
  let p = await find();
  if (!p) throw new HttpError(404, 'Payment not found.');
  if (p.status === 'pending') { try { await sync(env, p); p = await find(); } catch { /* the page asks again */ } }
  const placed = await env.DB.prepare('SELECT b.status, s.confirmed_at FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.payment_id = ?').bind(p.id).first();
  return json({ status: p.status, description: p.description, amount_cents: p.amount_cents, kind: p.kind, wallet: Boolean(p.wallet), booking: placed?.status ?? null, game_confirmed: Boolean(placed?.confirmed_at) });
}
/** SumUp's notice only says "look again", so its content is never trusted: `sync` asks SumUp directly. */
export async function sumupWebhook({ request, env }) {
  const event = await request.json().catch(() => ({}));
  if (typeof event?.id === 'string') {
    const p = await env.DB.prepare(`SELECT * FROM payments WHERE checkout_id = ? AND status IN ('pending','expired')`).bind(event.id).first();
    if (p) await sync(env, p);
  }
  return new Response(null, { status: 204 });
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Practice checkout: stands in for SumUp on localhost only. */
export async function demoCheckout({ request, env, url }) {
  if (!demoAllowed(env, url)) throw new HttpError(404, 'Not found.');
  const p = await env.DB.prepare(`SELECT * FROM payments WHERE id = ? AND method = 'demo'`).bind(url.searchParams.get('ref') || '').first();
  if (!p) throw new HttpError(404, 'Payment not found.');
  if (request.method === 'POST') {
    const pay = (await request.formData()).get('action') === 'pay';
    if (pay) await fulfil(env, p.id); else await expire(env.DB, p.id);
    const back = { membership: 'join', jersey: 'jersey' }[p.kind] || 'play';
    return new Response(null, { status: 303, headers: { location: pay ? `/pages/payment.html?ref=${p.id}` : `/pages/${back}.html?cancelled=1` } });
  }
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Practice checkout</title>
<style>body{font:16px system-ui;background:#f1f3f5;display:grid;place-items:center;min-height:100vh;margin:0}main{background:#fff;padding:32px;border-radius:12px;width:min(360px,80vw)}b{display:block;font-size:32px;margin:8px 0 24px}button{width:100%;padding:12px;border-radius:8px;border:1px solid #1a5f2a;font:inherit;margin-top:8px;cursor:pointer;background:#fff}button[value=pay]{background:#1a5f2a;color:#fff}small{color:#a33}</style>
<main><small>Practice checkout. No real money is taken.</small><p>${esc(p.description)}</p><b>${euro(p.amount_cents)}</b>
<form method="post"><button name="action" value="pay">Pay (practice)</button><button name="action" value="cancel">Cancel</button></form></main></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
