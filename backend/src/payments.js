import { HttpError, addDays, addYear, all, dmy, euro, id, irishNow, isLocal, notify, now, settings, today } from './util.js';
import { createCheckout, getCheckout } from './sumup.js';
import { profileWork } from './profile.js';

const CHECKOUT_MINUTES = 30; // SumUp's hosted page lasts 30 minutes
const HOLD_MINUTES = 35;
export const live = (env) => Boolean(env.SUMUP_API_KEY && env.SUMUP_MERCHANT_CODE);
export const demoAllowed = (env, url) => env.DEMO_PAYMENTS === '1' && !live(env) && isLocal(url);
export const takesPayments = (env, url) => live(env) || demoAllowed(env, url);
/** Call before saving anyone's details for something that has to be paid for. */
export function mustTakePayments(env, url) {
  if (!takesPayments(env, url)) throw new HttpError(503, 'Online payment is not available yet. Please contact the club.');
}
const inMinutes = (m) => new Date(Date.now() + m * 60000).toISOString();

/* ---------- Balances ---------- */
export const BALANCE = (p) => `(SELECT COALESCE(SUM(l.amount_cents), 0) FROM ledger l WHERE l.person_id = ${p})`;
/** Places already booked but not charged yet. */
export const RESERVED = (p) => `(SELECT COALESCE(SUM(rb.price_cents), 0) FROM bookings rb JOIN sessions rs ON rs.id = rb.session_id
  WHERE rb.person_id = ${p} AND rb.status = 'confirmed' AND rb.free = 0 AND rs.settled_at IS NULL AND rs.status != 'cancelled')`;
export const IS_MEMBER = (p, day) => `(${p}.member_flag = 1 OR EXISTS (SELECT 1 FROM memberships mm WHERE mm.person_id = ${p}.id AND mm.status = 'active' AND ${day} BETWEEN mm.starts_on AND mm.ends_on))`;
export async function balances(db, personId) {
  const r = await db.prepare(`SELECT ${BALANCE('?1')} balance, ${RESERVED('?1')} reserved`).bind(personId).first();
  return { ...r, available: r.balance - r.reserved };
}
export const ledgerRow = (db, r) => db.prepare('INSERT INTO ledger VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(id(), r.personId, r.amount, r.kind, r.bookingId ?? null, r.paymentId ?? null, r.note, r.on ?? today(), now());

/* ---------- People ---------- */
/** Find someone by email, or by exact name when no email is given. Creates them if new. */
export async function findOrCreatePerson(db, { name, email, phone, position }, { fromWebsite = false } = {}) {
  const found = email ? await db.prepare('SELECT * FROM people WHERE email = ?').bind(email).first()
    : await db.prepare('SELECT * FROM people WHERE lower(name) = lower(?) ORDER BY created_at LIMIT 1').bind(name).first();
  if (found) return { person: found, created: false };
  const p = { id: id(), name, email: email || null, link_version: 1, is_new: fromWebsite ? 1 : 0 };
  const r = await db.prepare('INSERT INTO people (id, name, email, phone, position, position_chosen, is_new, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING')
    .bind(p.id, name, p.email, phone || null, position || 'ANY', fromWebsite && position ? 1 : 0, p.is_new, now()).run();
  if (!r.meta.changes) return { person: await db.prepare('SELECT * FROM people WHERE email = ?').bind(email).first(), created: false };
  return { person: p, created: true };
}
/** Tell the admin about a new website sign-up once, and point out existing players it might duplicate. */
export async function announceNewPlayer(db, personId) {
  const p = await db.prepare(`SELECT * FROM people WHERE id = ?1 AND is_new = 1 AND NOT EXISTS (SELECT 1 FROM notifications WHERE person_id = ?1 AND kind = 'new_player')`).bind(personId).first();
  if (!p) return;
  const first = p.name.split(' ')[0].toLowerCase();
  const alike = (await all(db.prepare('SELECT name FROM people WHERE id != ? AND is_new = 0').bind(p.id))).filter((x) => x.name.trim().split(' ')[0].toLowerCase() === first).slice(0, 4);
  await notify(db, 'new_player', `New player: ${p.name}.${alike.length ? ` Could be the same person as ${alike.map((x) => x.name.trim()).join(', ')}.` : ''}`, p.id).run();
}

/* ---------- Places ---------- */
/** Insert a booking only if a place is free. A single statement, so two people can't take the last place. */
export const claimPlace = (db, b) => db.prepare(`
  INSERT INTO bookings (id, session_id, person_id, payment_id, name, hide_name, price_cents, free, status, hold_until, created_at)
  SELECT ?1, s.id, ?3, ?4, ?5, ?6, ?11, ?7, ?8, ?9, ?10 FROM sessions s
  WHERE s.id = ?2 AND s.status != 'cancelled' AND s.settled_at IS NULL AND s.capacity > (
    SELECT COUNT(*) FROM bookings x WHERE x.session_id = s.id AND (x.status = 'confirmed' OR (x.status = 'pending' AND x.hold_until > ?10)))`)
  .bind(b.id ?? id(), b.sessionId, b.personId, b.paymentId ?? null, b.name, b.hideName ? 1 : 0, b.free ? 1 : 0, b.status, b.holdUntil ?? null, now(), b.price ?? 0);

/** Tell the admin, once, when a game that isn't confirmed yet has enough players. Asked again if the number drops and recovers. */
export async function watchNumbers(db, sessionId) {
  const count = `(SELECT COUNT(*) FROM bookings b WHERE b.session_id = sessions.id AND b.status = 'confirmed')`;
  const [, ready] = await db.batch([
    db.prepare(`UPDATE sessions SET ready_at = NULL WHERE id = ? AND confirmed_at IS NULL AND ${count} < min_players`).bind(sessionId),
    db.prepare(`UPDATE sessions SET ready_at = ? WHERE id = ? AND ready_at IS NULL AND confirmed_at IS NULL AND status != 'cancelled' AND ${count} >= min_players`).bind(now(), sessionId),
  ]);
  if (!ready.meta.changes) return;
  const s = await db.prepare(`SELECT *, ${count} n FROM sessions WHERE id = ?`).bind(sessionId).first();
  await notify(db, 'ready', `${gameNote(s)} has ${s.n} ${s.n === 1 ? 'player' : 'players'}, enough to go ahead. Book the pitch, then confirm the game.`).run();
}

/* ---------- Payments ---------- */
export const insertPayment = (db, p) => db.prepare(`INSERT INTO payments
  (id, person_id, payer_name, kind, description, amount_cents, wallet, status, method, created_at, expires_at, paid_at, paid_on)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  .bind(p.id, p.personId ?? null, p.name, p.kind, p.description, p.amount, p.wallet ? 1 : 0, p.status, p.method, now(), p.expiresAt ?? null, p.paidOn ? now() : null, p.paidOn ?? null);

/** Statements that record money received outside the website and, for players, add it to their balance. */
export function manualPayment(db, p) {
  const payment = { ...p, id: p.id ?? id(), status: 'paid' };
  const work = [insertPayment(db, payment)];
  if (p.wallet) work.push(ledgerRow(db, { personId: p.personId, amount: p.amount, kind: 'payment', paymentId: payment.id, note: p.description, on: p.paidOn }));
  return work;
}

/** Save a pending payment plus whatever it is for, then open the checkout page. */
export async function startCheckout(env, url, payment, linked = null) {
  const db = env.DB;
  const demo = demoAllowed(env, url);
  mustTakePayments(env, url);
  const p = { ...payment, id: id(), status: 'pending', method: demo ? 'demo' : 'sumup', expiresAt: inMinutes(HOLD_MINUTES) };
  const [, link] = await db.batch([insertPayment(db, p), ...(linked ? [linked(p.id, p.expiresAt)] : [])]);
  if (linked && !link.meta.changes) {
    await db.prepare('DELETE FROM payments WHERE id = ?').bind(p.id).run();
    throw new HttpError(409, 'Sorry, the last place has just been taken.');
  }
  try {
    let checkoutUrl = `${url.origin}/demo-checkout?ref=${p.id}`;
    let checkoutId = null;
    if (!demo) {
      const c = await createCheckout(env, { payment: p, origin: url.origin, expiresAt: inMinutes(CHECKOUT_MINUTES), notifyUrl: isLocal(url) ? null : `${url.origin}/api/sumup-webhook` });
      if (!c.id || !/^https:\/\//.test(c.hosted_checkout_url || '')) throw new HttpError(502, 'SumUp did not return a payment page.');
      checkoutUrl = c.hosted_checkout_url;
      checkoutId = c.id;
    }
    await db.prepare('UPDATE payments SET checkout_url = ?, checkout_id = ? WHERE id = ?').bind(checkoutUrl, checkoutId, p.id).run();
    return checkoutUrl;
  } catch (e) {
    await expire(db, p.id);
    throw e;
  }
}

/** Mark a payment as paid and deliver what it was for. Safe to repeat: only the first call has any effect. */
export async function fulfil(env, paymentId, transactionId = null) {
  const db = env.DB;
  const p = await db.prepare('SELECT * FROM payments WHERE id = ?').bind(paymentId).first();
  if (!p || !['pending', 'expired'].includes(p.status)) return;
  const unpaid = `EXISTS (SELECT 1 FROM payments WHERE id = ?1 AND status IN ('pending','expired'))`;
  const work = [
    // If the hold ran out, a late payment only gets the place when one is still free. The money is on the balance either way.
    db.prepare(`UPDATE bookings SET status = 'confirmed', hold_until = NULL WHERE payment_id = ?1 AND ${unpaid} AND (status = 'pending' OR EXISTS (
      SELECT 1 FROM sessions s WHERE s.id = bookings.session_id AND s.status != 'cancelled' AND s.settled_at IS NULL AND s.capacity > (
        SELECT COUNT(*) FROM bookings x WHERE x.session_id = s.id AND (x.status = 'confirmed' OR (x.status = 'pending' AND x.hold_until > ?2)))))`).bind(p.id, now()),
    db.prepare(`UPDATE orders SET status = 'ordered' WHERE payment_id = ?1 AND ${unpaid}`).bind(p.id),
  ];
  if (p.kind === 'membership') {
    const [start, end] = await nextTerm(db, p.person_id, today());
    work.push(db.prepare(`UPDATE memberships SET status = 'active', starts_on = ?2, ends_on = ?3 WHERE payment_id = ?1 AND ${unpaid}`).bind(p.id, start, end));
    const m = await db.prepare('SELECT details FROM memberships WHERE payment_id = ?').bind(p.id).first();
    if (m?.details) {
      const { own, ...profile } = JSON.parse(m.details);
      // Someone who only typed a known email can add what is missing, but not change what is there.
      work.push(...profileWork(db, p.person_id, profile, { onlyBlanks: !own }), db.prepare('UPDATE memberships SET details = NULL WHERE payment_id = ?').bind(p.id));
    }
  }
  if (p.wallet) {
    work.push(db.prepare(`INSERT INTO ledger SELECT ?2, person_id, amount_cents, 'payment', NULL, id, 'Paid online: ' || description, ?3, ?4 FROM payments WHERE id = ?1 AND status IN ('pending','expired')`).bind(p.id, id(), today(), now()));
  }
  if (p.kind === 'jersey' || p.kind === 'membership') {
    work.push(db.prepare(`INSERT INTO notifications (id, at, kind, message, person_id) SELECT ?2, ?3, ?4, ?5, person_id FROM payments WHERE id = ?1 AND status IN ('pending','expired')`)
      .bind(p.id, id(), now(), p.kind, `${p.payer_name}: ${p.description}, ${euro(p.amount_cents)} paid.`));
  }
  const fee = p.method === 'sumup' ? Math.round((p.amount_cents * (await settings(db)).fee_pct) / 100) : 0;
  work.push(db.prepare(`UPDATE payments SET status = 'paid', paid_at = ?2, paid_on = ?3, transaction_id = ?4, fee_cents = ?5 WHERE id = ?1 AND status IN ('pending','expired')`).bind(p.id, now(), today(), transactionId, fee));
  const results = await db.batch(work);
  if (!results.at(-1).meta.changes) return; // someone else got here first
  if (p.person_id) await announceNewPlayer(db, p.person_id);
  const joined = await db.prepare(`SELECT session_id FROM bookings WHERE payment_id = ? AND status = 'confirmed'`).bind(p.id).first();
  if (joined) await watchNumbers(db, joined.session_id);
  const missed = await db.prepare(`SELECT s.title, s.starts_at FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.payment_id = ? AND b.status = 'cancelled'`).bind(p.id).first();
  if (missed) await notify(db, 'problem', `${p.payer_name} paid ${euro(p.amount_cents)} for ${gameNote(missed)} after their place had gone. The money is on their balance.`, p.person_id).run();
}

export const expire = (db, paymentId) => db.batch([
  ...['bookings', 'memberships', 'orders'].map((t) => db.prepare(`UPDATE ${t} SET status = 'cancelled' WHERE payment_id = ? AND status = 'pending'`).bind(paymentId)),
  db.prepare('UPDATE memberships SET details = NULL WHERE payment_id = ?').bind(paymentId), // never paid, so not kept
  db.prepare(`UPDATE payments SET status = 'expired' WHERE id = ? AND status = 'pending'`).bind(paymentId),
]);

/** Ask SumUp what really happened. Notices are only a hint; this check is what decides. */
export async function sync(env, p) {
  const over = p.expires_at && p.expires_at < now();
  if (p.method === 'sumup' && p.checkout_id && live(env)) {
    const c = await getCheckout(env, p.checkout_id);
    if (c.status === 'PAID') {
      if (c.checkout_reference !== p.id || c.currency !== 'EUR' || Math.round(c.amount * 100) !== p.amount_cents) {
        await notify(env.DB, 'problem', `A SumUp payment did not match what ${p.payer_name} was asked to pay (${euro(p.amount_cents)}). Check it in SumUp.`, p.person_id).run();
        await env.DB.prepare(`UPDATE payments SET checkout_id = NULL WHERE id = ?`).bind(p.id).run(); // don't check it again
        return;
      }
      return fulfil(env, p.id, c.transactions?.find((t) => t.status === 'SUCCESSFUL')?.id ?? null);
    }
  }
  if (over && p.status === 'pending') await expire(env.DB, p.id);
}
export async function syncAll(env) {
  const list = await all(env.DB.prepare(`SELECT * FROM payments WHERE status = 'pending' AND created_at > ? ORDER BY created_at LIMIT 40`).bind(new Date(Date.now() - 3 * 86400000).toISOString()));
  for (const p of list) { try { await sync(env, p); } catch { /* tried again on the next run */ } }
}

/** Twelve months from `from`, or from the day after the current membership ends. */
export async function nextTerm(db, personId, from) {
  const cur = await db.prepare(`SELECT MAX(ends_on) e FROM memberships WHERE person_id = ? AND status = 'active'`).bind(personId).first();
  const start = cur.e && cur.e >= from ? addDays(cur.e, 1) : from;
  return [start, addDays(addYear(start), -1)];
}

/* ---------- Charging a finished game ---------- */
export const gameNote = (s) => `${s.title}, ${dmy(s.starts_at)}`;
const ROSTER = (day) => `SELECT b.id, b.person_id, b.name, b.price_cents, b.free, b.attended, ${IS_MEMBER('pe', day)} member
  FROM bookings b JOIN people pe ON pe.id = b.person_id WHERE b.session_id = ?1 AND b.status = 'confirmed' ORDER BY b.created_at`;

/** What each player owes: the same sums as the club's old spreadsheet. No-shows marked by staff and free places pay nothing. */
export async function shares(db, session, { pitch, surcharge, discount, extra }) {
  const roster = (await all(db.prepare(ROSTER('?2')).bind(session.id, session.starts_at.slice(0, 10)))).filter((r) => r.attended !== 0);
  const heads = roster.length + extra;
  // Multiply before dividing, so half cents round the way people expect.
  const share = (off) => (heads ? Math.round((pitch * (100 + surcharge) * (100 - off)) / (heads * 10000)) : 0);
  return roster.filter((r) => !r.free).map((r) => ({
    booking_id: r.id, person_id: r.person_id, name: r.name, member: Boolean(r.member),
    cents: session.pricing === 'split' ? share(r.member ? discount : 0) : r.price_cents,
  }));
}
export async function charge(db, s, terms) {
  const list = await shares(db, s, terms);
  const note = gameNote(s);
  const on = s.starts_at.slice(0, 10);
  const work = list.filter((r) => r.cents > 0).map((r) => ledgerRow(db, { personId: r.person_id, amount: -r.cents, kind: 'game', bookingId: r.booking_id, note, on }));
  if (terms.pitch > 0) work.push(db.prepare(`INSERT INTO expenses (id, spent_on, category, description, amount_cents, session_id, paid_to, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(`pitch-${s.id}`, on, s.event ? 'Events' : 'Pitch hire', note, terms.pitch, s.id, s.venue === 'Not recorded' ? null : s.venue, now()));
  work.push(db.prepare('UPDATE sessions SET settled_at = ?, pitch_cost_cents = ? WHERE id = ?').bind(now(), terms.pitch, s.id));
  // Each booking can be charged only once and the whole batch succeeds or fails together.
  try { await db.batch(work); } catch (e) { if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'This game has already been charged.'); throw e; }
  return list;
}
/** A game nobody confirmed can't have been played: call it off, so the money players paid is free to use again. */
export async function dropUnconfirmed(env) {
  const db = env.DB;
  for (const s of await all(db.prepare(`SELECT * FROM sessions WHERE confirmed_at IS NULL AND status != 'cancelled' AND starts_at <= ? LIMIT 10`).bind(irishNow()))) {
    const empty = s.slot && !(await db.prepare('SELECT 1 FROM bookings WHERE session_id = ?').bind(s.id).first()); // a weekly game nobody joined needs no alert
    await db.batch([db.prepare(`UPDATE sessions SET status = 'cancelled' WHERE id = ?`).bind(s.id),
      ...empty ? [] : [notify(db, 'problem', `${gameNote(s)} was never confirmed, so it was cancelled when its start time passed. Nobody was charged, and what players paid is on their balance.`)]]);
  }
}
/** Charge games that finished a while ago, so nobody has to remember to. */
export async function chargeFinished(env) {
  const db = env.DB;
  const c = await settings(db);
  if (!c.auto_charge_hours) return;
  const due = await all(db.prepare(`SELECT * FROM sessions WHERE settled_at IS NULL AND settle_note IS NULL AND confirmed_at IS NOT NULL AND status != 'cancelled' AND ends_at < ? ORDER BY ends_at LIMIT 10`).bind(irishNow(new Date(Date.now() - c.auto_charge_hours * 3600000))));
  for (const s of due) {
    if (s.pricing === 'split' && !s.pitch_cost_cents) {
      await db.batch([db.prepare(`UPDATE sessions SET settle_note = 'hold' WHERE id = ?`).bind(s.id), notify(db, 'problem', `${gameNote(s)} was not charged because its pitch cost is missing. Open the session to charge it.`)]);
      continue;
    }
    const list = await charge(db, s, { pitch: s.pitch_cost_cents, surcharge: c.surcharge_pct, discount: c.discount_pct, extra: 0 });
    await notify(db, 'charged', `${gameNote(s)}: ${list.length} players charged ${euro(list.reduce((t, r) => t + r.cents, 0))} in total. Open the session to change or undo it.`).run();
  }
}
