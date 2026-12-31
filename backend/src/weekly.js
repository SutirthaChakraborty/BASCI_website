// The weekly games: put on the website by themselves, a few weeks ahead. Anyone on the staff can then move, change or cancel each one.
import { addDays, all, audit, bad, euro, id, int, irishNow, json, now, price, text } from './util.js';
import { placeFields } from './places.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const list = (db) => all(db.prepare('SELECT * FROM weekly ORDER BY (weekday + 6) % 7'));
/** The dates of this weekday in the coming weeks, leaving out a game that would already have started. */
const dates = (w) => {
  const at = irishNow(), day = at.slice(0, 10);
  const first = addDays(day, (w.weekday - new Date(`${day}T12:00Z`).getUTCDay() + 7) % 7);
  return Array.from({ length: w.weeks }, (_, i) => addDays(first, i * 7)).filter((d) => `${d}T${w.starts}` > at);
};
/** Runs every ten minutes. A date is left alone once it has had a game, even if that game was moved, cancelled or added by hand. */
export async function addWeekly(env) {
  const db = env.DB, work = [];
  for (const w of await list(db)) {
    if (!w.active || !w.starts || !w.ends) continue;
    for (const d of dates(w)) work.push(db.prepare(`INSERT INTO sessions (id, slot, sport, title, starts_at, ends_at, venue, eircode, lat, lng, map_url, pricing, price_cents, pitch_cost_cents, capacity, min_players, created_at, training)
      SELECT ?1, ?2, 'football', title, ?2 || 'T' || starts, ?2 || 'T' || ends, venue, eircode, lat, lng, map_url, 'split', price_cents, pitch_cost_cents, capacity, min_players, ?3, training FROM weekly
      WHERE weekday = ?4 AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.slot = ?2 OR (s.sport = 'football' AND s.event IS NULL AND substr(COALESCE(s.moved_from, s.starts_at), 1, 10) = ?2))
      ON CONFLICT DO NOTHING`).bind(id(), d, now(), w.weekday));
  }
  if (!work.length) return 0;
  return (await db.batch(work)).reduce((n, r) => n + r.meta.changes, 0);
}
export const getWeekly = async ({ env }) => json(await list(env.DB));

const clock = (v, label) => { if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw bad(`${label} must be a time, like 15:00.`); return v; };
const COMING = `slot > ?1 AND CAST(strftime('%w', slot) AS INTEGER) = ?2`;
/** Still the same as the weekly plan. */
const AS_PLANNED = `EXISTS (SELECT 1 FROM weekly w WHERE w.weekday = ?2 AND sessions.starts_at = slot || 'T' || w.starts AND sessions.ends_at = slot || 'T' || w.ends AND sessions.title = w.title AND sessions.venue = w.venue
  AND sessions.eircode IS w.eircode AND sessions.map_url IS w.map_url AND sessions.pricing = 'split' AND sessions.price_cents = w.price_cents AND sessions.pitch_cost_cents = w.pitch_cost_cents AND sessions.capacity = w.capacity AND sessions.min_players = w.min_players)`;
const EMPTY = 'NOT EXISTS (SELECT 1 FROM bookings b WHERE b.session_id = sessions.id)';
/** An upcoming weekly game nobody has touched: still as it was added, and nobody has signed up. */
const UNTOUCHED = `${COMING} AND status = 'open' AND confirmed_at IS NULL AND moved_from IS NULL AND event IS NULL AND about IS NULL AND ${AS_PLANNED} AND ${EMPTY} AND NOT EXISTS (SELECT 1 FROM expenses e WHERE e.session_id = sessions.id)`;

export async function saveWeekly(ctx) {
  const { env: { DB: db }, data } = ctx;
  const day = int(Number(ctx.id), 'Day', 0, 6);
  const f = {
    active: data.active === false ? 0 : 1, title: text(data.title, 'Name', 80), starts: clock(data.starts, 'The start'), ends: clock(data.ends, 'The end'), venue: text(data.venue, 'Place', 160), ...placeFields(data),
    price_cents: price(data.price_cents), pitch_cost_cents: int(data.pitch_cost_cents, 'Pitch cost in cents', 0, 1000000), capacity: int(data.capacity, 'Maximum players', 1, 200), min_players: int(data.min_players, 'Players needed', 1, 200), weeks: int(data.weeks, 'Weeks ahead', 1, 8),
  };
  // A coached practice gets a plan of drills. Left out, it stays as it was.
  if ('training' in data) f.training = Number(Boolean(data.training));
  if (f.ends <= f.starts) throw bad('The end must be after the start.');
  if (f.min_players > f.capacity) throw bad('Players needed can\'t be more than the maximum players.');
  const today = irishNow().slice(0, 10), keys = Object.keys(f);
  const same = await all(db.prepare(`SELECT id, slot FROM sessions WHERE ${UNTOUCHED}`).bind(today, day));
  await db.batch([
    // Games keep their id, so links already shared go on working. Switched off, the empty ones go.
    ...same.map((s) => (f.active ? db.prepare(`UPDATE sessions SET title=?, starts_at=?, ends_at=?, venue=?, eircode=?, lat=?, lng=?, map_url=?, price_cents=?, pitch_cost_cents=?, capacity=?, min_players=? WHERE id=? AND ${EMPTY}`)
      .bind(f.title, `${s.slot}T${f.starts}`, `${s.slot}T${f.ends}`, f.venue, f.eircode, f.lat, f.lng, f.map_url, f.price_cents, f.pitch_cost_cents, f.capacity, f.min_players, s.id)
      : db.prepare(`DELETE FROM sessions WHERE id = ? AND ${EMPTY}`).bind(s.id))),
    db.prepare(`INSERT INTO weekly (weekday, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')}) ON CONFLICT (weekday) DO UPDATE SET ${keys.map((k) => `${k} = excluded.${k}`).join(', ')}`).bind(day, ...Object.values(f)),
    ...('training' in f ? [db.prepare(`UPDATE sessions SET training = ?1 WHERE slot >= ?2 AND CAST(strftime('%w', slot) AS INTEGER) = ?3 AND source = 'web' AND event IS NULL`).bind(f.training, today, day)] : []),
    audit(ctx, 'Weekly game changed', `${DAYS[day]}: ${f.active ? `${f.title}, ${f.starts} to ${f.ends}, ${f.venue}, ${euro(f.price_cents)}` : 'switched off'}`),
  ]);
  const added = await addWeekly(ctx.env);
  // Games that differ from the plan because people had joined or someone had changed them.
  const kept = await db.prepare(`SELECT COUNT(*) n FROM sessions WHERE ${COMING} AND status != 'cancelled'${f.active ? ` AND NOT ${AS_PLANNED}` : ''}`).bind(today, day).first('n');
  return json({ ok: true, added, changed: f.active ? same.length : 0, removed: f.active ? 0 : same.length, kept });
}

/** Football dates that were called off, so the website doesn't go on showing the usual game there. */
export const daysOff = async ({ env }) => json((await all(env.DB.prepare(`SELECT DISTINCT COALESCE(slot, substr(starts_at, 1, 10)) day FROM sessions WHERE starts_at >= ?1 AND status = 'cancelled' AND sport = 'football' AND event IS NULL ORDER BY day`).bind(irishNow().slice(0, 10)))).map((s) => s.day));
