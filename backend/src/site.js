// The club's own address, and the addresses of the old Wix site, so links in search results, posts and bookmarks still open the right page.
export const HOME = 'www.bascisports.com';
const MOVED = [
  [/^\/team-3\/?$/, '/pages/team'],
  [/^\/(pricing-plans|plan-customization)(\/|$)/, '/pages/join'],
  [/^\/(book-online|service-page|booking-calendar|booking-form)(\/|$)/, '/pages/play'],
  [/^\/(event-details-registration|event-details|events)(\/|$)/, '/pages/events'],
  [/^\/(general-clean|general-clean-1|projects-8|gallery)\/?$/, '/pages/gallery'],
  [/^\/(about|about-us)\/?$/, '/pages/about'],
  [/^\/english-privacy-policy\/?$/, '/pages/privacy'],
  [/^\/(english-(refund|shipping)-policy|english-terms-conditions|accessibility-statement|contact|contact-us)\/?$/, '/pages/contact'],
];
const to = (location, status) => new Response(null, { status, headers: { location } });

/** Where a request should go instead, if anywhere. */
export function moved(request, url) {
  const reads = request.method === 'GET' || request.method === 'HEAD';
  // Each page has one address, without .html, and says so for good, so search engines count every link towards it.
  const path = reads ? url.pathname.replace(/^\/index\.html$/, '/').replace(/^(\/(?:pages\/[\w-]+|admin|club-admin))\.html$/, '$1') : url.pathname;
  // One address for everyone, so a device that was used before is still recognised.
  if (url.hostname === HOME.slice(4)) return to(`https://${HOME}${path}${url.search}`, reads ? 301 : 308);
  // Always the secure address on the club's own name.
  if (url.hostname === HOME && url.protocol === 'http:') return to(`https://${HOME}${path}${url.search}`, reads ? 301 : 308);
  const old = reads && MOVED.find(([re]) => re.test(url.pathname));
  if (old) return to(`${url.origin}${old[1]}`, 301);
  return path !== url.pathname ? to(`${url.origin}${path}${url.search}`, 301) : null;
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** For a page that isn't there: say so, and show the way back. */
export async function page(request, env, url) {
  const res = await env.ASSETS.fetch(request);
  if (res.status !== 404 || request.method !== 'GET' || !(request.headers.get('accept') || '').includes('text/html')) return res;
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Page not found | BASCI</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#08160f;color:#f2f6f3;font:1.125rem/1.6 system-ui,sans-serif;text-align:center}main{padding:24px;max-width:34rem}img{width:112px;height:112px}h1{font-size:2rem;line-height:1.15;margin:20px 0 8px}p{margin:0 0 24px}a{display:inline-block;margin:6px;padding:12px 22px;border-radius:6px;font-weight:700;text-decoration:none;color:#08160f;background:#d9f23c}a+a{background:none;color:#f2f6f3;border:1.5px solid #f2f6f3}a:focus-visible{outline:3px solid #fff;outline-offset:3px}</style></head>
<body><main><img src="/assets/images/club/crest-480.webp" alt="BASCI"><h1>We can’t find that page</h1><p>${esc(url.pathname).slice(0, 80)} isn’t on our website. It may have moved when the site was rebuilt.</p><a href="/">Go to the homepage</a><a href="/pages/play.html">Join a game</a></main></body></html>`,
  { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
