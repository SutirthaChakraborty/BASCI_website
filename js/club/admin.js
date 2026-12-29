(() => {
    'use strict';
    const { el, api, euro, day, time, pitch, map, POSITIONS } = window.Club;
    const { columns, legend, bars } = window.ClubCharts;
    const $ = (id) => document.getElementById(id);
    const view = $('view');
    const dialog = $('dialog');
    const COLORS = { football: 'var(--football)', badminton: 'var(--badminton)', membership: 'var(--membership)', jersey: 'var(--jersey)', other: 'var(--other)' };
    const NAMES = { football: 'Football', badminton: 'Badminton', membership: 'Membership', jersey: 'Jerseys', other: 'Other', sumup: 'Card (website)', demo: 'Practice', cash: 'Cash', bank: 'Bank transfer', link: 'SumUp link or reader', wix: 'Old Wix site', sheet: 'Old spreadsheet' };
    const MANUAL = [['link', NAMES.link], ['cash', 'Cash'], ['bank', 'Bank transfer'], ['wix', NAMES.wix]];
    const pct = (v) => (v === null ? '–' : `${Math.round(v * 100)}%`);
    const longDay = (d) => day(d, { day: 'numeric', month: 'short', year: 'numeric' });
    const todayIso = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Dublin' }).format(new Date());
    const shift = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
    let user = null;
    const isAdmin = () => user.role === 'admin';
    const admin = async (method, path, data) => {
        try { return await api(method, '/admin' + path, data ?? (method === 'POST' ? {} : undefined)); } catch (e) { if (e.status === 401) showLogin(); throw e; }
    };

    /* ---------- Sign in ---------- */
    function showLogin() { dialog.close(); $('app').hidden = true; $('login').hidden = false; }
    $('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        $('loginError').textContent = '';
        try {
            await api('POST', '/admin/login', { password: new FormData(e.target).get('password') });
            e.target.reset();
            await start();
        } catch (err) { $('loginError').textContent = err.offline ? 'Club Admin only works where the booking service is running.' : err.message; }
    });
    $('logout').addEventListener('click', async () => { await api('POST', '/admin/logout', {}); showLogin(); });

    /* ---------- Building blocks ---------- */
    let toastTimer;
    function toast(message) { $('toast').textContent = message; $('toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 4000); }
    const button = (label, onclick, cls = '') => el('button', { type: 'button', cls, onclick }, label);
    const act = (fn) => async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(); } catch (err) { toast(err.message); } finally { b.disabled = false; } };
    const copy = async (text, message) => { try { await navigator.clipboard.writeText(text); toast(message); } catch { openPanel(false, el('h2', {}, 'Copy this text'), el('textarea', { rows: 10, readonly: true, onfocus: (e) => e.target.select() }, text), el('div', { cls: 'actions' }, button('Close', () => dialog.close()))); } };
    const pill = (label, cls = '') => el('span', { cls: `pill ${cls}` }, label);
    const select = (attrs, options, value) => { const s = el('select', attrs, options.map(([v, l]) => el('option', { value: v }, l))); s.value = value ?? ''; return s; };
    function table(heads, rows, empty = 'Nothing here yet.') {
        if (!rows.length) return el('p', { cls: 'empty' }, empty);
        const num = (h) => (h.startsWith('#') ? 'num' : null);
        return el('div', { cls: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, heads.map((h) => el('th', { cls: num(h), scope: 'col' }, h.replace('#', ''))))),
            el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c, i) => el('td', { cls: num(heads[i]) }, c)))))));
    }
    const card = (title, note, ...body) => el('section', { cls: 'card' }, el('header', {}, el('div', {}, el('h2', {}, title), note && el('p', { cls: 'muted' }, note))), ...body);
    function chartCard(title, note, chart, tableNode) {
        const holder = el('div', {}, chart);
        const toggle = button('Show table', () => { const t = toggle.textContent === 'Show table'; holder.replaceChildren(...[t ? tableNode : chart].flat()); toggle.textContent = t ? 'Show chart' : 'Show table'; }, 'small');
        const c = card(title, note, holder);
        c.querySelector('header').append(toggle);
        return c;
    }
    function openPanel(wide, ...nodes) { dialog.className = wide ? 'wide' : ''; dialog.replaceChildren(el('div', { cls: 'panel' }, ...nodes)); if (!dialog.open) dialog.showModal(); }

    /** fields: { name, label, type, value, options, full, hint, required, min, max, step }. Money fields are typed in euro. */
    function openForm(title, fields, save, submitLabel = 'Save', intro = null, { extra = null, danger = false } = {}) {
        const error = el('p', { cls: 'error', role: 'alert' });
        const submit = el('button', { cls: danger ? 'primary danger-fill' : 'primary' }, submitLabel);
        const inputs = {};
        const read = () => Object.fromEntries(fields.map((f) => { const v = inputs[f.name].value; return [f.name, f.type === 'money' ? Math.round(Number(v) * 100) : f.type === 'number' ? Number(v) : v]; }));
        const form = el('form', { cls: 'panel' }, el('h2', {}, title), intro && el('p', { cls: 'muted' }, intro),
            el('div', { cls: 'fields' }, fields.map((f) => {
                const attrs = { name: f.name, required: f.required !== false };
                const input = f.options ? select(attrs, f.options, f.value ?? f.options[0]?.[0])
                    : f.type === 'area' ? el('textarea', { ...attrs, rows: 9, placeholder: f.placeholder }) : el('input', { ...attrs, type: ['money', 'number'].includes(f.type) ? 'number' : f.type || 'text', min: f.type === 'money' ? f.min ?? 0 : f.min, max: f.max, step: f.type === 'money' ? '0.01' : f.step, placeholder: f.placeholder });
                if (!f.options && f.value !== undefined && f.value !== null) input.value = f.type === 'money' ? (f.value / 100).toFixed(2) : f.value;
                inputs[f.name] = input;
                if (f.type === 'hidden') return input;
                return el('label', { cls: f.full ? 'full' : null }, f.label, input, f.hint && el('small', {}, f.hint));
            })), extra && extra(inputs, read), error, el('div', { cls: 'actions' }, button('Cancel', () => dialog.close()), submit));
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            submit.disabled = true;
            error.textContent = '';
            try { await save(read()); } catch (err) { error.textContent = err.message; submit.disabled = false; }
        });
        dialog.className = '';
        dialog.replaceChildren(form);
        if (!dialog.open) dialog.showModal();
        return inputs;
    }
    const done = (message) => { dialog.close(); toast(message); render(); };
    const confirmForm = (title, text, label, run) => openForm(title, [], run, label, text, { danger: true });
    const starRating = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
    const POSITION_OPTIONS = Object.entries(POSITIONS);

    /* ---------- Overview ---------- */
    let range = '365';
    let custom = null;
    function rangeDates() {
        const t = todayIso();
        if (range === 'custom') return custom;
        if (range === 'all') return { to: t };
        if (range === 'year') return { from: `${t.slice(0, 4)}-01-01`, to: t };
        return { from: shift(t, 1 - Number(range)), to: t };
    }
    function delta(now, before, { money = false, goodUp = true } = {}) {
        if (before === undefined || before === null || now === null) return null;
        const d = now - before;
        if (Math.abs(d) < 0.005) return el('small', {}, 'Same as the period before');
        const size = money ? euro(Math.abs(d)) : Number.isInteger(d) ? Math.abs(d) : Math.abs(d).toFixed(1);
        return el('small', { style: `color:${d > 0 === goodUp ? '#006c10' : '#a61e2b'}` }, `${d > 0 ? '▲' : '▼'} ${size} vs period before`);
    }
    const tile = (label, value, sub, cls = '') => el('div', { cls: `tile ${cls}` }, el('span', { cls: 'muted' }, label), el('strong', {}, value), typeof sub === 'string' ? el('small', {}, sub) : sub);

    async function overview() {
        const q = new URLSearchParams(rangeDates());
        const d = await admin('GET', '/insights?' + q);
        const t = d.totals, p = d.previous?.payments || d.previous?.sessions ? d.previous : {}, b = d.balances;
        const picker = el('select', { 'aria-label': 'Period', onchange: (e) => {
            if (e.target.value === 'custom') {
                const cur = rangeDates();
                openForm('Choose dates', [{ name: 'from', label: 'From', type: 'date', value: cur.from || d.from }, { name: 'to', label: 'To', type: 'date', value: cur.to }], async (v) => { if (v.from > v.to) throw new Error('The start must be before the end.'); custom = v; range = 'custom'; dialog.close(); render(); }, 'Show');
                e.target.value = range;
            } else { range = e.target.value; render(); }
        } }, [['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last 12 months'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom dates…']].map(([v, l]) => el('option', { value: v }, l)));
        picker.value = range;
        const width = Math.max(320, Math.min(620, (view.clientWidth || 800) - 60));
        const name = (k) => (d.unit === 'month' ? day(k + '-01', { month: 'short', year: '2-digit' }) : day(k, { day: 'numeric', month: 'short' }));
        const full = (k) => (d.unit === 'month' ? day(k + '-01', { month: 'long', year: 'numeric' }) : `Week of ${longDay(k)}`);
        const axisEuro = (v) => (Math.abs(v) >= 1000000 ? `€${v / 100000}K` : `€${v / 100}`);
        const kinds = d.kinds.map((k) => ({ name: NAMES[k.name], key: k.name, color: COLORS[k.name] }));
        const used = kinds.filter((k) => d.series.some((r) => r[k.key]));
        const income = (r) => kinds.reduce((n, k) => n + r[k.key], 0);
        const net = (r) => income(r) - r.refunds - r.fees - r.expenses;
        const sess = d.sessions.slice(-24);
        const none = (n, node, message) => (n ? node : el('p', { cls: 'empty' }, message));

        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Overview'), el('span', { cls: 'muted' }, `${longDay(d.from)} – ${longDay(d.to)}`), picker),
            el('div', { cls: 'tiles' },
                tile('Left after all costs', euro(t.net), delta(t.net, p.net, { money: true }) || 'Money in, minus refunds, fees and expenses', 'hero'),
                tile('Money in', euro(t.income), delta(t.income, p.income, { money: true }) || count(t.payments, 'payment')),
                tile('Expenses', euro(t.expenses), delta(t.expenses, p.expenses, { money: true, goodUp: false })),
                tile('Players owe the club', euro(b.owed), `${count(b.debtors, 'player')}, today`),
                tile('Held for players', euro(b.credit), 'Unused balances, today'),
                tile('Active members', t.members, d.expiring.length ? `${d.expiring.length} to renew within 45 days` : 'Paid or given the discount')),
            el('div', { cls: 'grid' },
                chartCard('Money in, by source', `Payments received, by ${d.unit}`, none(used.length, el('div', {}, legend(used), columns(d.series.map((r) => ({ label: name(r.key), title: full(r.key), parts: used.map((k) => ({ name: k.name, value: r[k.key], color: k.color })) })), { format: euro, axis: axisEuro, label: 'Money in, by source', width })), 'No payments in this period.'),
                    table([d.unit === 'month' ? 'Month' : 'Week', ...kinds.map((k) => '#' + k.name)], d.series.map((r) => [full(r.key), ...kinds.map((k) => euro(r[k.key]))]))),
                chartCard('Surplus or shortfall', `Money in minus refunds, fees and expenses, by ${d.unit}`, columns(d.series.map((r) => ({ label: name(r.key), title: full(r.key), parts: [{ name: net(r) < 0 ? 'shortfall' : 'surplus', value: net(r), color: net(r) < 0 ? 'var(--down)' : 'var(--up)' }], extra: [{ name: 'expenses', text: euro(r.expenses) }] })), { format: euro, axis: axisEuro, label: 'Surplus or shortfall', width }),
                    table([d.unit === 'month' ? 'Month' : 'Week', '#Money in', '#Refunds', '#Fees', '#Expenses', '#Result'], d.series.map((r) => [full(r.key), euro(income(r)), euro(r.refunds), euro(r.fees), euro(r.expenses), euro(net(r))]))),
                card('Who owes the most', null, table(['Player', '#Owes', ''], b.top.map((x) => [x.name, euro(-x.balance), button('Open', () => openPerson(x.id), 'small')]), 'Nobody owes anything.')),
                card('Where the money goes', null, none(d.expense_categories.length, bars(d.expense_categories.map((x) => ({ name: x.name, value: x.cents })), euro), 'No expenses in this period.'))),
            el('h2', {}, 'Participation'),
            el('div', { cls: 'tiles' },
                tile('Different players', t.players, delta(t.players, p.players)), tile('First-time players', d.new_players), tile('Games held', t.sessions, delta(t.sessions, p.sessions)),
                tile('Players per game', t.average === null ? '–' : t.average.toFixed(1), delta(t.average, p.average)), tile('Places filled', pct(t.fill), t.fill === null ? 'From games booked on the website' : `${t.places} places taken`), tile('No-shows', pct(t.no_show), t.no_show === null ? 'Mark attendance to see this' : 'Of players with attendance marked')),
            el('div', { cls: 'grid' },
                chartCard('Turnout by game', d.sessions.length > sess.length ? `The latest ${sess.length} games` : 'Players in each game', none(sess.length, columns(sess.map((s) => ({ label: day(s.starts_at, { day: 'numeric', month: 'short' }), title: `${s.title}, ${longDay(s.starts_at.slice(0, 10))}`, parts: [{ name: 'players', value: s.players, color: 'var(--up)' }], extra: s.source === 'web' ? [{ name: 'places', text: String(s.capacity) }] : [] })), { format: String, axis: String, label: 'Players in each game', width }), 'No games in this period.'),
                    table(['Date', 'Game', '#Players'], d.sessions.map((s) => [longDay(s.starts_at.slice(0, 10)), s.title, s.players]))),
                card('How often people play', 'Players by number of games in this period', none(t.players, bars(d.frequency.map((f) => ({ name: f.label, value: f.players })), String), 'No games in this period.')),
                card('Most regular players', null, table(['Player', '#Games', 'Last played'], d.top_players.map((x) => [x.name, x.games, longDay(x.last)]), 'No games in this period.')),
                card('Haven’t played lately', 'Played at least 3 times, but not in the last 6 weeks', table(['Player', '#Games', 'Last played'], d.lapsed.map((x) => [x.name, x.games, longDay(x.last)]), 'Everyone regular has played recently.')),
                card('Memberships to renew', 'Ending within 45 days', table(['Member', 'Plan', 'Ends'], d.expiring.map((x) => [[x.name, el('small', {}, x.email || '')], x.plan, longDay(x.ends_on)]), 'None ending soon.')),
                card('How people pay', null, none(d.methods.length, bars(d.methods.map((x) => ({ name: NAMES[x.name], value: x.cents })), euro), 'No payments in this period.'))),
        ];
    }

    /* ---------- Games ---------- */
    const YESNO = [['yes', 'Yes'], ['no', 'No']];
    const sessionFields = (s = {}) => [
        { name: 'title', label: 'Title', value: s.title || 'Weekly Football', full: true }, { name: 'sport', label: 'Sport', options: [['football', 'Football'], ['badminton', 'Badminton'], ['other', 'Other']], value: s.sport },
        { name: 'day', label: 'Date', type: 'date', value: s.starts_at?.slice(0, 10) || shift(todayIso(), 7 - new Date(todayIso() + 'T00:00:00Z').getUTCDay()) },
        { name: 'start', label: 'Starts', type: 'time', value: s.starts_at?.slice(11) || '15:00' }, { name: 'end', label: 'Ends', type: 'time', value: s.ends_at?.slice(11) || '17:00' },
        { name: 'venue', label: 'Place', value: s.venue, full: true, placeholder: 'Type a name, an Eircode, or paste a map link' },
        { name: 'eircode', label: 'Eircode (optional)', value: s.eircode, required: false, placeholder: 'D02 AF30' }, { name: 'map_url', label: 'Map link (optional)', value: s.map_url, required: false, placeholder: 'From Google Maps, Share' },
        { name: 'lat', type: 'hidden', value: s.lat, required: false }, { name: 'lng', type: 'hidden', value: s.lng, required: false },
        { name: 'pricing', label: 'How it’s priced', options: [['split', 'Share the pitch cost'], ['fixed', 'Same price for everyone']], value: s.pricing, full: true, hint: 'Sharing works like the spreadsheet: pitch cost plus card fee, divided by who played, less the member discount.' },
        { name: 'price_cents', label: 'Price to join (€)', type: 'money', value: s.price_cents ?? 500, hint: 'When sharing, this is the estimate a new player pays first. 0 means free to join.' },
        { name: 'pitch_cost_cents', label: 'Pitch cost (€)', type: 'money', value: s.pitch_cost_cents ?? 7000 },
        { name: 'min_players', label: 'Players needed', type: 'number', min: 1, max: 200, value: s.min_players ?? 10, hint: 'You get an alert when this many have signed up, so you can book the pitch.' },
        { name: 'capacity', label: 'Maximum players', type: 'number', min: 1, max: 200, value: s.capacity || 20 },
    ];
    const sessionData = ({ day: d, start, end, lat, lng, ...rest }) => ({ ...rest, lat: lat === '' ? null : Number(lat), lng: lng === '' ? null : Number(lng), starts_at: `${d}T${start}`, ends_at: `${d}T${end}` });
    /** Search, pin and map for the place fields of a game form. */
    function placePicker(inputs) {
        const { venue, eircode, map_url: link, lat, lng } = inputs;
        const list = el('div', { cls: 'places full', hidden: true });
        const box = el('div', { cls: 'full place-map', role: 'status' });
        const typed = new Set(); // details the admin entered in this form; the rest came with the place
        let place = venue.value.trim(), timer, turn = 0;
        venue.autocomplete = eircode.autocomplete = link.autocomplete = 'off';
        venue.closest('label').after(list);
        link.closest('label').after(box);
        const find = (q) => admin('GET', '/places?' + new URLSearchParams({ q }));
        const setPin = (p) => { lat.value = p?.lat ?? ''; lng.value = p?.lng ?? ''; };
        const hide = () => { clearTimeout(timer); turn++; list.hidden = true; };
        function show(note) {
            const code = eircode.value.trim(), url = link.value.trim(), name = venue.value.trim();
            const pinned = lat.value !== '';
            const check = url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pinned ? `${lat.value},${lng.value}` : `${code || name}, Ireland`)}`;
            const text = note || (pinned ? 'Players get directions to this pin.' : url ? 'Players get directions from your map link.' : code ? 'No pin for this Eircode, so Google Maps will look it up for players.' : name ? 'No exact location yet. Players can only search Google Maps for the name.' : '');
            box.replaceChildren(...[pinned && map({ lat: Number(lat.value), lng: Number(lng.value) }, name || 'the place'), text && el('p', { cls: 'muted' }, text, ' ', !note && /^https:/.test(check) && el('a', { href: check, target: '_blank', rel: 'noopener' }, 'Check it on the map'))].filter(Boolean));
        }
        function choose(p) {
            hide();
            typed.clear();
            eircode.value = p.eircode || ''; link.value = p.map_url || ''; setPin(p);
            venue.value = place = p.name || '';
            show(p.name ? null : 'Location set. Now type the name of the place.');
            venue.focus();
        }
        async function search() {
            const mine = ++turn, q = venue.value.trim();
            let r;
            try { r = await find(q); } catch (e) { return show(e.message); }
            if (mine !== turn || !list.isConnected) return;
            const option = (p, sub) => el('button', { type: 'button', onclick: () => choose(p) }, el('strong', {}, p.name || p.eircode || 'Use this map link'), el('small', {}, sub));
            const items = [...r.saved.map((p) => option(p, ['Used before', p.eircode].filter(Boolean).join(' · '))), ...r.results.map((p) => option(p, p.address || (r.kind === 'link' ? (p.lat === null ? 'The link works, but has no pin to show here' : 'Pin found') : 'Google Maps will look up this Eircode')))];
            const nothing = r.unavailable ? 'Map search isn’t answering. You can still use an Eircode or a map link.' : q.length >= 3 && !items.length ? 'Not found. Try the Eircode, or paste a Google Maps link.' : null;
            list.replaceChildren(...[...items, nothing && el('p', { cls: 'muted' }, nothing), r.results.length && r.kind !== 'link' && el('small', { cls: 'muted' }, 'Search by Photon, © OpenStreetMap contributors')].filter(Boolean));
            list.hidden = !list.children.length;
        }
        const later = (ms) => { clearTimeout(timer); turn++; timer = setTimeout(search, ms); };
        venue.addEventListener('input', () => later(400));
        venue.addEventListener('focus', () => { if (!venue.value.trim()) later(0); });
        // A new name must not keep the last place's pin, or players would be sent to the wrong pitch.
        venue.addEventListener('change', () => {
            const name = venue.value.trim();
            if (place && !name.toLowerCase().includes(place.toLowerCase())) {
                if (!typed.has('eircode')) eircode.value = '';
                if (!typed.has('link')) link.value = '';
                if (!typed.size) setPin(null);
                place = name;
            }
            show();
        });
        venue.addEventListener('keydown', (e) => {
            if (list.hidden || !['ArrowDown', 'Enter', 'Escape'].includes(e.key)) return;
            e.preventDefault();
            if (e.key === 'Escape') hide(); else list.querySelector('button')?.focus();
        });
        list.addEventListener('keydown', (e) => {
            const to = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
            if (e.key === 'Escape') { e.preventDefault(); venue.focus(); hide(); }
            if (to) { e.preventDefault(); const n = document.activeElement[to]; (n?.tagName === 'BUTTON' ? n : e.key === 'ArrowUp' ? venue : document.activeElement).focus(); }
        });
        for (const [key, input, other, otherKey] of [['eircode', eircode, link, 'link'], ['link', link, eircode, 'eircode']]) input.addEventListener('change', async () => {
            const q = input.value.trim();
            if (q) typed.add(key); else typed.delete(key);
            if (!typed.has(otherKey)) other.value = '';
            setPin(null);
            show(q ? 'Looking for it…' : null);
            const mine = ++turn;
            const p = q && await find(q).then((r) => (r.kind === key ? r.results[0] : false), () => null);
            if (mine !== turn || input.value.trim() !== q) return;
            if (p) { if (p.eircode) eircode.value = p.eircode; setPin(p); if (!venue.value.trim() && p.name) venue.value = place = p.name; }
            show(p === false ? (key === 'eircode' ? 'That isn’t an Eircode. It should look like D02 AF30.' : 'Paste a link from Google Maps, Apple Maps or OpenStreetMap.') : null);
        });
        show();
    }
    const gameForm = (...args) => placePicker(openForm(...args));
    const when = (s) => (s.source === 'sheet' ? '' : `${time(s.starts_at)}–${time(s.ends_at)}`);
    const openSession = (id) => { location.hash = `sessions/${id}`; };

    async function sessions(id) {
        if (id) return manage(id);
        const list = await admin('GET', '/sessions');
        const now = todayIso();
        const state = (s) => (s.status === 'cancelled' ? pill('Cancelled', 'bad') : s.settled_at ? pill('Charged', 'good') : s.starts_at.slice(0, 10) < now ? pill('Not charged yet', 'warn') : !s.confirmed_at ? (s.players >= s.min_players ? pill('Ready to confirm', 'warn') : pill(`${s.players} of ${s.min_players} needed`)) : s.status === 'open' ? pill('Confirmed', 'good') : pill('Closed', 'warn'));
        const row = (s) => [[el('strong', { cls: 'nowrap' }, day(s.starts_at)), el('small', { cls: 'nowrap' }, when(s))], [button(s.title, () => openSession(s.id), 'textlink'), el('small', {}, s.venue)],
            s.source === 'sheet' ? s.players : `${s.players}/${s.capacity}${s.held ? ` +${s.held} paying` : ''}`, ...(isAdmin() ? [s.settled_at ? euro(s.charged_cents) : '–', s.cost_cents ? euro(s.cost_cents) : '–'] : []), state(s), button(isAdmin() ? 'Open' : 'Teams and players', () => openSession(s.id), 'small')];
        const heads = ['When', 'Game', '#Players', ...(isAdmin() ? ['#Charged', '#Costs'] : []), 'Status', ''];
        const next = list.filter((s) => s.starts_at.slice(0, 10) >= now).reverse();
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Games and teams'), isAdmin() && button('Add game', () => {
                const last = list.find((s) => s.source === 'web');
                gameForm('Add a game', [...sessionFields(last && { ...last, id: null, starts_at: `${shift(last.starts_at.slice(0, 10), 7)}${last.starts_at.slice(10)}` }), { name: 'weeks', label: 'Repeat for (weeks)', type: 'number', min: 1, max: 26, value: 1, hint: '1 means just this date.' },
                    { name: 'confirmed', label: 'Is the pitch booked?', options: [['no', 'Not yet, collect players first'], ['yes', 'Yes, the game is on']], full: true }],
                    async ({ confirmed, ...v }) => { await admin('POST', '/sessions', { ...sessionData(v), confirmed: confirmed === 'yes' }); done(confirmed === 'yes' ? 'Game added.' : 'Game added. Players can now register.'); }, 'Add game');
            }, 'primary')),
            card('Coming up', null, table(heads, next.map(row), isAdmin() ? 'No games planned. Add one to open booking.' : 'No games planned.')),
            card('Past games', null, table(heads, list.filter((s) => s.starts_at.slice(0, 10) < now).map(row))),
        ];
    }

    async function manage(id) {
        const s = await admin('GET', '/sessions/' + id);
        const update = (over) => admin('PUT', '/sessions/' + id, { ...Object.fromEntries(['sport', 'title', 'starts_at', 'ends_at', 'venue', 'eircode', 'lat', 'lng', 'map_url', 'pricing', 'price_cents', 'pitch_cost_cents', 'capacity', 'min_players', 'status'].map((k) => [k, s[k]])), ...over });
        const confirmed = s.roster.filter((r) => r.status === 'confirmed');
        const past = s.starts_at.slice(0, 10) <= todayIso();
        const editable = !s.settled_at && s.status !== 'cancelled';
        const attended = (r) => select({ 'aria-label': `Attendance for ${r.name}`, disabled: !!s.settled_at, onchange: async (e) => { try { await admin('PATCH', '/bookings/' + r.id, { attended: { '': null, 1: true, 0: false }[e.target.value] }); toast('Attendance saved.'); } catch (err) { toast(err.message); } } }, [['', 'Not marked'], ['1', 'Played'], ['0', 'No-show']], r.attended === null ? '' : String(r.attended));
        const position = (r) => positionSelect({ id: r.person_id, name: r.name, position: r.position }, render);
        const money = isAdmin();
        const waiting = !s.confirmed_at && editable && s.source === 'web';
        const enough = confirmed.length >= s.min_players;
        const place = [s.venue, s.eircode].filter(Boolean).join(', ');
        // Players aren't told automatically, so the admin gets a message to paste into the group.
        const message = () => [waiting ? `Who’s in for ${s.title}?` : `${s.title} is ON!`, `${day(s.starts_at, { weekday: 'long', day: 'numeric', month: 'long' })}, ${when(s)}`, place,
            waiting ? `${confirmed.length} of ${s.min_players} players needed so far. We book the pitch once we have enough.` : `The pitch is booked. ${confirmed.length} of ${s.capacity} places taken.`,
            `${waiting ? 'Register and pay' : 'Join'}${s.price_cents ? ` (${s.pricing === 'split' ? 'about ' : ''}${euro(s.price_cents)})` : ''}: ${location.origin}/pages/play.html#book=${s.id}`].join('\n');
        const confirmGame = () => openForm('Confirm this game', [{ name: 'pitch_cost_cents', label: 'What the pitch costs (€)', type: 'money', value: s.pitch_cost_cents, full: true }],
            async (v) => { await admin('POST', `/sessions/${id}/confirm`, v); done('Game confirmed. Copy the message to tell the group.'); }, 'Confirm game',
            `${count(confirmed.length, 'player')} signed up, ${s.min_players} needed. Confirm once the pitch is booked: the website then shows the game is on.`);
        return [
            el('div', { cls: 'bar' }, button('← All games', () => { location.hash = 'sessions'; }, 'small'), el('h1', {}, `${s.title}, ${day(s.starts_at)}`)),
            el('p', { cls: 'muted' }, [when(s), [s.venue, s.eircode].filter(Boolean).join(', '), s.source === 'sheet' ? count(s.players, 'player') : `${confirmed.length} of ${s.capacity} places`, money && (s.settled_at ? `${euro(s.charged_cents)} charged` : s.pricing === 'split' ? `${euro(s.pitch_cost_cents)} pitch cost to share` : `${euro(s.price_cents)} each`)].filter(Boolean).join(' · '), s.source === 'sheet' ? null : [' · ', el('a', { href: s.where.directions, target: '_blank', rel: 'noopener' }, s.where.exact ? 'Directions' : 'Find on Google Maps')]),
            waiting ? el('p', { cls: `game-stage ${enough ? 'is-ready' : ''}` }, el('strong', {}, enough ? 'Enough players. ' : `${confirmed.length} of ${s.min_players} players needed. `), enough ? 'Book the pitch, then confirm the game.' : 'Players can register and pay on the website. You’ll get an alert when there are enough.') : null,
            el('div', { cls: 'bar' },
                waiting && money && button('Confirm game', confirmGame, enough ? 'primary' : ''),
                editable && s.source === 'web' && s.starts_at.slice(0, 10) >= todayIso() && button(waiting ? 'Copy invite' : 'Copy “game on” message', act(() => copy(message(), 'Copied. Paste it into WhatsApp.'))),
                editable && button('Add players', () => addPlayers(s), waiting ? '' : 'primary'),
                money && editable && !waiting && past && button('Charge players', () => chargeForm(s), 'primary'),
                money && s.settled_at && button('Undo charge', () => confirmForm('Undo this charge?', 'Everyone’s balance goes back to what it was before this game, so you can fix the player list or cost and charge again.', 'Undo charge', async () => { await admin('POST', `/sessions/${id}/unsettle`); done('Charge undone.'); })),
                money && editable && button('Edit game', () => gameForm('Edit game', sessionFields(s), async (v) => { await update(sessionData(v)); done('Game saved.'); })),
                button('Copy player list', act(() => copy([`${s.title}, ${day(s.starts_at)} ${when(s)}`, [s.venue, s.eircode].filter(Boolean).join(', '), ...(s.where.exact ? [`Directions: ${s.where.directions}`] : []), ...confirmed.map((r, i) => `${i + 1}. ${r.name}`)].join('\n'), 'Copied. Paste it into WhatsApp.'))),
                money && editable && s.status === 'open' && button('Close booking', act(async () => { await update({ status: 'closed' }); done('Booking closed.'); })),
                money && editable && s.status === 'closed' && button('Reopen booking', act(async () => { await update({ status: 'open' }); done('Booking open.'); })),
                money && editable && !waiting && !past && s.source === 'web' && button('Pitch not booked after all', () => confirmForm('Go back to collecting players?', 'The website will show that the game isn’t confirmed yet. Players stay signed up.', 'Go back', async () => { await admin('POST', `/sessions/${id}/confirm`, { confirmed: false }); done('Back to collecting players.'); })),
                money && editable && button('Cancel game', () => confirmForm('Cancel this game?', 'It disappears from the website and nobody is charged. Money already paid stays on each player’s balance. Players are not told automatically.', 'Cancel game', async () => { await update({ status: 'cancelled' }); done('Game cancelled.'); }), 'danger')),
            confirmed.length >= 2 && s.sport === 'football' && s.source === 'web' && s.status !== 'cancelled' ? teamEditor(s, confirmed) : null,
            card('Players', null, table(['Player', 'Position', ...(money ? ['#Balance', s.settled_at ? '#Charged' : '#Expected'] : []), 'Attendance', ''], s.roster.map((r) => [
                [money ? button(r.name, () => openPerson(r.person_id), 'textlink') : r.name, r.is_new ? pill('New', 'warn') : null, r.free ? pill('Free place') : null], position(r), ...(money ? [balance(r.balance), s.settled_at ? (r.charged_cents ? euro(r.charged_cents) : '–') : euro(r.price_cents)] : []),
                r.status === 'confirmed' ? attended(r) : pill('Paying now', 'warn'),
                r.status === 'confirmed' && editable && button('Remove', () => confirmForm(`Remove ${r.name}?`, 'This frees the place. Anything they paid stays on their balance.', 'Remove', async () => { await admin('PATCH', '/bookings/' + r.id, { remove: true }); done('Player removed.'); }), 'small danger')]), 'Nobody has joined yet.')),
        ].filter(Boolean);
    }

    async function addPlayers(s) {
        const people = (await admin('GET', '/people')).rows.filter((p) => !p.archived && !s.roster.some((r) => r.person_id === p.id));
        people.sort((a, b) => (b.last_played || '').localeCompare(a.last_played || '') || a.name.localeCompare(b.name));
        const chosen = new Set();
        const list = el('div', { cls: 'picklist' });
        const go = button('Add', act(async () => { await admin('POST', `/sessions/${s.id}/players`, { person_ids: [...chosen] }); done(`${count(chosen.size, 'player')} added.`); }), 'primary');
        const draw = (q = '') => {
            list.replaceChildren(...people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())).map((p) => el('label', {}, el('input', { type: 'checkbox', checked: chosen.has(p.id), onchange: (e) => { if (e.target.checked) chosen.add(p.id); else chosen.delete(p.id); mark(); } }), el('span', {}, p.name), el('small', { cls: 'muted' }, p.last_played ? `last played ${day(p.last_played, { day: 'numeric', month: 'short' })}` : ''))));
            if (!list.children.length) list.append(el('p', { cls: 'empty' }, 'No player with that name.'));
        };
        const mark = () => { go.textContent = chosen.size ? `Add ${count(chosen.size, 'player')}` : 'Add'; go.disabled = !chosen.size; };
        draw(); mark();
        openPanel(false, el('h2', {}, 'Add players'), el('input', { type: 'search', placeholder: 'Search by name', 'aria-label': 'Search players', oninput: (e) => draw(e.target.value) }), list,
            el('div', { cls: 'actions' }, button('Someone new', () => openForm('Add a new player', [{ name: 'name', label: 'Name', full: true }, { name: 'position', label: 'Position', options: POSITION_OPTIONS, value: 'ANY' }, { name: 'phone', label: 'Phone (optional)', type: 'tel', required: false }, ...(isAdmin() ? [{ name: 'free', label: 'Plays for free', options: YESNO, value: 'no' }] : [])],
                async (v) => { await admin('POST', `/sessions/${s.id}/players`, { ...v, free: v.free === 'yes' }); done('Player added.'); }, 'Add player')), button('Cancel', () => dialog.close()), go));
    }

    async function chargeForm(s) {
        const rules = await admin('GET', '/settings');
        const fields = [{ name: 'pitch_cost_cents', label: 'Pitch cost (€)', type: 'money', value: s.pitch_cost_cents }, { name: 'extra', label: 'Extra people not on the list', type: 'number', min: 0, max: 50, value: 0, hint: 'They count in the split but are not charged.' }];
        if (s.pricing === 'split') fields.push({ name: 'surcharge_pct', label: 'Card fee (%)', type: 'number', min: 0, max: 100, value: rules.surcharge_pct }, { name: 'discount_pct', label: 'Member discount (%)', type: 'number', min: 0, max: 100, value: rules.discount_pct });
        const send = (v, preview) => admin('POST', `/sessions/${s.id}/settle`, { surcharge_pct: 0, discount_pct: 0, ...v, preview });
        openForm('Charge this game', fields, async (v) => { const r = await send(v, false); done(`${count(r.charged, 'player')} charged.`); }, 'Charge players', 'Mark no-shows first: they are left out. You can undo this later.', { extra: (inputs, read) => {
            const box = el('div', { cls: 'preview', role: 'status' });
            const draw = async () => {
                try {
                    const { shares } = await send(read(), true);
                    box.replaceChildren(el('p', {}, el('strong', {}, `${count(shares.length, 'player')}, ${euro(shares.reduce((n, r) => n + r.cents, 0))} in total`)), el('ul', {}, shares.map((r) => el('li', {}, el('span', {}, r.name, r.member ? el('small', {}, ' member') : null), el('span', { cls: 'num' }, euro(r.cents))))));
                } catch (e) { box.replaceChildren(el('p', { cls: 'muted' }, e.message)); }
            };
            for (const i of Object.values(inputs)) i.addEventListener('change', draw);
            draw();
            return box;
        } });
    }

    /* ---------- Teams ---------- */
    function teamEditor(s, roster) {
        const info = new Map(roster.map((r) => [r.id, { id: r.id, name: r.name, position: r.position, rating: r.rating }]));
        let teams = s.teams.map((t) => ({ name: t.name, ids: t.players.map((p) => p.id) }));
        let auto = s.teams_auto;
        let picked = null;
        let dirty = false;
        const box = el('div', { cls: 'teams' });
        const payload = (published) => ({ published, teams: auto && !dirty ? null : teams });
        const save = (published, message) => act(async () => { await admin('PUT', `/sessions/${s.id}/teams`, payload(published)); done(message); });
        const suggest = (n) => act(async () => { teams = (await admin('PUT', `/sessions/${s.id}/teams`, { suggest: true, count: n })).teams.map((t, i) => ({ name: teams[i]?.name || t.name, ids: t.players.map((p) => p.id) })); dirty = true; picked = null; draw(); });
        const moveTo = (i) => { for (const t of teams) t.ids = t.ids.filter((x) => x !== picked); teams[i].ids.push(picked); picked = null; dirty = true; draw(); };
        function onpick(p) {
            if (!picked) picked = p.id;
            else if (picked === p.id) picked = null;
            else {
                const a = teams.find((t) => t.ids.includes(picked)), b = teams.find((t) => t.ids.includes(p.id));
                if (a === b) picked = p.id;
                else { a.ids[a.ids.indexOf(picked)] = p.id; b.ids[b.ids.indexOf(p.id)] = picked; picked = null; dirty = true; }
            }
            draw();
        }
        function draw() {
            const strength = (t) => t.ids.reduce((n, x) => n + info.get(x).rating, 0);
            const heading = (_, i) => el('div', { cls: 'team-head' }, el('input', { value: teams[i].name, maxlength: 30, 'aria-label': `Name of team ${i + 1}`, onchange: (e) => { teams[i].name = e.target.value.trim() || teams[i].name; dirty = true; draw(); } }), el('small', {}, `Strength ${strength(teams[i])}`),
                picked && !teams[i].ids.includes(picked) ? button('Move here', () => moveTo(i), 'small primary') : null);
            const text = [`${s.title}, ${day(s.starts_at)} ${time(s.starts_at)}`, ...teams.map((t) => `\n*${t.name}*\n${t.ids.map((x) => info.get(x)).map((p) => `${p.name}${p.position === 'ANY' ? '' : ` (${p.position})`}`).join('\n')}`)].join('\n');
            box.replaceChildren(
                el('div', { cls: 'bar' },
                    select({ 'aria-label': 'Number of teams', onchange: (e) => suggest(Number(e.target.value))({ currentTarget: e.target }) }, [['2', '2 teams'], ['3', '3 teams'], ['4', '4 teams']], String(teams.length)),
                    button('Shuffle', suggest(teams.length)), (!auto || dirty) && button('Back to automatic', act(async () => { await admin('PUT', `/sessions/${s.id}/teams`, { teams: null, published: false }); done('Teams are automatic again.'); })),
                    button('Copy for WhatsApp', act(() => copy(text, 'Copied. Paste it into WhatsApp.'))),
                    dirty && button('Save', save(Boolean(s.teams_published), 'Teams saved.')),
                    s.teams_published ? button('Hide from website', save(false, 'Teams hidden.')) : button('Show on website', save(true, 'Teams are on the website.'), 'primary')),
                el('p', { cls: 'muted', role: 'status' }, picked ? `${info.get(picked).name} selected. Tap a player on another team to swap them, or Move here.` : 'Tap a player to swap or move them.'),
                pitch(teams.map((t) => ({ name: t.name, players: t.ids.map((x) => info.get(x)) })), { onpick, picked, title: heading }));
        }
        draw();
        return card('Teams', s.teams_published ? 'Shown on the website now.' : auto ? 'Made automatically from positions and ratings. They keep up as players join, until you change them.' : 'Your saved teams. Anyone who joins later is added to the smaller side.', box);
    }

    /* ---------- Players ---------- */
    const balance = (c) => (c < 0 ? pill(`Owes ${euro(-c)}`, 'bad') : c > 0 ? pill(euro(c), 'good') : pill('€0'));
    const positionSelect = (p, after) => select({ 'aria-label': `Position of ${p.name}`, onchange: async (e) => { try { await admin('PATCH', '/people/' + p.id, { position: e.target.value }); p.position = e.target.value; toast(`${p.name}: ${POSITIONS[p.position]}.`); if (after) after(); } catch (err) { toast(err.message); } } }, POSITION_OPTIONS, p.position);
    const ratingSelect = (p) => select({ cls: 'stars', 'aria-label': `Rating of ${p.name}`, onchange: async (e) => { try { await admin('PATCH', '/people/' + p.id, { rating: Number(e.target.value) }); p.rating = Number(e.target.value); toast(`${p.name}: ${p.rating} of 5.`); } catch (err) { toast(err.message); } } }, [1, 2, 3, 4, 5].map((n) => [n, starRating(n)]), String(p.rating));
    const find = { q: '', show: 'active' };
    async function people() {
        const d = await admin('GET', '/people');
        const SHOW = { active: ['Current players', (p) => !p.archived], owe: ['Owe money', (p) => !p.archived && p.balance < 0], credit: ['In credit', (p) => p.balance > 0], member: ['Members', (p) => p.member], fresh: ['New sign-ups', (p) => p.is_new], unset: ['No position yet', (p) => !p.archived && p.position === 'ANY' && !p.position_chosen], archived: ['Hidden', (p) => p.archived] };
        const holder = el('div');
        const draw = () => {
            const rows = d.rows.filter((p) => SHOW[find.show][1](p) && (!find.q || `${p.name} ${p.email || ''} ${p.phone || ''}`.toLowerCase().includes(find.q.toLowerCase())));
            const total = rows.reduce((n, p) => n + (p.balance || 0), 0);
            holder.replaceChildren(card(count(rows.length, 'player'), isAdmin() ? (total < 0 ? `Together they owe ${euro(-total)}` : `Together they hold ${euro(total)}`) : 'Position and rating are used to make fair teams. Only you and the admin see ratings.',
                table(['Name', 'Position', 'Rating', ...(isAdmin() ? ['#Balance'] : []), '#Games', 'Last played', ...(isAdmin() ? [''] : [])], rows.map((p) => [[isAdmin() ? button(p.name, () => openPerson(p.id), 'textlink') : p.name, p.is_new ? pill('New', 'warn') : null, p.member ? pill('Member', 'good') : null], positionSelect(p), ratingSelect(p), ...(isAdmin() ? [balance(p.balance)] : []), p.games, p.last_played ? el('span', { cls: 'nowrap' }, longDay(p.last_played)) : '–',
                    ...(isAdmin() ? [el('span', { cls: 'bar' }, button('Add payment', () => paymentForm(p), 'small'), button('Open', () => openPerson(p.id), 'small'))] : [])]), 'No players match.')));
        };
        draw();
        const show = isAdmin() ? Object.keys(SHOW) : ['active', 'unset'];
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Players'), button('Paste positions', () => pastePositions(d.rows)),
                isAdmin() && [button('Copy balances for WhatsApp', act(() => { const owe = d.rows.filter((p) => p.balance < 0 && !p.archived).sort((a, b) => a.balance - b.balance); return copy(['*Football balances to pay*', ...owe.map((p) => `${p.name}: ${euro(-p.balance)}`), '', `Pay on the website: ${location.origin}/pages/play.html`].join('\n'), 'Copied. It lists everyone who owes money.'); })),
                    el('a', { cls: 'button', href: '/api/admin/export/people', download: true }, 'Export'), button('Add player', () => openForm('Add a player', [{ name: 'name', label: 'Name', full: true }, { name: 'position', label: 'Position', options: POSITION_OPTIONS, value: 'ANY' }, { name: 'phone', label: 'Phone (optional)', type: 'tel', required: false }, { name: 'email', label: 'Email (optional)', type: 'email', required: false, full: true }], async (v) => { await admin('POST', '/people', v); done('Player added.'); }, 'Add player'), 'primary')]),
            el('div', { cls: 'bar' }, el('input', { type: 'search', placeholder: 'Search players', 'aria-label': 'Search players', value: find.q, oninput: (e) => { find.q = e.target.value; draw(); } }), select({ 'aria-label': 'Which players', onchange: (e) => { find.show = e.target.value; draw(); } }, show.map((k) => [k, SHOW[k][0]]), find.show)),
            holder,
        ];
    }

    /** Paste a list such as "Arko, DEF, 4" from the bidding system or a spreadsheet and match it to players. */
    function pastePositions(rows) {
        const WORDS = [['GK', /^(gk|goal ?keeper|goalie|keeper)$/i], ['DEF', /^(def|defen[cd]er|defen[cs]e|back|[lcr]b|[lr]wb|cb)$/i], ['MID', /^(mid|midfield(er)?|c?[dac]?m|[lr]m|cdm|cam)$/i], ['FWD', /^(fwd|forward|striker|attack(er)?|winger|st|cf|[lr]w)$/i], ['ANY', /^(any|anywhere|all.?rounder)$/i]];
        const norm = (n) => n.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
        function match(line) {
            const parts = line.split(/[\t,;|]+|\s[-–:]\s|:\s*/).map((x) => x.trim()).filter(Boolean);
            const at = parts.findIndex((x, i) => i && WORDS.some(([, re]) => re.test(x)));
            if (at < 0) return { line, error: 'No position found' };
            const wanted = norm(parts[0]);
            let hits = rows.filter((p) => norm(p.name) === wanted);
            if (!hits.length) hits = rows.filter((p) => norm(p.name).split(' ')[0] === wanted.split(' ')[0] && (norm(p.name).startsWith(wanted) || wanted.startsWith(norm(p.name))));
            if (hits.length !== 1) return { line, error: hits.length ? `Could be ${hits.map((p) => p.name).join(' or ')}` : 'No player with this name' };
            const rating = Number(parts.slice(1).find((x) => /^[1-5]$/.test(x))) || null;
            return { line, id: hits[0].id, name: hits[0].name, position: WORDS.find(([, re]) => re.test(parts[at]))[0], rating };
        }
        const lines = (v) => v.text.split('\n').map((x) => x.trim()).filter(Boolean).map(match);
        openForm('Paste positions', [{ name: 'text', label: 'One player per line', type: 'area', full: true, placeholder: 'Arko, Defender, 4\nJoy, GK\nManish, Striker, 5' }], async (v) => {
            const ok = lines(v).filter((r) => r.id);
            if (!ok.length) throw new Error('No players matched.');
            await admin('POST', '/positions', { rows: ok.map(({ id, position, rating }) => ({ id, position, rating })) });
            done(`${count(ok.length, 'player')} updated.`);
        }, 'Save positions', 'Name, position and, if you like, a rating from 1 to 5. You can paste two or three columns straight from a spreadsheet.', { extra: (inputs, read) => {
            const box = el('div', { cls: 'preview', role: 'status' });
            inputs.text.addEventListener('input', () => {
                const all = lines(read());
                const bad = all.filter((r) => r.error);
                box.replaceChildren(el('p', {}, el('strong', {}, `${all.length - bad.length} of ${all.length} matched`)), bad.length ? el('ul', {}, bad.map((r) => el('li', {}, el('span', {}, r.line), el('span', { cls: 'error' }, r.error)))) : '');
            });
            return box;
        } });
    }

    const paymentForm = (p) => openForm(`Payment from ${p.name}`, [{ name: 'amount_cents', label: 'Amount (€)', type: 'money', min: 0.01, value: p.balance < 0 ? -p.balance : null }, { name: 'method', label: 'Paid by', options: MANUAL }, { name: 'paid_on', label: 'Date', type: 'date', value: todayIso(), max: todayIso() }, { name: 'description', label: 'Note (optional)', required: false }],
        async (v) => { await admin('POST', '/payments', { ...v, person_id: p.id }); done('Payment added to their balance.'); }, 'Add payment', 'Payments made on the website are added automatically. Use this for cash, bank transfers and the old SumUp link.');

    async function openPerson(id) {
        let list, p;
        try { [{ rows: list }, p] = await Promise.all([admin('GET', '/people'), admin('GET', '/people/' + id)]); } catch (e) { toast(e.message); return; }
        const x = list.find((r) => r.id === id) || { ...p, balance: 0, games: 0 };
        const patch = (data, message) => act(async () => { await admin('PATCH', '/people/' + id, data); done(message); });
        const share = act(async () => {
            const { link } = await admin('POST', `/people/${id}/link`);
            const text = `Hi ${x.name.split(' ')[0]}, this is your private BASCI link. Open it once on your phone and you can choose your position, join games and pay with one tap${x.balance < 0 ? `. You currently owe ${euro(-x.balance)}` : ''}. Please don’t share it: ${link}`;
            await copy(text, 'Copied. Send it to this player only.');
        });
        openPanel(true,
            el('div', { cls: 'bar' }, el('h2', { style: 'margin-right:auto' }, x.name), balance(x.balance), button('Close', () => dialog.close(), 'small')),
            el('p', { cls: 'muted' }, [POSITIONS[x.position], `${starRating(x.rating)}`, count(x.games, 'game'), x.member ? (x.ends_on ? `Member until ${longDay(x.ends_on)}` : 'Member discount on') : 'Not a member', p.email, p.phone].filter(Boolean).join(' · ')),
            p.is_new ? el('div', { cls: 'note' }, el('p', {}, 'Signed up on the website. Is this someone already in your list?'), el('div', { cls: 'bar' }, button('They’re new', patch({ is_new: false }, 'Marked as checked.')), button('Merge with an existing player', () => merge(x, list)))) : null,
            el('div', { cls: 'bar' }, button('Add payment', () => paymentForm(x), 'primary'), button('Copy private link', share),
                button('Edit', () => openForm(`Edit ${x.name}`, [{ name: 'name', label: 'Name', value: x.name, full: true }, { name: 'position', label: 'Position', options: POSITION_OPTIONS, value: x.position }, { name: 'rating', label: 'Rating (only staff see it)', options: [1, 2, 3, 4, 5].map((n) => [n, starRating(n)]), value: x.rating }, { name: 'email', label: 'Email', type: 'email', required: false, value: p.email }, { name: 'phone', label: 'Phone', type: 'tel', required: false, value: p.phone }, { name: 'member_flag', label: 'Give the member discount', options: YESNO, value: x.member_flag ? 'yes' : 'no', hint: 'On top of any membership with dates.' }, { name: 'archived', label: 'Hide from lists', options: YESNO, value: x.archived ? 'yes' : 'no', hint: 'Keeps their history.' }],
                    async (v) => { await admin('PATCH', '/people/' + id, { ...v, rating: Number(v.rating), member_flag: v.member_flag === 'yes', archived: v.archived === 'yes' }); done('Player saved.'); })),
                button('Correct balance', () => openForm(`Correct ${x.name}’s balance`, [{ name: 'way', label: 'Change', options: [['1', 'Add'], ['-1', 'Take away']] }, { name: 'amount_cents', label: 'Amount (€)', type: 'money', min: 0.01 }, { name: 'note', label: 'Reason', full: true }], async (v) => { await admin('POST', `/people/${id}/adjust`, { amount_cents: v.amount_cents * Number(v.way), note: v.note }); done('Balance corrected.'); }, 'Save', `Balance now: ${x.balance < 0 ? 'owes ' : ''}${euro(Math.abs(x.balance))}. This is not counted as money received.`)),
                button('Add membership', () => memberForm(x)), button('Merge', () => merge(x, list)),
                button('Replace link', () => confirmForm(`Replace ${x.name}’s private link?`, 'Their old link stops working on every device. Use this if it was shared by mistake.', 'Replace link', async () => { await admin('POST', `/people/${id}/link`, { renew: true }); done('Old link cancelled. Copy the new one from their page.'); }))),
            table(['Date', 'What', '#Amount'], p.ledger.map((l) => [el('span', { cls: 'nowrap' }, longDay(l.on_date)), l.note, el('span', { cls: l.amount_cents < 0 ? '' : 'plus' }, `${l.amount_cents > 0 ? '+' : ''}${euro(l.amount_cents)}`)]), 'No payments or games yet.'));
    }
    const merge = (x, list) => openForm(`Merge ${x.name}`, [{ name: 'into', label: 'Keep this player', options: list.filter((p) => p.id !== x.id).map((p) => [p.id, `${p.name} (${p.balance < 0 ? 'owes ' : ''}${euro(Math.abs(p.balance))})`]), full: true }],
        async (v) => { await admin('POST', `/people/${x.id}/merge`, { into: v.into }); done('Players merged.'); }, 'Merge', `All of ${x.name}’s games, payments and balance move to the player you choose, and ${x.name} is removed. This can’t be undone.`, { danger: true });
    async function memberForm(x) {
        const plans = await admin('GET', '/plans');
        const inputs = openForm(`Membership for ${x.name}`, [{ name: 'plan_id', label: 'Plan', options: plans.map((p) => [p.id, p.name]) }, { name: 'amount_cents', label: 'Amount paid (€)', type: 'money', min: 0.01, value: plans[0].price_cents }, { name: 'method', label: 'Paid by', options: MANUAL }, { name: 'starts_on', label: 'Paid / started on', type: 'date', value: todayIso(), max: todayIso(), hint: 'For Wix members, use their original date.' }],
            async (v) => { const r = await admin('POST', '/memberships', { ...v, person_id: x.id }); done(`Member until ${longDay(r.ends_on)}.`); }, 'Add membership', 'Lasts 12 months. If they are already a member, the new year follows on.');
        inputs.plan_id.addEventListener('change', () => { inputs.amount_cents.value = (plans.find((p) => p.id === inputs.plan_id.value).price_cents / 100).toFixed(2); });
    }

    /* ---------- Payments ---------- */
    const filter = { search: '', kind: '', method: '', from: '', to: '', unfinished: '' };
    function refundForm(p) {
        const left = p.amount_cents - p.refunded_cents;
        openForm(`Refund ${p.payer_name}`, [{ name: 'amount_cents', label: 'Amount (€)', type: 'money', value: left, full: true, min: 0.01 }], async (v) => { const r = await admin('POST', `/payments/${p.id}/refund`, v); done(r.warning || 'Refund recorded.'); }, 'Refund',
            `${p.description}. Up to ${euro(left)} can be refunded. ${p.method === 'sumup' ? 'The money goes back to their card and this can’t be undone.' : 'This only records the refund: return the money yourself.'} ${p.wallet ? 'It comes off their balance.' : 'A full refund also ends the membership or cancels the order.'}`, { danger: true });
    }
    const query = () => new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
    async function payments() {
        const d = await admin('GET', '/payments?' + query());
        const pick = (key, label, options) => select({ 'aria-label': label, onchange: (e) => { filter[key] = e.target.value; render(); } }, options, filter[key]);
        const dateBox = (key, label) => el('label', {}, label, el('input', { type: 'date', value: filter[key], onchange: (e) => { filter[key] = e.target.value; render(); } }));
        const status = { paid: ['Paid', 'good'], refunded: ['Refunded', 'bad'], partly_refunded: ['Part refunded', 'warn'], pending: ['Not finished'], expired: ['Not completed'] };
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Payments'), button('Check with SumUp', act(async () => { await admin('POST', '/check-payments'); toast('Unfinished payments checked.'); render(); })), el('a', { cls: 'button', href: '/api/admin/export/payments?' + query(), download: true }, 'Export'),
                button('Add other income', () => openForm('Add other income', [{ name: 'name', label: 'From' }, { name: 'kind', label: 'Type', options: [['other', 'Other'], ['football', 'Football'], ['badminton', 'Badminton']] }, { name: 'description', label: 'What for', full: true }, { name: 'amount_cents', label: 'Amount (€)', type: 'money', min: 0.01 }, { name: 'method', label: 'Paid by', options: MANUAL }, { name: 'paid_on', label: 'Date', type: 'date', value: todayIso(), max: todayIso() }],
                    async (v) => { await admin('POST', '/payments', v); done('Income added.'); }, 'Add', 'For donations and sponsors. To add a player’s payment, use Players, so it goes on their balance.'), 'primary')),
            el('form', { cls: 'bar', onsubmit: (e) => { e.preventDefault(); filter.search = new FormData(e.target).get('search'); render(); } }, el('input', { type: 'search', name: 'search', placeholder: 'Name, email or game', 'aria-label': 'Search payments', value: filter.search }), el('button', {}, 'Search'),
                pick('kind', 'Type', [['', 'All types'], ...Object.keys(COLORS).map((k) => [k, NAMES[k]])]), pick('method', 'Paid by', [['', 'All methods'], ['sumup', NAMES.sumup], ...MANUAL, ['sheet', NAMES.sheet], ['demo', 'Practice']]), dateBox('from', 'From'), dateBox('to', 'To'),
                el('label', {}, el('input', { type: 'checkbox', checked: filter.unfinished === '1', onchange: (e) => { filter.unfinished = e.target.checked ? '1' : ''; render(); } }), 'Include unfinished')),
            card(`${count(d.count, 'payment')}, ${euro(d.total_cents)} after refunds`, d.count > d.rows.length ? `Showing the latest ${d.rows.length}. Export to see all.` : null,
                table(['Date', 'Name', 'For', 'Paid by', '#Amount', 'Status', ''], d.rows.map((p) => [el('span', { cls: 'nowrap' }, longDay(p.paid_on || p.created_at.slice(0, 10))), p.person_id ? button(p.payer_name, () => openPerson(p.person_id), 'textlink') : p.payer_name, p.description, NAMES[p.method],
                    [euro(p.amount_cents), p.refunded_cents ? el('small', {}, `−${euro(p.refunded_cents)}`) : null], pill(...status[p.status]), ['paid', 'partly_refunded'].includes(p.status) && button('Refund', () => refundForm(p), 'small')]), 'No payments match.')),
        ];
    }

    /* ---------- Jerseys ---------- */
    async function jerseys() {
        const [orders, [item]] = await Promise.all([admin('GET', '/orders'), admin('GET', '/products')]);
        const open = orders.filter((o) => ['ordered', 'ready'].includes(o.status));
        const sizes = item.sizes.split(',').map((s) => [s, orders.filter((o) => o.status === 'ordered' && o.size === s).length]).filter(([, n]) => n);
        const STATUS = [['ordered', 'Paid, to order'], ['ready', 'Ready to collect'], ['delivered', 'Handed over']];
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Jerseys'), button('Copy list for the printer', act(() => copy(orders.filter((o) => o.status === 'ordered').map((o) => [o.size, o.print_name, o.print_number].filter(Boolean).join(', ')).join('\n') || 'No jerseys to order', 'Copied.'))),
                button('Price and sizes', () => openForm('Jersey', [...itemFields(item), { name: 'sizes', label: 'Sizes, with commas', value: item.sizes, full: true }], async (v) => { await admin('PUT', '/products/' + item.id, { ...v, active: v.active === 'yes' }); done('Jersey saved.'); }))),
            el('div', { cls: 'tiles' }, tile('Price', euro(item.price_cents), item.active ? 'On sale' : 'Hidden'), tile('To order', orders.filter((o) => o.status === 'ordered').length, sizes.map(([s, n]) => `${n} × ${s}`).join(', ') || 'Nothing waiting'), tile('Ready to collect', orders.filter((o) => o.status === 'ready').length), tile('Sold so far', orders.filter((o) => o.status !== 'cancelled').length)),
            card('Orders', open.length ? null : 'New orders appear here as soon as they are paid.', table(['Paid on', 'Name', 'Size', 'On the back', 'Status'], orders.map((o) => [longDay(o.paid_on), button(o.name, () => openPerson(o.person_id), 'textlink'), o.size, [o.print_name, o.print_number].filter(Boolean).join(' ') || 'Plain',
                o.status === 'cancelled' ? pill('Refunded', 'bad') : select({ 'aria-label': `Status of ${o.name}’s order`, onchange: async (e) => { try { await admin('PATCH', '/orders/' + o.id, { status: e.target.value }); done('Order updated.'); } catch (err) { toast(err.message); } } }, STATUS, o.status)]), 'No jersey orders yet.')),
        ];
    }
    const itemFields = (p = {}) => [{ name: 'name', label: 'Name', value: p.name, full: true }, { name: 'description', label: 'Description', value: p.description, full: true }, { name: 'price_cents', label: 'Price (€)', type: 'money', min: 1, value: p.price_cents }, { name: 'active', label: 'On sale', options: YESNO, value: p.active === 0 ? 'no' : 'yes' }];

    /* ---------- Expenses ---------- */
    const CATEGORIES = ['Pitch hire', 'Court hire', 'Equipment', 'Kit and T-shirts', 'Insurance', 'Events', 'Trophies', 'Travel', 'Other'];
    async function expenses() {
        const list = await admin('GET', '/expenses');
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Expenses'), button('Add expense', () => openForm('Add an expense', [{ name: 'spent_on', label: 'Date', type: 'date', value: todayIso(), max: todayIso() }, { name: 'category', label: 'Category', options: CATEGORIES.map((c) => [c, c]), value: 'Equipment' }, { name: 'description', label: 'Description', full: true }, { name: 'amount_cents', label: 'Amount (€)', type: 'money', min: 0.01 }],
                async (v) => { await admin('POST', '/expenses', v); done('Expense added.'); }, 'Add expense', 'Pitch costs are added for you when a game is charged.'), 'primary')),
            card('What the club has spent', null, table(['Date', 'Category', 'Description', '#Amount', ''], list.map((e) => [el('span', { cls: 'nowrap' }, longDay(e.spent_on)), e.category, e.description, euro(e.amount_cents),
                e.id.startsWith('pitch-') ? button('See game', () => openSession(e.session_id), 'small') : button('Delete', () => confirmForm('Delete this expense?', `${e.description}, ${euro(e.amount_cents)}`, 'Delete', async () => { await admin('DELETE', '/expenses/' + e.id); done('Expense deleted.'); }), 'small danger')]), 'No expenses yet.')),
        ];
    }

    /* ---------- Settings ---------- */
    async function settings() {
        const [plans, rules, staff, log] = await Promise.all(['/plans', '/settings', '/staff', '/audit'].map((p) => admin('GET', p)));
        const planForm = (p) => openForm(p ? p.name : 'Add a plan', itemFields(p), async (v) => { await admin(p ? 'PUT' : 'POST', p ? '/plans/' + p.id : '/plans', { ...v, active: v.active === 'yes' }); done('Plan saved.'); }, 'Save', 'Each plan lasts 12 months. Changes apply to new memberships.');
        const off = (h, text) => (h ? text : 'Off');
        const change = (title, fields) => button('Change', () => openForm(title, fields, async (v) => { await admin('PUT', '/settings', v); done('Settings saved.'); }), 'small');
        const number = (name, label, max, hint) => ({ name, label, type: 'number', min: 0, max, value: rules[name], hint, ...(name === 'fee_pct' ? { step: '0.01' } : {}) });
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Settings')),
            rules.sumup ? null : el('p', { cls: 'note' }, 'SumUp is not connected yet. Payments on this copy of the website are practice only.'),
            el('div', { cls: 'grid' },
                card('Paying for games', null, table(['Rule', 'Now', ''], [
                    ['Card fee added when sharing the pitch cost', `${rules.surcharge_pct}%`, change('Card fee', [number('surcharge_pct', 'Card fee (%)', 100)])],
                    ['Member discount', `${rules.discount_pct}%`, change('Member discount', [number('discount_pct', 'Discount (%)', 100)])],
                    ['Known players may join and pay later until they owe', euro(rules.owe_limit_cents), change('Pay-later limit', [{ name: 'owe_limit_cents', label: 'Limit (€)', type: 'money', max: 200, value: rules.owe_limit_cents, hint: '0 means everyone pays before they play. New players always pay first.' }])],
                    ['Charge players automatically after a game', off(rules.auto_charge_hours, `${rules.auto_charge_hours} hours after it ends`), change('Automatic charging', [number('auto_charge_hours', 'Hours after the game ends', 168, '0 turns it off, so you charge each game yourself.')])],
                    ['Players can cancel by themselves until', `${rules.cancel_hours} hours before`, change('Cancelling', [number('cancel_hours', 'Hours before the game', 168)])],
                    ['Show teams on the website', off(rules.teams_hours, `${rules.teams_hours} hours before the game`), change('Showing teams', [number('teams_hours', 'Hours before the game', 72, '0 waits until you or a manager choose Show on website.')])],
                    ['SumUp’s fee, for the reports', `${rules.fee_pct}%`, change('SumUp fee', [number('fee_pct', 'Fee (%)', 20, 'Find it in your SumUp account.')])]])),
                card('Managers', 'A manager can add players, mark attendance, set positions and make teams. They can’t see balances, payments or contact details.', table(['Name', 'Added', ''], staff.map((m) => [m.name, longDay(m.created_at.slice(0, 10)), button('Remove', () => confirmForm(`Remove ${m.name}?`, 'Their code stops working straight away.', 'Remove', async () => { await admin('DELETE', '/staff/' + m.id); done('Manager removed.'); }), 'small danger')]), 'No managers yet.'),
                    button('Add manager', () => openForm('Add a manager', [{ name: 'name', label: 'Name', full: true }], async (v) => {
                        const { code } = await admin('POST', '/staff', v);
                        render();
                        openPanel(false, el('h2', {}, `${v.name}’s sign-in code`), el('p', { cls: 'code' }, code), el('p', {}, 'Send it to them privately now. For safety it isn’t shown again; if it’s lost, remove them and add them again.'), el('div', { cls: 'actions' }, button('Copy', act(() => copy(`Your BASCI manager code: ${code}\nSign in at ${location.origin}/club-admin.html`, 'Copied.'))), button('Done', () => dialog.close(), 'primary')));
                    }, 'Create code'))),
                card('Membership plans', null, table(['Plan', '#12 months', 'On sale', ''], plans.map((p) => [p.name, euro(p.price_cents), p.active ? pill('Yes', 'good') : pill('No'), button('Change', () => planForm(p), 'small')])), button('Add plan', () => planForm())),
                card('Links', null, table(['Link', 'Address', ''], [['WhatsApp group', 'whatsapp'], ['Old SumUp football link', 'football_link'], ['Old SumUp jersey link', 'jersey_link']].map(([label, key]) => [label, el('a', { href: rules[key], target: '_blank', rel: 'noopener', cls: 'wrap' }, rules[key].replace('https://', '')), change(label, [{ name: key, label: 'Address', type: 'url', value: rules[key], full: true }])])))),
            card('Recent activity', 'The latest 100 changes', table(['When', 'Who', 'What', 'Details'], log.map((a) => [el('span', { cls: 'nowrap' }, stamp(a.at)), a.who, a.action, a.detail]))),
        ].filter(Boolean);
    }
    const stamp = (iso) => new Date(iso).toLocaleString('en-IE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Dublin' });

    /* ---------- Alerts ---------- */
    async function countAlerts() {
        if (!isAdmin()) return;
        try { const { unread } = await admin('GET', '/notifications'); $('alerts').replaceChildren('Alerts', unread ? el('b', {}, unread > 99 ? '99+' : unread) : ''); } catch { /* next time */ }
    }
    $('alerts').addEventListener('click', async () => {
        try {
            const { rows } = await admin('GET', '/notifications');
            const KIND = { ready: ['Book the pitch', 'warn'], new_player: ['New player', 'warn'], jersey: ['Jersey', 'good'], membership: ['Member', 'good'], problem: ['Check this', 'bad'], cancelled: ['Cancelled'], charged: ['Charged', 'good'] };
            openPanel(true, el('div', { cls: 'bar' }, el('h2', { style: 'margin-right:auto' }, 'Alerts'), button('Close', () => dialog.close(), 'small')),
                table(['When', '', 'What happened', ''], rows.map((n) => [el('span', { cls: 'nowrap' }, stamp(n.at)), pill(...(KIND[n.kind] || [n.kind])), n.is_read ? n.message : el('strong', {}, n.message), n.person_id ? button('Open', () => openPerson(n.person_id), 'small') : null]), 'Nothing yet. New players, jersey orders, games ready to confirm and problems appear here.'));
            await admin('POST', '/notifications/read');
            countAlerts();
        } catch (e) { toast(e.message); }
    });

    /* ---------- Navigation ---------- */
    const TABS = { overview: ['Overview', overview], sessions: ['Games and teams', sessions], people: ['Players', people], payments: ['Payments', payments], jerseys: ['Jerseys', jerseys], expenses: ['Expenses', expenses], settings: ['Settings', settings] };
    const allowed = () => (isAdmin() ? Object.keys(TABS) : ['sessions', 'people']);
    const current = () => { const [tab, id] = location.hash.slice(1).split('/'); return allowed().includes(tab) ? [tab, id] : [allowed()[0]]; };
    let ticket = 0;
    async function render() {
        const mine = ++ticket;
        const [tab, id] = current();
        for (const b of $('tabs').children) b.toggleAttribute('aria-current', b.dataset.tab === tab);
        view.classList.add('loading');
        try {
            const nodes = (await TABS[tab][1](id)).flat().filter(Boolean);
            if (mine === ticket) view.replaceChildren(...nodes);
        } catch (e) {
            if (mine === ticket) view.replaceChildren(el('p', { cls: 'card error', role: 'alert' }, e.message));
        } finally { if (mine === ticket) view.classList.remove('loading'); }
        countAlerts();
    }
    window.addEventListener('hashchange', () => { if (!$('app').hidden) { dialog.close(); render(); scrollTo(0, 0); } });
    async function start() {
        user = await api('GET', '/admin/me');
        $('who').textContent = isAdmin() ? '' : user.name;
        $('alerts').hidden = !isAdmin();
        $('tabs').replaceChildren(...allowed().map((k) => el('button', { type: 'button', 'data-tab': k, onclick: () => { if (location.hash === '#' + k) render(); else location.hash = k; } }, TABS[k][0])));
        $('login').hidden = true;
        $('app').hidden = false;
        render();
    }
    setInterval(() => { if (user && !$('app').hidden && !document.hidden) countAlerts(); }, 60000);
    start().catch(showLogin);
})();
