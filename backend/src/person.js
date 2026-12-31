// One player, everything the club knows about them, for the profile screen in Club Admin.
// What comes back depends on the login: contact details need Players, anything about money needs Money.
import { HttpError, addDays, all, json, today } from './util.js';
import { BALANCE, IS_MEMBER, RESERVED } from './payments.js';
import { allowed } from './auth.js';
import { ageOf, profileOf } from './profile.js';

const PAID = "p.paid_on IS NOT NULL AND p.status IN ('paid','partly_refunded','refunded')";
const mondayOf = (d) => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
const sum = (list, f) => list.reduce((n, x) => n + (f(x) || 0), 0);

/** Totals for a run of periods (weeks or months), newest first, each with what was paid, refunded, charged and played. */
function periods(keys, keyOf, { payments, refunds, games }) {
  const rows = new Map(keys.map((k) => [k.key, { ...k, paid_cents: 0, refunded_cents: 0, charged_cents: 0, games: 0, payments: 0 }]));
  for (const p of payments) { const r = rows.get(keyOf(p.paid_on)); if (r) { r.paid_cents += p.amount_cents; r.payments += 1; } }
  for (const x of refunds) { const r = rows.get(keyOf(x.refunded_on)); if (r) r.refunded_cents += x.amount_cents; }
  for (const g of games) { const r = rows.get(keyOf(g.starts_at.slice(0, 10))); if (r && g.played) { r.games += 1; r.charged_cents += g.charged_cents || 0; } }
  return [...rows.values()];
}

export async function personProfile(ctx) {
  const db = ctx.env.DB, day = today();
  const players = allowed(ctx.user, 'players'), money = allowed(ctx.user, 'money');
  const p = await db.prepare(`SELECT pe.*, ${IS_MEMBER('pe', '?2')} member, ${BALANCE('pe.id')} balance, ${RESERVED('pe.id')} reserved,
    (SELECT id FROM avatars a WHERE a.person_id = pe.id) avatar FROM people pe WHERE pe.id = ?1`).bind(String(ctx.id), day).first();
  if (!p) throw new HttpError(404, 'Player not found.');
  // A login without Players still picks people for games, so it sees current players only.
  if (!players && p.archived) throw new HttpError(404, 'Player not found.');

  const [games, terms, orders, payments, refunds, ledger, awards] = await Promise.all([
    all(db.prepare(`SELECT s.id, s.title, s.starts_at, s.venue, s.status, s.training, s.event, b.id booking_id, b.attended, b.free, b.stars, b.remark,
      CASE WHEN s.report_at IS NOT NULL THEN 1 ELSE 0 END reported, CASE WHEN s.potm_booking_id = b.id AND s.report_at IS NOT NULL THEN 1 ELSE 0 END potm,
      (SELECT -l.amount_cents FROM ledger l WHERE l.booking_id = b.id) charged_cents
      FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.person_id = ? AND b.status = 'confirmed' ORDER BY s.starts_at DESC`).bind(p.id)),
    all(db.prepare(`SELECT m.id, pl.name plan, m.starts_on, m.ends_on, m.status, pay.amount_cents FROM memberships m JOIN plans pl ON pl.id = m.plan_id LEFT JOIN payments pay ON pay.id = m.payment_id
      WHERE m.person_id = ? AND m.status != 'pending' AND m.starts_on IS NOT NULL ORDER BY m.starts_on DESC`).bind(p.id)),
    all(db.prepare(`SELECT o.id, o.size, o.print_name, o.print_number, o.status, pay.amount_cents, pay.paid_on FROM orders o JOIN payments pay ON pay.id = o.payment_id
      WHERE o.person_id = ? AND pay.paid_on IS NOT NULL ORDER BY o.created_at DESC`).bind(p.id)),
    money ? all(db.prepare(`SELECT p.id, p.kind, p.description, p.amount_cents, p.refunded_cents, p.status, p.method, p.wallet, p.paid_on FROM payments p WHERE p.person_id = ? AND ${PAID} ORDER BY p.paid_on DESC, p.created_at DESC`).bind(p.id)) : [],
    money ? all(db.prepare(`SELECT r.amount_cents, r.refunded_on FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE p.person_id = ? ORDER BY r.refunded_on DESC`).bind(p.id)) : [],
    money ? all(db.prepare('SELECT amount_cents, kind, note, on_date FROM ledger WHERE person_id = ? ORDER BY on_date DESC, created_at DESC LIMIT 500').bind(p.id)) : [],
    all(db.prepare('SELECT period, note FROM awards WHERE person_id = ? ORDER BY period DESC').bind(p.id)),
  ]);

  // ---- Playing ----
  const now = day;
  for (const g of games) { g.venue = g.venue === 'Not recorded' ? null : g.venue; g.played = g.status !== 'cancelled' && g.attended !== 0 && g.starts_at.slice(0, 10) <= now; g.training = Boolean(g.training); g.potm = Boolean(g.potm); if (!g.reported) { g.stars = null; g.remark = null; } delete g.reported; }
  const played = games.filter((g) => g.played), rated = played.filter((g) => g.stars);
  const weeksPlayed = new Set(played.map((g) => mondayOf(g.starts_at.slice(0, 10))));
  let streak = 0; // weeks in a row with a game, counting back from this week or the last one
  for (let w = mondayOf(now), first = true; ; w = addDays(w, -7), first = false) { if (weeksPlayed.has(w)) streak += 1; else if (!first) break; if (streak > 520) break; }
  const play = {
    played: played.length, coming: games.filter((g) => g.status !== 'cancelled' && g.starts_at.slice(0, 10) > now).length, no_shows: games.filter((g) => g.attended === 0).length,
    practices: played.filter((g) => g.training).length, events: played.filter((g) => g.event).length,
    first: played.at(-1)?.starts_at.slice(0, 10) || null, last: played[0]?.starts_at.slice(0, 10) || null, streak,
    this_month: played.filter((g) => g.starts_at.startsWith(now.slice(0, 7))).length, this_year: played.filter((g) => g.starts_at.startsWith(now.slice(0, 4))).length,
    stars_average: rated.length ? Math.round(sum(rated, (g) => g.stars) / rated.length * 10) / 10 : null, stars_games: rated.length, five_stars: rated.filter((g) => g.stars === 5).length,
    potm: played.filter((g) => g.potm).length, months: awards,
  };

  // ---- The periods: the last 12 weeks (Monday to Sunday) and the last 12 months ----
  const thisWeek = mondayOf(now);
  const weekKeys = Array.from({ length: 12 }, (_, i) => { const from = addDays(thisWeek, -7 * i); return { key: from, from, to: addDays(from, 6) }; });
  const monthKeys = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 1 - i, 1)); return { key: d.toISOString().slice(0, 7) }; });
  const src = { payments, refunds, games };
  const weeks = periods(weekKeys, mondayOf, src), months = periods(monthKeys, (d) => d.slice(0, 7), src);
  const strip = (rows) => (money ? rows : rows.map(({ paid_cents, refunded_cents, charged_cents, payments: n, ...r }) => r));

  const out = {
    id: p.id, name: p.name.trim(), position: p.position, position_chosen: Boolean(p.position_chosen), rating: p.rating, coach_note: p.coach_note || null,
    is_new: Boolean(p.is_new), archived: Boolean(p.archived), avatar: p.avatar ?? null, since: p.created_at.slice(0, 10), today: now,
    sees: { contact: players, money },
    games: games.map(({ charged_cents, free, booking_id, ...g }) => (money ? { ...g, charged_cents, free: Boolean(free) } : g)),
    play, weeks: strip(weeks), months: strip(months),
  };
  if (players || money) {
    const term = terms.find((m) => m.status === 'active' && m.starts_on <= now && m.ends_on >= now);
    out.member = { is: Boolean(p.member), by_hand: Boolean(p.member_flag), plan: term?.plan || null, ends_on: term?.ends_on || null, since: terms.at(-1)?.starts_on || null };
    out.memberships = terms.map(({ amount_cents, ...m }) => (money ? { ...m, amount_cents } : m));
    out.orders = orders.map(({ amount_cents, ...o }) => (money ? { ...o, amount_cents } : o));
  }
  if (players) Object.assign(out, { email: p.email, phone: p.phone, ...profileOf(p), age: ageOf(p), adult: Boolean(p.adult_at) });
  if (money) {
    const paid = sum(payments, (x) => x.amount_cents), back = sum(payments, (x) => x.refunded_cents);
    const group = (key) => Object.entries(payments.reduce((o, x) => { o[x[key]] = (o[x[key]] || 0) + x.amount_cents - x.refunded_cents; return o; }, {})).map(([name, cents]) => ({ name, cents })).filter((x) => x.cents).sort((a, b) => b.cents - a.cents);
    const within = (from) => { const inP = payments.filter((x) => x.paid_on >= from), inR = refunds.filter((x) => x.refunded_on >= from); return sum(inP, (x) => x.amount_cents) - sum(inR, (x) => x.amount_cents); };
    const charged = sum(played, (g) => g.charged_cents);
    out.money = {
      balance: p.balance, reserved: p.reserved, available: p.balance - p.reserved,
      paid_cents: paid, refunded_cents: back, net_cents: paid - back, payments: payments.length,
      week_cents: within(thisWeek), month_cents: within(now.slice(0, 7) + '-01'), year_cents: within(now.slice(0, 4) + '-01-01'),
      charged_cents: charged, per_game_cents: played.length ? Math.round(charged / played.length) : null,
      last: payments[0] ? { on: payments[0].paid_on, amount_cents: payments[0].amount_cents, method: payments[0].method, description: payments[0].description } : null,
      first_on: payments.at(-1)?.paid_on || null, by_kind: group('kind'), by_method: group('method'),
    };
    out.payments = payments.map(({ wallet, ...x }) => ({ ...x, wallet: Boolean(wallet) }));
    out.ledger = ledger;
  }
  return json(out);
}
