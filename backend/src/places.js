import { all, bad, json, optional } from './util.js';

/* Place search uses Photon (OpenStreetMap data): free, no key, fair use only, no uptime promise.
   Only the text typed by the admin is sent, never anything about players. */
const PHOTON = 'https://photon.komoot.io';
const IRELAND = { lat: '53.35', lon: '-6.26', bbox: '-10.7,51.3,-5.3,55.5' };
const EIRCODE = /^(D6W|[AC-FHKNPRTV-Y]\d\d)[\s-]?([\dAC-FHKNPRTV-Y]{4})$/i;
const NOT_PLACES = ['postcode', 'administrative', 'bus_stop'];

/** "d02af30" -> "D02 AF30", or null when it isn't an Eircode. */
export function readEircode(v) {
  const m = String(v ?? '').trim().match(EIRCODE);
  return m && `${m[1]} ${m[2]}`.toUpperCase();
}
/** A link to a known map site, or null. Anything else could send players to a harmful page. */
export function readMapLink(v) {
  let u;
  try { u = new URL(String(v).trim()); } catch { return null; }
  const google = /^(www\.|maps\.)?google\.(com|ie|co\.uk)$/.test(u.hostname) && (u.hostname.startsWith('maps.') || /^\/maps(\/|$)/.test(u.pathname));
  const ok = google || u.hostname === 'maps.app.goo.gl' || (u.hostname === 'goo.gl' && u.pathname.startsWith('/maps/')) || u.hostname === 'maps.apple.com' || /^(www\.)?openstreetmap\.org$/.test(u.hostname);
  return ok && u.protocol === 'https:' && !u.port && !u.username && u.href.length <= 1500 ? u : null;
}
const pin = (lat, lng) => (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat: Number(lat), lng: Number(lng) } : {});
/** The pin and name inside a full map link. The "@lat,lng" part is only the middle of the screen, so it isn't used. */
function readPin(u) {
  let path = u.pathname;
  try { path = decodeURIComponent(path); } catch { /* keep as it is */ }
  const numbers = '(-?\\d{1,3}\\.\\d+)';
  const at = u.href.match(new RegExp(`!3d${numbers}!4d${numbers}`))
    || ['q', 'query', 'destination', 'll'].map((k) => (u.searchParams.get(k) || '').match(new RegExp(`^${numbers},\\s*${numbers}$`))).find(Boolean)
    || path.match(new RegExp(`/(?:search|place)/${numbers},[+ ]*${numbers}`));
  const name = path.match(/\/maps\/place\/([^/@]+)/)?.[1].replace(/\+/g, ' ').trim();
  return { name: name && !/^[-\d.,\s°'"NSEW]+$/.test(name) ? name.slice(0, 160) : null, ...(at ? pin(at[1], at[2]) : {}) };
}

/** Checked place fields for saving a game. */
export function placeFields(d) {
  const code = optional(d.eircode, 'Eircode', 12), link = optional(d.map_url, 'Map link', 1500);
  const f = { eircode: null, lat: null, lng: null, map_url: null };
  if (code && !(f.eircode = readEircode(code))) throw bad('That isn’t a valid Eircode. It should look like D02 AF30.');
  if (link && !(f.map_url = readMapLink(link)?.href ?? null)) throw bad('Paste a link from Google Maps, Apple Maps or OpenStreetMap.');
  if ((d.lat ?? null) !== null || (d.lng ?? null) !== null) {
    if (!Number.isFinite(d.lat) || !Number.isFinite(d.lng) || Math.abs(d.lat) > 90 || Math.abs(d.lng) > 180) throw bad('The map pin is not valid.');
    f.lat = d.lat; f.lng = d.lng;
  }
  return f;
}
/** What players need to find a game. `exact` is false when there's only a name for Google Maps to search. */
export function whereIs(s) {
  const to = s.lat !== null ? `${s.lat},${s.lng}` : s.eircode && `${s.eircode}, Ireland`;
  return {
    eircode: s.eircode, lat: s.lat, lng: s.lng, exact: Boolean(s.map_url || to),
    directions: s.map_url || (to ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.venue}, Ireland`)}`),
  };
}

const get = (url, options) => fetch(url, { signal: AbortSignal.timeout(6000), ...options });
async function photon(env, q) {
  const res = await get(`${env.PLACES_API_BASE || PHOTON}/api/?${new URLSearchParams({ q, limit: '8', lang: 'en', ...IRELAND })}`, { cf: { cacheTtl: 86400, cacheEverything: true } });
  if (!res.ok) throw new Error(`Place search answered ${res.status}`);
  return (await res.json()).features.map(({ properties: p, geometry: g }) => ({
    kind: p.osm_value, name: p.name || [p.housenumber, p.street].filter(Boolean).join(' '), code: readEircode(p.osm_value === 'postcode' ? p.name : p.postcode),
    address: [...new Set([p.name && [p.housenumber, p.street].filter(Boolean).join(' '), p.locality || p.district, p.city, p.county].filter(Boolean))].join(', '),
    lat: g.coordinates[1], lng: g.coordinates[0],
  }));
}

/** Find a place by name, Eircode or map link. Places used before come first and need no outside service. */
export async function findPlaces({ env, url }) {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 1500);
  const used = (await all(env.DB.prepare(`SELECT venue name, eircode, lat, lng, map_url, MAX(starts_at) last FROM sessions WHERE source = 'web' GROUP BY lower(venue) ORDER BY last DESC LIMIT 60`))).map(({ last, ...p }) => p);
  const code = readEircode(q), link = readMapLink(q);
  const saved = used.filter((p) => (code ? p.eircode === code : link ? p.map_url === link.href : p.name.toLowerCase().includes(q.toLowerCase()))).slice(0, 5);
  const out = { kind: code ? 'eircode' : link ? 'link' : 'name', saved, results: [], unavailable: false };
  if (!code && !link && (q.length < 3 || /^https?:/i.test(q))) return json(out);
  try {
    if (link) {
      let full = link;
      if (/goo\.gl$/.test(link.hostname)) {
        // Short links only say where they lead when opened. The target is read, not followed.
        const base = env.SHORT_LINK_BASE || link.origin;
        const next = (await get(base + link.pathname + link.search, { redirect: 'manual' })).headers.get('location');
        full = (next && readMapLink(next)) || link;
      }
      out.results = [{ name: null, eircode: null, address: null, lat: null, lng: null, ...readPin(full), map_url: link.href }];
    } else {
      const found = await photon(env, code || q);
      // The search also returns similar Eircodes, which are different buildings, so only an exact match counts.
      out.results = (code ? found.filter((p) => p.kind === 'postcode' && p.code === code).slice(0, 1) : found.filter((p) => p.name && !NOT_PLACES.includes(p.kind)).slice(0, 6))
        .map((p) => ({ name: code ? null : p.name, eircode: p.code, address: p.address, lat: p.lat, lng: p.lng, map_url: null }));
    }
  } catch (e) { console.error('Place search failed', e.message); out.unavailable = true; }
  if (code && !out.results.length) out.results = [{ name: null, eircode: code, address: null, lat: null, lng: null, map_url: null }];
  if (link && !out.results.length) out.results = [{ name: null, eircode: null, address: null, lat: null, lng: null, map_url: link.href }];
  return json(out);
}
