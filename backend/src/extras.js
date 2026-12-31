// Things brought in from outside and kept for a while, so pages never wait on another service:
// the weather for each game (Open-Meteo, free, no account) and football headlines (BBC Sport's public feed).
// Only a place's coordinates and a date are ever sent out. Nothing about players or visitors.
import { all, irishNow, json, settings } from './util.js';

const WEATHER = 'https://api.open-meteo.com', NEWS = 'https://feeds.bbci.co.uk/sport/football/rss.xml';
const HOUR = 3600000;
const put = (db, key, value) => db.prepare('INSERT INTO cache (key, value, at) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET value = ?2, at = ?3').bind(key, JSON.stringify(value), Date.now()).run();
const get = async (db, key) => { const r = await db.prepare('SELECT value, at FROM cache WHERE key = ?').bind(key).first(); if (!r) return null; try { return { value: JSON.parse(r.value), at: r.at }; } catch { return null; } };
const fetchIn = (url, ms = 6000) => fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'user-agent': 'club-website' } });

/* ---------- Weather ---------- */
/** The club's usual grounds, for games that have no pin on the map. */
const GROUNDS = [[/coolmine/i, 53.3795, -6.3975], [/astro ?park/i, 53.3005, -6.3493]];
const spot = (s) => { if (typeof s.lat === 'number' && typeof s.lng === 'number') return [s.lat, s.lng]; const g = GROUNDS.find(([re]) => re.test(s.venue)); return g ? [g[1], g[2]] : null; };
const key = (s) => `weather:${s.id}:${s.starts_at}`;

async function forecast(env, s) {
  const at = spot(s);
  if (!at) return null;
  const day = s.starts_at.slice(0, 10), hour = Number(s.starts_at.slice(11, 13));
  const r = await fetchIn(`${env.WEATHER_API_BASE || WEATHER}/v1/forecast?latitude=${at[0].toFixed(3)}&longitude=${at[1].toFixed(3)}&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m&timezone=Europe%2FDublin&start_date=${day}&end_date=${day}`);
  if (!r.ok) return null;
  const h = (await r.json()).hourly;
  if (!h || !Array.isArray(h.temperature_2m) || typeof h.temperature_2m[hour] !== 'number') return null;
  return { temp: Math.round(h.temperature_2m[hour]), rain: h.precipitation_probability?.[hour] ?? null, code: h.weather_code?.[hour] ?? null, wind: Math.round(h.wind_speed_10m?.[hour] ?? 0) };
}
/** Forecasts reach about two weeks ahead. Each game's is looked up again every three hours, a few at a time. */
export async function refreshWeather(env, most = 6) {
  const db = env.DB;
  if ((await settings(db)).show_weather === '0') return 0;
  const games = await all(db.prepare(`SELECT id, starts_at, venue, lat, lng FROM sessions WHERE status != 'cancelled' AND starts_at > ?1 AND starts_at < ?2 ORDER BY starts_at LIMIT 30`)
    .bind(irishNow(), irishNow(new Date(Date.now() + 14 * 24 * HOUR))));
  let done = 0;
  for (const s of games) {
    if (done >= most) break;
    const had = await get(db, key(s));
    if (had && Date.now() - had.at < 3 * HOUR) continue;
    try { const w = await forecast(env, s); await put(db, key(s), w || { none: true }); } catch { await put(db, key(s), had?.value || { none: true }); }
    done++;
  }
  await db.prepare('DELETE FROM cache WHERE key LIKE ?1 AND at < ?2').bind('weather:%', Date.now() - 20 * 24 * HOUR).run();
  return done;
}
/** The forecasts already kept, by game. */
export async function weatherFor(db, list) {
  if (!list.length) return new Map();
  const rows = await all(db.prepare(`SELECT key, value FROM cache WHERE key LIKE 'weather:%'`));
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  return new Map(list.map((s) => { try { const v = JSON.parse(byKey.get(key(s)) || 'null'); return [s.id, v && !v.none ? v : null]; } catch { return [s.id, null]; } }));
}

/* ---------- Football headlines ---------- */
// Plain words only: the markers are decoded first, so anything that then looks like a tag is taken out too.
const plain = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]*>/g, '').replace(/[<>]/g, '').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, '’').replace(/&amp;/g, '&').trim();
export async function refreshNews(env) {
  const db = env.DB;
  if ((await settings(db)).show_news === '0') return 0;
  const had = await get(db, 'news');
  if (had && Date.now() - had.at < HOUR / 2) return 0;
  let items = had?.value || [];
  try {
    const r = await fetchIn(env.NEWS_FEED_URL || NEWS);
    if (r.ok) {
      const xml = await r.text();
      const found = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
        const part = (tag) => plain(m[1].match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] || '');
        return { title: part('title').slice(0, 140), link: part('link').split(/[?#]/)[0], at: new Date(part('pubDate')).getTime() || null }; // the link without its tracking part
      }).filter((n) => n.title && /^https:\/\/www\.bbc\.(co\.uk|com)\//.test(n.link));
      if (found.length) items = found.slice(0, 8);
    }
  } catch { /* keep what we had */ }
  await put(db, 'news', items); // also when it failed, so a feed that is down is not asked again for half an hour
  return items.length;
}
export async function news({ env }) {
  const s = await settings(env.DB);
  if (s.show_news === '0') return json({ source: null, items: [] });
  let had = await get(env.DB, 'news');
  if (!had) { await refreshNews(env); had = await get(env.DB, 'news'); }
  return json({ source: 'BBC Sport', items: had?.value || [] }, 200, { 'cache-control': 'public, max-age=300' });
}

/** Every ten minutes, with the other housekeeping. Never lets a slow outside service hold anything up. */
export async function refreshExtras(env) {
  try { await refreshWeather(env); } catch (e) { console.error('weather', e); }
  try { await refreshNews(env); } catch (e) { console.error('news', e); }
}
