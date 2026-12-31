// Match day. After a game the Captain/Coach writes a report: the score, the player of the match, stars and a remark for each player.
// From the reports come the stars of the week and the player of the month. Training sessions get a plan of drills.
// Skill ratings never leave the server. Stars and remarks leave it only once a report is published:
// a player sees their own, everyone sees the player of the match and the five-star players, by first name.
import { HttpError, all, audit, bad, int, irishNow, json, now, optional, settings } from './util.js';
import { teamsFor } from './teams.js';
import { AVATAR } from './profile.js';
import { DRILLS, PHASES, autoPlan, checkPlan, resolvePlan } from './drills.js';

const first = (name) => name.trim().split(' ')[0];
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const irishIn = (hours) => irishNow(new Date(Date.now() + hours * 3600000));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthLabel = (p) => `${MONTHS[Number(p.slice(5)) - 1]} ${p.slice(0, 4)}`;
const before = (p) => { const d = new Date(`${p}-15T12:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

/* ---------- Words and stars to start from: staff change what they like before it is published ---------- */
const REMARKS = {
  GK: ['Safe hands today. The defence trusted you.', 'Brave off your line and loud at the back.', 'Big saves at the right moments.', 'Calm with the ball at your feet. It settled everyone.'],
  DEF: ['Read the game well and won your duels.', 'Solid at the back. Nothing came through easily.', 'Great covering runs when we were stretched.', 'Strong in the tackle and tidy on the ball.'],
  MID: ['Always available for the pass. You kept us ticking.', 'Covered every blade of the pitch.', 'Sharp passing and good decisions under pressure.', 'Linked defence and attack all game.'],
  FWD: ['A constant threat. Defenders never relaxed.', 'Clever movement that made space for others.', 'Worked hard for the team from the front.', 'Great composure near the goal.'],
  ANY: ['Great energy from the first minute to the last.', 'You made the players around you better.', 'Calm on the ball and always ready to help.', 'Worked hard for the team all game.', 'A lovely attitude. A pleasure to have on the pitch.', 'Kept going when legs were tired. That counts.', 'Encouraged everyone around you. Real club spirit.', 'Better every week. Keep it going.'],
};
/** Good stars for everyone, the same each time the report is opened until staff change them. */
export const suggestStars = (bookingId) => (hash(`s${bookingId}`) % 5 < 2 ? 5 : 4);
export const suggestRemark = (bookingId, position) => { const list = [...(REMARKS[position] || []), ...REMARKS.ANY]; return list[hash(`r${bookingId}`) % list.length]; };
/** A line for a player whose coach has not written one, a new one each week. Shown as from the club, not from the coach. */
const HELLOS = ['Good to have you in the squad. See you at the next game.', 'The club is better with you in it. Thanks for turning up.', 'Every game you play makes the next one easier to organise. Thank you.', 'Bring a friend next time: there is always room for one more.',
  'You are part of what makes this club what it is.', 'Rain or shine, you keep showing up. That is the whole secret.', 'Thanks for the effort you put in, on the pitch and off it.', 'New faces settle in faster because of players like you.',
  'Another week, another game. Glad you are with us.', 'Football is better among friends. Thanks for being one.'];
const hello = (personId, date) => HELLOS[hash(`${personId}${Math.floor(new Date(`${date}T12:00Z`).getTime() / 6048e5)}`) % HELLOS.length];

const session = async (db, sid) => { const s = await db.prepare('SELECT * FROM sessions WHERE id = ?').bind(sid).first(); if (!s) throw new HttpError(404, 'That game no longer exists.'); return s; };
/** Everyone who played: signed up and not marked as absent. */
const played = (db, sid) => all(db.prepare(`SELECT b.id, b.person_id, trim(b.name) name, b.hide_name, b.stars, b.remark, pe.position, pe.rating FROM bookings b JOIN people pe ON pe.id = b.person_id
  WHERE b.session_id = ? AND b.status = 'confirmed' AND COALESCE(b.attended, 1) = 1 ORDER BY b.created_at`).bind(sid));
const sides = (s, rows) => (s.sport === 'football' && !s.event && rows.length >= 4 ? teamsFor(s, rows).teams : []);

/* ---------- The report, in Club Admin ---------- */
export async function getReport(ctx) {
  const db = ctx.env.DB, s = await session(db, ctx.id), rows = await played(db, s.id);
  return json({
    started: s.starts_at <= irishNow(), score: s.score, potm: s.potm_booking_id, note: s.report_note, published_at: s.report_at, auto: Boolean(s.report_auto),
    teams: sides(s, rows).map((t) => ({ name: t.name, ids: t.players.map((p) => p.id) })),
    rows: rows.map((r) => ({ id: r.id, name: r.name, position: r.position, stars: r.stars ?? suggestStars(r.id), remark: r.stars === null ? suggestRemark(r.id, r.position) : r.remark || '', suggested: r.stars === null })),
  });
}

export async function saveReport(ctx) {
  const { env: { DB: db }, data } = ctx;
  const s = await session(db, ctx.id);
  if (s.status === 'cancelled') throw bad('This game was cancelled.');
  if (s.starts_at > irishNow()) throw bad('The report opens once the game has started.');
  const rows = await played(db, s.id), known = new Map(rows.map((r) => [r.id, r]));
  const score = data.score === undefined || data.score === null || data.score === '' ? null : String(data.score).replace(/\s+/g, '').replace(/[–:]/g, '-');
  if (score && !/^\d{1,2}(-\d{1,2}){1,3}$/.test(score)) throw bad('Write the score like 3-2.');
  const potm = data.potm || null;
  if (potm && !known.has(potm)) throw bad('Choose the player of the match from those who played.');
  if (!Array.isArray(data.rows)) throw bad('The players are missing.');
  const publish = Boolean(data.publish);
  const sent = new Map(data.rows.filter((r) => known.has(r?.id)).map((r) => [r.id, r]));
  const work = rows.map((r) => {
    const v = sent.get(r.id);
    // Publishing never leaves a player without stars: anyone not in the form gets the ones suggested.
    const stars = v ? int(v.stars, 'Stars', 1, 5) : r.stars ?? (publish ? suggestStars(r.id) : null);
    const remark = v ? optional(v.remark, 'The remark', 200) : r.stars !== null ? r.remark : publish ? suggestRemark(r.id, r.position) : null; // a remark staff emptied stays empty
    return db.prepare('UPDATE bookings SET stars = ?, remark = ? WHERE id = ?').bind(stars, remark, r.id);
  });
  work.push(db.prepare('UPDATE sessions SET score = ?, potm_booking_id = ?, report_note = ?, report_at = ?, report_auto = 0 WHERE id = ?').bind(score, potm, optional(data.note, 'The note', 300), publish ? (s.report_at || now()) : null, s.id));
  work.push(audit(ctx, publish ? 'Match report published' : 'Match report saved', `${s.title}, ${s.starts_at.slice(0, 10)}${score ? `, ${score}` : ''}${potm ? `, player of the match ${known.get(potm).name}` : ''}`));
  await db.batch(work);
  return json({ ok: true, published: publish });
}

/** When the club has switched it on: the morning after a game nobody reported on, the suggested stars go out by themselves.
 *  No score and no player of the match, and general words only. Staff can change it or take it down like any report. */
export async function autoReports(env) {
  const db = env.DB;
  if ((await settings(db)).auto_report !== '1') return 0;
  // Only games that at least two people played: the others never get a report, and must not hold up the queue.
  const due = await all(db.prepare(`SELECT s.id FROM sessions s WHERE s.report_at IS NULL AND s.status != 'cancelled' AND s.confirmed_at IS NOT NULL AND s.event IS NULL AND s.source = 'web' AND s.ends_at <= ?1 AND s.ends_at > ?2
    AND (SELECT COUNT(*) FROM bookings b WHERE b.session_id = s.id AND b.status = 'confirmed' AND COALESCE(b.attended, 1) = 1) >= 2 ORDER BY s.ends_at DESC LIMIT 5`).bind(irishIn(-12), irishIn(-7 * 24)));
  for (const s of due) {
    const rows = await played(db, s.id);
    await db.batch([...rows.filter((r) => r.stars === null).map((r) => db.prepare('UPDATE bookings SET stars = ?, remark = ? WHERE id = ?').bind(suggestStars(r.id), REMARKS.ANY[hash(`r${r.id}`) % REMARKS.ANY.length], r.id)),
      db.prepare('UPDATE sessions SET report_at = ?, report_auto = 1 WHERE id = ? AND report_at IS NULL').bind(now(), s.id)]);
  }
  return due.length;
}

/* ---------- Training plans ---------- */
export const drills = async () => json({ phases: PHASES, drills: DRILLS.map(({ q, ...d }) => ({ ...d, search: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}` })) });
export async function getPlan(ctx) {
  const s = await session(ctx.env.DB, ctx.id);
  return json({ training: Boolean(s.training), ...resolvePlan(s) });
}
/** Save a plan made by hand, go back to the automatic one, ask for a fresh mix, or say whether this is a training session at all. */
export async function savePlan(ctx) {
  const { env: { DB: db }, data } = ctx;
  const s = await session(db, ctx.id);
  if (data.suggest) return json({ training: Boolean(s.training), ...resolvePlan({ ...s, plan: JSON.stringify(autoPlan(s, 1 + Math.floor(Math.random() * 9973))) }), auto: false });
  const training = 'training' in data ? Number(Boolean(data.training)) : s.training;
  const plan = 'plan' in data ? (data.plan === null ? null : JSON.stringify(checkPlan(data.plan))) : s.plan;
  await db.batch([db.prepare('UPDATE sessions SET training = ?, plan = ? WHERE id = ?').bind(training, plan, s.id),
    audit(ctx, 'Training plan changed', `${s.title}, ${s.starts_at.slice(0, 10)}: ${!training ? 'not a training session' : plan ? 'plan saved' : 'automatic plan'}`)]);
  return json({ ok: true, training: Boolean(training), ...resolvePlan({ ...s, training, plan }) });
}

/* ---------- Player of the month ---------- */
/** Everyone who played a reported game that month, best first: awards, then stars, then games. */
const board = (db, period) => all(db.prepare(`SELECT pe.id, trim(pe.name) name, MAX(b.hide_name) hidden, pe.show_on_site, ${AVATAR('pe.id')}, COUNT(*) games, COALESCE(SUM(b.stars), 0) stars,
    SUM(CASE WHEN s.potm_booking_id = b.id THEN 1 ELSE 0 END) potm
  FROM bookings b JOIN sessions s ON s.id = b.session_id JOIN people pe ON pe.id = b.person_id
  WHERE s.report_at IS NOT NULL AND s.status != 'cancelled' AND substr(s.starts_at, 1, 7) = ? AND b.status = 'confirmed' AND COALESCE(b.attended, 1) = 1
  GROUP BY pe.id ORDER BY potm DESC, stars DESC, games DESC, name LIMIT 40`).bind(period));
async function month(db, period) {
  const [rows, chosen] = await Promise.all([board(db, period),
    db.prepare(`SELECT a.person_id id, a.note, trim(pe.name) name, pe.show_on_site, ${AVATAR('pe.id')} FROM awards a JOIN people pe ON pe.id = a.person_id WHERE a.period = ?`).bind(period).first()]);
  const pick = chosen ? { ...(rows.find((r) => r.id === chosen.id) || { games: 0, stars: 0, potm: 0, hidden: 0 }), ...chosen } : rows[0] || null;
  return { period, label: monthLabel(period), rows, chosen, pick };
}
const why = (p) => (p.note ? p.note : p.potm ? `${p.potm} player of the match award${p.potm === 1 ? '' : 's'}` : p.stars ? `${p.stars} stars in ${p.games} game${p.games === 1 ? '' : 's'}` : 'Chosen by the coaches');

export async function listAwards({ env }) {
  const now7 = irishNow().slice(0, 7);
  const months = await Promise.all([now7, before(now7)].map((p) => month(env.DB, p)));
  return json(months.map((m) => ({ period: m.period, label: m.label, chosen: m.chosen ? { id: m.chosen.id, name: m.chosen.name, note: m.chosen.note } : null, auto: m.rows[0] ? { id: m.rows[0].id, name: m.rows[0].name } : null,
    board: m.rows.map(({ id, name, games, stars, potm }) => ({ id, name, games, stars, potm })) })));
}
export async function saveAward(ctx) {
  const { env: { DB: db }, data } = ctx, period = String(ctx.id);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw bad('That month is not valid.');
  if (!data.person_id) {
    await db.batch([db.prepare('DELETE FROM awards WHERE period = ?').bind(period), audit(ctx, 'Player of the month', `${monthLabel(period)}: back to the one the reports point to`)]);
    return json({ ok: true });
  }
  const p = await db.prepare('SELECT id, trim(name) name FROM people WHERE id = ? AND archived = 0').bind(String(data.person_id)).first();
  if (!p) throw bad('Choose a player from the list.');
  await db.batch([db.prepare('INSERT INTO awards (period, person_id, note, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (period) DO UPDATE SET person_id = ?2, note = ?3, at = ?4').bind(period, p.id, optional(data.note, 'The reason', 160), now()),
    audit(ctx, 'Player of the month', `${monthLabel(period)}: ${p.name}`)]);
  return json({ ok: true });
}

/* ---------- What the website shows ---------- */
const shown = (r) => ({ name: r.hide_name ? null : first(r.name), position: r.position });
export async function matchday({ env }) {
  const db = env.DB, at = irishNow();
  const games = await all(db.prepare(`SELECT * FROM sessions WHERE report_at IS NOT NULL AND status != 'cancelled' AND starts_at <= ? AND starts_at > ? ORDER BY starts_at DESC LIMIT 4`).bind(at, irishIn(-24 * 60)));
  const results = await Promise.all(games.map(async (s) => {
    const rows = await played(db, s.id), teams = sides(s, rows), best = rows.find((r) => r.id === s.potm_booking_id);
    const goals = s.score ? s.score.split('-').map(Number) : null;
    return {
      id: s.id, title: s.title, on: s.starts_at, venue: s.venue, training: Boolean(s.training), event: s.event, note: s.report_note, players: rows.length,
      score: goals && goals.length === teams.length ? teams.map((t, i) => ({ team: t.name, goals: goals[i] })) : goals ? goals.map((g) => ({ team: null, goals: g })) : null,
      potm: best ? shown(best) : null,
      stars: rows.filter((r) => r.stars === 5 && r.id !== s.potm_booking_id).slice(0, 8).map(shown),
    };
  }));
  const now7 = at.slice(0, 7);
  let m = await month(db, now7);
  if (!m.pick) m = await month(db, before(now7));
  const p = m.pick;
  return json({
    results,
    month: p ? { period: m.period, label: m.label, name: p.hidden ? null : first(p.name), avatar: p.show_on_site && p.avatar ? p.avatar : null, games: p.games, stars: p.stars, awards: p.potm, why: why(p) } : null,
  });
}

/** Whether a game's teams are on the website: when staff say so, as soon as the pitch is confirmed, or some hours before the start. */
export const lineupReady = (s, players, c) => Boolean(s.sport === 'football' && s.confirmed_at && players >= 4
  && (s.teams_published || c.teams_on_confirm !== '0' || (c.teams_hours && s.starts_at <= irishIn(c.teams_hours))));

/** The player's own club card: what the coach said, their stars, awards and what is next for them. Only ever sent to that player. */
export async function clubCard(db, p, c) {
  const at = irishNow();
  const [last, totals, dates, next, monthly] = await Promise.all([
    db.prepare(`SELECT b.id, b.stars, b.remark, s.title, s.starts_at, s.report_auto, s.potm_booking_id = b.id potm FROM bookings b JOIN sessions s ON s.id = b.session_id
      WHERE b.person_id = ? AND b.status = 'confirmed' AND COALESCE(b.attended, 1) = 1 AND s.report_at IS NOT NULL AND s.status != 'cancelled' ORDER BY s.starts_at DESC LIMIT 1`).bind(p.id).first(),
    db.prepare(`SELECT COALESCE(SUM(s.potm_booking_id = b.id), 0) potm, COUNT(b.stars) rated, COALESCE(SUM(b.stars), 0) stars FROM bookings b JOIN sessions s ON s.id = b.session_id
      WHERE b.person_id = ? AND b.status = 'confirmed' AND s.report_at IS NOT NULL AND s.status != 'cancelled'`).bind(p.id).first(),
    all(db.prepare(`SELECT substr(s.starts_at, 1, 10) d FROM bookings b JOIN sessions s ON s.id = b.session_id
      WHERE b.person_id = ? AND b.status = 'confirmed' AND COALESCE(b.attended, 1) = 1 AND s.status != 'cancelled' AND s.starts_at < ? ORDER BY s.starts_at DESC LIMIT 400`).bind(p.id, at)),
    db.prepare(`SELECT s.*, b.id booking_id FROM bookings b JOIN sessions s ON s.id = b.session_id WHERE b.person_id = ? AND b.status = 'confirmed' AND s.status != 'cancelled' AND s.starts_at > ? ORDER BY s.starts_at LIMIT 1`).bind(p.id, at).first(),
    db.prepare('SELECT COUNT(*) n FROM awards WHERE person_id = ?').bind(p.id).first('n'),
  ]);
  // Weeks in a row with a game, counting back from this week or the last one.
  const week = (d) => Math.floor((new Date(`${d}T12:00Z`).getTime() / 86400000 + 3) / 7);
  const weeks = [...new Set(dates.map((r) => week(r.d)))];
  let streak = 0;
  if (weeks.length && week(at.slice(0, 10)) - weeks[0] <= 1) { streak = 1; while (streak < weeks.length && weeks[streak - 1] - weeks[streak] === 1) streak++; }
  let role = null;
  if (next) {
    const mates = await all(db.prepare(`SELECT b.id, trim(b.name) name, pe.position, pe.rating FROM bookings b JOIN people pe ON pe.id = b.person_id WHERE b.session_id = ? AND b.status = 'confirmed' ORDER BY b.created_at`).bind(next.id));
    const team = lineupReady(next, mates.length, c) ? teamsFor(next, mates).teams.find((t) => t.players.some((x) => x.id === next.booking_id)) : null;
    role = { session_id: next.id, title: next.title, starts_at: next.starts_at, confirmed: Boolean(next.confirmed_at), training: Boolean(next.training), team: team?.name || null, with: team ? team.players.filter((x) => x.id !== next.booking_id).length : null };
  }
  return {
    note: p.coach_note || null, hello: hello(p.id, at.slice(0, 10)),
    last: last ? { title: last.title, on: last.starts_at, stars: last.stars, remark: last.remark, potm: Boolean(last.potm), from_coach: !last.report_auto } : null,
    awards: totals.potm, months: monthly, average: totals.rated ? Math.round((totals.stars / totals.rated) * 10) / 10 : null, streak, played: dates.length, since: dates.length ? dates.at(-1).d : null, next: role,
  };
}
