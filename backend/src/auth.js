import { HttpError } from './util.js';

const enc = new TextEncoder();
const HOURS = 12;
export async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Compare without leaking where the first difference is. */
export function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function configured(env) {
  // Names the setting in the private server log only; visitors just see that login is not ready.
  const short = [['ADMIN_PASSWORD', 12], ['SESSION_SECRET', 32]].filter(([key, least]) => (env[key] || '').length < least);
  if (short.length) {
    console.warn(short.map(([key, least]) => `${key} ${env[key] ? `is shorter than ${least} characters` : 'is not set'}`).join('; '));
    throw new HttpError(503, 'Login is not set up on the server.');
  }
}

/** What the Super Admin can switch on for a Captain/Coach login, on top of games and events. */
export const EXTRAS = ['players', 'money', 'website'];
/** May this person do something that needs `need`: 'captain' (any login), one of EXTRAS, a list of them (any will do) or 'admin'? */
export const allowed = (user, need) => user.role === 'admin' || need === 'captain' || [need].flat().some((x) => user.can.includes(x));

/* Staff: the Super Admin's password, plus a separate password for each Captain/Coach login. */
// Only a hash keyed with the server's secret is stored, so the database alone gives no password away.
export const codeHash = (env, code) => hmac(env.SESSION_SECRET, `manager:${code}`);
export async function isAdminPassword(env, given) {
  const [a, b] = await Promise.all([hmac(env.SESSION_SECRET, given), hmac(env.SESSION_SECRET, env.ADMIN_PASSWORD)]);
  return same(a, b);
}
export function newCode() {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const s = [...crypto.getRandomValues(new Uint8Array(20))].map((b) => letters[b % letters.length]).join('');
  return s.match(/.{5}/g).join('-');
}
export async function signIn(env, given) {
  configured(env);
  const code = String(given ?? '').trim();
  if (await isAdminPassword(env, code)) return { role: 'admin', id: 'admin' };
  // Codes the server made up can be typed in capitals; a password someone chose must match exactly.
  const m = await env.DB.prepare('SELECT id FROM staff WHERE code_hash IN (?, ?)').bind(await codeHash(env, code), await codeHash(env, code.toLowerCase())).first();
  return m ? { role: 'captain', id: m.id } : null;
}
// The admin password is part of the signing key, so changing it signs everyone out.
const staffMac = (env, body) => hmac(`${env.SESSION_SECRET}:${env.ADMIN_PASSWORD}`, `staff:${body}`);
export async function staffCookie(env, user, secure) {
  const body = `${Date.now() + HOURS * 3600000}.${user.role}.${user.id}`;
  return `basci_staff=${body}.${await staffMac(env, body)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${HOURS * 3600}${secure ? '; Secure' : ''}`;
}
export const clearCookie = 'basci_staff=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0';
export async function readStaff(request, env) {
  configured(env);
  const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)basci_staff=((\d+)\.(admin|captain)\.([\w-]+))\.([0-9a-f]{64})(?:;|$)/);
  if (!m || Number(m[2]) < Date.now() || !same(m[5], await staffMac(env, m[1]))) throw new HttpError(401, 'Please sign in.');
  if (m[3] === 'admin') return { role: 'admin', name: 'Super Admin', can: [...EXTRAS] };
  // Read on every request, so a removed login, an old password or a permission taken away stops working at once.
  const row = await env.DB.prepare('SELECT name, can FROM staff WHERE id = ?').bind(m[4]).first();
  if (!row) throw new HttpError(401, 'Please sign in.');
  return { role: 'captain', name: row.name, can: row.can.split(',').filter((x) => EXTRAS.includes(x)) };
}

/* Players: a private link instead of a password. */
const playerMac = (env, personId, version) => hmac(env.SESSION_SECRET, `player:${personId}:${version}`);
export const playerToken = async (env, p) => `${p.id}.${p.link_version}.${await playerMac(env, p.id, p.link_version)}`;
export async function readPlayer(request, env) {
  const m = (request.headers.get('authorization') || '').match(/^Bearer ([\w-]+)\.(\d+)\.([0-9a-f]{64})$/);
  if (!m || (env.SESSION_SECRET || '').length < 32 || !same(m[3], await playerMac(env, m[1], m[2]))) return null;
  return env.DB.prepare('SELECT * FROM people WHERE id = ? AND link_version = ?').bind(m[1], Number(m[2])).first();
}
