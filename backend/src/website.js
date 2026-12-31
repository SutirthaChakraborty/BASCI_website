// What the Super Admin can change about the public website: a notice on every page, contact details and links,
// a few words, which parts show, and the people on the Our Team page. Also the full backup.
import { HttpError, all, audit, bad, email, id, isDate, json, now, oneOf, optional, settings, text, today } from './util.js';

const LINK = /^https:\/\/[^\s"'<>]+$/;
const link = (v, label) => { const s = text(v, label, 300); if (!LINK.test(s)) throw bad(`${label} must start with https://`); return s; };
const blank = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim());
/** Each website setting: how to check it. Those marked optional may be emptied, which hides them on the website. */
const CHECK = {
  notice_text: (v) => optional(v, 'The notice', 160) ?? '',
  notice_link: (v) => (blank(v) ? '' : link(v, 'The link')),
  notice_until: (v) => { if (blank(v)) return ''; if (!isDate(v)) throw bad('The last day must be a valid date.'); return v; },
  email: (v) => email(v),
  phone: (v) => { if (blank(v)) return ''; const s = text(v, 'Phone', 30); if (!/^\+?[\d ()-]{7,}$/.test(s)) throw bad('Enter a phone number, such as +353 87 123 4567.'); return s; },
  facebook: (v) => (blank(v) ? '' : link(v, 'The Facebook link')),
  instagram: (v) => (blank(v) ? '' : link(v, 'The Instagram link')),
  youtube: (v) => (blank(v) ? '' : link(v, 'The YouTube link')),
  home_intro: (v) => text(v, 'The words', 220),
  show_members: (v) => (v === true || v === '1' ? '1' : '0'),
  show_penalty: (v) => (v === true || v === '1' ? '1' : '0'),
  // Match day extras: line-ups as soon as the pitch is confirmed, football headlines, the weather, the pop-up on the home page, sounds.
  ...Object.fromEntries(['teams_on_confirm', 'show_news', 'show_weather', 'show_popup', 'sounds', 'auto_report'].map((k) => [k, (v) => (v === true || v === '1' ? '1' : '0')])),
};
export const isSiteSetting = (k) => k in CHECK;
export const checkSiteSetting = (k, v) => CHECK[k](v);

/** What every public page needs to know. Nothing private. */
export async function site({ env }) {
  const s = await settings(env.DB);
  const on = s.notice_text && (!s.notice_until || s.notice_until >= today());
  return json({
    notice: on ? { text: s.notice_text, link: s.notice_link || null } : null,
    email: s.email, phone: s.phone || null, whatsapp: s.whatsapp || null, facebook: s.facebook || null, instagram: s.instagram || null, youtube: s.youtube || null,
    intro: s.home_intro, members: s.show_members !== '0', penalty: s.show_penalty !== '0',
    news: s.show_news !== '0', weather: s.show_weather !== '0', popup: s.show_popup !== '0', sounds: s.sounds !== '0',
  }, 200, { 'cache-control': 'public, max-age=30' });
}

/* ---------- The people on the Our Team page ---------- */
const SECTIONS = ['committee', 'coach', 'women'];
const shown = (p) => ({ id: p.id, section: p.section, name: p.name, role: p.role, about: p.about, photo: p.has_picture ? `/api/team-photo/${p.id}?v=${Date.parse(p.updated_at)}` : p.photo ? `/${p.photo}` : null });
const TEAM_SQL = `SELECT id, section, name, role, about, photo, picture IS NOT NULL has_picture, sort, updated_at FROM team ORDER BY CASE section WHEN 'committee' THEN 1 WHEN 'coach' THEN 2 ELSE 3 END, sort, name`;
export const team = async ({ env }) => json((await all(env.DB.prepare(TEAM_SQL))).map(shown), 200, { 'cache-control': 'public, max-age=30' });
export const listTeam = async ({ env }) => json((await all(env.DB.prepare(TEAM_SQL))).map(shown));
export async function teamPhoto({ env, id: personId }) {
  const row = await env.DB.prepare('SELECT picture FROM team WHERE id = ? AND picture IS NOT NULL').bind(personId).first();
  if (!row) throw new HttpError(404, 'Not found.');
  return new Response(Uint8Array.from(atob(row.picture), (c) => c.charCodeAt(0)), { headers: { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=86400' } });
}
function teamFields(d) {
  const f = { section: oneOf(d.section, SECTIONS, 'Group'), name: text(d.name, 'Name', 60), role: text(d.role, 'Role', 60), about: optional(d.about, 'About', 400) };
  let picture; // undefined: leave it, null: take it away
  if (d.picture === null) picture = null;
  else if (d.picture !== undefined) {
    // Only a JPEG drawn by our own page is accepted, whatever file was chosen.
    const m = typeof d.picture === 'string' && d.picture.length <= 280000 && d.picture.match(/^data:image\/jpeg;base64,(\/9j\/[A-Za-z0-9+/]+={0,2})$/);
    if (!m) throw bad('That picture can’t be used. Try another one.');
    picture = m[1];
  }
  return { f, picture };
}
const findMember = async (db, personId) => {
  const p = await db.prepare('SELECT id, section, name, role, sort FROM team WHERE id = ?').bind(personId).first();
  if (!p) throw new HttpError(404, 'That person isn’t on the page.');
  return p;
};
export async function addTeam(ctx) {
  const db = ctx.env.DB, { f, picture } = teamFields(ctx.data);
  await db.batch([
    db.prepare('INSERT INTO team (id, section, name, role, about, picture, sort, updated_at) SELECT ?, ?, ?, ?, ?, ?, COALESCE(MAX(sort), 0) + 1, ? FROM team WHERE section = ?').bind(id(), f.section, f.name, f.role, f.about, picture ?? null, now(), f.section),
    audit(ctx, 'Team page: person added', `${f.name}, ${f.role}`),
  ]);
  return json({ ok: true }, 201);
}
export async function updateTeam(ctx) {
  const db = ctx.env.DB, old = await findMember(db, ctx.id), { f, picture } = teamFields(ctx.data);
  await db.batch([
    db.prepare('UPDATE team SET section = ?, name = ?, role = ?, about = ?, updated_at = ? WHERE id = ?').bind(f.section, f.name, f.role, f.about, now(), old.id),
    // A new picture replaces the one that came with the website; removing it leaves the card with initials.
    picture === undefined ? null : db.prepare('UPDATE team SET picture = ?, photo = NULL WHERE id = ?').bind(picture, old.id),
    f.section === old.section ? null : db.prepare('UPDATE team SET sort = (SELECT COALESCE(MAX(sort), 0) + 1 FROM team WHERE section = ?1 AND id != ?2) WHERE id = ?2').bind(f.section, old.id),
    audit(ctx, 'Team page: person changed', `${f.name}, ${f.role}`),
  ].filter(Boolean));
  return json({ ok: true });
}
export async function removeTeam(ctx) {
  const db = ctx.env.DB, old = await findMember(db, ctx.id);
  await db.batch([db.prepare('DELETE FROM team WHERE id = ?').bind(old.id), audit(ctx, 'Team page: person removed', `${old.name}, ${old.role}`)]);
  return json({ ok: true });
}
/** Move someone one place earlier or later within their group. */
export async function moveTeam(ctx) {
  const db = ctx.env.DB, me = await findMember(db, ctx.id);
  const up = ctx.data.up === true;
  const list = await all(db.prepare('SELECT id FROM team WHERE section = ? ORDER BY sort, name').bind(me.section));
  const i = list.findIndex((p) => p.id === me.id), j = up ? i - 1 : i + 1;
  if (j < 0 || j >= list.length) return json({ ok: true });
  [list[i], list[j]] = [list[j], list[i]];
  await db.batch(list.map((p, n) => db.prepare('UPDATE team SET sort = ? WHERE id = ?').bind(n + 1, p.id)));
  return json({ ok: true });
}

/* ---------- Backup ---------- */
/** Everything the club has recorded, as one file. Passwords are never in it. */
export async function backup(ctx) {
  const db = ctx.env.DB;
  const names = (await all(db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' ORDER BY name`))).map((t) => t.name).filter((n) => /^\w+$/.test(n) && n !== 'rate_hits');
  const tables = {};
  for (const n of names) {
    const rows = await all(db.prepare(`SELECT * FROM ${n}`));
    tables[n] = n === 'staff' ? rows.map(({ code_hash, ...rest }) => rest) : rows;
  }
  await audit(ctx, 'Backup downloaded', `${names.length} lists`).run();
  return new Response(JSON.stringify({ club: 'BASCI', made_at: now(), note: 'A full copy of the club’s records. It holds personal details: keep it private.', tables }), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-disposition': `attachment; filename="basci-backup-${today()}.json"` } });
}
