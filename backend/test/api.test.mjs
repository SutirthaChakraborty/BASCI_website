// End-to-end tests against a real local Worker + database, with a stand-in for SumUp's API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autoTeams } from '../src/teams.js';

const PORT = 8799, SUMUP_PORT = 8798, BASE = `http://localhost:${PORT}`;
const PASSWORD = 'test-password-only';
const state = mkdtempSync(join(tmpdir(), 'basci-test-'));
let worker, sumup, cookie, ip = 1, refunds = [], mode = 'ok';
const checkouts = new Map(); // id -> SumUp checkout
let lastId;
const placeCalls = [], weatherCalls = [];

const api = async (method, path, data, headers = {}) => {
  const res = await fetch(BASE + path, { method, redirect: 'manual', headers: { ...(data ? { 'content-type': 'application/json' } : {}), ...headers }, body: data ? JSON.stringify(data) : undefined });
  const raw = await res.text();
  let out; try { out = JSON.parse(raw); } catch { out = raw; }
  return { status: res.status, data: out, headers: res.headers };
};
const admin = (m, p, d, c = cookie) => api(m, '/api/admin' + p, d ?? (['POST', 'PUT', 'PATCH'].includes(m) ? {} : undefined), { cookie: c });
// Each public visitor gets their own address so the rate limit only matters where it is tested.
const visitor = (p, d, token) => api('POST', p, d, { 'cf-connecting-ip': `10.0.${ip >> 8}.${ip++ & 255}`, ...(token ? { authorization: `Bearer ${token}` } : {}) });
const me = async (token) => (await api('GET', '/api/me', null, { authorization: `Bearer ${token}` })).data;
const notice = (id) => fetch(BASE + '/api/sumup-webhook', { method: 'POST', body: JSON.stringify({ event_type: 'CHECKOUT_STATUS_CHANGED', id }) });
const last = () => checkouts.get(lastId);
const pay = async (c = last()) => { c.status = 'PAID'; c.transactions = [{ id: 'tx_' + c.id, status: 'SUCCESSFUL' }]; const r = await notice(c.id); assert.equal(r.status, 204); };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const newSession = async (o = {}) => {
  const title = o.title ?? 'S' + Math.random().toString(36).slice(2);
  const r = await admin('POST', '/sessions', { sport: 'football', title, starts_at: day(3) + 'T15:00', ends_at: day(3) + 'T17:00', venue: 'Dublin', pricing: 'split', price_cents: 500, pitch_cost_cents: 7000, capacity: 4, confirmed: true, ...o });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return (await admin('GET', '/sessions')).data.filter((s) => s.title === title);
};
const one = async (o) => (await newSession(o))[0];
/** Out of the way of later tests: the website lists only the next 24 games. */
const over = (s) => admin('PUT', '/sessions/' + s.id, { ...s, starts_at: day(-2) + 'T15:00', ends_at: day(-2) + 'T17:00', status: 'open' });
const past = (o) => one({ starts_at: day(-3) + 'T15:00', ends_at: day(-3) + 'T17:00', capacity: 30, ...o });
const book = (s, name, extra = {}, token) => visitor('/api/book', { session_id: s.id, ...(token ? {} : { name, email: `${name.toLowerCase().replace(/\W/g, '')}@example.com` }), ...extra }, token);
const live = async (s) => (await api('GET', '/api/sessions')).data.find((x) => x.id === s.id);
const person = async (name) => (await admin('GET', '/people')).data.rows.find((p) => p.name === name);
const link = async (name) => (await admin('POST', `/people/${(await person(name)).id}/link`)).data.link.split('#me=')[1];
const addKnown = async (name, extra = {}) => { const r = await admin('POST', '/people', { name, position: 'ANY', ...extra }); assert.equal(r.status, 201, JSON.stringify(r.data)); return r.data.id; };
/** What everyone fills in to become a member. */
const DETAILS = { birth_day: 5, birth_month: 3, age: 30, gender: 'woman', size: 'M', interests: ['football', 'hiking'], adult: true };
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]).toString('base64');
const cron = async () => { const r = await fetch(BASE + '/cdn-cgi/handler/scheduled'); assert.equal(r.status, 200, await r.text()); };

before(async () => {
  sumup = createServer((req, res) => {
    let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
      const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      const at = new URL(req.url, 'http://x');
      if (at.pathname === '/photon/api/') { // stand-in for the place search
        placeCalls.push(at.searchParams.get('q'));
        if (mode === 'down') return send(500, {});
        const f = (name, osm_value, lat, o = {}) => ({ properties: { name, osm_value, county: 'Dublin', ...o }, geometry: { coordinates: [-6.2, lat] } });
        return send(200, { features: [f('D02 AF39', 'postcode', 53.9), f('D02 AF30', 'postcode', 53.34), f('Test Park', 'park', 53.35, { street: 'Main Street' }), f('Test Stop', 'bus_stop', 53.36)] });
      }
      if (at.pathname === '/weather/v1/forecast') { // stand-in for the forecast
        weatherCalls.push(at.search);
        if (mode === 'down') return send(500, {});
        const day24 = (v) => Array.from({ length: 24 }, () => v);
        return send(200, { hourly: { temperature_2m: day24(9.4), precipitation_probability: day24(40), weather_code: day24(61), wind_speed_10m: day24(17.6) } });
      }
      if (at.pathname === '/news.xml') { // stand-in for the headlines
        res.writeHead(200, { 'content-type': 'application/rss+xml' });
        return res.end(`<rss><channel><title>Feed</title><item><title><![CDATA[Big match &amp; late drama]]></title><link>https://www.bbc.com/sport/football/articles/one</link><pubDate>Mon, 28 Dec 2026 10:00:00 GMT</pubDate></item>
          <item><title>Not from the source</title><link>https://evil.example/x</link></item><item><title>Second &lt;b&gt;story&lt;/b&gt;</title><link>https://www.bbc.co.uk/sport/football/two</link></item></channel></rss>`);
      }
      if (at.pathname === '/short/abc') { res.writeHead(302, { location: 'https://www.google.com/maps/place/Astro+Pitch/@53.1,-6.1,17z/data=!3m1!4b1!4m6!3d53.41!4d-6.21' }); return res.end(); }
      if (at.pathname === '/short/evil') { res.writeHead(302, { location: 'https://evil.example/maps/place/X/!3d1.5!4d1.5' }); return res.end(); }
      if (req.headers.authorization !== 'Bearer sup_sk_test') return send(401, {});
      if (mode === 'down') return send(500, {});
      if (mode === 'refuse' && req.method === 'POST') return send(409, {});
      const body = b ? JSON.parse(b) : {};
      if (req.method === 'POST' && req.url === '/v0.1/checkouts') { lastId = crypto.randomUUID(); const c = { ...body, id: lastId, status: 'PENDING', transactions: [], hosted_checkout_url: `https://checkout.sumup.test/${lastId}` }; checkouts.set(lastId, c); return send(201, c); }
      if (req.method === 'GET') { const c = checkouts.get(req.url.split('/').pop()); return c ? send(200, c) : send(404, {}); }
      const m = req.url.match(/^\/v1\.0\/merchants\/MTEST\/payments\/([^/]+)\/refunds$/);
      if (m) { refunds.push({ tx: m[1], amount: body.amount }); return send(201, {}); }
      send(404, {});
    });
  }).listen(SUMUP_PORT);
  const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state], { env, stdio: 'pipe' });
  const v = { ADMIN_PASSWORD: PASSWORD, SESSION_SECRET: 'x'.repeat(40), SUMUP_API_KEY: 'sup_sk_test', SUMUP_MERCHANT_CODE: 'MTEST', SUMUP_API_BASE: `http://127.0.0.1:${SUMUP_PORT}`, DEMO_PAYMENTS: '1', PLACES_API_BASE: `http://127.0.0.1:${SUMUP_PORT}/photon`, SHORT_LINK_BASE: `http://127.0.0.1:${SUMUP_PORT}/short`, WEATHER_API_BASE: `http://127.0.0.1:${SUMUP_PORT}/weather`, NEWS_FEED_URL: `http://127.0.0.1:${SUMUP_PORT}/news.xml` };
  worker = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--inspector-port', '0', '--persist-to', state, '--show-interactive-dev-session=false', ...Object.entries(v).flatMap(([k, x]) => ['--var', `${k}:${x}`])], { env, stdio: 'pipe', detached: true });
  const log = (d) => { if (process.env.LOG) process.stderr.write(d); };
  worker.stdout.on('data', log); worker.stderr.on('data', log);
  for (let i = 0; ; i++) { try { if ((await fetch(BASE + '/api/plans')).ok) break; } catch { /* starting */ } if (i > 80) throw new Error('Worker did not start'); await new Promise((r) => setTimeout(r, 500)); }
  const r = await api('POST', '/api/admin/login', { password: PASSWORD });
  assert.equal(r.status, 200); cookie = r.headers.get('set-cookie').split(';')[0];
});
after(() => { try { process.kill(-worker.pid); } catch { /* gone */ } sumup.close(); rmSync(state, { recursive: true, force: true }); });

test('admin data needs a valid login', async () => {
  for (const p of ['/insights', '/sessions', '/payments', '/people', '/settings', '/staff', '/export/payments', '/nothing']) assert.equal((await api('GET', '/api/admin' + p)).status, 401, p);
  assert.equal((await api('GET', '/api/admin/people', null, { cookie: `basci_staff=${Date.now() + 9e6}.admin.admin.${'0'.repeat(64)}` })).status, 401);
  assert.equal((await api('POST', '/api/admin/login', { password: 'wrong' })).status, 401);
  assert.equal((await api('POST', '/api/admin/expenses', {}, { cookie, origin: 'https://evil.example' })).status, 403);
  const h = { 'cf-connecting-ip': '9.9.9.9' }; let s;
  for (let i = 0; i < 9; i++) s = (await api('POST', '/api/admin/login', { password: 'no' }, h)).status;
  assert.equal(s, 429, 'guessing is limited');
});
test('the club’s own address: one home, old links still work, and a missing page says so', async () => {
  // as the live site sees a visitor to bascisports.com without www
  const as = (host, path, method = 'GET') => new Promise((done, fail) => { const q = request({ host: '127.0.0.1', port: PORT, path, method, headers: { host, accept: 'text/html' } }, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => done({ status: r.statusCode, to: r.headers.location, body: b })); }); q.on('error', fail); q.end(); });
  assert.deepEqual(await as('bascisports.com', '/pages/play.html?x=1#y').then((r) => [r.status, r.to]), [301, 'https://www.bascisports.com/pages/play?x=1']);
  assert.deepEqual(await as('bascisports.com', '/api/book', 'POST').then((r) => [r.status, r.to]), [308, 'https://www.bascisports.com/api/book']);
  // this practice copy is reached without the padlock, and the club's own name always moves to the secure address
  // (the practice server rewrites the start of that address back to its own, so only the rest is compared)
  assert.deepEqual(await as('www.bascisports.com', '/pages/team.html?a=1').then((r) => [r.status, r.to.replace(/^https?:/, '')]), [301, '//www.bascisports.com/pages/team?a=1']);
  assert.deepEqual(await as('www.bascisports.com', '/api/book', 'POST').then((r) => [r.status, r.to.replace(/^https?:/, '')]), [308, '//www.bascisports.com/api/book']);
  for (const [old, now] of [['/team-3', 'team'], ['/pricing-plans/list', 'join'], ['/plan-customization', 'join'], ['/book-online', 'play'], ['/service-page/weekly-football', 'play'], ['/event-details-registration/badminton-tournament', 'events'], ['/general-clean-1', 'gallery'], ['/projects-8', 'gallery'], ['/english-privacy-policy', 'privacy'], ['/english-refund-policy', 'contact']]) {
    const r = await api('GET', old); assert.deepEqual([r.status, r.headers.get('location')], [301, `${BASE}/pages/${now}`], old);
    assert.equal((await fetch(BASE + old)).status, 200, old);
  }
  for (const [from, now] of [['/pages/play.html?x=1', '/pages/play?x=1'], ['/index.html', '/'], ['/club-admin.html', '/club-admin']]) assert.deepEqual(await api('GET', from).then((r) => [r.status, r.headers.get('location')]), [301, BASE + now], from);
  const gone = await fetch(BASE + '/no-such-page<b>', { headers: { accept: 'text/html' } }); assert.equal(gone.status, 404); const text = await gone.text(); assert.ok(text.includes('We can’t find that page') && !text.includes('<b>'));
  assert.equal((await fetch(BASE + '/no-such.js')).status, 404); assert.equal((await api('GET', '/api/nothing')).status, 404);
  for (const p of ['/', '/pages/play.html', '/pages/team', '/club-admin.html', '/css/main.css', '/js/today.js', '/assets/images/logo.png', '/sitemap.xml']) assert.equal((await fetch(BASE + p)).status, 200, p);
  assert.match(await (await fetch(BASE + '/robots.txt')).text(), /Disallow: \/api\//);
});
test('the Super Admin changes the website: notice, contacts, words, switches, and the people on the team page', async () => {
  const site = async () => (await api('GET', '/api/site')).data;
  let s = await site();
  assert.deepEqual([s.notice, s.email, s.members, s.penalty], [null, 'bengalsportsireland@gmail.com', true, true]); assert.match(s.intro, /football community/);
  assert.equal((await api('GET', '/api/site')).headers.get('cache-control'), 'public, max-age=30');
  // a notice, with a link and a last day
  assert.equal((await admin('PUT', '/settings', { notice_text: 'No game this Saturday: the pitch is closed.', notice_link: 'https://example.com/news', notice_until: day(2) })).status, 200);
  assert.deepEqual((await site()).notice, { text: 'No game this Saturday: the pitch is closed.', link: 'https://example.com/news' });
  assert.equal((await admin('PUT', '/settings', { notice_until: day(-1) })).status, 200); assert.equal((await site()).notice, null, 'an ended notice is not shown');
  assert.equal((await admin('PUT', '/settings', { notice_until: '', notice_link: '' })).status, 200); assert.deepEqual((await site()).notice, { text: 'No game this Saturday: the pitch is closed.', link: null });
  assert.equal((await admin('PUT', '/settings', { notice_text: '' })).status, 200); assert.equal((await site()).notice, null);
  for (const bad of [{ notice_link: 'javascript:alert(1)' }, { notice_link: 'http://example.com' }, { notice_text: 'x'.repeat(161) }, { notice_until: 'soon' }, { email: 'nope' }, { email: '' }, { phone: 'call me' }, { facebook: 'facebook.com/x' }, { home_intro: '' }, { home_intro: 'x'.repeat(221) }, { whatsapp: '' }, { nothing: 'x' }]) assert.equal((await admin('PUT', '/settings', bad)).status, 400, JSON.stringify(bad));
  // contacts: changed, or emptied to take them off the website
  assert.equal((await admin('PUT', '/settings', { email: 'Hello@Example.com', phone: '+353 1 234 5678', instagram: '', home_intro: 'Everyone is welcome.', show_members: false, show_penalty: false })).status, 200);
  s = await site();
  assert.deepEqual([s.email, s.phone, s.instagram, s.intro, s.members, s.penalty], ['hello@example.com', '+353 1 234 5678', null, 'Everyone is welcome.', false, false]);
  assert.equal((await admin('PUT', '/settings', { email: 'bengalsportsireland@gmail.com', phone: '+353 87 991 2745', instagram: 'https://www.instagram.com/basci012025/', show_members: true, show_penalty: true })).status, 200);
  assert.ok((await admin('GET', '/audit')).data.some((x) => x.action === 'Settings changed' && /notice text/.test(x.detail)));

  // the team page
  let t = (await api('GET', '/api/team')).data;
  assert.equal(t.length, 9); assert.deepEqual([t[0].section, t[0].name, t[0].photo], ['committee', 'Maloy Chatterjee', '/assets/images/club/team-maloy-chatterjee.webp']);
  assert.equal((await fetch(BASE + t[0].photo)).status, 200, 'the photos that ship with the website are there');
  const BIG = 'data:image/jpeg;base64,/9j/' + 'A'.repeat(90000);
  const added = await admin('POST', '/team', { section: 'committee', name: 'Test Person', role: 'Events', about: 'Runs the events.', picture: BIG });
  assert.equal(added.status, 201, JSON.stringify(added.data));
  t = (await api('GET', '/api/team')).data; const me = t.find((p) => p.name === 'Test Person');
  assert.equal(t.filter((p) => p.section === 'committee').at(-1).name, 'Test Person', 'new people go last'); assert.match(me.photo, /^\/api\/team-photo\/[\w-]+\?v=\d+$/);
  const pic = await fetch(BASE + me.photo); assert.equal(pic.status, 200); assert.equal(pic.headers.get('content-type'), 'image/jpeg');
  for (const bad of [{ picture: 'data:image/png;base64,AAAA' }, { picture: 'data:image/jpeg;base64,/9j/' + 'A'.repeat(290000) }, { section: 'board' }, { name: '' }, { role: '' }]) assert.equal((await admin('POST', '/team', { section: 'women', name: 'X', role: 'Y', ...bad })).status, 400, Object.keys(bad)[0]);
  assert.equal((await admin('POST', `/team/${me.id}/move`, { up: true })).status, 200);
  assert.deepEqual((await api('GET', '/api/team')).data.filter((p) => p.section === 'committee').map((p) => p.name).slice(-2), ['Test Person', 'Niladri Das']);
  // changed without sending a picture: the picture stays; moved to another group: last there; picture removed: initials
  assert.equal((await admin('PUT', `/team/${me.id}`, { section: 'women', name: 'Test Person', role: 'Captain' })).status, 200);
  let now = (await api('GET', '/api/team')).data; assert.deepEqual([now.at(-1).name, now.at(-1).role, Boolean(now.at(-1).photo)], ['Test Person', 'Captain', true]);
  assert.equal((await admin('PUT', `/team/${me.id}`, { section: 'women', name: 'Test Person', role: 'Captain', picture: null })).status, 200);
  assert.equal((await api('GET', '/api/team')).data.at(-1).photo, null); assert.equal((await fetch(BASE + me.photo)).status, 404);
  assert.equal((await admin('DELETE', `/team/${me.id}`)).status, 200); assert.equal((await api('GET', '/api/team')).data.length, 9); assert.equal((await admin('DELETE', `/team/${me.id}`)).status, 404);
  // only the Super Admin, and nothing bigger than a photo
  assert.equal((await api('POST', '/api/admin/team', { section: 'women', name: 'X', role: 'Y' })).status, 401);
  assert.equal((await admin('POST', '/team', { section: 'women', name: 'X', role: 'Y', about: 'x'.repeat(310000) })).status, 413);
  assert.equal((await admin('POST', '/people', { name: 'Too Big', position: 'ANY', note: 'x'.repeat(61000) })).status, 413, 'other forms keep the small limit');
});
test('extra costs: details, a Captain/Coach adds what they spent on a game, and the backup holds everything but passwords', async () => {
  const g = await past({ title: 'Costs game', sport: 'badminton' }); // played already, so it changes nothing on the public list
  const full = { spent_on: day(-1), category: 'Referee', description: 'Referee fee', amount_cents: 3000, session_id: g.id, paid_to: 'A Referee', paid_by: 'Asha', method: 'cash', to_pay: true, note: 'Paid on the day.', receipt_ref: 'INV-22' };
  assert.equal((await admin('POST', '/expenses', full)).status, 201);
  let e = (await admin('GET', '/expenses')).data.find((x) => x.description === 'Referee fee');
  assert.deepEqual([e.category, e.note, e.receipt_ref, e.added_by, e.to_pay, e.session_title], ['Referee', 'Paid on the day.', 'INV-22', 'Super Admin', 1, 'Costs game']);
  assert.equal((await admin('PUT', '/expenses/' + e.id, { ...full, note: '', receipt_ref: '', to_pay: false })).status, 200);
  e = (await admin('GET', '/expenses')).data.find((x) => x.id === e.id); assert.deepEqual([e.note, e.receipt_ref, e.to_pay, e.added_by], [null, null, 0, 'Super Admin']);
  assert.equal((await admin('POST', '/expenses', { ...full, note: 'x'.repeat(401) })).status, 400);
  // a Captain/Coach
  const made = await admin('POST', '/staff', { name: 'Cost Coach' }); assert.equal(made.status, 201);
  const signIn = await api('POST', '/api/admin/login', { password: made.data.code, role: 'captain' }, { 'cf-connecting-ip': '10.9.9.1' }); const coach = signIn.headers.get('set-cookie').split(';')[0];
  assert.equal((await admin('POST', '/expenses', { spent_on: day(0), category: 'Equipment', description: 'Loose cost', amount_cents: 500 }, coach)).status, 400, 'a Captain/Coach must name the game');
  assert.equal((await admin('POST', '/expenses', { spent_on: day(0), category: 'Equipment', description: 'Ten bibs', amount_cents: 2500, session_id: g.id, to_pay: false }, coach)).status, 201);
  const bibs = (await admin('GET', '/expenses')).data.find((x) => x.description === 'Ten bibs');
  assert.deepEqual([bibs.to_pay, bibs.paid_by, bibs.added_by], [1, 'Cost Coach', 'Cost Coach'], 'it waits to be paid back to the coach');
  assert.ok((await admin('GET', '/notifications')).data.rows.some((n) => n.kind === 'cost' && /Cost Coach added a cost to pay back: Ten bibs, €25\.00/.test(n.message)));
  for (const [m, p] of [['GET', '/expenses'], ['PUT', '/expenses/' + bibs.id], ['DELETE', '/expenses/' + bibs.id], ['GET', '/export/costs'], ['GET', '/backup'], ['GET', '/team'], ['PUT', '/settings']]) assert.equal((await admin(m, p, undefined, coach)).status, 403, `${m} ${p}`);
  // both see the game's costs on its page, and the game's total counts them
  const seen = (await admin('GET', '/sessions/' + g.id, undefined, coach)).data.costs.map((c) => [c.description, c.amount_cents, c.to_pay]);
  assert.deepEqual(seen, [['Referee fee', 3000, 0], ['Ten bibs', 2500, 1]]);
  assert.equal((await admin('GET', '/sessions')).data.find((x) => x.id === g.id).cost_cents, 5500);
  const sheet = await (await fetch(BASE + '/api/admin/export/costs', { headers: { cookie } })).text(); assert.match(sheet, /Receipt or invoice/); assert.match(sheet, /Ten bibs/); assert.match(sheet, /Cost Coach/);
  // the backup
  const res = await fetch(BASE + '/api/admin/backup', { headers: { cookie } }); assert.equal(res.status, 200); assert.match(res.headers.get('content-disposition'), /basci-backup-\d{4}-\d\d-\d\d\.json/);
  const file = await res.json();
  for (const table of ['people', 'sessions', 'bookings', 'payments', 'expenses', 'settings', 'team', 'weekly', 'staff', 'audit']) assert.ok(Array.isArray(file.tables[table]), table);
  assert.ok(!('rate_hits' in file.tables)); assert.ok(file.tables.staff.length && file.tables.staff.every((x) => !('code_hash' in x)), 'no passwords');
  assert.ok(!JSON.stringify(file).includes(PASSWORD)); assert.ok(file.tables.expenses.some((x) => x.description === 'Ten bibs'));
  assert.equal((await api('GET', '/api/admin/backup')).status, 401);
  assert.ok((await admin('GET', '/audit')).data.some((x) => x.action === 'Backup downloaded'));
});
test('secrets and backend files are never served', async () => {
  for (const p of ['/.dev.vars', '/backend/.dev.vars', '/backend/private/import.sql', '/backend/src/index.js', '/.git/config']) assert.equal((await fetch(BASE + p)).status, 404, p);
  assert.equal((await fetch(BASE + '/demo-checkout?ref=x')).status, 404, 'practice checkout is off once SumUp is set');
});
test('the Saturday and Wednesday games add themselves, and can be moved, changed or cancelled by either login', async () => {
  const wd = (d) => new Date(d + 'T12:00Z').getUTCDay();
  const games = async (n) => (await admin('GET', '/sessions')).data.filter((s) => s.slot && wd(s.slot) === n && s.title.startsWith('Auto')).sort((a, b) => a.slot.localeCompare(b.slot));
  const plan = (o = {}) => ({ title: 'Auto Tuesday', starts: '19:00', ends: '20:30', venue: 'Astropark', price_cents: 500, pitch_cost_cents: 7000, capacity: 20, min_players: 10, weeks: 4, ...o });
  const usual = (await admin('GET', '/weekly')).data; assert.deepEqual(usual.map((w) => [w.weekday, w.starts]), [[3, null], [6, null]], 'nothing is made up before the times are known');
  await cron(); assert.equal((await admin('GET', '/sessions')).data.filter((s) => s.title === 'Saturday football').length, 0);
  await admin('POST', '/staff', { name: 'Week Coach', password: 'Runs-The-Weeks' }); const c = (await api('POST', '/api/admin/login', { password: 'Runs-The-Weeks', role: 'captain' }, { 'cf-connecting-ip': '10.8.0.1' })).headers.get('set-cookie').split(';')[0];
  for (const bad of [{ starts: '7pm' }, { starts: '21:00' }, { min_players: 30 }, { weeks: 40 }, { venue: '' }]) assert.equal((await admin('PUT', '/weekly/2', plan(bad), c)).status, 400, JSON.stringify(bad));
  assert.equal((await admin('PUT', '/weekly/9', plan(), c)).status, 400); assert.equal((await api('PUT', '/api/admin/weekly/2', plan())).status, 401);
  const n = wd(day(3)); // three days from now; this test runs first, so the calendar is still empty
  let r = await admin('PUT', '/weekly/' + n, plan(), c); assert.equal(r.status, 200); assert.equal(r.data.added, 4); let g = await games(n); assert.equal(g.length, 4);
  assert.deepEqual([g[0].starts_at.slice(11), g[0].venue, g[0].price_cents, g[0].confirmed_at, g[0].min_players], ['19:00', 'Astropark', 500, null, 10]); assert.ok((await live(g[0])).open, 'on the website');
  await cron(); await cron(); assert.equal((await games(n)).length, 4, 'never twice');
  // moved to the day after by a coach: people stay, and the old date is not filled again
  await book(g[0], 'Mia Moves'); await pay(); const to = new Date(Date.parse(g[0].slot) + 864e5).toISOString().slice(0, 10);
  assert.equal((await admin('POST', `/sessions/${g[0].id}/move`, { starts_at: to + 'T18:00', ends_at: to + 'T19:00' }, c)).status, 200); const m = await live(g[0]); assert.deepEqual([m.starts_at, m.players.length, m.moved_from.slice(0, 10)], [to + 'T18:00', 1, g[0].slot]);
  // cancelled by the Super Admin: stays cancelled, and the site knows the day is off
  await admin('PUT', '/sessions/' + g[1].id, { ...g[1], status: 'cancelled' }); await cron(); assert.equal((await games(n)).length, 4); assert.ok((await api('GET', '/api/days-off')).data.includes(g[1].slot));
  // a new usual time changes untouched games only, and their links go on working
  r = await admin('PUT', '/weekly/' + n, plan({ starts: '20:00', ends: '21:00', weeks: 5 }), c); assert.deepEqual([r.data.changed, r.data.added, r.data.kept], [2, 1, 1]); g = await games(n);
  assert.deepEqual(g.map((s) => s.starts_at.slice(11)), ['18:00', '19:00', '20:00', '20:00', '20:00']); assert.equal((await api('GET', '/g/' + g[2].id.slice(0, 8))).data.includes(g[2].id), true);
  // switched off: empty games go, the one people joined stays
  r = await admin('PUT', '/weekly/' + n, plan({ starts: '20:00', ends: '21:00', active: false })); assert.deepEqual([r.data.removed, r.data.kept], [3, 1]); await cron(); assert.equal((await games(n)).length, 2); assert.equal((await live(g[0])).players.length, 1);
  // a date that already has a game added by hand is left alone, even after that game is edited to another day
  const hand = g[3].slot; await one({ starts_at: hand + 'T10:00', ends_at: hand + 'T11:00' }); r = await admin('PUT', '/weekly/' + n, plan({ weeks: 5 })); assert.equal((await games(n)).filter((s) => s.slot === hand).length, 0); assert.equal(r.data.added, 2);
  await admin('PUT', '/weekly/' + n, plan({ active: false })); await admin('DELETE', '/staff/' + (await admin('GET', '/staff')).data.find((x) => x.name === 'Week Coach').id);
});
test('new player: pays, gets a place and a private link, admin is told once', async () => {
  await addKnown('Asha');
  const s = await one();
  const r = await book(s, 'Asha Roy', { position: 'DEF' });
  assert.match(r.data.url, /checkout\.sumup\.test/); assert.ok(r.data.token);
  assert.equal(last().amount, 5); assert.equal(last().currency, 'EUR'); assert.equal(last().merchant_code, 'MTEST'); assert.equal(last().hosted_checkout.enabled, true);
  let l = await live(s); assert.equal(l.taken, 1); assert.deepEqual(l.players, []);
  await pay(); await pay();
  l = await live(s); assert.equal(l.taken, 1); assert.deepEqual(l.players, [{ name: 'Asha', position: 'DEF' }]);
  const m = await me(r.data.token); assert.equal(m.balance, 500); assert.equal(m.available, 0); assert.equal(m.can_owe_cents, 0);
  const n = (await admin('GET', '/notifications')).data.rows.filter((x) => x.message.includes('Asha Roy'));
  assert.equal(n.length, 1); assert.match(n[0].message, /same person as Asha\./);
  assert.equal((await book(s, '', {}, r.data.token)).status, 409);
  assert.ok(!JSON.stringify(await api('GET', '/api/sessions')).match(/example\.com|Roy|rating|balance/));
  const status = (await api('GET', '/api/payment?ref=' + last().checkout_reference)).data; assert.equal(status.booking, 'confirmed');
});
test('typing someone else’s email never opens their account', async () => {
  const s = await one(); const a = await book(s, 'Victim'); await pay(); assert.ok(a.data.token);
  const s2 = await one(); const b = await book(s2, 'Victim'); assert.equal(b.status, 200); assert.equal(b.data.token, undefined); assert.ok(b.data.url, 'must pay by card, not from the balance');
  assert.equal((await api('GET', '/api/me')).status, 401);
  const [pid, v, mac] = a.data.token.split('.');
  for (const t of [`${pid}.${v}.${'0'.repeat(64)}`, `${pid}.2.${mac}`]) assert.equal((await api('GET', '/api/me', null, { authorization: 'Bearer ' + t })).status, 401);
  await admin('POST', `/people/${pid}/link`, { renew: true }); assert.equal((await api('GET', '/api/me', null, { authorization: 'Bearer ' + a.data.token })).status, 401, 'a replaced link stops working');
});
test('a notice alone proves nothing: SumUp is asked, and the amount must match', async () => {
  const s = await one(); await book(s, 'Forge'); await notice(lastId); assert.equal((await notice('unknown')).status, 204);
  assert.deepEqual((await live(s)).players, []);
  last().amount = 0.01; await pay(); assert.deepEqual((await live(s)).players, []);
  assert.ok((await admin('GET', '/notifications')).data.rows.some((n) => n.kind === 'problem' && n.message.includes('Forge')));
});
test('a lost notice is recovered by the payment page and by the timer', async () => {
  const s = await one(); await book(s, 'Lost One'); const a = last(); a.status = 'PAID';
  assert.equal((await api('GET', '/api/payment?ref=' + a.checkout_reference)).data.status, 'paid');
  await book(s, 'Lost Two'); last().status = 'PAID'; await cron(); assert.equal((await live(s)).players.length, 2);
});
test('one-click join from balance, pay later up to the limit, then card', async () => {
  await addKnown('Regular'); const t = await link('Regular'); const list = await newSession({ weeks: 6, price_cents: 1000 }); const before_ = checkouts.size;
  assert.deepEqual((await book(list[0], '', {}, t)).data, { booked: true });
  assert.deepEqual((await book(list[1], '', {}, t)).data, { booked: true });
  assert.equal(checkouts.size, before_); assert.equal((await me(t)).available, -2000);
  const r = await book(list[2], '', {}, t); assert.ok(r.data.url); assert.equal(last().amount, 30, 'over the €25 limit: clears what is owed and pays this game');
  assert.equal((await book(list[3], '', { amount_cents: 500 }, t)).status, 400);
  await pay(); assert.equal((await me(t)).available, 0);
  await visitor('/api/topup', { amount_cents: 2000 }, t); assert.equal(last().amount, 20); await pay(); assert.equal((await me(t)).available, 2000);
});
test('existing players are asked for their position once, new ones on sign-up', async () => {
  await addKnown('Pos Ition'); const t = await link('Pos Ition'); const put = (d) => api('PUT', '/api/me', d, { authorization: 'Bearer ' + t });
  assert.equal((await me(t)).ask_position, true); assert.equal((await put({ position: 'KING' })).status, 400);
  assert.equal((await put({ position: 'ANY' })).status, 200); assert.equal((await me(t)).ask_position, false, 'choosing Anywhere counts as an answer');
  await put({ position: 'FWD' }); assert.equal((await person('Pos Ition')).position, 'FWD');
  const s = await one(); assert.equal((await me((await book(s, 'Pos New', { position: 'ANY' })).data.token)).ask_position, false);
  const j = await visitor('/api/join', { ...DETAILS, plan_id: 'adult', name: 'Pos Join', email: 'posjoin@example.com' }); assert.equal((await me(j.data.token)).ask_position, true);
});
test('places: found by name, exact Eircode or map link, and never guessed', async () => {
  const find = async (q) => (await admin('GET', '/places?q=' + encodeURIComponent(q))).data;
  assert.equal((await api('GET', '/api/admin/places?q=test')).status, 401);
  let r = await find('test park'); assert.deepEqual(r.results.map((p) => [p.name, p.address, p.lat]), [['Test Park', 'Main Street, Dublin', 53.35]], 'no bus stops or postcodes');
  r = await find('d02af30'); assert.deepEqual([r.kind, r.results.length, r.results[0].eircode, r.results[0].lat], ['eircode', 1, 'D02 AF30', 53.34]);
  r = await find('D02 AF31'); assert.deepEqual([r.results[0].eircode, r.results[0].lat], ['D02 AF31', null], 'a similar Eircode is another building');
  r = await find('https://maps.app.goo.gl/abc'); assert.deepEqual([r.results[0].name, r.results[0].lat, r.results[0].lng, r.results[0].map_url], ['Astro Pitch', 53.41, -6.21, 'https://maps.app.goo.gl/abc']);
  r = await find('https://maps.app.goo.gl/evil'); assert.equal(r.results[0].lat, null, 'other sites are not read');
  r = await find('https://www.google.com/maps/@53.1,-6.1,15z'); assert.equal(r.results[0].lat, null, 'the middle of the screen is not a pin');
  const n = placeCalls.length; await find('ab'); await find('https://evil.example/x'); assert.equal(placeCalls.length, n, 'nothing sent');
  mode = 'down'; try { r = await find('test park two'); assert.equal(r.unavailable, true); r = await find('D02 AF32'); assert.equal(r.results[0].eircode, 'D02 AF32'); } finally { mode = 'ok'; }
});
test('a game keeps its place, and players get the right directions', async () => {
  const s = await one({ venue: 'Pin Pitch', eircode: 'd02 af30', lat: 53.34, lng: -6.25 });
  let w = (await live(s)).where; assert.deepEqual([w.eircode, w.exact, w.directions], ['D02 AF30', true, 'https://www.google.com/maps/dir/?api=1&destination=53.34%2C-6.25']);
  assert.ok((await admin('GET', '/places?q=pin%20pi')).data.saved.some((p) => p.name === 'Pin Pitch' && p.lat === 53.34), 'offered again next time');
  const put = (o) => admin('PUT', '/sessions/' + s.id, { ...Object.fromEntries(['sport', 'title', 'starts_at', 'ends_at', 'pricing', 'price_cents', 'pitch_cost_cents', 'capacity', 'status'].map((k) => [k, s[k]])), venue: 'New', ...o });
  assert.equal((await put({ eircode: 'D02 AF31' })).status, 200); w = (await live(s)).where; assert.deepEqual([w.lat, w.directions], [null, 'https://www.google.com/maps/dir/?api=1&destination=D02%20AF31%2C%20Ireland'], 'the old pin is gone');
  assert.equal((await put({ map_url: 'https://maps.app.goo.gl/abc' })).status, 200); assert.equal((await live(s)).where.directions, 'https://maps.app.goo.gl/abc');
  assert.equal((await put({})).status, 200); w = (await live(s)).where; assert.deepEqual([w.exact, w.directions], [false, 'https://www.google.com/maps/search/?api=1&query=New%2C%20Ireland']);
  for (const o of [{ eircode: 'B1' }, { map_url: 'javascript:alert(1)' }, { map_url: 'https://evil.example/maps' }, { map_url: 'http://www.google.com/maps/x' }, { map_url: 'https://www.google.com/url?q=https://evil.example' }, { lat: 53 }, { lat: 200, lng: 1 }]) assert.equal((await put(o)).status, 400, JSON.stringify(o));
});
test('cancelling in time keeps the money on the balance', async () => {
  const s = await one({ capacity: 1 }); const { data: { token } } = await book(s, 'Can Cel'); await pay();
  const b = (await me(token)).bookings[0]; assert.equal(b.can_cancel, true);
  assert.equal((await visitor(`/api/bookings/${b.id}/cancel`, {})).status, 401);
  assert.equal((await visitor(`/api/bookings/${b.id}/cancel`, {}, token)).status, 200); assert.equal((await live(s)).taken, 0); assert.equal((await me(token)).available, 500);
  await admin('PUT', '/settings', { cancel_hours: 168 }); await book(s, '', {}, token);
  assert.equal((await visitor(`/api/bookings/${(await me(token)).bookings[0].id}/cancel`, {}, token)).status, 409);
  await admin('PUT', '/settings', { cancel_hours: 24 });
});
test('the last place cannot be sold twice, and failed checkouts free it', async () => {
  const s = await one({ capacity: 1 });
  assert.deepEqual((await Promise.all(['Racea', 'Raceb', 'Racec', 'Raced'].map((n) => book(s, n)))).map((x) => x.status).sort(), [200, 409, 409, 409]);
  const s2 = await one({ capacity: 1 }); mode = 'down'; assert.equal((await book(s2, 'Down')).status, 502); mode = 'ok'; assert.equal((await live(s2)).taken, 0);
  const a = await book(s2, 'Again'), b = await book(s2, 'Again'); assert.equal(a.data.url, b.data.url, 'a retry continues the same checkout');
});
test('charging a game matches the old spreadsheet, once, and can be undone', async () => {
  const s = await past(); const names = ['Sh A', 'Sh B', 'Sh C', 'Sh D']; const ids = [];
  for (const n of names) ids.push(await addKnown(n));
  await admin('PATCH', '/people/' + ids[0], { member_flag: true });
  await admin('POST', `/sessions/${s.id}/players`, { person_ids: ids });
  const roster = (await admin('GET', '/sessions/' + s.id)).data.roster; await admin('PATCH', '/bookings/' + roster.find((r) => r.name === 'Sh D').id, { attended: false });
  const terms = { pitch_cost_cents: 7000, surcharge_pct: 15, discount_pct: 20, extra: 17 }; // 3 played + 17 = 20 people, as on 26 September
  const pre = (await admin('POST', `/sessions/${s.id}/settle`, { ...terms, preview: true })).data.shares;
  assert.deepEqual(pre.map((x) => x.cents), [322, 403, 403]); assert.equal((await person('Sh A')).balance, 0);
  const both = await Promise.all([admin('POST', `/sessions/${s.id}/settle`, terms), admin('POST', `/sessions/${s.id}/settle`, terms)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.deepEqual(await Promise.all(names.map(async (n) => (await person(n)).balance)), [-322, -403, -403, 0]);
  assert.equal((await admin('GET', '/sessions')).data.find((x) => x.id === s.id).cost_cents, 7000);
  assert.equal((await admin('PATCH', '/bookings/' + roster[0].id, { remove: true })).status, 409);
  await admin('POST', `/sessions/${s.id}/unsettle`); assert.equal((await person('Sh B')).balance, 0);
  await cron(); assert.equal((await person('Sh B')).balance, 0, 'an undone charge is not repeated automatically');
  assert.equal((await admin('POST', `/sessions/${s.id}/settle`, terms)).status, 200);
});
test('finished games are charged automatically', async () => {
  const s = await past({ pitch_cost_cents: 2000 }), missing = await past({ pitch_cost_cents: 0 }), fixed = await past({ pricing: 'fixed', price_cents: 600, pitch_cost_cents: 0 }); const pid = await addKnown('Auto Matic');
  for (const x of [s, missing, fixed]) await admin('POST', `/sessions/${x.id}/players`, { person_ids: [pid] });
  await cron(); await cron(); assert.equal((await person('Auto Matic')).balance, -2200 - 600);
  assert.equal((await admin('GET', '/notifications')).data.rows.filter((n) => n.message.includes(missing.title) && n.kind === 'problem').length, 1);
});
test('automatic teams share out positions and strength', () => {
  const pos = ['GK', 'GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'FWD', 'ANY', 'ANY', 'ANY'];
  for (let k = 0; k < 300; k++) {
    const count = 2 + (k % 3), players = pos.map((position, i) => ({ id: String(i), position, rating: 1 + Math.floor(Math.random() * 5) })), t = autoTeams(players, count, Math.random);
    const range = (f) => Math.max(...t.map(f)) - Math.min(...t.map(f));
    assert.equal(new Set(t.flat().map((p) => p.id)).size, 15); assert.ok(range((x) => x.length) <= 1);
    for (const q of ['GK', 'DEF', 'MID', 'FWD']) assert.ok(range((x) => x.filter((p) => p.position === q).length) <= 1 + (count > 2), `${q} ${count}`);
    if (count === 2) assert.ok(range((x) => x.reduce((n, p) => n + p.rating, 0)) <= 5);
  }
});
test('teams: automatic, saved by hand, late joiners placed, published without private details', async () => {
  const s = await one({ capacity: 10, starts_at: day(2) + 'T15:00', ends_at: day(2) + 'T17:00' }); const ids = [];
  for (const [n, position] of [['Tm A', 'GK'], ['Tm B', 'GK'], ['Tm C', 'DEF'], ['Tm D', 'DEF']]) ids.push(await addKnown(n, { position }));
  await admin('POST', `/sessions/${s.id}/players`, { person_ids: ids });
  let d = (await admin('GET', '/sessions/' + s.id)).data; assert.equal(d.teams_auto, true);
  for (const t of d.teams) assert.deepEqual(t.players.map((p) => p.position), ['GK', 'DEF']);
  assert.equal((await live(s)).teams.length, 2, 'on the website as soon as the pitch is confirmed');
  assert.equal((await admin('PUT', '/settings', { teams_on_confirm: false })).status, 200); assert.equal((await live(s)).teams, null, 'or only once staff show them, if the club prefers that');
  const [a, b, c, e] = d.roster.map((r) => r.id);
  assert.equal((await admin('PUT', `/sessions/${s.id}/teams`, { published: true, teams: [{ name: 'Reds', ids: [a, b, c, a] }, { name: 'Blues', ids: [e, 'nope', b] }] })).status, 200);
  await admin('POST', `/sessions/${s.id}/players`, { name: 'Tm Late' });
  d = (await admin('GET', '/sessions/' + s.id)).data; assert.deepEqual(d.teams.map((t) => t.players.length), [3, 2]);
  const l = await live(s); assert.equal(l.teams[1].players.at(-1).name, 'Tm'); assert.ok(!/rating|"id":"[^"]+","name":"Tm/.test(JSON.stringify(l.teams)));
  assert.equal((await admin('PUT', `/sessions/${s.id}/teams`, { suggest: true, count: 3 })).data.teams.length, 3);
  await admin('PUT', '/settings', { teams_on_confirm: true });
});
test('match report: suggested stars and remarks, saved, published, shown without private details', async () => {
  const s = await one({ capacity: 10 }); const ids = [];
  for (const [n, position] of [['Rep Anna', 'GK'], ['Rep Ben', 'DEF'], ['Rep Cara', 'MID']]) ids.push(await addKnown(`${n} Surname`, { position }));
  await admin('POST', `/sessions/${s.id}/players`, { person_ids: ids });
  const { data: { token } } = await book(s, 'Rep Dee Private', { hide_name: true }); await pay();
  const open = await book(s, 'Rep Eve Open'); await pay();
  const report = async (c = cookie) => (await admin('GET', `/sessions/${s.id}/report`, null, c)).data;
  const save = (d, c = cookie) => admin('PUT', `/sessions/${s.id}/report`, d, c);
  let r = await report(); assert.equal(r.started, false); assert.equal((await save({ rows: [] })).status, 400, 'no report before the game');
  assert.equal((await me(token)).card.next.team !== undefined, true); assert.equal((await me(token)).card.last, null);
  assert.equal((await admin('PUT', '/sessions/' + s.id, { ...s, starts_at: day(-1) + 'T15:00', ends_at: day(-1) + 'T17:00', status: 'open' })).status, 200);
  r = await report(); assert.equal(r.started, true); assert.equal(r.rows.length, 5); assert.equal(r.teams.length, 2);
  for (const x of r.rows) { assert.ok(x.stars >= 4 && x.stars <= 5, 'everyone starts with good stars'); assert.ok(x.remark.length > 10); assert.equal(x.suggested, true); }
  assert.deepEqual((await report()).rows, r.rows, 'the same suggestions every time, until someone changes them');
  await admin('POST', '/staff', { name: 'Report Coach', password: 'Writes-The-Report' });
  const coach = (await api('POST', '/api/admin/login', { password: 'Writes-The-Report', role: 'captain' }, { 'cf-connecting-ip': '10.8.1.1' })).headers.get('set-cookie').split(';')[0];
  const [a, b, c, d, e] = ['Anna', 'Ben', 'Cara', 'Dee', 'Eve'].map((n) => r.rows.find((x) => x.name.includes(n)).id);
  const rows = [{ id: a, stars: 5, remark: 'Kept us in it.' }, { id: b, stars: 3, remark: '' }, { id: c, stars: 5, remark: 'Ran the middle.' }, { id: d, stars: 5, remark: 'Secret star.' }, { id: 'nope', stars: 5 }];
  for (const wrong of [{ score: 'three-two', rows }, { potm: 'nope', rows }, { rows: [{ id: a, stars: 6 }] }, { rows: 'x' }]) assert.equal((await save(wrong, coach)).status, 400, JSON.stringify(wrong).slice(0, 40));
  assert.equal((await api('PUT', `/api/admin/sessions/${s.id}/report`, { rows })).status, 401);
  assert.equal((await save({ score: '3 – 2', potm: a, note: 'A cracker.', rows }, coach)).status, 200);
  const board = async () => (await api('GET', '/api/matchday')).data;
  assert.equal((await board()).results.find((x) => x.id === s.id), undefined, 'a saved report is not on the website');
  assert.equal((await me(token)).card.last, null, 'nor in the player’s own area');
  assert.equal((await save({ score: '3-2', potm: a, note: 'A cracker.', rows, publish: true }, coach)).data.published, true);
  const m = await board(), g = m.results.find((x) => x.id === s.id);
  assert.deepEqual(g.score.map((x) => x.goals), [3, 2]); assert.ok(g.score[0].team); assert.deepEqual(g.potm, { name: 'Rep', position: 'GK' }); assert.equal(g.note, 'A cracker.');
  const five = g.stars.map((x) => x.name); assert.ok(five.includes('Rep') && five.includes(null) && five.length <= 3, 'five stars, by first name, hidden names stay hidden, and not the player of the match twice');
  assert.ok(!/rating|remark|Surname|Private|Secret|Kept us|person_id/.test(JSON.stringify(m)), 'no surnames, remarks or ratings');
  let mine = (await me(token)).card; assert.deepEqual([mine.last.stars, mine.last.remark, mine.last.potm], [5, 'Secret star.', false]); assert.equal(mine.average, 5); assert.equal(mine.streak, 1);
  assert.equal((await me(open.data.token)).card.last.stars >= 4, true, 'a player left out of the form still gets the suggested stars when it is published');
  r = await report(coach); assert.equal(r.rows.find((x) => x.id === b).stars, 3); assert.equal(r.rows.find((x) => x.id === b).remark, '', 'a remark that was emptied stays empty'); assert.ok(r.published_at);
  // Player of the month: the reports decide, unless staff choose.
  assert.equal(m.month.name, 'Rep'); assert.equal(m.month.awards, 1); assert.match(m.month.why, /player of the match/);
  const months = (await admin('GET', '/awards', null, coach)).data; const period = day(-1).slice(0, 7), mo = months.find((x) => x.period === period);
  assert.equal(mo.auto.name, 'Rep Anna Surname'); assert.equal(mo.chosen, null); assert.ok(mo.board.length >= 5);
  const cara = (await person('Rep Cara Surname')).id;
  assert.equal((await admin('PUT', '/awards/2027-13', { person_id: cara }, coach)).status, 400); assert.equal((await admin('PUT', '/awards/' + period, { person_id: 'nope' }, coach)).status, 400);
  assert.equal((await admin('PUT', '/awards/' + period, { person_id: cara, note: 'Never missed a week.' }, coach)).status, 200);
  if (period === day(0).slice(0, 7)) assert.equal((await board()).month.why, 'Never missed a week.');
  assert.equal((await admin('GET', '/awards', null, coach)).data.find((x) => x.period === period).chosen.name, 'Rep Cara Surname');
  assert.equal((await admin('PUT', '/awards/' + period, {}, coach)).status, 200); assert.equal((await admin('GET', '/awards')).data.find((x) => x.period === period).chosen, null);
  // A standing note from the coach, for that player only.
  const dee = (await person('Rep Dee Private')).id;
  assert.equal((await admin('PATCH', '/people/' + dee, { coach_note: 'Your first touch is getting better every week.' }, coach)).status, 200);
  assert.equal((await me(token)).card.note, 'Your first touch is getting better every week.'); assert.equal((await me(open.data.token)).card.note, null);
  // Switched on, the suggested stars go out by themselves the morning after a game nobody reported on.
  const auto = await one({ capacity: 10 }); await admin('POST', `/sessions/${auto.id}/players`, { person_ids: ids }); const late = await book(auto, 'Rep Flo Auto'); await pay();
  await admin('PUT', '/sessions/' + auto.id, { ...auto, starts_at: day(-2) + 'T15:00', ends_at: day(-2) + 'T17:00', status: 'open' });
  await cron(); assert.equal((await me(late.data.token)).card.last, null, 'off unless the club switches it on');
  assert.equal((await admin('PUT', '/settings', { auto_report: true })).status, 200); await cron();
  mine = (await me(late.data.token)).card.last; assert.ok(mine.stars >= 4); assert.equal(mine.from_coach, false); assert.ok(mine.remark.length > 10);
  const autoGame = (await board()).results.find((x) => x.id === auto.id); assert.equal(autoGame.potm, null); assert.equal(autoGame.score, null);
  assert.equal((await admin('GET', `/sessions/${auto.id}/report`)).data.auto, true);
  assert.equal((await admin('PUT', `/sessions/${auto.id}/report`, { rows: [], publish: true }, coach)).status, 200); assert.equal((await me(late.data.token)).card.last.from_coach, true, 'once a coach has saved it, it is theirs');
  await admin('PUT', '/settings', { auto_report: false });
  // Taking the report back off the website.
  assert.equal((await save({ score: '3-2', potm: a, rows }, coach)).status, 200); assert.equal((await board()).results.find((x) => x.id === s.id), undefined);
});
test('training: an automatic plan that fills the session, changed by hand, shown on the website', async () => {
  const s = await one({ starts_at: day(4) + 'T20:00', ends_at: day(4) + 'T21:00' });
  assert.equal((await live(s)).training, false); assert.equal((await live(s)).plan, null);
  await admin('POST', '/staff', { name: 'Drill Coach', password: 'Picks-The-Drills' });
  const coach = (await api('POST', '/api/admin/login', { password: 'Picks-The-Drills', role: 'captain' }, { 'cf-connecting-ip': '10.8.2.1' })).headers.get('set-cookie').split(';')[0];
  const put = (d, c = coach) => admin('PUT', `/sessions/${s.id}/plan`, d, c);
  let r = await put({ training: true }); assert.equal(r.status, 200); assert.equal(r.data.auto, true);
  const sum = (p) => p.parts.reduce((n, x) => n + x.minutes, 0);
  assert.equal(sum(r.data), 60, 'the plan fills the hour'); assert.equal(r.data.parts[0].phase, 'warmup'); assert.equal(r.data.parts.at(-1).phase, 'cooldown'); assert.equal(r.data.parts.at(-2).phase, 'game');
  let l = await live(s); assert.equal(l.training, true); assert.equal(sum(l.plan), 60); for (const x of l.plan.parts) { assert.ok(x.how.length > 20); assert.match(x.search, /^https:\/\/www\.youtube\.com\/results\?search_query=/); }
  assert.deepEqual((await live(s)).plan, l.plan, 'the same plan every time');
  const two = await one({ starts_at: day(5) + 'T15:00', ends_at: day(5) + 'T17:00' }); assert.equal(sum((await admin('PUT', `/sessions/${two.id}/plan`, { training: true })).data), 120);
  const fresh = await put({ suggest: true }); assert.equal(sum(fresh.data), 60); assert.deepEqual((await live(s)).plan, l.plan, 'a suggestion changes nothing until it is saved');
  for (const wrong of [[], [{ id: 'nope', minutes: 5 }], [{ minutes: 5 }], [{ id: 'rondo-warmup', minutes: 0 }], [{ name: 'Mine', minutes: 5, video: 'https://evil.example/watch?v=abcdefghijk' }]]) assert.equal((await put({ plan: wrong })).status, 400, JSON.stringify(wrong));
  assert.equal((await api('PUT', `/api/admin/sessions/${s.id}/plan`, { plan: null })).status, 401);
  r = await put({ plan: [{ id: 'rondo-warmup', minutes: 10, note: 'Two touch.' }, { name: 'Our corner routine', how: 'Near post run.', minutes: 20, video: 'https://youtu.be/dQw4w9WgXcQ?t=3' }] });
  assert.equal(r.status, 200); assert.equal(r.data.auto, false);
  l = await live(s); assert.deepEqual(l.plan.parts.map((x) => [x.name, x.minutes, x.from, x.note]), [['Rondo 5 v 2', 10, 0, 'Two touch.'], ['Our corner routine', 20, 10, '']]);
  assert.equal(l.plan.parts[1].video, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal((await put({ plan: null })).data.auto, true); assert.equal((await put({ training: false })).status, 200); assert.equal((await live(s)).plan, null);
  const lib = (await admin('GET', '/drills', null, coach)).data; assert.ok(lib.drills.length >= 25); assert.ok(lib.drills.every((d) => d.search && d.how && lib.phases[d.phase]));
  await over(s); await over(two);
});
test('weather for the day of each game, and football headlines, both switchable', async () => {
  const s = await one({ venue: 'Coolmine Sports Centre', starts_at: day(1) + 'T10:00', ends_at: day(1) + 'T11:00' });
  const before_ = weatherCalls.length;
  for (let i = 0; i < 12 && !(await live(s)).weather; i++) await cron();
  assert.deepEqual((await live(s)).weather, { temp: 9, rain: 40, code: 61, wind: 18 }); assert.ok(weatherCalls.length > before_);
  assert.ok(weatherCalls.every((q) => /latitude=[\d.-]+&longitude=[\d.-]+&hourly=/.test(q) && !/name|email/.test(q)), 'only a place and a date are sent');
  const n = weatherCalls.length; await cron(); assert.equal(weatherCalls.length - n <= 6, true, 'a few at a time');
  const site = async () => (await api('GET', '/api/site')).data;
  assert.equal((await admin('PUT', '/settings', { show_weather: false })).status, 200); assert.equal((await live(s)).weather, null); assert.equal((await site()).weather, false);
  await admin('PUT', '/settings', { show_weather: true });
  let news = (await api('GET', '/api/news')).data; assert.equal(news.source, 'BBC Sport');
  assert.deepEqual(news.items.map((x) => [x.title, x.link]), [['Big match & late drama', 'https://www.bbc.com/sport/football/articles/one'], ['Second story', 'https://www.bbc.co.uk/sport/football/two']], 'only links to the source, and plain words');
  assert.equal((await admin('PUT', '/settings', { show_news: false })).status, 200); news = (await api('GET', '/api/news')).data; assert.deepEqual(news.items, []); assert.equal((await site()).news, false);
  await admin('PUT', '/settings', { show_news: true }); assert.deepEqual([(await site()).popup, (await site()).sounds], [true, true]);
  await over(s);
});
test('refunds: partial, too much, double click, refused, unsure', async () => {
  const s = await one({ capacity: 9 }); const go = (c, a) => admin('POST', `/payments/${c.checkout_reference}/refund`, { amount_cents: a });
  const { data: { token } } = await book(s, 'Refund Me'); const c = last(); await pay(c);
  assert.equal((await go(c, 501)).status, 400); assert.equal((await go(c, 200)).status, 200); assert.equal((await me(token)).balance, 300);
  mode = 'refuse'; assert.equal((await go(c, 300)).status, 502); mode = 'ok'; assert.equal((await me(token)).balance, 300, 'a refused refund changes nothing');
  const n = refunds.length; assert.deepEqual((await Promise.all([go(c, 300), go(c, 300)])).map((r) => r.status).sort(), [200, 409]);
  assert.equal(refunds.length, n + 1); assert.deepEqual(refunds.at(-1), { tx: 'tx_' + c.id, amount: 300 });
  await pay(c); assert.equal((await me(token)).balance, 0, 'a repeated notice does not bring the money back');
  await book(s, 'Un Sure'); const u = last(); await pay(u); mode = 'down'; const r = await go(u, 500); mode = 'ok'; assert.ok(r.data.warning);
});
test('membership runs 12 months, renews on, and gives the discount', async () => {
  const join_ = () => visitor('/api/join', { ...DETAILS, plan_id: 'adult', name: 'Mem Ber', email: 'member@example.com' });
  const { data: { token } } = await join_(); assert.equal(last().amount, 60); await pay();
  const m = await person('Mem Ber'); assert.equal(m.member, 1); assert.equal((await me(token)).discount_pct, 20);
  await join_(); await pay(); assert.equal((await person('Mem Ber')).starts_on, m.starts_on, 'the current term is the one shown');
  await book(await one(), '', { }, token); assert.equal(last().amount, 4, 'member price');
  assert.equal((await admin('POST', '/memberships', { adult: true, plan_id: 'student', name: 'Wix One', method: 'wix', amount_cents: 4000, starts_on: day(-100) })).status, 201);
});
test('jersey orders', async () => {
  const o = (x) => visitor('/api/order', { product_id: 'jersey', size: 'M', print_name: 'TIGER', print_number: '10', name: 'Jer Sey', email: 'jersey@example.com', ...x });
  for (const x of [{ size: 'XXXS' }, { print_number: 'x1' }, { product_id: 'no' }]) assert.ok((await o(x)).status >= 400);
  await o(); assert.equal(last().amount, 15); assert.equal((await admin('GET', '/orders')).data.length, 0); await pay();
  const [r] = (await admin('GET', '/orders')).data; assert.equal(r.status, 'ordered'); assert.equal((await admin('PATCH', '/orders/' + r.id, { status: 'ready' })).status, 200);
  assert.ok((await admin('GET', '/notifications')).data.rows.some((n) => n.kind === 'jersey'));
});
test('merging a duplicate keeps every payment and game', async () => {
  const s = await one(); await addKnown('Old Name'); await admin('POST', '/payments', { person_id: (await person('Old Name')).id, amount_cents: 1500, method: 'cash', paid_on: day(0) });
  const { data: { token } } = await book(s, 'New Name'); await pay(); const into = (await person('Old Name')).id;
  assert.equal((await admin('POST', `/people/${(await person('New Name')).id}/merge`, { into })).status, 200);
  const p = await person('Old Name'); assert.equal(p.balance, 2000); assert.equal(p.reserved, 500); assert.equal(p.email, 'newname@example.com'); assert.equal(await person('New Name'), undefined);
  assert.equal((await me(token)).name, undefined); assert.equal((await me(await link('Old Name'))).balance, 2000);
});
test('money totals agree', async () => {
  const a = (await admin('GET', '/insights')).data; await addKnown('Tot Al');
  await admin('POST', '/payments', { person_id: (await person('Tot Al')).id, amount_cents: 700, method: 'link', paid_on: day(0) });
  await admin('POST', '/payments', { name: 'Sponsor', kind: 'other', description: 'Gift', amount_cents: 300, method: 'bank', paid_on: day(0) });
  await admin('POST', '/expenses', { spent_on: day(0), category: 'Equipment', description: 'Balls', amount_cents: 1000 });
  const i = (await admin('GET', '/insights')).data, t = i.totals;
  assert.equal(t.income - a.totals.income, 1000); assert.equal(t.net - a.totals.net, 0); assert.equal(i.balances.credit - a.balances.credit, 700);
  assert.equal(t.income, i.series.reduce((x, r) => x + r.football + r.badminton + r.membership + r.jersey + r.other, 0)); assert.equal(t.income, i.kinds.reduce((x, r) => x + r.cents, 0));
  const rows = (await admin('GET', '/people')).data.rows; assert.equal(i.balances.owed, -rows.reduce((n, p) => n + Math.min(0, p.balance), 0));
});
test('everything the admin controls can be changed, with checks', async () => {
  assert.equal((await admin('PUT', '/plans/adult', { name: 'Adult', description: 'd', price_cents: 7000, active: true })).status, 200); assert.equal((await api('GET', '/api/plans')).data[0].price_cents, 7000);
  assert.equal((await admin('POST', '/plans', { name: 'Family', description: 'd', price_cents: 9000, active: true })).status, 201); assert.equal((await api('GET', '/api/plans')).data.length, 4);
  assert.equal((await admin('PUT', '/products/jersey', { name: 'Jersey', description: 'd', price_cents: 1800, active: true, sizes: 'S, M' })).status, 200); assert.deepEqual((await api('GET', '/api/club')).data.products[0].sizes, ['S', 'M']);
  for (const x of [{ whatsapp: 'javascript:alert(1)' }, { owe_limit_cents: -1 }, { nope: 1 }, { cancel_hours: '5' }]) assert.equal((await admin('PUT', '/settings', x)).status, 400, JSON.stringify(x));
  const s = await one({ starts_at: day(2) + 'T15:00', ends_at: day(2) + 'T17:00' }); const u = { sport: 'football', title: s.title, starts_at: s.starts_at, ends_at: s.ends_at, venue: 'V', pricing: 'fixed', price_cents: 750, pitch_cost_cents: 0, capacity: 5, status: 'open' };
  assert.equal((await admin('PUT', '/sessions/' + s.id, u)).status, 200); assert.equal((await live(s)).price_cents, 750);
  for (const bad of [-1, 20, 5.5, '500', null]) assert.equal((await admin('PUT', '/sessions/' + s.id, { ...u, price_cents: bad })).status, 400);
  assert.ok((await admin('GET', '/audit')).data.every((a) => a.who));
  await admin('PUT', '/sessions/' + s.id, { ...u, status: 'cancelled' }); assert.equal(await live(s), undefined);
});
test('bad input is refused and exports are safe in a spreadsheet', async () => {
  const s = await one();
  for (const d of [{ name: '' }, { email: 'nope' }, { name: 'x'.repeat(200) }, { position: 'KING' }]) assert.equal((await visitor('/api/book', { session_id: s.id, name: 'A', email: 'a@example.com', ...d })).status, 400);
  assert.equal((await visitor('/api/book', { session_id: "' OR 1=1", name: 'A', email: 'a@example.com' })).status, 409);
  assert.equal((await admin('GET', '/insights?from=2026-13-01')).status, 400);
  await addKnown('=HYPERLINK("x")'); const csv = (await admin('GET', '/export/people')).data; 
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`)); assert.ok(!/(^|,)"=/m.test(csv));
  for (const e of ['payments', 'participation', 'balances']) assert.equal((await admin('GET', '/export/' + e)).status, 200);
});

/* ---------- Collect players first, then confirm ---------- */
const alerts = async (kind) => (await admin('GET', '/notifications')).data.rows.filter((n) => n.kind === kind);
test('players register and pay, the admin is told once there are enough, then confirms', async () => {
  const s = await one({ confirmed: false, min_players: 2, capacity: 6, starts_at: day(2) + 'T09:00', ends_at: day(2) + 'T10:00' });
  let l = await live(s); assert.deepEqual([l.confirmed, l.needed, l.open], [false, 2, true]);
  const told = async () => (await alerts('ready')).filter((n) => n.message.includes(s.title)).length;

  const a = await book(s, 'Wait One'); assert.ok(a.data.url, 'a place is paid for up front');
  assert.equal((await live(s)).players.length, 0, 'not counted before the payment arrives'); await pay();
  assert.equal((await live(s)).players.length, 1); assert.equal(await told(), 0);
  await book(s, 'Wait Two'); await pay(); await notice(lastId);
  assert.equal(await told(), 1, 'told once, even if the notice repeats');

  // dropping below the number and recovering tells the admin again
  const mine = (await me(a.data.token)).bookings.find((b) => b.session_id === s.id);
  assert.equal((await api('POST', `/api/bookings/${mine.id}/cancel`, {}, { authorization: `Bearer ${a.data.token}` })).status, 200);
  assert.equal((await visitor('/api/book', { session_id: s.id }, a.data.token)).data.booked, true, 'the balance pays for it');
  assert.equal(await told(), 2);

  assert.equal((await admin('POST', `/sessions/${s.id}/settle`, { pitch_cost_cents: 7000, surcharge_pct: 0, discount_pct: 0 })).status, 409, 'not charged before it is confirmed');
  assert.equal((await admin('POST', `/sessions/${s.id}/confirm`, { pitch_cost_cents: 9000 })).status, 200);
  assert.equal((await live(s)).confirmed, true); assert.equal((await admin('GET', '/sessions/' + s.id)).data.pitch_cost_cents, 9000);
  assert.equal((await admin('POST', `/sessions/${s.id}/confirm`, { confirmed: false })).status, 200); assert.equal((await live(s)).confirmed, false);
  assert.equal((await api('POST', `/api/admin/sessions/${s.id}/confirm`, {})).status, 401);
  assert.equal((await admin('POST', '/sessions', { ...s, min_players: 7, capacity: 6 })).status, 400);
});
test('nobody can promise to pay later until the game is confirmed', async () => {
  await addKnown('Later Larry'); const token = await link('Later Larry');
  const s = await one({ confirmed: false, min_players: 2 });
  assert.ok((await visitor('/api/book', { session_id: s.id }, token)).data.url, 'has to pay');
  await admin('POST', `/sessions/${s.id}/confirm`);
  const t = await one({ min_players: 2 }); assert.equal((await visitor('/api/book', { session_id: t.id }, token)).data.booked, true, 'confirmed games keep the usual limit');
});
test('a game that never gets confirmed is called off and the money can be used again', async () => {
  const s = await one({ confirmed: false, min_players: 3, starts_at: day(2) + 'T09:00', ends_at: day(2) + 'T10:00' });
  const { data } = await book(s, 'Called Off'); await pay();
  assert.equal((await me(data.token)).available, 0);
  await cron(); assert.ok(await live(s), 'still open before its start time');
  await admin('PUT', '/sessions/' + s.id, { ...s, starts_at: day(-1) + 'T15:00', ends_at: day(-1) + 'T17:00', status: 'open' });
  await cron(); await cron();
  assert.equal((await admin('GET', '/sessions/' + s.id)).data.status, 'cancelled');
  const p = await me(data.token); assert.equal(p.available, 500); assert.equal(p.called_off[0].title, s.title);
  assert.equal((await alerts('problem')).filter((n) => n.message.includes(s.title)).length, 1);
});

/* ---------- Moving a game, and "who's free?" ---------- */
test('a game moves to another day and everyone stays signed up', async () => {
  const s = await one({ starts_at: day(5) + 'T19:00', ends_at: day(5) + 'T20:00', eircode: 'D24 XX00' });
  const a = await book(s, 'Moved Mary'); await pay();
  const move = (o, c) => admin('POST', `/sessions/${s.id}/move`, { starts_at: day(1) + 'T18:00', ends_at: day(1) + 'T19:00', venue: 'Dublin', confirmed: true, ...o }, c);
  assert.equal((await api('POST', `/api/admin/sessions/${s.id}/move`, {})).status, 401);
  assert.equal((await move({ starts_at: day(-1) + 'T18:00', ends_at: day(-1) + 'T19:00' })).status, 400);
  assert.equal((await move({ ends_at: day(1) + 'T17:00' })).status, 400);
  assert.equal((await move({ starts_at: s.starts_at, ends_at: s.ends_at })).status, 400);
  assert.equal((await move()).status, 200);
  const eircode = async () => (await admin('GET', '/sessions/' + s.id)).data.eircode;
  let l = await live(s);
  assert.deepEqual([l.starts_at, l.moved_from, l.confirmed, l.players.length, await eircode()], [day(1) + 'T18:00', s.starts_at, true, 1, 'D24 XX00']);
  // the new time is inside the usual cancellation limit, but they signed up for another day
  const mine = (await me(a.data.token)).bookings.find((b) => b.session_id === s.id);
  assert.equal(mine.can_cancel, true); assert.equal(mine.moved_from, s.starts_at);
  assert.equal((await api('POST', `/api/bookings/${mine.id}/cancel`, {}, { authorization: `Bearer ${a.data.token}` })).status, 200);
  assert.equal((await me(a.data.token)).available, 500);
  // a second move still says where it first was; a new place drops the old Eircode; unconfirmed again if the pitch isn't booked
  assert.equal((await move({ starts_at: day(2) + 'T18:00', ends_at: day(2) + 'T19:00', venue: 'Tallaght', confirmed: false })).status, 200);
  l = await live(s); assert.deepEqual([l.moved_from, l.venue, await eircode(), l.confirmed], [s.starts_at, 'Tallaght', null, false]);
  assert.equal((await move({ starts_at: s.starts_at, ends_at: s.ends_at })).status, 200); assert.equal((await admin('GET', '/sessions/' + s.id)).data.moved_from, null, 'back where it was');
  await admin('PATCH', '/sessions/' + s.id, { status: 'cancelled' }); await admin('PUT', '/sessions/' + s.id, { ...s, status: 'cancelled' });
  assert.equal((await move()).status, 409);
});
test('people say when they are free, without paying, and visitors never see who', async () => {
  const make = (o = {}, c) => admin('POST', '/polls', { title: 'Cork Cup', kind: 'tournament', venue: 'Cork', dates: [day(20), day(21) + 'T10:00'], ...o }, c);
  assert.equal((await api('POST', '/api/admin/polls', {})).status, 401);
  for (const dates of [[], [day(-1)], ['soon'], Array.from({ length: 7 }, (_, i) => day(i + 1))]) assert.equal((await make({ dates })).status, 400);
  const { data: { id } } = await make();
  const seen = async () => (await api('GET', '/api/polls')).data.find((p) => p.id === id);
  const [d1, d2] = (await seen()).dates;
  const say = (answers, extra = {}, token) => visitor(`/api/polls/${id}/answer`, { answers, ...extra }, token);
  const ann = { name: 'Free Ann', email: 'freeann@example.com' };
  assert.equal((await say({}, ann)).status, 400); assert.equal((await say({ [d1.id]: 'perhaps' }, ann)).status, 400); assert.equal((await say({ other: 'yes' }, ann)).status, 400);
  const r = await say({ [d1.id]: 'yes', [d2.id]: 'maybe' }, ann); assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await me(r.data.token)).answers[d1.id], 'yes');
  assert.equal((await say({ [d1.id]: 'no' }, {}, r.data.token)).status, 200, 'their own device can change it');
  assert.equal((await say({ [d1.id]: 'yes' }, ann)).status, 409, 'someone typing their email cannot');
  assert.equal((await say({ [d1.id]: 'yes' }, { name: 'Free Bob', email: 'freebob@example.com' })).status, 200);
  const p = await seen(); assert.deepEqual([p.dates[0].yes, p.dates[0].no, p.dates[1].maybe], [1, 1, 1]);
  assert.ok(!JSON.stringify(p).includes('Free'), 'no names in public');
  const mine = (await admin('GET', '/polls')).data.find((x) => x.id === id);
  assert.deepEqual(mine.dates[0].people.map((x) => x.name).sort(), ['Free Ann', 'Free Bob']);

  const bob = await person('Free Bob'), annie = await person('Free Ann'); // merging two entries keeps one answer per date
  assert.equal((await admin('POST', `/people/${bob.id}/merge`, { into: annie.id })).status, 200);
  assert.deepEqual((await admin('GET', '/polls')).data.find((x) => x.id === id).dates[0].people, [{ name: 'Free Ann', answer: 'no' }]);

  assert.equal((await admin('PATCH', '/polls/' + id, { status: 'closed' })).status, 200);
  assert.equal(await seen(), undefined); assert.equal((await say({ [d1.id]: 'yes' }, {}, r.data.token)).status, 409);
  assert.equal((await admin('DELETE', '/polls/' + id)).status, 200); assert.ok(!(await admin('GET', '/polls')).data.some((x) => x.id === id));
});

/* ---------- Events, refunds and the club's records ---------- */
const roster = async (s) => (await admin('GET', '/sessions/' + s.id)).data;
test('events are paid up front and show what has been collected', async () => {
  const s = await one({ event: 'tournament', about: 'Bring boots', pricing: 'split', price_cents: 1500, pitch_cost_cents: 2000, capacity: 10 });
  assert.equal(s.pricing, 'fixed'); const l = await live(s); assert.deepEqual([l.event, l.about], ['tournament', 'Bring boots']);
  assert.equal((await admin('POST', '/sessions', { ...s, event: 'party' })).status, 400);
  await addKnown('Event Eve'); const eve = await link('Event Eve');
  assert.ok((await visitor('/api/book', { session_id: s.id }, eve)).data.url, 'no paying later for an event'); await pay();
  await book(s, 'Event Ed'); await pay();
  await admin('POST', `/sessions/${s.id}/players`, { name: 'Event Una' });
  let d = await roster(s); assert.deepEqual([d.expected_cents, d.collected_cents], [4500, 3000]);
  assert.deepEqual(d.roster.filter((r) => r.owing_cents).map((r) => [r.name, r.owing_cents]), [['Event Una', 1500]]);
  await admin('POST', '/payments', { person_id: (await person('Event Una')).id, amount_cents: 1000, method: 'cash', paid_on: day(0) });
  assert.equal((await roster(s)).collected_cents, 4000, 'part paid counts');
  assert.equal((await admin('GET', '/sessions')).data.find((x) => x.id === s.id).collected_cents, 4000);
  await admin('PUT', '/sessions/' + s.id, { ...s, starts_at: day(-1) + 'T15:00', ends_at: day(-1) + 'T17:00', status: 'open' });
  assert.equal((await admin('POST', `/sessions/${s.id}/settle`, { pitch_cost_cents: 2000, surcharge_pct: 0, discount_pct: 0 })).data.charged, 3);
  d = await roster(s); assert.deepEqual([d.expected_cents, d.collected_cents], [4500, 4000], 'the same after it is closed');
  assert.equal((await admin('GET', '/expenses')).data.find((e) => e.session_id === s.id).category, 'Events');
});
test('a cancelled game can be refunded to one person or everyone, never twice or more than was paid', async () => {
  const s = await one({ capacity: 6 }); refunds = [];
  await book(s, 'Ref One'); await pay(); await book(s, 'Ref Two'); await pay(); await book(s, 'Ref Three'); await pay();
  const three = await person('Ref Three'); await admin('POST', `/people/${three.id}/adjust`, { amount_cents: -200, note: 'Owes for a ball' });
  assert.equal((await roster(s)).roster.find((r) => r.name === 'Ref One').refundable_cents, 500, 'if they leave');
  await admin('PUT', '/sessions/' + s.id, { ...s, status: 'cancelled' });
  let due = (await roster(s)).roster; assert.deepEqual(due.map((r) => r.refundable_cents), [500, 500, 300], 'what is owed elsewhere is kept back');
  assert.equal((await admin('POST', `/payments/${due[0].payment_id}/refund`, { amount_cents: 500 })).status, 200);
  assert.equal((await roster(s)).roster[0].refundable_cents, 0);
  assert.equal((await admin('POST', `/payments/${due[0].payment_id}/refund`, { amount_cents: 500 })).status, 409);
  for (const r of due.slice(1)) assert.equal((await admin('POST', `/payments/${r.payment_id}/refund`, { amount_cents: r.refundable_cents })).status, 200);
  assert.ok((await roster(s)).roster.every((r) => r.refundable_cents === 0)); assert.equal(refunds.length, 3);
  assert.equal((await person('Ref Three')).balance, 0);
});
test('the game log keeps place, time, cost and who played', async () => {
  const s = await past({ venue: 'Log Park', pitch_cost_cents: 6000 });
  await admin('POST', `/sessions/${s.id}/players`, { name: 'Log Ann' }); await admin('POST', `/sessions/${s.id}/players`, { name: 'Log Bob' });
  const bob = (await roster(s)).roster.find((r) => r.name === 'Log Bob'); await admin('PATCH', '/bookings/' + bob.id, { attended: false });
  await admin('POST', `/sessions/${s.id}/settle`, { pitch_cost_cents: 6000, surcharge_pct: 0, discount_pct: 0 });
  const entry = async () => (await admin('GET', '/log')).data.games.find((g) => g.id === s.id);
  let g = await entry(); assert.deepEqual([g.venue, g.minutes, g.played, g.no_shows, g.pitch_paid_cents, g.charged_cents], ['Log Park', 120, 1, 1, 6000, 6000]);
  const rec = (o) => admin('PATCH', `/sessions/${s.id}/record`, { venue: 'Other Park', start: '18:00', end: '19:30', note: 'Won 3-1', ...o });
  assert.equal((await rec({ end: '17:00' })).status, 400); assert.equal((await rec()).status, 200);
  g = await entry(); assert.deepEqual([g.venue, g.minutes, g.note, g.charged_cents], ['Other Park', 90, 'Won 3-1', 6000]);
  const soon = await one({ starts_at: day(0) + 'T23:57', ends_at: day(0) + 'T23:58' }); assert.ok(!(await admin('GET', '/log')).data.games.some((x) => x.id === soon.id), 'not logged before it is played');
  assert.equal((await admin('PATCH', `/sessions/${(await one()).id}/record`, { venue: 'X', start: '18:00', end: '19:00' })).status, 409, 'not for games still to come');
  const hist = (await admin('GET', '/people/' + (await person('Log Ann')).id)).data.games; assert.deepEqual([hist.length, hist[0].venue], [1, 'Other Park']);
  assert.ok((await admin('GET', '/log')).data.places.some((p) => p.session_id === s.id && p.name === 'Log Ann'));
  for (const what of ['games', 'costs', 'memberships', 'jerseys']) { const r = await admin('GET', '/export/' + what); assert.equal(r.status, 200, what); }
  assert.match((await admin('GET', '/export/games')).data, /"Other Park","18:00","19:30","1.5"/);
  assert.equal((await admin('POST', '/log/fill', { weekday: 6, venue: 'Coolmine', start: '15:00', end: '17:00' })).data.changed, 0, 'only old spreadsheet games');
  for (const p of ['/log', '/memberships', '/expenses', '/orders']) assert.equal((await api('GET', '/api/admin' + p)).status, 401);
});
test('costs can be corrected, tracked until paid, and linked to a game', async () => {
  const add = { spent_on: day(-2), category: 'Equipment', description: 'Bibs', amount_cents: 2500, paid_by: 'Cost Carl', to_pay: true };
  assert.equal((await admin('POST', '/expenses', add)).status, 201);
  const find = async (d) => (await admin('GET', '/expenses')).data.find((e) => e.description === d);
  const e = await find('Bibs'); assert.deepEqual([e.to_pay, e.paid_by], [1, 'Cost Carl']);
  assert.equal((await admin('PUT', '/expenses/' + e.id, { ...e, description: 'New bibs', amount_cents: 3000, to_pay: false, paid_to: 'Shop', method: 'card' })).status, 200);
  const f = await find('New bibs'); assert.deepEqual([f.amount_cents, f.to_pay, f.paid_to], [3000, 0, 'Shop']);
  assert.equal((await admin('PUT', '/expenses/nope', add)).status, 404); assert.equal((await admin('POST', '/expenses', { ...add, session_id: 'nope' })).status, 404); assert.equal((await admin('POST', '/expenses', { ...add, spent_on: day(3) })).status, 400);
});
test('memberships, jersey orders and typed-in payments can be added and corrected', async () => {
  assert.equal((await admin('POST', '/memberships', { adult: true, plan_id: 'adult', name: 'Mem Mo', method: 'bank', amount_cents: 0, starts_on: day(-10) })).status, 201, 'without a payment');
  const mem = async () => (await admin('GET', '/memberships')).data.rows.find((m) => m.name === 'Mem Mo');
  let m = await mem(); assert.equal(m.amount_cents, null);
  assert.equal((await admin('PATCH', '/memberships/' + m.id, { plan_id: 'student', starts_on: day(5), ends_on: day(1), status: 'active' })).status, 400);
  assert.equal((await admin('PATCH', '/memberships/' + m.id, { plan_id: 'student', starts_on: day(-20), ends_on: day(100), status: 'active' })).status, 200);
  m = await mem(); assert.deepEqual([m.plan_id, m.ends_on], ['student', day(100)]); assert.equal((await person('Mem Mo')).member, 1);
  await admin('PATCH', '/memberships/' + m.id, { ...m, status: 'cancelled' }); assert.equal((await person('Mem Mo')).member, 0);

  const jersey = { name: 'Jer Jo', size: 'M', print_name: 'JO', print_number: '7', amount_cents: 1500, method: 'cash', paid_on: day(0) };
  assert.equal((await admin('POST', '/orders', { ...jersey, size: 'HUGE' })).status, 400); assert.equal((await admin('POST', '/orders', jersey)).status, 201);
  const o = (await admin('GET', '/orders')).data.find((x) => x.name === 'Jer Jo'); assert.deepEqual([o.amount_cents, o.size, o.status], [1500, 'M', 'ordered']);
  assert.equal((await admin('PATCH', '/orders/' + o.id, { size: 'S', print_name: '', print_number: '' })).status, 200);
  const after = (await admin('GET', '/orders')).data.find((x) => x.id === o.id); assert.deepEqual([after.size, after.print_name, after.status], ['S', null, 'ordered']);

  const pid = await addKnown('Typo Tim'); await admin('POST', '/payments', { person_id: pid, amount_cents: 5000, method: 'cash', paid_on: day(0) });
  const find = async (n) => (await admin('GET', '/payments?search=' + encodeURIComponent(n))).data.rows[0];
  const p = await find('Typo Tim');
  assert.equal((await admin('PATCH', '/payments/' + p.id, { amount_cents: 500, method: 'bank', paid_on: day(-1), description: 'Fixed' })).status, 200);
  assert.equal((await person('Typo Tim')).balance, 500); assert.equal((await admin('DELETE', '/payments/' + p.id)).status, 200); assert.equal((await person('Typo Tim')).balance, 0);
  assert.equal((await admin('DELETE', '/payments/' + (await find('Jer Jo')).id)).status, 409, 'paid for a jersey');
  assert.equal((await admin('PATCH', '/payments/' + (await find('Ref Two')).id, { amount_cents: 1, method: 'cash', paid_on: day(0), description: 'x' })).status, 409, 'card payments are SumUp’s record');
});
test('a Captain/Coach login runs games and events, and nothing else', async () => {
  const signIn = (password, role) => api('POST', '/api/admin/login', { password, role }, { 'cf-connecting-ip': `10.9.0.${ip++ & 255}` });
  for (const password of ['short', PASSWORD]) assert.equal((await admin('POST', '/staff', { name: 'X', password })).status, 400, 'too short, or the Super Admin’s own');
  assert.equal((await admin('POST', '/staff', { name: 'Captain', password: 'Only-For-Captains' })).data.code, null);
  assert.equal((await admin('POST', '/staff', { name: 'Again', password: 'Only-For-Captains' })).status, 409);
  assert.equal((await signIn('Only-For-Captains', 'admin')).status, 401, 'not through the Super Admin’s sign-in'); assert.equal((await signIn(PASSWORD, 'captain')).status, 401);
  assert.equal((await signIn('only-for-captains', 'captain')).status, 401, 'capitals matter in a chosen password');
  const r = await signIn('Only-For-Captains', 'captain'); assert.equal(r.data.role, 'captain'); const mc = r.headers.get('set-cookie').split(';')[0];
  const made = (await admin('POST', '/staff', { name: 'Coach' })).data.code; assert.equal((await signIn(` ${made.toUpperCase()} `)).data.role, 'captain');

  const s = await one(); await addKnown('Money Man', { phone: '0851234567', birth_day: 1, birth_month: 2, age: 44, gender: 'man' }); const pid = (await person('Money Man')).id;
  await admin('POST', `/people/${pid}/adjust`, { amount_cents: -1234, note: 'x' });
  assert.equal((await admin('POST', `/sessions/${s.id}/players`, { person_ids: [pid] }, mc)).status, 201);
  for (const p of ['/people', '/sessions', '/sessions/' + s.id, '/polls']) {
    const x = await admin('GET', p, undefined, mc); assert.equal(x.status, 200, p);
    // the amount as a number, so a random id that happens to contain 1234 doesn't count
    const leak = JSON.stringify(x.data).replaceAll('pitch_cost_cents', '').match(/.{0,40}(:-?1234\b|0851234567|balance|charged|_cost_|"cost_cents|collected|expected|birth|gender|@example).{0,20}/); assert.equal(leak?.[0], undefined, p);
  }
  // games and events, from start to finish
  const e = { sport: 'other', event: 'other', event_label: 'Quiz night', title: 'Captain’s quiz', starts_at: day(9) + 'T19:00', ends_at: day(9) + 'T22:00', venue: 'Lucan', pricing: 'fixed', price_cents: 0, pitch_cost_cents: 0, capacity: 40, min_players: 1 };
  assert.equal((await admin('POST', '/sessions', e, mc)).status, 201);
  const q = (await api('GET', '/api/sessions')).data.find((x) => x.title === e.title); assert.equal(q.event_label, 'Quiz night', 'on the website at once');
  assert.equal((await admin('POST', `/sessions/${q.id}/confirm`, {}, mc)).status, 200); assert.equal((await admin('POST', `/sessions/${q.id}/move`, { starts_at: day(10) + 'T19:00', ends_at: day(10) + 'T22:00', confirmed: true }, mc)).status, 200);
  await book(q, 'Quiz Quin');
  assert.equal((await admin('PUT', '/sessions/' + q.id, { ...e, title: 'Quiz', status: 'open' }, mc)).status, 200); assert.equal((await live(q)).title, 'Quiz');
  assert.equal((await admin('PUT', '/sessions/' + q.id, { ...e, status: 'cancelled' }, mc)).status, 200); assert.equal(await live(q), undefined, 'and gone at once');
  assert.ok((await admin('GET', '/notifications')).data.rows.some((n) => /^Captain cancelled Captain’s quiz.*1 person was signed up/.test(n.message)), 'the Super Admin hears about it');
  const ask = await admin('POST', '/polls', { title: 'Cap poll', kind: 'football', dates: [day(5)] }, mc); assert.equal(ask.status, 201); assert.equal((await admin('DELETE', '/polls/' + ask.data.id, undefined, mc)).status, 200);
  const no = [['GET', '/insights'], ['GET', '/payments'], ['GET', '/settings'], ['GET', '/staff'], ['GET', '/memberships'], ['GET', '/orders'], ['GET', '/expenses'], ['GET', '/plans'], ['GET', '/log'], ['GET', '/audit'], ['GET', '/export/people'], ['GET', '/export/memberships'], ['GET', '/notifications'], ['GET', `/people/${pid}`],
    ['POST', '/payments'], ['POST', '/people'], ['POST', '/positions'], ['POST', '/memberships'], ['POST', '/plans'], ['POST', '/team'], ['GET', '/backup'], ['PUT', '/settings'], ['POST', `/sessions/${s.id}/settle`], ['POST', `/sessions/${s.id}/unsettle`], ['POST', '/staff'], ['PATCH', '/staff/x'], ['DELETE', '/staff/x'], ['POST', `/people/${pid}/link`], ['POST', `/people/${pid}/adjust`], ['POST', `/people/${pid}/merge`], ['POST', '/payments/x/refund']];
  for (const [m, p] of no) assert.equal((await admin(m, p, undefined, mc)).status, 403, `${m} ${p}`);
  await admin('PATCH', `/people/${pid}`, { position: 'GK', rating: 5, member_flag: true, phone: '1', gender: 'other', show_on_site: true }, mc);
  const p = await person('Money Man'); assert.deepEqual([p.position, p.rating, p.member_flag, p.phone, p.gender, p.show_on_site], ['GK', 5, 0, '0851234567', 'man', 0]);

  const row = async (n) => (await admin('GET', '/staff')).data.find((x) => x.name === n); assert.ok(!('code_hash' in await row('Captain')));
  assert.equal((await admin('PATCH', '/staff/' + (await row('Captain')).id, { password: 'A-Brand-New-One' })).status, 200);
  assert.equal((await admin('GET', '/sessions', undefined, mc)).status, 401, 'a new password signs out the old one'); assert.equal((await signIn('Only-For-Captains')).status, 401);
  const again = (await signIn('A-Brand-New-One', 'captain')).headers.get('set-cookie').split(';')[0]; assert.equal((await admin('GET', '/sessions', undefined, again)).status, 200);
  for (const n of ['Captain', 'Coach']) await admin('DELETE', '/staff/' + (await row(n)).id);
  assert.equal((await admin('GET', '/sessions', undefined, again)).status, 401, 'a removed login loses access at once');
});
test('the Super Admin chooses what each Captain/Coach login can use, and it applies at once', async () => {
  const made = await admin('POST', '/staff', { name: 'Perm Coach', can: ['players'] }); assert.equal(made.status, 201);
  const r = await api('POST', '/api/admin/login', { password: made.data.code, role: 'captain' }, { 'cf-connecting-ip': `10.8.0.${ip++ & 255}` }); const c = r.headers.get('set-cookie').split(';')[0];
  const sid = async () => (await admin('GET', '/staff')).data.find((x) => x.name === 'Perm Coach');
  const set = async (can) => { const x = await admin('PUT', `/staff/${(await sid()).id}/can`, { can }); assert.equal(x.status, 200); assert.deepEqual((await admin('GET', '/me', undefined, c)).data.can, can, 'no new sign-in needed'); };
  const get = (p) => admin('GET', p, undefined, c); const code = async (m, p, d) => (await admin(m, p, d, c)).status;
  assert.deepEqual((await sid()).can, ['players']); assert.deepEqual((await admin('GET', '/me', undefined, c)).data.can, ['players']);
  for (const can of [['everything'], 'players', ['players', 'admin']]) assert.equal((await admin('PUT', `/staff/${(await sid()).id}/can`, { can })).status, 400);
  assert.equal(await code('PUT', `/staff/${(await sid()).id}/can`, { can: ['money'] }), 403, 'a login can’t give itself more');

  const s = await past({ title: 'Perm game', sport: 'badminton' }); await addKnown('Perm Player', { phone: '0867654321', birth_day: 3, birth_month: 4, age: 30, gender: 'woman' }); const pid = (await person('Perm Player')).id;
  await admin('POST', `/people/${pid}/adjust`, { amount_cents: -4321, note: 'x' }); await admin('POST', `/sessions/${s.id}/players`, { person_ids: [pid] });
  const money = /:-?4321\b|"balance|charged_cents|"cost_cents|collected|expected|spent_cents|"ledger|amount_cents/, details = /0867654321|birth_|"gender|"email/;
  const sees = async (p) => JSON.stringify((await get(p)).data).replaceAll('pitch_cost_cents', '');

  // Players only: contact details and profiles, nothing about money
  for (const p of ['/people', `/people/${pid}`, `/sessions/${s.id}`, '/sessions']) { const t = await sees(p); assert.equal(t.match(money)?.[0], undefined, `players only, ${p}`); }
  assert.match(await sees('/people'), /0867654321/); assert.match(await sees(`/people/${pid}`), /birth_day/); assert.match(await sees(`/sessions/${s.id}`), /0867654321/);
  assert.equal(await code('PATCH', `/people/${pid}`, { phone: '0861111111', member_flag: true }), 200); let p = await person('Perm Player'); assert.deepEqual([p.phone, p.member_flag], ['0861111111', 0], 'the member discount goes with Money');
  assert.equal(await code('POST', '/people', { name: 'Added By Coach', position: 'ANY' }), 201); assert.equal(await code('POST', '/positions', { rows: [{ id: pid, position: 'DEF' }] }), 200);
  const csv = await get('/export/people'); assert.equal(csv.status, 200); assert.doesNotMatch(String(csv.data), /Balance|Total paid/); assert.match(String(csv.data), /Perm Player/);
  for (const [m, x] of [['GET', '/payments'], ['GET', '/expenses'], ['GET', '/insights'], ['GET', '/memberships'], ['GET', '/export/payments'], ['GET', '/export/costs'], ['GET', '/settings'], ['GET', '/team'], ['POST', `/people/${pid}/adjust`], ['POST', '/payments'], ['POST', `/sessions/${s.id}/settle`]]) assert.equal(await code(m, x), 403, `players only: ${m} ${x}`);

  // Money only: balances and the books, but not players' contact details
  await set(['money']);
  for (const x of ['/people', `/sessions/${s.id}`]) { const t = await sees(x); assert.match(t, /-4321/, x); assert.equal(t.match(details)?.[0], undefined, `money only, ${x}`); }
  for (const x of ['/payments', '/expenses', '/insights', '/memberships', '/orders', '/plans', '/products', '/log', '/export/payments', '/settings']) assert.equal((await get(x)).status, 200, x);
  for (const [m, x, d] of [['GET', `/people/${pid}`], ['GET', '/export/people'], ['POST', '/people', { name: 'No', position: 'ANY' }], ['GET', '/team'], ['PUT', '/settings', { discount_pct: 50 }], ['PUT', '/settings', { notice_text: 'Hi' }]]) assert.equal(await code(m, x, d), 403, `money only: ${m} ${x}`);
  assert.equal(await code('POST', '/payments', { person_id: pid, amount_cents: 4321, method: 'cash', paid_on: day(0) }), 201); assert.equal((await person('Perm Player')).balance, 0);
  assert.equal(await code('PATCH', `/people/${pid}`, { member_flag: true, phone: '0', archived: true }), 200); p = await person('Perm Player'); assert.deepEqual([p.member_flag, p.phone, p.archived], [1, '0861111111', 0]);
  assert.equal(await code('POST', '/expenses', { description: 'Printer ink', amount_cents: 900, category: 'Other', spent_on: day(0) }), 201, 'any cost, not only for a game');
  const ink = (await admin('GET', '/expenses')).data.find((e) => e.description === 'Printer ink'); assert.equal(ink.to_pay, 0); assert.equal(ink.added_by, 'Perm Coach');
  assert.equal(await code('PUT', '/expenses/' + ink.id, { ...ink, amount_cents: 950 }), 200);

  // Website only
  await set(['website']);
  assert.equal(await code('PUT', '/settings', { notice_text: 'Pitch closed on Saturday' }), 200); assert.equal((await api('GET', '/api/site')).data.notice.text, 'Pitch closed on Saturday');
  assert.equal(await code('PUT', '/settings', { discount_pct: 50 }), 403, 'the club’s rules stay with the Super Admin'); assert.equal(await code('PUT', '/settings', { notice_text: '', owe_limit_cents: 0 }), 403);
  assert.equal((await api('GET', '/api/site')).data.notice.text, 'Pitch closed on Saturday', 'nothing is half saved');
  const tm = await admin('POST', '/team', { section: 'coach', name: 'Web Coach', role: 'Coach' }, c); assert.equal(tm.status, 201); const web = (await get('/team')).data.find((x) => x.name === 'Web Coach'); assert.equal(await code('DELETE', '/team/' + web.id), 200);
  for (const [m, x] of [['GET', '/payments'], ['GET', `/people/${pid}`], ['GET', '/expenses']]) assert.equal(await code(m, x), 403, `website only: ${m} ${x}`);
  await admin('PUT', '/settings', { notice_text: '' });

  // Everything switched on is still not the Super Admin
  await set(['players', 'money', 'website']);
  const pay = (await admin('GET', '/payments')).data.rows.find((x) => x.person_id === pid);
  for (const [m, x] of [['POST', `/payments/${pay.id}/refund`], ['DELETE', '/payments/' + pay.id], ['DELETE', '/expenses/' + ink.id], ['POST', `/people/${pid}/merge`], ['POST', `/people/${pid}/link`], ['GET', '/staff'], ['POST', '/staff'], ['GET', '/backup'], ['GET', '/audit'], ['GET', '/notifications'], ['POST', '/plans'], ['PUT', '/plans/x'], ['PUT', '/products/x']]) assert.equal(await code(m, x), 403, `never: ${m} ${x}`);
  assert.match(await sees(`/people/${pid}`), /"ledger/);
  assert.ok((await admin('GET', '/audit')).data.some((a) => a.action === 'Captain/Coach permissions changed' && /Perm Coach: games, events, players, money, website/.test(a.detail)));

  // Taken away again: it stops on the very next request
  await set([]);
  for (const x of ['/payments', `/people/${pid}`, '/team', '/settings']) assert.equal((await get(x)).status, 403, x);
  assert.equal((await get('/sessions')).status, 200);
  await admin('DELETE', '/expenses/' + ink.id); await admin('DELETE', '/staff/' + (await sid()).id);
});
test('a player’s profile: everything in one place, and each login sees only its share', async () => {
  const s = await past({ title: 'Profile game' }); await addKnown('Profile Player', { phone: '0861112223', birth_day: 9, birth_month: 2, age: 28, gender: 'man', size: 'L' }); const pid = (await person('Profile Player')).id;
  await admin('POST', `/sessions/${s.id}/players`, { person_ids: [pid] });
  assert.equal((await admin('POST', '/payments', { person_id: pid, amount_cents: 1500, method: 'cash', paid_on: day(0), description: 'Profile cash' })).status, 201);
  assert.equal((await admin('POST', '/payments', { person_id: pid, amount_cents: 700, method: 'bank', paid_on: day(-200), description: 'Long ago' })).status, 201);
  await admin('PATCH', '/people/' + pid, { coach_note: 'Profile note.' });
  const get = (c) => admin('GET', `/people/${pid}/profile`, undefined, c);
  const p = (await get(cookie)).data;
  assert.deepEqual([p.name, p.phone, p.gender, p.size, p.coach_note, p.sees.contact, p.sees.money], ['Profile Player', '0861112223', 'man', 'L', 'Profile note.', true, true]);
  assert.deepEqual([p.money.paid_cents, p.money.net_cents, p.money.payments, p.money.week_cents, p.money.month_cents, p.money.last.amount_cents, p.money.last.method], [2200, 2200, 2, 1500, 1500, 1500, 'cash']);
  assert.equal(p.money.balance, 2200 - (p.money.charged_cents || 0)); assert.equal(p.payments.length, 2); assert.ok(p.ledger.length >= 2);
  assert.deepEqual(p.money.by_method.map((x) => [x.name, x.cents]), [['cash', 1500], ['bank', 700]]);
  assert.equal(p.weeks.length, 12); assert.equal(p.months.length, 12); assert.equal(p.weeks[0].paid_cents, 1500); assert.equal(p.months[0].paid_cents, 1500);
  assert.equal(p.weeks.reduce((n, w) => n + w.paid_cents, 0), 1500, 'the old payment is outside the last 12 weeks'); assert.equal(p.months.reduce((n, m) => n + m.paid_cents, 0), 2200);
  assert.equal(p.play.played, 1); assert.equal(p.games.length, 1); assert.equal(p.games[0].title, 'Profile game'); assert.equal(p.weeks.reduce((n, w) => n + w.games, 0) + p.months.reduce((n, m) => n + m.games, 0) > 0, true);
  assert.ok(p.weeks[0].from <= day(0) && p.weeks[0].to >= day(0), 'the first week is this one'); assert.equal(new Date(p.weeks[0].from + 'T00:00:00Z').getUTCDay(), 1, 'weeks start on Monday');
  // What each kind of login is sent.
  const made = await admin('POST', '/staff', { name: 'Profile Coach', can: [] });
  const c = (await api('POST', '/api/admin/login', { password: made.data.code, role: 'captain' }, { 'cf-connecting-ip': `10.8.0.${ip++ & 255}` })).headers.get('set-cookie').split(';')[0];
  const sid = (await admin('GET', '/staff')).data.find((x) => x.name === 'Profile Coach').id; const set = (can) => admin('PUT', `/staff/${sid}/can`, { can });
  const money = /1500|2200|"balance|charged_cents|paid_cents|amount_cents|"ledger|"payments":\[|"money":\{/, contact = /0861112223|birth_|"gender|"email|"size|"phone/;
  let t = JSON.stringify((await get(c)).data);
  assert.ok(!money.test(t) && !contact.test(t), 'a plain Captain/Coach: how they play, nothing private'); assert.ok(/Profile note\./.test(t) && /"rating"/.test(t) && /"games"/.test(t));
  await set(['players']); t = JSON.stringify((await get(c)).data); assert.ok(contact.test(t) && !money.test(t), 'Players: contact details, no money');
  await set(['money']); t = JSON.stringify((await get(c)).data); assert.ok(money.test(t) && !contact.test(t), 'Money: money, no contact details');
  assert.equal((await api('GET', `/api/admin/people/${pid}/profile`)).status, 401, 'never without signing in'); assert.equal((await get(cookie.replace(/.$/, 'x'))).status, 401);
  assert.equal((await admin('GET', '/people/nobody/profile')).status, 404);
  await set([]); await admin('PATCH', '/people/' + pid, { archived: true }); assert.equal((await get(c)).status, 404, 'hidden players stay with logins that have Players'); assert.equal((await get(cookie)).status, 200);
});

test('members give their details, are 18 or over, and appear on the website when they agree', async () => {
  const join_ = (o, token) => visitor('/api/join', { plan_id: 'adult', ...DETAILS, name: 'Ana Silva', email: 'ana@example.com', ...o }, token);
  const wall = async (n) => (await api('GET', '/api/members')).data.find((m) => m.name === n);
  for (const o of [{ age: 17 }, { age: undefined }, { adult: false }, { birth_day: 31, birth_month: 2 }, { gender: 'x' }, { size: '' }, { interests: [] }, { interests: ['chess'] }, { avatar: 'data:text/html;base64,PGI+' }, { avatar: JPEG + 'A'.repeat(57000) }]) assert.equal((await join_(o)).status, 400, JSON.stringify(o).slice(0, 60));
  assert.equal(await person('Ana Silva'), undefined, 'nobody is saved when something is wrong');
  const { data: { token } } = await join_({ avatar: JPEG, show_on_site: true });
  assert.equal((await me(token)).gender, null, 'kept only once paid'); assert.equal(await wall('Ana'), undefined); await pay();
  let m = await me(token); assert.deepEqual([m.age, m.birth_day, m.birth_month, m.gender, m.size, m.interests, m.show_on_site], [30, 5, 3, 'woman', 'M', ['football', 'hiking'], true]);
  const w = await wall('Ana'); assert.deepEqual(Object.keys(w).sort(), ['avatar', 'interests', 'name', 'since'], 'no birthday, gender, email or surname');
  const pic = await fetch(BASE + '/api/avatar/' + w.avatar); assert.deepEqual([pic.status, pic.headers.get('content-type')], [200, 'image/jpeg']); assert.equal((await api('GET', '/api/avatar/nope')).status, 404);
  // the website changes the database, and the other way round
  const put = (d) => api('PUT', '/api/me', d, { authorization: 'Bearer ' + token });
  assert.equal((await put({ age: 12, birth_day: 1, birth_month: 1 })).status, 400); assert.equal((await put({ size: 'XL', interests: ['cricket'] })).status, 200);
  let p = await person('Ana Silva'); assert.deepEqual([p.size, p.interests, p.position], ['XL', 'cricket', 'ANY']);
  assert.equal((await admin('PATCH', '/people/' + p.id, { show_on_site: false })).status, 200); assert.equal(await wall('Ana'), undefined); assert.equal((await me(token)).show_on_site, false);
  assert.equal((await admin('PATCH', '/people/' + p.id, { show_on_site: true, interests: ['badminton'], avatar: null })).status, 200); assert.deepEqual([(await wall('Ana')).interests, (await wall('Ana')).avatar], [['badminton'], null]);
  assert.equal((await fetch(BASE + '/api/avatar/' + w.avatar)).status, 404, 'a removed picture is gone');
  // someone else typing her email can't change her details
  await join_({ gender: 'man', size: 'S', avatar: JPEG }); await pay(); m = await me(token); assert.deepEqual([m.gender, m.size, m.interests], ['woman', 'XL', ['badminton']]);
  // added by the Super Admin: on the site at once
  const add = (o) => admin('POST', '/memberships', { plan_id: 'adult', name: 'Bao Tran', method: 'cash', amount_cents: 0, starts_on: day(-1), birth_day: 9, birth_month: 9, age: 40, gender: 'man', size: 'L', interests: ['badminton'], avatar: JPEG, show_on_site: true, ...o });
  assert.equal((await add({ adult: false })).status, 400); assert.equal((await add({ adult: true, age: 17 })).status, 400); assert.equal(await person('Bao Tran'), undefined);
  assert.equal((await add({ adult: true })).status, 201); assert.ok((await wall('Bao')).avatar);
  const row = (await admin('GET', '/memberships')).data.rows.find((x) => x.name === 'Bao Tran'); assert.deepEqual([row.age, row.size, row.interests], [40, 'L', ['badminton']]); assert.ok(!('birth_year' in row));
  await admin('PATCH', '/memberships/' + row.id, { plan_id: 'adult', starts_on: day(-1), ends_on: day(300), status: 'cancelled' }); assert.equal(await wall('Bao'), undefined, 'gone when the membership ends');
  // merging keeps what was known
  await addKnown('Bao T', { }); assert.equal((await admin('POST', `/people/${(await person('Bao Tran')).id}/merge`, { into: (await person('Bao T')).id })).status, 200); p = await person('Bao T'); assert.deepEqual([p.size, p.gender, p.birth_day], ['L', 'man', 9]); assert.ok(p.avatar);
});
test('a shared link shows the game in the chat, opens it, and the payment is recorded', async () => {
  const s = await one({ title: 'Share <b> "Me"', price_cents: 700, starts_at: day(6) + 'T15:00', ends_at: day(6) + 'T17:00' }); const title = 'Share <b> "Me"';
  const page = await api('GET', '/g/' + s.id.slice(0, 8)); assert.equal(page.status, 200); assert.ok(page.data.includes(`url=/pages/play.html&#35;book=${s.id}`) || page.data.includes(`url=/pages/play.html#book=${s.id}`));
  assert.ok(!page.data.includes('<b>')); assert.ok(/og:title" content="Share .*15:00"/.test(page.data)); assert.ok(page.data.includes('€7')); assert.ok(/og:image" content="http.*football\.jpg"/.test(page.data));
  for (const bad of ['zzz', '00000000', "1' OR '1"]) { const x = await api('GET', '/g/' + encodeURIComponent(bad)); assert.equal(x.status, 200); assert.ok(x.data.includes('url=/pages/play.html"'), 'an old or wrong link still opens the Play page'); }
  assert.equal((await fetch(BASE + '/assets/images/share/football.jpg')).status, 200);
  await book(s, 'Shared Sam'); await pay();
  const got = (await admin('GET', '/payments?search=' + encodeURIComponent('Shared Sam'))).data.rows[0]; assert.deepEqual([got.amount_cents, got.status], [700, 'paid']); assert.ok(got.description.includes(title));
  assert.equal((await live(s)).players.length, 1); assert.equal((await admin('GET', '/sessions/' + s.id)).data.roster[0].name, 'Shared Sam');
});
test('an event far ahead shows even with months of weekly games before it', async () => {
  await admin('POST', '/sessions', { sport: 'football', title: 'Weekly', starts_at: day(1) + 'T12:00', ends_at: day(1) + 'T13:00', venue: 'V', pricing: 'fixed', price_cents: 0, pitch_cost_cents: 0, capacity: 9, weeks: 26 });
  const far = await one({ sport: 'other', event: 'hike', starts_at: day(250) + 'T10:00', ends_at: day(250) + 'T15:00' }); assert.ok(await live(far));
  assert.equal((await api('GET', '/api/sessions')).data.filter((x) => !x.event).length, 24);
});
test('the sitemap lists every public page once, at the address the page itself gives', async () => {
  const xml = await (await fetch(BASE + '/sitemap.xml')).text();
  const urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.ok(urls.length >= 17); assert.equal(new Set(urls).size, urls.length); assert.ok(!urls.some((u) => /payment|\/(club-)?admin|\.html/.test(u)));
  const titles = new Set();
  for (const u of urls) {
    const res = await fetch(u.replace('https://www.bascisports.com', BASE), { redirect: 'manual' }); assert.equal(res.status, 200, u);
    const html = await res.text(); assert.ok(html.includes(`<link rel="canonical" href="${u}">`), u); titles.add(html.match(/<title>(.*?)<\/title>/)[1]);
  }
  assert.equal(titles.size, urls.length, 'every page has its own title');
  for (const [, image] of xml.matchAll(/<image:loc>(.*?)<\/image:loc>/g)) assert.equal((await fetch(image.replace('https://www.bascisports.com', BASE))).status, 200, image);
});
