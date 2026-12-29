// The short link people send on WhatsApp: /g/1a2b3c4d. It carries the game's name, time and price for the
// preview in the chat, then opens the game on the Play page, ready to sign up and pay.
import { all, euro } from './util.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const PICTURES = { tournament: 'tournament', women: 'women', social: 'social', badminton: 'badminton', cricket: 'cricket', hike: 'hike' };
const nice = (wall) => `${new Intl.DateTimeFormat('en-IE', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${wall}:00Z`))}, ${wall.slice(11)}`;

export async function sharePage({ env, url }) {
  const code = url.pathname.match(/^\/g\/([0-9a-f]{8})$/)?.[1];
  const found = code ? await all(env.DB.prepare(`SELECT * FROM sessions WHERE substr(id, 1, 8) = ? AND source = 'web' LIMIT 2`).bind(code)) : [];
  const s = found.length === 1 ? found[0] : null;
  const to = `/pages/play.html${s ? `#book=${s.id}` : ''}`;
  const title = s ? `${s.title}, ${nice(s.starts_at)}` : 'Play with BASCI';
  const text = !s ? 'Football and more in Dublin, open to everyone.' : s.status === 'cancelled' ? 'This one is cancelled. See what else is coming up.'
    : `${s.venue}. ${s.price_cents ? `${s.pricing === 'split' ? 'About ' : ''}${euro(s.price_cents).replace('.00', '')}, pay on the website.` : 'Free. Sign up on the website.'}`;
  const picture = `${url.origin}/assets/images/share/${(s && (PICTURES[s.event] || PICTURES[s.sport])) || 'football'}.jpg`;
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex">
<title>${esc(title)} - BASCI</title><meta name="description" content="${esc(text)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="BASCI"><meta property="og:url" content="${esc(url.origin + url.pathname)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(text)}"><meta property="og:image" content="${esc(picture)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta http-equiv="refresh" content="0;url=${esc(to)}"></head><body><p><a href="${esc(to)}">${esc(title)}</a></p></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}
