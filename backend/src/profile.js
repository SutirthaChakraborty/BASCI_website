// What members tell the club about themselves: birthday and age, gender, size, sports and an avatar.
import { HttpError, bad, id, int, isDate, now, oneOf, today } from './util.js';

const GENDERS = ['woman', 'man', 'other', 'private'];
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
const INTERESTS = ['football', 'cricket', 'hiking', 'badminton', 'other'];
const ADULT = 18;
const two = (n) => String(n).padStart(2, '0');
const given = (v) => v !== undefined && v !== null && v !== '';

const hadBirthday = (month, day) => today().slice(5) >= `${two(month)}-${two(day)}`;
export const ageOf = (p) => (p.birth_year ? Number(today().slice(0, 4)) - p.birth_year - (hadBirthday(p.birth_month, p.birth_day) ? 0 : 1) : null);

/** Check what was sent. `complete`: joining on the website, where everything but the picture is needed. */
export function readProfile(data, { complete = false } = {}) {
  const set = {};
  const need = (k, label) => { if (complete && !given(data[k])) throw bad(`${label} is required.`); return k in data; };
  if ('birth_day' in data || 'birth_month' in data || 'age' in data || complete) {
    const parts = [data.birth_day, data.birth_month, data.age];
    if (parts.every((v) => !given(v)) && !complete) Object.assign(set, { birth_day: null, birth_month: null, birth_year: null });
    else {
      if (!parts.every(given)) throw bad('Give the day and month of the birthday, and the age.');
      const day = int(data.birth_day, 'Day', 1, 31), month = int(data.birth_month, 'Month', 1, 12), age = int(data.age, 'Age', 1, 110);
      if (!isDate(`2024-${two(month)}-${two(day)}`)) throw bad('That birthday isn’t a real date.');
      if (age < ADULT) throw bad(`Members must be ${ADULT} or over.`);
      Object.assign(set, { birth_day: day, birth_month: month, birth_year: Number(today().slice(0, 4)) - age - (hadBirthday(month, day) ? 0 : 1) });
    }
  }
  if (need('gender', 'Gender')) set.gender = given(data.gender) ? oneOf(data.gender, GENDERS, 'Gender') : null;
  if (need('size', 'Size')) set.size = given(data.size) ? oneOf(data.size, SIZES, 'Size') : null;
  if ('interests' in data || complete) {
    const list = Array.isArray(data.interests) ? data.interests : [];
    if (list.some((x) => !INTERESTS.includes(x))) throw bad('That sport is not valid.');
    if (complete && !list.length) throw bad('Choose at least one sport.');
    set.interests = INTERESTS.filter((x) => list.includes(x)).join(',') || null;
  }
  if ('show_on_site' in data) { if (typeof data.show_on_site !== 'boolean') throw bad('That choice is not valid.'); set.show_on_site = Number(data.show_on_site); }
  if (data.adult === true) set.adult_at = now();
  else if (complete) throw bad(`Members must be ${ADULT} or over. Tick the box to confirm.`);
  let avatar; // undefined: leave it, null: take it away
  if (data.avatar === null) avatar = null;
  else if (data.avatar !== undefined) {
    // Only a small JPEG drawn by our own page is accepted, whatever file was chosen.
    const m = typeof data.avatar === 'string' && data.avatar.length <= 56000 && data.avatar.match(/^data:image\/jpeg;base64,(\/9j\/[A-Za-z0-9+/]+={0,2})$/);
    if (!m) throw bad('That picture can’t be used. Try another one.');
    avatar = m[1];
  }
  return { set, avatar };
}
/** Save it. With `onlyBlanks`, nothing already known about the person is replaced. */
export function profileWork(db, personId, { set, avatar }, { onlyBlanks = false } = {}) {
  const keys = Object.keys(set);
  const change = (k) => (!onlyBlanks ? `${k} = ?` : k === 'show_on_site' ? 'show_on_site = MAX(show_on_site, ?)' : `${k} = COALESCE(${k}, ?)`);
  return [
    keys.length ? db.prepare(`UPDATE people SET ${keys.map(change).join(', ')} WHERE id = ?`).bind(...keys.map((k) => set[k]), personId) : null,
    avatar === null && !onlyBlanks ? db.prepare('DELETE FROM avatars WHERE person_id = ?').bind(personId) : null,
    avatar ? db.prepare(`INSERT OR ${onlyBlanks ? 'IGNORE' : 'REPLACE'} INTO avatars VALUES (?, ?, ?, ?)`).bind(id(), personId, avatar, now()) : null,
  ].filter(Boolean);
}
export const AVATAR = (p) => `(SELECT av.id FROM avatars av WHERE av.person_id = ${p}) avatar`;
/** The part of a person's record these pages show and edit. */
export const profileOf = (p) => ({ birth_day: p.birth_day, birth_month: p.birth_month, age: ageOf(p), gender: p.gender, size: p.size, interests: p.interests ? p.interests.split(',') : [], show_on_site: Boolean(p.show_on_site), avatar: p.avatar ?? null });

export async function avatarImage({ env, id: avatarId }) {
  const row = await env.DB.prepare('SELECT image FROM avatars WHERE id = ?').bind(avatarId).first();
  if (!row) throw new HttpError(404, 'Not found.');
  return new Response(Uint8Array.from(atob(row.image), (c) => c.charCodeAt(0)), { headers: { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' } });
}
