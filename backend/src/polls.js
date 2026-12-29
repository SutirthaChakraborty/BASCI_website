// "Who's free?": suggested dates for a game day or tournament, and who could come. No money is involved.
import { HttpError, all, audit, bad, clientIp, dateTime, id, isDate, json, now, oneOf, optional, rateLimit, text, today } from './util.js';
import { announceNewPlayer } from './payments.js';
import { whoIs, withToken } from './public.js';

const ANSWERS = ['yes', 'maybe', 'no'];
const datesOf = (db, open) => all(db.prepare(`SELECT d.id, d.poll_id, d.starts_at, ${ANSWERS.map((a) => `(SELECT COUNT(*) FROM poll_answers x WHERE x.date_id = d.id AND x.answer = '${a}') ${a}`).join(', ')}
  FROM poll_dates d JOIN polls p ON p.id = d.poll_id ${open ? `WHERE p.status = 'open' AND d.starts_at >= ?1` : 'WHERE ?1 IS NOT NULL'} ORDER BY d.starts_at`).bind(today()));

/** Visitors see how many are free, never who. */
export async function openPolls({ env }) {
  const [list, dates] = await Promise.all([all(env.DB.prepare(`SELECT id, title, kind, venue, note FROM polls WHERE status = 'open' ORDER BY created_at DESC LIMIT 20`)), datesOf(env.DB, true)]);
  return json(list.map((p) => ({ ...p, dates: dates.filter((d) => d.poll_id === p.id).map(({ poll_id, ...d }) => d) })).filter((p) => p.dates.length));
}

export async function answerPoll(ctx) {
  const { request, env, data } = ctx;
  const db = env.DB;
  await rateLimit(db, `poll:${clientIp(request)}`, 30, 30);
  const dates = new Set((await all(db.prepare(`SELECT d.id FROM poll_dates d JOIN polls p ON p.id = d.poll_id WHERE p.id = ? AND p.status = 'open' AND d.starts_at >= ?`).bind(ctx.id, today()))).map((d) => d.id));
  if (!dates.size) throw new HttpError(409, 'This question is closed.');
  const given = Object.entries(data.answers && typeof data.answers === 'object' ? data.answers : {});
  if (!given.length || given.some(([d, a]) => !dates.has(d) || !ANSWERS.includes(a))) throw bad('Choose an answer for at least one date.');
  const who = await whoIs(ctx);
  const { person } = who;
  // Anyone can type an email address, so only the player's own device or link may change answers already given.
  if (!who.known && !who.created && await db.prepare(`SELECT 1 FROM poll_answers a JOIN poll_dates d ON d.id = a.date_id WHERE d.poll_id = ? AND a.person_id = ?`).bind(ctx.id, person.id).first()) {
    throw new HttpError(409, 'You’ve already answered on another device. To change your answer, use that device or your private link.');
  }
  await db.batch(given.map(([d, a]) => db.prepare('INSERT INTO poll_answers VALUES (?1, ?2, ?3, ?4) ON CONFLICT(date_id, person_id) DO UPDATE SET answer = ?3, at = ?4').bind(d, person.id, a, now())));
  await announceNewPlayer(db, person.id);
  return withToken(env, who, { ok: true });
}

/* ---------- Staff ---------- */
export async function listPolls({ env }) {
  const [list, dates, people] = await Promise.all([
    all(env.DB.prepare('SELECT * FROM polls ORDER BY created_at DESC LIMIT 50')), datesOf(env.DB, false),
    all(env.DB.prepare('SELECT a.date_id, a.answer, trim(p.name) name FROM poll_answers a JOIN people p ON p.id = a.person_id ORDER BY a.at')),
  ]);
  return json(list.map((p) => ({ ...p, dates: dates.filter((d) => d.poll_id === p.id).map((d) => ({ ...d, people: people.filter((x) => x.date_id === d.id).map(({ name, answer }) => ({ name, answer })) })) })));
}
export async function createPoll(ctx) {
  const { env: { DB: db }, data } = ctx;
  const p = { id: id(), title: text(data.title, 'Title', 80), kind: oneOf(data.kind, ['football', 'badminton', 'tournament', 'other'], 'Type'), venue: optional(data.venue, 'Place', 160), note: optional(data.note, 'Message', 300) };
  const dates = [...new Set(Array.isArray(data.dates) ? data.dates : [])].map((d) => (isDate(d) ? d : dateTime(d, 'Date'))).sort();
  if (!dates.length || dates.length > 6) throw bad('Give between 1 and 6 dates.');
  if (dates[0].slice(0, 10) < today()) throw bad('Dates must be in the future.');
  await db.batch([
    db.prepare('INSERT INTO polls (id, title, kind, venue, note, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(p.id, p.title, p.kind, p.venue, p.note, now()),
    ...dates.map((d) => db.prepare('INSERT INTO poll_dates VALUES (?, ?, ?)').bind(id(), p.id, d)),
    audit(ctx, 'Asked who’s free', p.title),
  ]);
  return json({ id: p.id }, 201);
}
const findPoll = async (db, pollId) => {
  const p = await db.prepare('SELECT * FROM polls WHERE id = ?').bind(pollId).first();
  if (!p) throw new HttpError(404, 'Question not found.');
  return p;
};
export async function updatePoll(ctx) {
  const db = ctx.env.DB;
  const p = await findPoll(db, ctx.id);
  const status = oneOf(ctx.data.status, ['open', 'closed'], 'Status');
  await db.batch([db.prepare('UPDATE polls SET status = ? WHERE id = ?').bind(status, p.id), audit(ctx, `Who’s free: ${status}`, p.title)]);
  return json({ ok: true });
}
export async function deletePoll(ctx) {
  const db = ctx.env.DB;
  const p = await findPoll(db, ctx.id);
  await db.batch([
    db.prepare('DELETE FROM poll_answers WHERE date_id IN (SELECT id FROM poll_dates WHERE poll_id = ?)').bind(p.id),
    db.prepare('DELETE FROM poll_dates WHERE poll_id = ?').bind(p.id), db.prepare('DELETE FROM polls WHERE id = ?').bind(p.id), audit(ctx, 'Who’s free: deleted', p.title),
  ]);
  return json({ ok: true });
}
