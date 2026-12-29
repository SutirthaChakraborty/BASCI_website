export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = (message) => new HttpError(400, message);
export const id = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

const irish = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Dublin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
/** Irish wall-clock time as YYYY-MM-DDTHH:MM. */
export const irishNow = (d = new Date()) => irish.format(d).replace(' ', 'T');
export const today = () => irishNow().slice(0, 10);

/** Calendar arithmetic on YYYY-MM-DD strings (independent of any time zone). */
export function addDays(date, days) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function addYear(date) {
  const next = `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
  return isDate(next) ? next : `${next.slice(0, 4)}-02-28`; // 29 February
}

export function isDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}
export function text(v, label, max = 120) {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '';
  if (!s) throw bad(`${label} is required.`);
  if (s.length > max) throw bad(`${label} is too long.`);
  return s;
}
export const optional = (v, label, max = 200) => (v === undefined || v === null || v === '' ? null : text(v, label, max));
export function email(v) {
  const s = text(v, 'Email', 200).toLowerCase();
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s)) throw bad('Enter a valid email address.');
  return s;
}
export function int(v, label, min, max) {
  if (!Number.isInteger(v) || v < min || v > max) throw bad(`${label} must be between ${min} and ${max}.`);
  return v;
}
/** Cents. Card payments need a sensible minimum, so a price is either free or at least that. */
export function price(v) {
  int(v, 'Price in cents', 0, 100000);
  if (v > 0 && v < 50) throw bad('A price must be free or at least €0.50.');
  return v;
}
export function date(v, label) {
  if (!isDate(v)) throw bad(`${label} must be a valid date.`);
  return v;
}
export function dateTime(v, label) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(v) || !isDate(v.slice(0, 10))) throw bad(`${label} must be a valid date and time.`);
  return v;
}
export function oneOf(v, list, label) {
  if (!list.includes(v)) throw bad(`${label} is not valid.`);
  return v;
}
export async function body(request, most = 60000) {
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
  const raw = await request.text();
  if (raw.length > most) throw new HttpError(413, 'Request is too large.');
  try {
    const data = JSON.parse(raw);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* handled below */ }
  throw bad('Invalid request.');
}
export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });

/** Allow `limit` hits per key within `minutes`. */
export async function rateLimit(db, key, limit, minutes) {
  const t = Date.now();
  const since = t - minutes * 60000;
  const [, , row] = await db.batch([
    db.prepare('DELETE FROM rate_hits WHERE at < ?').bind(t - 86400000),
    db.prepare('INSERT INTO rate_hits VALUES (?, ?)').bind(key, t),
    db.prepare('SELECT COUNT(*) n FROM rate_hits WHERE key = ? AND at > ?').bind(key, since),
  ]);
  if (row.results[0].n > limit) throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.');
}
export const clientIp = (request) => request.headers.get('cf-connecting-ip') || 'local';
export const isLocal = (url) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
export const audit = (ctx, action, detail) => ctx.env.DB.prepare('INSERT INTO audit (at, who, action, detail) VALUES (?, ?, ?, ?)').bind(now(), ctx.who || 'Website', action, detail);
export const notify = (db, kind, message, personId = null) => db.prepare('INSERT INTO notifications (id, at, kind, message, person_id) VALUES (?, ?, ?, ?, ?)').bind(id(), now(), kind, message, personId);
export const euro = (c) => `${c < 0 ? '-' : ''}€${(Math.abs(c) / 100).toFixed(2)}`;
export const dmy = (d) => d.slice(0, 10).split('-').reverse().join('/');
export const all = async (stmt) => (await stmt.all()).results;
export const NUMBER_SETTINGS = ['owe_limit_cents', 'cancel_hours', 'surcharge_pct', 'discount_pct', 'fee_pct', 'auto_charge_hours', 'teams_hours'];
export async function settings(db) {
  const s = Object.fromEntries((await all(db.prepare('SELECT key, value FROM settings'))).map((r) => [r.key, r.value]));
  for (const k of NUMBER_SETTINGS) s[k] = Number(s[k]);
  return s;
}
