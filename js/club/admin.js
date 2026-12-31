(() => {
    'use strict';
    const { el, api, euro, day, time, pitch, map, gameLink, whatsapp, profile, face, birthday, GENDERS, SPORTS, MONTHS, POSITIONS } = window.Club;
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
    /** "1 of 10 signed up, 9 more players needed": where a game stands before it is confirmed. */
    const short = (n, s) => (n ? `${n} of ${s.min_players} signed up, ${count(s.min_players - n, s.event ? 'more person' : 'more player', s.event ? 'more people' : 'more players')} needed` : `No one signed up yet, ${count(s.min_players, s.event ? 'person' : 'player', s.event ? 'people' : 'players')} needed`);
    let user = null;
    const isAdmin = () => user.role === 'admin'; // the Super Admin; anyone else here is a Captain/Coach, who runs games and events
    /** What the Super Admin can switch on for a Captain/Coach login, on top of games and events. The server checks every one again. */
    const EXTRAS = { players: ['Players', 'See and change players’ contact details and profiles, and add players.'], money: ['Money', 'Balances, payments, costs, memberships, jerseys and reports. Charge games and add payments.'], website: ['Website', 'The notice, contact details, homepage words and the Our Team page.'] };
    const can = (extra) => isAdmin() || (user.can || []).includes(extra);
    /** A player's name, as a link to their page for logins that may open it. */
    const nameLink = (name, id) => (id && can('players') ? button(name, () => openPerson(id), 'textlink') : name);
    const admin = async (method, path, data) => {
        try { return await api(method, '/admin' + path, data ?? (method === 'POST' ? {} : undefined)); } catch (e) { if (e.status === 401) showLogin(); throw e; }
    };

    /* ---------- Sign in ---------- */
    function showLogin() { dialog.close(); $('app').hidden = true; $('login').hidden = false; }
    $('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        $('loginError').textContent = '';
        try {
            await api('POST', '/admin/login', Object.fromEntries(new FormData(e.target)));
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
            el('div', { cls: 'fields' }, (() => { const made = (list) => list.map((f) => {
                const attrs = { name: f.name, required: f.required !== false };
                const input = f.options ? select(attrs, f.options, f.value ?? f.options[0]?.[0])
                    : f.type === 'area' ? el('textarea', { ...attrs, rows: f.rows || 9, placeholder: f.placeholder }) : el('input', { ...attrs, type: ['money', 'number'].includes(f.type) ? 'number' : f.type || 'text', min: f.type === 'money' ? f.min ?? 0 : f.min, max: f.max, step: f.type === 'money' ? '0.01' : f.step, list: f.suggest ? `list-${f.name}` : null, autocomplete: f.type === 'password' ? 'new-password' : f.suggest ? 'off' : null, placeholder: f.placeholder });
                if (!f.options && f.value !== undefined && f.value !== null) input.value = f.type === 'money' ? (f.value / 100).toFixed(2) : f.value;
                inputs[f.name] = input;
                if (f.type === 'hidden') return input;
                return el('label', { cls: f.full ? 'full' : null }, f.label, input, f.suggest && el('datalist', { id: `list-${f.name}` }, f.suggest.map((v) => el('option', { value: v }))), f.hint && el('small', {}, f.hint));
            }); const rare = made(fields.filter((f) => f.more)); return [...made(fields.filter((f) => !f.more)), rare.length ? el('details', { cls: 'full more' }, el('summary', {}, 'More options'), el('div', { cls: 'fields' }, rare)) : null]; })()), extra && extra(inputs, read), error, el('div', { cls: 'actions' }, button('Cancel', () => dialog.close()), submit));
        // A problem inside the folded part has to be visible.
        form.addEventListener('invalid', (e) => { const d = e.target.closest('details'); if (d) d.open = true; }, true);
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
    /** Match reports, training plans and awards live in their own file (matchday-admin.js). */
    const MD = window.ClubMatchday({ el, admin, card, table, select, button, pill, act, toast, done, openForm, copy, count, day, time, dialog, render: () => render() });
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
            el('div', { cls: 'bar' }, el('h1', {}, 'Reports'), el('span', { cls: 'muted' }, `${longDay(d.from)} – ${longDay(d.to)}`), picker),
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
                card('Who owes the most', null, table(['Player', '#Owes', ''], b.top.map((x) => [x.name, euro(-x.balance), can('players') && button('Open', () => openPerson(x.id), 'small')]), 'Nobody owes anything.')),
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
        { name: 'title', label: 'Name of the game', value: s.title, full: true, placeholder: 'Saturday football' },
        { name: 'day', label: 'Date', type: 'date', value: s.starts_at?.slice(0, 10), full: true },
        { name: 'start', label: 'Starts', type: 'time', value: s.starts_at?.slice(11) }, { name: 'end', label: 'Ends', type: 'time', value: s.ends_at?.slice(11) },
        { name: 'venue', label: 'Place', value: s.venue, full: true, placeholder: 'Type a name, an Eircode, or paste a map link' },
        { name: 'price_cents', label: 'Price to join (€)', type: 'money', value: s.price_cents ?? 500, hint: '0 means free.' },
        { name: 'min_players', label: 'Players needed', type: 'number', min: 1, max: 200, value: s.min_players ?? 10, hint: 'You get an alert when this many have paid.' },
        { name: 'capacity', label: 'Maximum players', type: 'number', min: 1, max: 200, value: s.capacity || 20 },
        { name: 'pitch_cost_cents', label: 'Pitch cost (€)', type: 'money', value: s.pitch_cost_cents ?? 7000 },
        { name: 'pricing', label: 'How it’s priced', options: [['split', 'Share the pitch cost'], ['fixed', 'Same price for everyone']], value: s.pricing, full: true, more: true, hint: 'Sharing works like the spreadsheet: pitch cost plus card fee, divided by who played, less the member discount. The price above is what new players pay first.' },
        { name: 'sport', label: 'Sport', options: [['football', 'Football'], ['badminton', 'Badminton'], ['other', 'Other']], value: s.sport, more: true },
        { name: 'eircode', label: 'Eircode', value: s.eircode, required: false, placeholder: 'D02 AF30', more: true }, { name: 'map_url', label: 'Map link', value: s.map_url, required: false, placeholder: 'From Google Maps, Share', more: true, full: true },
        { name: 'lat', type: 'hidden', value: s.lat, required: false }, { name: 'lng', type: 'hidden', value: s.lng, required: false },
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
        list.after(box);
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
    const untimed = (s) => s.starts_at.endsWith('T00:00') && s.ends_at.endsWith('T23:59'); // imported games have no times
    const when = (s) => (untimed(s) ? '' : `${time(s.starts_at)}–${time(s.ends_at)}`);
    const openSession = (id) => { location.hash = `sessions/${id}`; };

    /* The club's two usual days. Times and prices come from the last game on that day, so they are typed once. */
    const USUAL = { 6: { title: 'Saturday football', venue: 'Coolmine Sports & Leisure Centre, Clonsilla' }, 3: { title: 'Wednesday practice', venue: 'Astropark Tallaght' } };
    const weekday = (d) => new Date(d.slice(0, 10) + 'T00:00:00Z').getUTCDay();
    async function addGame(dow = null, preset = {}, after = null) {
        const list = (await admin('GET', '/sessions')).filter((s) => s.source === 'web' && s.status !== 'cancelled' && !s.event);
        const last = list.find((s) => (dow === null ? true : weekday(s.moved_from || s.starts_at) === dow)) || {};
        const taken = new Set(list.map((s) => (s.moved_from || s.starts_at).slice(0, 10)));
        let on = '';
        if (dow !== null) { on = shift(todayIso(), (dow - weekday(todayIso()) + 7) % 7 || 7); while (taken.has(on)) on = shift(on, 7); }
        const base = { ...last, ...(dow === null ? { title: '', venue: '' } : last.id ? {} : USUAL[dow]), starts_at: on ? `${on}T${(last.starts_at || '').slice(11)}` : undefined, ends_at: on ? `${on}T${(last.ends_at || '').slice(11)}` : undefined, ...preset };
        if (base.venue !== last.venue) Object.assign(base, { eircode: null, map_url: null, lat: null, lng: null });
        gameForm('Add a game', [...sessionFields(base), { name: 'confirmed', label: 'Is the pitch booked?', options: [['no', 'Not yet, collect players first'], ['yes', 'Yes, the game is on']], full: true },
            { name: 'weeks', label: 'Repeat for (weeks)', type: 'number', min: 1, max: 26, value: 1, hint: '1 means just this date.', more: true }],
        async ({ confirmed, ...v }) => { await admin('POST', '/sessions', { ...sessionData(v), confirmed: confirmed === 'yes' }); if (after) await after(); done(confirmed === 'yes' ? 'Game added.' : 'Game added. Players can now register.'); }, 'Add game');
    }
    /* ---------- Events ---------- */
    const EVENTS = { tournament: 'Tournament', women: 'Women’s event', social: 'Meet and greet or social night', badminton: 'Badminton', cricket: 'Cricket', hike: 'Hike or trip', other: 'Something else' };
    const kindOf = (s) => s.event_label || EVENTS[s.event];
    const eventSport = (v) => (v.event === 'badminton' ? 'badminton' : v.event === 'tournament' ? v.sport || 'football' : 'other');
    const eventFields = (s = {}) => [
        { name: 'event', label: 'What kind of event?', options: Object.entries(EVENTS), value: s.event || 'tournament', full: true }, { name: 'event_label', label: 'What is it called?', value: s.event_label, required: false, full: true, placeholder: 'Quiz night, workshop, charity run…' }, { name: 'title', label: 'Name', value: s.title, full: true, placeholder: 'BASCI One Day Tournament' },
        { name: 'day', label: 'Date', type: 'date', value: s.starts_at?.slice(0, 10), full: true }, { name: 'start', label: 'Starts', type: 'time', value: s.starts_at?.slice(11) }, { name: 'end', label: 'Ends', type: 'time', value: s.ends_at?.slice(11) },
        { name: 'venue', label: 'Place', value: s.venue, full: true, placeholder: 'Type a name, an Eircode, or paste a map link' }, { name: 'price_cents', label: 'Price for each person (€)', type: 'money', value: s.price_cents ?? 0, hint: '0 means free. Everyone pays when they sign up. Members get their discount.' },
        { name: 'capacity', label: 'How many can come', type: 'number', min: 1, max: 200, value: s.capacity || 50 }, { name: 'about', label: 'What people should know (optional)', type: 'area', rows: 4, required: false, value: s.about, full: true, placeholder: 'Teams, food, what to bring…' },
        { name: 'min_players', label: 'People needed to go ahead', type: 'number', min: 1, max: 200, value: s.min_players ?? 1, more: true }, { name: 'pitch_cost_cents', label: 'What it costs the club (€)', type: 'money', value: s.pitch_cost_cents ?? 0, more: true, hint: 'Added to Costs after the event.' },
        { name: 'sport', label: 'For a tournament, the sport', options: [['football', 'Football'], ['badminton', 'Badminton'], ['other', 'Other']], value: s.sport || 'football', more: true },
        { name: 'eircode', label: 'Eircode', value: s.eircode, required: false, more: true }, { name: 'map_url', label: 'Map link', value: s.map_url, required: false, more: true, full: true }, { name: 'lat', type: 'hidden', value: s.lat, required: false }, { name: 'lng', type: 'hidden', value: s.lng, required: false },
    ];
    const eventData = (v) => sessionData({ ...v, sport: eventSport(v), pricing: 'fixed' });
    /** An event's own kind is only asked for when none of the usual ones fits. */
    const eventForm = (...args) => { const i = openForm(...args); placePicker(i); const label = i.event_label.closest('label'), sync = () => { label.hidden = i.event.value !== 'other'; }; i.event.addEventListener('change', sync); sync(); };
    const addEvent = (preset = {}, after = null) => eventForm('Add an event', [...eventFields(preset), { name: 'confirmed', label: 'Is it definitely happening?', options: [['yes', 'Yes, it’s on'], ['no', 'Not yet, see who signs up']], full: true }],
        async ({ confirmed, ...v }) => { await admin('POST', '/sessions', { ...eventData(v), confirmed: confirmed === 'yes' }); if (after) await after(); done('Event added. It’s on the homepage until it’s over.'); }, 'Add event', 'It’s highlighted on the website from now until it ends, and people sign up and pay there.');
    const got = (s) => (s.expected_cents ? `${euro(s.collected_cents)} of ${euro(s.expected_cents)}` : s.price_cents ? euro(0) : 'Free');
    async function events() {
        const list = (await admin('GET', '/sessions')).filter((s) => s.event);
        const next = list.filter((s) => s.status !== 'cancelled' && s.starts_at.slice(0, 10) >= todayIso()).reverse(), past = list.filter((s) => !next.includes(s));
        const sum = (k, l = list) => l.reduce((n, s) => n + (s[k] || 0), 0);
        const eventCard = (s) => el('article', { cls: 'game' }, el('div', {}, el('small', { cls: 'muted' }, kindOf(s)), el('h3', {}, s.title), el('p', {}, `${day(s.starts_at, { weekday: 'long', day: 'numeric', month: 'short' })}, ${when(s)}`), el('small', { cls: 'muted' }, s.venue)),
            el('p', {}, el('b', {}, `${s.players} of ${s.capacity} places taken`), s.confirmed_at ? null : `, ${s.min_players} needed`), !can('money') ? el('p', {}, s.price_cents ? `${euro(s.price_cents)} each` : 'Free event') : s.price_cents ? el('div', {}, el('p', {}, 'Collected ', el('b', {}, got(s))), el('div', { cls: 'meter', 'aria-hidden': 'true' }, el('i', { style: `width:${s.expected_cents ? Math.round(s.collected_cents / s.expected_cents * 100) : 0}%` }))) : el('p', {}, 'Free event'), el('div', { cls: 'bar' }, button('Open', () => openSession(s.id), 'primary'), s.status === 'open' ? whatsapp(invite(s), 'Share', 'button') : null));
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Events'), button('Ask who’s free', askForm), button('+ Event', () => addEvent(), 'primary')),
            el('div', { cls: 'tiles' }, tile('Coming up', next.length), can('money') ? tile('Collected for these', euro(sum('collected_cents', next)), `${euro(sum('expected_cents', next) - sum('collected_cents', next))} still to come in`) : null, tile('People signed up', sum('players', next))),
            card('Coming up', null, next.length ? el('div', { cls: 'games' }, next.map(eventCard)) : el('p', { cls: 'empty' }, 'No events planned. Add a tournament, a social night or anything else, and people sign up and pay on the website.')),
            past.length ? card('Past and cancelled', null, table(['Date', 'Event', 'Type', '#People', ...(can('money') ? ['#Collected', '#Costs', '#Left'] : ['']), ''], past.map((s) => [longDay(s.starts_at.slice(0, 10)), button(s.title, () => openSession(s.id), 'textlink'), kindOf(s), s.players, ...(!can('money') ? [s.status === 'cancelled' ? pill('Cancelled', 'bad') : ''] : [s.status === 'cancelled' ? pill('Cancelled', 'bad') : euro(s.collected_cents), euro(s.cost_cents), s.status === 'cancelled' ? '–' : euro(s.collected_cents - s.cost_cents)]), button('Open', () => openSession(s.id), 'small')]))) : null,
        ];
    }
    /* ---------- The games that add themselves every week ---------- */
    const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const weeklyForm = (w) => gameForm(`Every ${WEEKDAYS[w.weekday]}`, [
        { name: 'starts', label: 'Starts', type: 'time', value: w.starts }, { name: 'ends', label: 'Ends', type: 'time', value: w.ends },
        { name: 'venue', label: 'Usual place', value: w.venue, full: true, placeholder: 'Type a name, an Eircode, or paste a map link' },
        { name: 'price_cents', label: 'Price for each player (€)', type: 'money', value: w.price_cents, hint: 'Paid when signing up. The real share is worked out after the game.' }, { name: 'pitch_cost_cents', label: 'Pitch cost (€)', type: 'money', value: w.pitch_cost_cents },
        { name: 'min_players', label: 'Players needed to go ahead', type: 'number', min: 1, max: 200, value: w.min_players }, { name: 'capacity', label: 'Most players', type: 'number', min: 1, max: 200, value: w.capacity },
        { name: 'active', label: 'Add this game every week?', options: [['yes', 'Yes, by itself'], ['no', 'No, stop adding it']], value: w.active ? 'yes' : 'no', full: true },
        { name: 'training', label: 'What is it?', options: [['no', 'A game: teams and a match report'], ['yes', 'A coached practice: with a plan of drills']], value: w.training ? 'yes' : 'no', full: true },
        { name: 'title', label: 'Name', value: w.title, full: true, more: true }, { name: 'weeks', label: 'Weeks ahead on the website', type: 'number', min: 1, max: 8, value: w.weeks, more: true },
        { name: 'eircode', label: 'Eircode', value: w.eircode, required: false, more: true }, { name: 'map_url', label: 'Map link', value: w.map_url, required: false, more: true, full: true }, { name: 'lat', type: 'hidden', value: w.lat, required: false }, { name: 'lng', type: 'hidden', value: w.lng, required: false }],
    async (v) => {
        const r = await admin('PUT', '/weekly/' + w.weekday, { ...v, active: v.active === 'yes', training: v.training === 'yes', min_players: Number(v.min_players), capacity: Number(v.capacity), weeks: Number(v.weeks), lat: v.lat ? Number(v.lat) : null, lng: v.lng ? Number(v.lng) : null });
        const kept = r.kept ? ` ${count(r.kept, 'game')} that people joined or someone changed ${r.kept === 1 ? 'stays' : 'stay'} as ${r.kept === 1 ? 'it is' : 'they are'}.` : '';
        done(v.active === 'yes' ? `Saved. ${WEEKDAYS[w.weekday]}s are on the website for the next ${count(Number(v.weeks), 'week')}.${kept}` : `Stopped. No more ${WEEKDAYS[w.weekday]} games are added.${kept}`);
    }, 'Save', 'This is the usual game. To change just one week, open that game and press Move or Edit.');
    const weeklyCard = (weekly) => card('Every week', 'These games go on the website by themselves. Move or cancel any single week from its own page.', table(['When', 'Place and price', ''], weekly.map((w) => [
        [el('strong', {}, WEEKDAYS[w.weekday]), el('small', { cls: 'nowrap' }, w.starts ? `${w.starts}–${w.ends}` : ''), !w.active ? pill('Off') : w.starts ? pill('On', 'good') : pill('Time needed', 'warn')],
        [w.venue, el('small', {}, `${euro(w.price_cents)} a player, pitch ${euro(w.pitch_cost_cents)}, ${w.min_players} to ${w.capacity} players`)],
        button(w.starts ? 'Change' : 'Set the time', () => weeklyForm(w), w.starts ? 'small' : 'small primary')])));

    const addButtons = () => el('div', { cls: 'bar' }, button('+ Event', () => addEvent(), 'primary'), button('+ Extra game', act(() => addGame())), can('money') && button('+ Member', act(() => memberForm())), button('Ask who’s free', askForm));

    /* ---------- Who's free? ---------- */
    const pollDay = (d) => `${day(d, { weekday: 'short', day: 'numeric', month: 'short' })}${d.length > 10 ? `, ${time(d)}` : ''}`;
    function askForm() {
        const more = (n, need = false) => [{ name: `d${n}`, label: `Date ${n}${need ? '' : ' (optional)'}`, type: 'date', required: need, min: todayIso() }, { name: `t${n}`, label: 'Time (if you know it)', type: 'time', required: false }];
        openForm('Ask who’s free', [{ name: 'title', label: 'What is it?', full: true, placeholder: 'Tournament in Cork' }, { name: 'kind', label: 'Type', options: [['tournament', 'Tournament'], ['football', 'Football'], ['badminton', 'Badminton'], ['other', 'Something else']] },
            { name: 'venue', label: 'Place (optional)', required: false }, ...more(1, true), ...more(2), ...more(3), ...more(4).map((f) => ({ ...f, more: true })), ...more(5).map((f) => ({ ...f, more: true })),
            { name: 'note', label: 'Message (optional)', required: false, full: true, placeholder: 'We need 12 players and two keepers' }],
        async (v) => {
            const dates = [1, 2, 3, 4, 5].filter((n) => v[`d${n}`]).map((n) => `${v[`d${n}`]}${v[`t${n}`] ? `T${v[`t${n}`]}` : ''}`);
            await admin('POST', '/polls', { title: v.title, kind: v.kind, venue: v.venue, note: v.note, dates }); done('It’s on the website. Copy the message to tell the group.');
        }, 'Put it on the website', 'Players say if they’re free, maybe or can’t. Nobody pays. You see who, visitors only see how many.');
    }
    function pollCards(list) {
        return list.filter((p) => p.dates.some((d) => d.starts_at.slice(0, 10) >= todayIso())).map((p) => {
            const names = (d, a) => d.people.filter((x) => x.answer === a).map((x) => x.name).join(', ');
            const best = Math.max(0, ...p.dates.map((d) => d.yes));
            const message = [`Are you free for ${p.title}?`, p.venue, p.note, ...p.dates.map((d) => `- ${pollDay(d.starts_at)}`), `Tell us here: ${location.origin}/pages/play.html#polls`].filter(Boolean).join('\n');
            return card(`Who’s free: ${p.title}`, [p.venue, p.note].filter(Boolean).join(' · ') || null,
                el('div', { cls: 'free' }, p.dates.map((d) => el('div', { cls: 'free__date' }, el('div', {}, el('strong', {}, pollDay(d.starts_at)), d.yes && d.yes === best ? pill('Most free', 'good') : null,
                    el('p', {}, el('b', {}, `${d.yes} free`), `, ${d.maybe} maybe, ${d.no} can’t`), names(d, 'yes') ? el('small', {}, `Free: ${names(d, 'yes')}`) : null, names(d, 'maybe') ? el('small', {}, `Maybe: ${names(d, 'maybe')}`) : null),
                p.status === 'open' && button(p.kind === 'football' ? 'Make this a game' : 'Make this an event', act(() => (p.kind === 'football' ? addGame : (_, ...a) => addEvent(...a))(null, { title: p.title, venue: p.venue || '', event: p.kind === 'football' ? undefined : p.kind, starts_at: d.starts_at.padEnd(11, 'T'), ends_at: d.starts_at.slice(0, 10) + 'T' }, () => admin('PATCH', `/polls/${p.id}`, { status: 'closed' }))), 'small')))),
                el('div', { cls: 'bar' }, p.status === 'closed' ? pill('Closed') : [whatsapp(message, 'Share on WhatsApp', 'button'), button('Copy message', act(() => copy(message, 'Copied. Paste it into WhatsApp.')))],
                    button(p.status === 'open' ? 'Stop asking' : 'Ask again', act(async () => { await admin('PATCH', `/polls/${p.id}`, { status: p.status === 'open' ? 'closed' : 'open' }); render(); })),
                    button('Delete', () => confirmForm(`Delete “${p.title}”?`, 'The question and everyone’s answers are deleted. This can’t be undone.', 'Delete', async () => { await admin('DELETE', `/polls/${p.id}`); done('Deleted.'); }), 'danger')));
        });
    }

    /* ---------- Home: what needs doing ---------- */
    async function home() {
        const [list, asks, weekly, alerts] = await Promise.all([admin('GET', '/sessions'), admin('GET', '/polls'), admin('GET', '/weekly'), isAdmin() ? admin('GET', '/notifications') : { unread: 0, rows: [] }]);
        const web = list.filter((s) => s.source === 'web' && s.status !== 'cancelled');
        const next = web.filter((s) => s.starts_at.slice(0, 10) >= todayIso()).reverse();
        const job = (text, label, run) => el('li', {}, el('span', {}, text), button(label, run, 'primary'));
        const jobs = [
            ...weekly.filter((w) => w.active && !w.starts).map((w) => job(`What time is ${w.title}? Once it’s set, the game goes on the website every week by itself.`, 'Set the time', () => weeklyForm(w))),
            ...next.filter((s) => !s.confirmed_at && s.players >= s.min_players).map((s) => job(`${s.title}, ${day(s.starts_at)} has ${count(s.players, 'player')}. ${s.event ? 'Confirm it' : 'Book the pitch and confirm it'}.`, 'Open game', () => openSession(s.id))),
            ...web.filter((s) => can('money') && !s.settled_at && s.settle_note === 'hold' && s.starts_at.slice(0, 10) <= todayIso()).map((s) => job(`${s.title}, ${day(s.starts_at)} hasn’t been charged.`, 'Open game', () => openSession(s.id))),
            ...MD.reportDue(web, todayIso()).slice(0, 3).map((s) => job(`${s.title}, ${day(s.starts_at)} has no match report yet. Choose the player of the match and give out the stars.`, 'Write report', () => openSession(s.id))),
            alerts.unread ? job(`${count(alerts.unread, 'new alert')}: ${alerts.rows[0].message}`, 'See alerts', () => $('alerts').click()) : null,
        ].filter(Boolean);
        const game = (s) => {
            const bar = !s.confirmed_at;
            return el('article', { cls: 'game' }, el('div', {}, el('h3', {}, s.title), el('p', {}, `${day(s.starts_at, { weekday: 'long', day: 'numeric', month: 'short' })}, ${when(s)}`), el('small', { cls: 'muted' }, s.venue)),
                el('div', {}, bar ? pill(s.players >= s.min_players ? 'Ready to confirm' : 'Collecting players', s.players >= s.min_players ? 'warn' : '') : pill('Confirmed', 'good'), s.moved_from ? pill('Moved') : null),
                el('p', {}, el('b', {}, bar ? (s.players >= s.min_players ? `${count(s.players, s.event ? 'person' : 'player', s.event ? 'people' : 'players')} signed up, ${s.min_players} needed` : short(s.players, s)) : `${s.players} of ${s.capacity} places taken`), s.held ? `, ${s.held} paying now` : ''),
                el('div', { cls: 'meter', 'aria-hidden': 'true' }, el('i', { style: `width:${Math.min(100, Math.round(s.players / (bar ? s.min_players : s.capacity) * 100))}%` })),
                el('div', { cls: 'bar' }, button('Open', () => openSession(s.id), 'primary'), button('Move', () => moveForm(s)), s.status === 'open' ? whatsapp(invite(s), 'Share', 'button') : null));
        };
        return [
            el('div', { cls: 'bar' }, el('h1', {}, isAdmin() ? 'What needs doing' : `Hello ${user.name}`)),
            el('section', { cls: 'card' }, jobs.length ? el('ul', { cls: 'jobs' }, jobs) : el('p', {}, 'Nothing needs you right now.')),
            card('Add something', null, addButtons()),
            card('Next games and events', null, next.length ? el('div', { cls: 'games' }, next.slice(0, 6).map(game)) : el('p', { cls: 'empty' }, 'No games yet. Add one above and it appears on the website.')),
            await MD.awardsCard(),
            pollCards(asks.filter((p) => p.status === 'open')),
        ].flat().filter(Boolean);
    }
    async function sessions(id) {
        if (id) return manage(id);
        const [list, asks, weekly] = await Promise.all([admin('GET', '/sessions'), admin('GET', '/polls'), admin('GET', '/weekly')]);
        const now = todayIso();
        const state = (s) => (s.status === 'cancelled' ? pill('Cancelled', 'bad') : s.settled_at ? pill('Charged', 'good') : s.starts_at.slice(0, 10) < now ? pill('Not charged yet', 'warn') : !s.confirmed_at ? (s.players >= s.min_players ? pill('Ready to confirm', 'warn') : pill(`${s.min_players - s.players} ${s.players ? 'more ' : ''}needed`)) : s.status === 'open' ? pill('Confirmed', 'good') : pill('Closed', 'warn'));
        const row = (s) => [[el('strong', { cls: 'nowrap' }, day(s.starts_at)), el('small', { cls: 'nowrap' }, when(s))], [button(s.title, () => openSession(s.id), 'textlink'), el('small', {}, s.venue), s.training ? pill('Training') : null, s.report_at ? pill('Report on website', 'good') : null],
            s.source === 'sheet' ? s.players : `${s.players}/${s.capacity}${s.held ? ` +${s.held} paying` : ''}`, ...(can('money') ? [s.settled_at ? euro(s.charged_cents) : '–', s.cost_cents ? euro(s.cost_cents) : '–'] : []), state(s), el('div', { cls: 'bar' }, button('Open', () => openSession(s.id), 'small'), s.source === 'web' && s.status === 'open' && !s.settled_at && s.starts_at.slice(0, 10) >= now ? button('Move', () => moveForm(s), 'small') : null)];
        const heads = ['When', 'Game', '#Players', ...(can('money') ? ['#Charged', '#Costs'] : []), 'Status', ''];
        const next = list.filter((s) => s.starts_at.slice(0, 10) >= now).reverse();
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Games'), addButtons()),
            pollCards(asks),
            weeklyCard(weekly),
            card('Coming up', null, table(heads, next.map(row), 'No games planned. Set the weekly times above, or add an extra game.')),
            card('Past games', null, table(heads, list.filter((s) => s.starts_at.slice(0, 10) < now).map(row))),
        ];
    }

    async function manage(id) {
        const s = await admin('GET', '/sessions/' + id);
        const update = (over) => admin('PUT', '/sessions/' + id, { ...Object.fromEntries(['sport', 'title', 'starts_at', 'ends_at', 'venue', 'eircode', 'lat', 'lng', 'map_url', 'pricing', 'price_cents', 'pitch_cost_cents', 'capacity', 'min_players', 'status', 'event', 'event_label', 'about'].map((k) => [k, s[k]])), ...over });
        const confirmed = s.roster.filter((r) => r.status === 'confirmed');
        const past = s.starts_at.slice(0, 10) <= todayIso();
        const editable = !s.settled_at && s.status !== 'cancelled';
        const attended = (r) => select({ 'aria-label': `Attendance for ${r.name}`, disabled: !!s.settled_at, onchange: async (e) => { try { await admin('PATCH', '/bookings/' + r.id, { attended: { '': null, 1: true, 0: false }[e.target.value] }); toast('Attendance saved.'); } catch (err) { toast(err.message); } } }, [['', 'Not marked'], ['1', 'Played'], ['0', 'No-show']], r.attended === null ? '' : String(r.attended));
        const position = (r) => positionSelect({ id: r.person_id, name: r.name, position: r.position }, render);
        const money = can('money'), refunds = isAdmin(); // giving money back stays with the Super Admin
        if (s.event) for (const b of $('tabs').children) b.toggleAttribute('aria-current', b.dataset.tab === 'events');
        const waiting = !s.confirmed_at && editable && s.source === 'web';
        const shareable = editable && s.source === 'web' && s.status === 'open' && s.starts_at.slice(0, 10) >= todayIso();
        const enough = confirmed.length >= s.min_players;
        // Players aren't told automatically, so there is a message to send to the group.
        const message = () => invite(s, confirmed.length);
        const usable = s.source === 'web' && s.status !== 'cancelled';
        const [reportBox, planBox] = await Promise.all([usable && confirmed.length >= 2 ? MD.reportCard(s) : null, usable && s.sport === 'football' && !s.event && s.starts_at.slice(0, 10) >= todayIso() ? MD.planCard(s) : null]);
        const confirmGame = () => openForm('Confirm this game', [{ name: 'pitch_cost_cents', label: 'What the pitch costs (€)', type: 'money', value: s.pitch_cost_cents, full: true }],
            async (v) => { await admin('POST', `/sessions/${id}/confirm`, v); done('Game confirmed. Copy the message to tell the group.'); }, 'Confirm game',
            `${count(confirmed.length, 'player')} signed up, ${s.min_players} needed. Confirm once the pitch is booked: the website then shows the game is on.`);
        return [
            el('div', { cls: 'bar' }, button(s.event ? '← All events' : '← All games', () => { location.hash = s.event ? 'events' : 'sessions'; }, 'small'), el('h1', {}, `${s.title}, ${day(s.starts_at)}`)),
            el('p', { cls: 'muted' }, [when(s), [s.venue, s.eircode].filter(Boolean).join(', '), s.source === 'sheet' ? count(s.players, 'player') : `${confirmed.length} of ${s.capacity} places`, money && (s.settled_at ? `${euro(s.charged_cents)} charged` : s.pricing === 'split' ? `${euro(s.pitch_cost_cents)} pitch cost to share` : `${euro(s.price_cents)} each`), s.moved_from && `moved from ${day(s.moved_from)}, ${time(s.moved_from)}`, s.note].filter(Boolean).join(' · '), s.source === 'sheet' ? null : [' · ', el('a', { href: s.where.directions, target: '_blank', rel: 'noopener' }, s.where.exact ? 'Directions' : 'Find on Google Maps')]),
            money && s.event && s.status !== 'cancelled' && s.price_cents ? collection(s) : null,
            waiting ? el('p', { cls: `game-stage ${enough ? 'is-ready' : ''}` }, el('strong', {}, enough ? (s.event ? 'Enough people. ' : 'Enough players. ') : `${short(confirmed.length, s)}. `), enough ? `Book the ${s.event ? 'place, then confirm the event' : 'pitch, then confirm the game'}.` : 'Players can register and pay on the website. You’ll get an alert when there are enough.') : null,
            shareable ? el('p', { cls: 'muted' }, 'The link opens this ', s.event ? 'event' : 'game', ' ready to sign up', s.price_cents ? ' and pay. Payments are recorded here by themselves' : '', ': ', el('a', { href: gameLink(s), target: '_blank', rel: 'noopener' }, gameLink(s).replace(/^https?:\/\//, ''))) : null,
            el('div', { cls: 'bar' },
                waiting && button(s.event ? 'Confirm event' : 'Confirm game', confirmGame, enough ? 'primary' : ''),
                money && editable && !waiting && past && button(s.event ? 'Close the accounts' : 'Charge players', () => chargeForm(s), s.event ? '' : 'primary'),
                shareable && whatsapp(message(), 'Share on WhatsApp', `button ${waiting && enough ? '' : 'primary'}`),
                shareable && button(s.price_cents ? 'Copy payment link' : 'Copy link', act(() => copy(gameLink(s), 'Link copied.'))),
                editable && button(s.event ? 'Add people' : 'Add players', () => addPlayers(s)),
                editable && s.source === 'web' && button('Move to another day', () => moveForm(s)),
                editable && s.source === 'web' && !past && button('Change price', () => openForm('Change price', [{ name: 'price_cents', label: 'Price for each person (€)', type: 'money', value: s.price_cents, full: true, hint: '0 means free.' }, ...(s.event ? [] : [{ name: 'pitch_cost_cents', label: 'Pitch cost (€)', type: 'money', value: s.pitch_cost_cents, full: true }])], async (v) => { await update(v); done('Price changed. The website shows it now.'); }, 'Save', s.players || s.held ? 'People already signed up keep the price they signed up for until the game is charged.' : 'For this one only. To change every week, go to Games, Every week.'))),
            el('details', { cls: 'more' }, el('summary', {}, s.event ? 'More for this event' : 'More for this game'), el('div', { cls: 'bar' },
                shareable && button('Copy message', act(() => copy(message(), 'Copied. Paste it anywhere.'))),
                past && button('Place, times and note', () => recordForm(s)),
                editable && button(s.event ? 'Edit event' : 'Edit game', () => (s.event ? eventForm : gameForm)(s.event ? 'Edit event' : 'Edit game', s.event ? eventFields(s) : sessionFields(s), async (v) => { await update(s.event ? eventData(v) : sessionData(v)); done('Saved.'); })),
                button('Copy player list', act(() => copy([`${s.title}, ${day(s.starts_at)} ${when(s)}`, [s.venue, s.eircode].filter(Boolean).join(', '), ...(s.where.exact ? [`Directions: ${s.where.directions}`] : []), ...confirmed.map((r, i) => `${i + 1}. ${r.name}`)].join('\n'), 'Copied. Paste it into WhatsApp.'))),
                editable && s.status === 'open' && button('Close booking', act(async () => { await update({ status: 'closed' }); done('Booking closed.'); })),
                editable && s.status === 'closed' && button('Reopen booking', act(async () => { await update({ status: 'open' }); done('Booking open.'); })),
                editable && !waiting && !past && s.source === 'web' && button('Pitch not booked after all', () => confirmForm('Go back to collecting players?', 'The website will show that the game isn’t confirmed yet. Players stay signed up.', 'Go back', async () => { await admin('POST', `/sessions/${id}/confirm`, { confirmed: false }); done('Back to collecting players.'); })),
                money && s.settled_at && button('Undo charge', () => confirmForm('Undo this charge?', 'Everyone’s balance goes back to what it was before this game, so you can fix the player list or cost and charge again.', 'Undo charge', async () => { await admin('POST', `/sessions/${id}/unsettle`); done('Charge undone.'); })),
                editable && button(s.event ? 'Cancel event' : 'Cancel game', () => confirmForm(s.event ? 'Cancel this event?' : 'Cancel this game?', `It disappears from the website and nobody is charged. Money already paid stays on each person’s balance${refunds ? ', and on the next screen you can refund everyone or just some' : '. The Super Admin gets an alert and can refund it'}. Players are not told automatically.`, s.event ? 'Cancel event' : 'Cancel game', async () => { await update({ status: 'cancelled' }); done(refunds ? 'Cancelled. You can refund people below.' : 'Cancelled.'); }), 'danger'))),
            refunds && s.status === 'cancelled' ? refundCard(s) : null,
            s.source === 'web' && s.status !== 'cancelled' ? gameCosts(s) : null,
            reportBox,
            confirmed.length >= 2 && s.sport === 'football' && s.source === 'web' && s.status !== 'cancelled' ? teamEditor(s, confirmed) : null,
            planBox,
            card(s.event ? 'People' : 'Players', null, table([s.event ? 'Person' : 'Player', 'Position', ...(money ? ['#Balance', s.settled_at ? '#Charged' : '#Expected'] : []), 'Attendance', ''], s.roster.map((r) => [
                [nameLink(r.name, r.person_id), r.is_new ? pill('New', 'warn') : null, r.free ? pill('Free place') : null], position(r), ...(money ? [balance(r.balance), s.settled_at ? (r.charged_cents ? euro(r.charged_cents) : '–') : euro(r.price_cents)] : []),
                r.status === 'confirmed' ? attended(r) : pill('Paying now', 'warn'),
                r.status === 'confirmed' && editable && button('Remove', () => removeForm(s, r), 'small danger')]), 'Nobody has joined yet.')),
        ].filter(Boolean);
    }

    /** The message for the WhatsApp group: what, when, where, how it stands, and the link to sign up and pay. */
    function invite(s, n = s.players) {
        const waiting = !s.confirmed_at, link = gameLink(s);
        return [s.moved_from ? `NEW TIME: ${s.title}` : s.event ? s.title : waiting ? `Who’s in for ${s.title}?` : `${s.title} is ON!`, `${day(s.starts_at, { weekday: 'long', day: 'numeric', month: 'long' })}, ${when(s)}`, [s.venue, s.eircode].filter(Boolean).join(', '), s.event && s.about,
            waiting ? (n >= s.min_players ? `${count(n, s.event ? 'person' : 'player', s.event ? 'people' : 'players')} signed up, so we’re booking ${s.event ? 'it' : 'the pitch'}.` : `${n ? `${n} signed up so far, ` : ''}${count(s.min_players - n, s.event ? `${n ? 'more ' : ''}person` : `${n ? 'more ' : ''}player`, s.event ? `${n ? 'more ' : ''}people` : `${n ? 'more ' : ''}players`)} needed.${s.event ? '' : ' We book the pitch once we have enough.'}`) : `${s.event ? '' : 'The pitch is booked. '}${n} of ${s.capacity} places taken.`,
            `${s.price_cents ? `Sign up and pay ${s.pricing === 'split' ? 'about ' : ''}${euro(s.price_cents)}` : 'Sign up, it’s free'}: ${link}`].filter(Boolean).join('\n');
    }
    const recordForm = (s) => openForm('Place, times and note', [{ name: 'venue', label: 'Where it was played', value: s.venue === 'Not recorded' ? '' : s.venue, full: true }, { name: 'start', label: 'Pitch booked from', type: 'time', value: untimed(s) ? '' : s.starts_at.slice(11) }, { name: 'end', label: 'Until', type: 'time', value: untimed(s) ? '' : s.ends_at.slice(11) }, { name: 'note', label: 'Result or note (optional)', required: false, value: s.note, full: true }],
        async (v) => { await admin('PATCH', `/sessions/${s.id}/record`, v); done('Saved in the game log.'); }, 'Save', 'This corrects the game log. Nobody’s balance changes.');
    function removeForm(s, r) {
        const back = isAdmin() && r.refundable_cents > 0;
        openForm(`Remove ${r.name}?`, back ? [{ name: 'money', label: `They paid ${euro(r.paid_cents)} for this`, options: [['keep', 'Keep it on their balance'], ['refund', `Refund ${euro(r.refundable_cents)}`]], full: true }] : [], async (v) => {
            await admin('PATCH', '/bookings/' + r.id, { remove: true });
            let note = `${r.name} removed.`;
            if (v.money === 'refund') { try { const x = await admin('POST', `/payments/${r.payment_id}/refund`, { amount_cents: r.refundable_cents }); note = x.warning || `${r.name} removed and refunded.`; } catch (e) { note = `${r.name} removed, but the refund didn’t go through: ${e.message}`; } }
            done(note);
        }, 'Remove', back ? `This frees the place. ${r.method === 'sumup' ? 'A refund goes back to their card and can’t be undone.' : 'A refund here is only a record: return the money yourself.'}` : 'This frees the place. Anything they paid stays on their balance.', { danger: true });
    }
    /** What an event has brought in so far, and who still has to pay. */
    function collection(s) {
        const paying = s.roster.filter((r) => r.status === 'confirmed' && !r.free && r.attended !== 0), due = paying.filter((r) => r.owing_cents > 0);
        return card('Collected so far', null, el('div', { cls: 'tiles' }, tile('Collected', euro(s.collected_cents), `of ${euro(s.expected_cents)}`), tile('Paid', paying.length - due.length, count(paying.length, 'person', 'people')), tile('Still to pay', euro(s.expected_cents - s.collected_cents), due.length ? count(due.length, 'person', 'people') : 'Nobody'), tile(s.collected_cents < (s.cost_cents || s.pitch_cost_cents) ? 'Short of its costs by' : 'Left after costs', euro(Math.abs(s.collected_cents - (s.cost_cents || s.pitch_cost_cents))), `Costs ${euro(s.cost_cents || s.pitch_cost_cents)}`)),
            due.length ? table(['Still to pay', '#Amount', ''], due.map((r) => [r.name, euro(r.owing_cents), button('Add their payment', () => paymentForm({ id: r.person_id, name: r.name, balance: -r.owing_cents }), 'small')])) : null);
    }
    /** Everyone who paid online for a cancelled game. Refund all of them, the ones ticked, or a single person. */
    function refundCard(s) {
        const due = s.roster.filter((r) => r.refundable_cents > 0);
        const back = s.roster.filter((r) => r.refunded_cents > 0);
        const picked = new Set(due.map((r) => r.id));
        const all = () => due.filter((r) => picked.has(r.id));
        const total = (list) => list.reduce((n, r) => n + r.refundable_cents, 0);
        const run = (list) => async () => {
            const failed = [];
            for (const [i, r] of list.entries()) {
                toast(`Refunding ${i + 1} of ${list.length}…`);
                try { const x = await admin('POST', `/payments/${r.payment_id}/refund`, { amount_cents: r.refundable_cents }); if (x.warning) failed.push(`${r.name}: ${x.warning}`); } catch (e) { failed.push(`${r.name}: ${e.message}`); }
            }
            done(`${count(list.length - failed.length, 'person', 'people')} refunded.`);
            if (failed.length) openPanel(false, el('h2', {}, 'Check these refunds'), el('ul', {}, failed.map((x) => el('li', {}, x))), el('div', { cls: 'actions' }, button('Close', () => dialog.close(), 'primary')));
        };
        const check = () => {
            const list = all(), byHand = list.filter((r) => r.method !== 'sumup' && r.method !== 'demo').length;
            confirmForm(`Refund ${count(list.length, 'person', 'people')}, ${euro(total(list))} in total?`, `Card payments go back to each person’s card and this can’t be undone.${byHand ? ` ${count(byHand, 'payment')} came by cash or bank: return that money yourself.` : ''} If someone owes the club for something else, that is kept back.`, `Refund ${euro(total(list))}`, run(list));
        };
        const go = button('', check, 'primary');
        const label = () => { const list = all(); go.textContent = list.length === due.length ? `Refund everyone, ${euro(total(list))}` : `Refund the ${list.length} ticked, ${euro(total(list))}`; go.disabled = !list.length; };
        if (due.length) label();
        return card('Give the money back', due.length ? 'It is on people’s balances now. Refund everyone, untick anyone who wants to keep it for next time, or refund one person.' : back.length ? 'Everyone who paid online has been refunded.' : 'Nobody has money to get back here.',
            due.length || back.length ? table(['', 'Name', '#Paid', '#To give back', ''], [...new Set([...due, ...back])].map((r) => [r.refundable_cents ? el('input', { type: 'checkbox', checked: true, 'aria-label': `Refund ${r.name}`, onchange: (e) => { if (e.target.checked) picked.add(r.id); else picked.delete(r.id); label(); } }) : '', r.name, euro(r.paid_cents), r.refundable_cents ? euro(r.refundable_cents) : pill('Refunded', 'good'),
                r.refundable_cents ? button('Refund', () => refundForm({ id: r.payment_id, payer_name: r.name, amount_cents: r.paid_cents, refunded_cents: r.refunded_cents, description: `${s.title}, ${day(s.starts_at)}`, method: r.method, wallet: 1 }, r.refundable_cents), 'small') : null])) : null,
            due.length ? go : null);
    }

    /* ---------- Game log ---------- */
    let logYear = 'all', logView = 'games';
    const hours = (m) => (m === null || m === undefined ? '–' : `${Number((m / 60).toFixed(2))} h`);
    async function log() {
        const span = logYear === 'all' ? {} : { from: `${logYear}-01-01`, to: `${logYear}-12-31` };
        const q = new URLSearchParams(span);
        const { games, places } = await admin('GET', '/log?' + q);
        const held = games.filter((g) => g.status !== 'cancelled');
        const sum = (k, list = held) => list.reduce((n, g) => n + (g[k] || 0), 0);
        const years = Array.from({ length: Number(todayIso().slice(0, 4)) - 2024 }, (_, i) => String(2025 + i)).reverse();
        const missing = held.filter((g) => g.source === 'sheet' && !g.venue);
        const byPlace = Object.values(held.reduce((o, g) => { const k = g.venue || 'Not recorded'; const p = (o[k] ||= { name: k, games: 0, minutes: 0, pitch: 0, players: 0 }); p.games++; p.minutes += g.minutes || 0; p.pitch += g.pitch_paid_cents || 0; p.players += g.played; return o; }, {})).sort((a, b) => b.games - a.games);
        const fill = () => {
            const days = [...new Set(missing.map((g) => weekday(g.starts_at)))].map((d) => [d, `${WEEKDAYS[d]}s (${missing.filter((g) => weekday(g.starts_at) === d).length})`]).sort((a, b) => parseInt(b[1].split('(')[1], 10) - parseInt(a[1].split('(')[1], 10));
            openForm('Fill in the old games', [{ name: 'weekday', label: 'Which games', options: days, full: true }, { name: 'venue', label: 'Where they were played', value: USUAL[days[0][0]]?.venue, full: true }, { name: 'start', label: 'Pitch booked from', type: 'time' }, { name: 'end', label: 'Until', type: 'time' }],
                async (v) => { const r = await admin('POST', '/log/fill', { ...v, weekday: Number(v.weekday) }); done(`${count(r.changed, 'game')} filled in.`); }, 'Fill in', 'The spreadsheet didn’t say where or when these games were. You can still correct any single game afterwards.');
        };
        const gamesTable = () => table(['Date', 'Game', 'Place', '#Booked', '#Played', '#Pitch', '#Other costs', '#From players', '#Left', ''], games.map((g) => {
            const off = g.status === 'cancelled';
            return [[el('strong', { cls: 'nowrap' }, longDay(g.starts_at.slice(0, 10))), el('small', { cls: 'nowrap' }, [WEEKDAYS[weekday(g.starts_at)], when(g)].filter(Boolean).join(', '))], [button(g.title, () => openSession(g.id), 'textlink'), g.event ? el('small', {}, kindOf(g)) : null, g.note ? el('small', {}, g.note) : null], g.venue || el('span', { cls: 'muted' }, 'Not recorded'), hours(g.minutes),
                off ? '–' : [String(g.played), g.no_shows ? el('small', {}, count(g.no_shows, 'no-show')) : null], g.pitch_paid_cents === null ? '–' : euro(g.pitch_paid_cents), g.other_cents ? euro(g.other_cents) : '–', off ? pill('Cancelled', 'bad') : g.settled_at ? euro(g.charged_cents) : pill('Not charged', 'warn'), g.settled_at ? euro(g.charged_cents - (g.pitch_paid_cents || 0) - g.other_cents) : '–',
                can('money') && button('Change', () => recordForm({ ...g, venue: g.venue || '' }), 'small')];
        }), 'No games in this period.');
        const grid = () => {
            const cols = held.slice().reverse();
            const who = new Map();
            for (const p of places) { if (!who.has(p.person_id)) who.set(p.person_id, { id: p.person_id, name: p.name, at: new Map() }); who.get(p.person_id).at.set(p.session_id, p.attended); }
            const rows = [...who.values()].map((p) => ({ ...p, n: cols.filter((g) => p.at.has(g.id) && p.at.get(g.id) !== 0).length })).filter((p) => p.n || cols.some((g) => p.at.has(g.id))).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
            if (!rows.length) return el('p', { cls: 'empty' }, 'No games in this period.');
            return el('div', { cls: 'scroll grid-days', tabindex: 0, role: 'region', 'aria-label': 'Who played which day' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Player'), el('th', { scope: 'col', cls: 'num' }, 'Days'), cols.map((g) => el('th', { scope: 'col', title: g.title }, day(g.starts_at, { day: 'numeric', month: 'short' }))))),
                el('tbody', {}, rows.map((p) => el('tr', {}, el('th', { scope: 'row' }, nameLink(p.name, p.id)), el('td', { cls: 'num' }, el('strong', {}, p.n)), cols.map((g) => { const a = p.at.get(g.id); return el('td', { cls: a === undefined ? null : a === 0 ? 'missed' : 'was' }, a === undefined ? '' : a === 0 ? 'No-show' : '✓'); }))))));
        };
        const view2 = (v, l) => el('button', { type: 'button', cls: 'small', 'aria-pressed': String(logView === v), onclick: () => { logView = v; render(); } }, l);
        const mins = sum('minutes');
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Game log'), select({ 'aria-label': 'Year', onchange: (e) => { logYear = e.target.value; render(); } }, [['all', 'All years'], ...years.map((y) => [y, y])], logYear), el('a', { cls: 'button', href: `/api/admin/export/${logView === 'games' ? 'games?' + q : 'participation'}`, download: true }, 'Export')),
            missing.length ? el('div', { cls: 'note' }, el('p', {}, `${count(missing.length, 'game')} from the spreadsheet ${missing.length === 1 ? 'has' : 'have'} no place or times.`), el('div', { cls: 'bar' }, button('Fill them in', fill))) : null,
            el('div', { cls: 'tiles' }, tile('Games played', held.length, `${sum('played')} places taken`), tile('Time booked', hours(mins || null), missing.length ? 'Only games with times' : 'All games'), tile('Pitch hire', euro(sum('pitch_paid_cents')), held.length ? `${euro(Math.round(sum('pitch_paid_cents') / held.length))} a game` : ''), tile('Charged to players', euro(sum('charged_cents')), `${euro(sum('charged_cents') - sum('pitch_paid_cents') - sum('other_cents'))} after these costs`), tile('Different players', new Set(places.map((p) => p.person_id)).size)),
            card(logView === 'games' ? 'Every game' : 'Who played which day', logView === 'games' ? 'New games are added here by themselves once they are played.' : 'Regulars first. Tap a name for that player’s full history.', el('div', { cls: 'bar seg' }, view2('games', 'Games'), view2('people', 'Who played')), logView === 'games' ? gamesTable() : grid()),
            byPlace.length > 1 || byPlace[0]?.name !== 'Not recorded' ? card('By place', null, table(['Place', '#Games', '#Time booked', '#Pitch hire', '#Players a game'], byPlace.map((p) => [p.name, p.games, hours(p.minutes || null), euro(p.pitch), (p.players / p.games).toFixed(1)]))) : null,
        ];
    }

    const moveForm = (s) => openForm('Move to another day', [
        { name: 'day', label: 'New date', type: 'date', value: s.starts_at.slice(0, 10), min: todayIso(), full: true }, { name: 'start', label: 'Starts', type: 'time', value: s.starts_at.slice(11) }, { name: 'end', label: 'Ends', type: 'time', value: s.ends_at.slice(11) },
        { name: 'venue', label: 'Place', value: s.venue, full: true }, { name: 'confirmed', label: 'Is the pitch booked for the new time?', options: [['no', 'Not yet'], ['yes', 'Yes, the game is on']], value: s.confirmed_at ? 'yes' : 'no', full: true }],
    async (v) => { await admin('POST', `/sessions/${s.id}/move`, { starts_at: `${v.day}T${v.start}`, ends_at: `${v.day}T${v.end}`, venue: v.venue, confirmed: v.confirmed === 'yes' }); done('Moved. Copy the message to tell the group.'); }, 'Move game',
    `${s.players ? `${count(s.players, 'player')} ${s.players === 1 ? 'stays' : 'stay'} signed up. Anyone who can’t make the new time can leave on the website, and what they paid stays on their balance. ` : ''}The website shows the new time.`);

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
        openPanel(false, el('h2', {}, s.event ? 'Add people' : 'Add players'), el('input', { type: 'search', placeholder: 'Search by name', 'aria-label': 'Search players', oninput: (e) => draw(e.target.value) }), list,
            el('div', { cls: 'actions' }, button('Someone new', () => openForm('Add a new player', [{ name: 'name', label: 'Name', full: true }, { name: 'position', label: 'Position', options: POSITION_OPTIONS, value: 'ANY' }, { name: 'phone', label: 'Phone (optional)', type: 'tel', required: false }, ...(can('money') ? [{ name: 'free', label: 'Plays for free', options: YESNO, value: 'no' }] : [])],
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
                    s.teams_always ? null : s.teams_published ? button('Hide from website', save(false, 'Teams hidden.')) : button('Show on website', save(true, 'Teams are on the website.'), 'primary')),
                el('p', { cls: 'muted', role: 'status' }, picked ? `${info.get(picked).name} selected. Tap a player on another team to swap them, or Move here.` : 'Tap a player to swap or move them.'),
                pitch(teams.map((t) => ({ name: t.name, players: t.ids.map((x) => info.get(x)) })), { onpick, picked, title: heading }));
        }
        draw();
        return card('Teams', s.teams_shown ? `On the website now, drawn on the pitch${s.teams_always ? ': every game shows its teams once it is confirmed' : ''}. Shuffle or move players and press Save: the website follows.` : s.teams_always && !s.confirmed_at ? 'The website shows these as soon as the game is confirmed. Until then you can shuffle and move players.' : auto ? 'Made automatically from positions and ratings. They keep up as players join, until you change them.' : 'Your saved teams. Anyone who joins later is added to the smaller side.', box);
    }

    /* ---------- Players ---------- */
    const balance = (c) => (c < 0 ? pill(`Owes ${euro(-c)}`, 'bad') : c > 0 ? pill(euro(c), 'good') : pill('€0'));
    const positionSelect = (p, after) => select({ 'aria-label': `Position of ${p.name}`, onchange: async (e) => { try { await admin('PATCH', '/people/' + p.id, { position: e.target.value }); p.position = e.target.value; toast(`${p.name}: ${POSITIONS[p.position]}.`); if (after) after(); } catch (err) { toast(err.message); } } }, POSITION_OPTIONS, p.position);
    const ratingSelect = (p) => select({ cls: 'stars', 'aria-label': `Rating of ${p.name}`, onchange: async (e) => { try { await admin('PATCH', '/people/' + p.id, { rating: Number(e.target.value) }); p.rating = Number(e.target.value); toast(`${p.name}: ${p.rating} of 5.`); } catch (err) { toast(err.message); } } }, [1, 2, 3, 4, 5].map((n) => [n, starRating(n)]), String(p.rating));
    const find = { q: '', show: 'active' };
    async function people() {
        const d = await admin('GET', '/people');
        const money = can('money'), full = can('players');
        const SHOW = { active: ['Current players', (p) => !p.archived], owe: ['Owe money', (p) => !p.archived && p.balance < 0], credit: ['In credit', (p) => p.balance > 0], member: ['Members', (p) => p.member], fresh: ['New sign-ups', (p) => p.is_new], unset: ['No position yet', (p) => !p.archived && p.position === 'ANY' && !p.position_chosen], archived: ['Hidden', (p) => p.archived] };
        const holder = el('div');
        const draw = () => {
            const rows = d.rows.filter((p) => SHOW[find.show][1](p) && (!find.q || `${p.name} ${p.email || ''} ${p.phone || ''}`.toLowerCase().includes(find.q.toLowerCase())));
            const total = rows.reduce((n, p) => n + (p.balance || 0), 0);
            holder.replaceChildren(card(count(rows.length, 'player'), money ? (total < 0 ? `Together they owe ${euro(-total)}` : `Together they hold ${euro(total)}`) : 'Position and rating are used to make fair teams: only staff see ratings. A note is for that player alone, in their own area.',
                table(['Name', 'Position', 'Rating', ...(money ? ['#Balance'] : []), '#Games', 'Last played', 'Coach’s note', ...(money || full ? [''] : [])], rows.map((p) => [[nameLink(p.name, p.id), p.is_new ? pill('New', 'warn') : null, p.member ? pill('Member', 'good') : null, p.show_on_site ? pill('On the website') : null], positionSelect(p), ratingSelect(p), ...(money ? [balance(p.balance)] : []), p.games, p.last_played ? el('span', { cls: 'nowrap' }, longDay(p.last_played)) : '–', MD.noteButton(p),
                    ...(money || full ? [el('span', { cls: 'bar' }, money && button('Add payment', () => paymentForm(p), 'small'), full && button('Open', () => openPerson(p.id), 'small'))] : [])]), 'No players match.')));
        };
        draw();
        const show = Object.keys(SHOW).filter((k) => ({ owe: money, credit: money, member: money || full, fresh: full, archived: full }[k] ?? true));
        if (!show.includes(find.show)) find.show = 'active';
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Players'), full && button('Paste positions', () => pastePositions(d.rows)),
                [money && button('Copy balances for WhatsApp', act(() => { const owe = d.rows.filter((p) => p.balance < 0 && !p.archived).sort((a, b) => a.balance - b.balance); return copy(['*Football balances to pay*', ...owe.map((p) => `${p.name}: ${euro(-p.balance)}`), '', `Pay on the website: ${location.origin}/pages/play.html`].join('\n'), 'Copied. It lists everyone who owes money.'); })),
                    full && el('a', { cls: 'button', href: '/api/admin/export/people', download: true }, 'Export'), full && button('Add player', () => openForm('Add a player', [{ name: 'name', label: 'Name', full: true }, { name: 'position', label: 'Position', options: POSITION_OPTIONS, value: 'ANY' }, { name: 'phone', label: 'Phone (optional)', type: 'tel', required: false }, { name: 'email', label: 'Email (optional)', type: 'email', required: false, full: true }], async (v) => { await admin('POST', '/people', v); done('Player added.'); }, 'Add player'), 'primary')]),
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
        const money = can('money'), owner = isAdmin(); // links that sign a player in, and merging, stay with the Super Admin
        const patch = (data, message) => act(async () => { await admin('PATCH', '/people/' + id, data); done(message); });
        const share = act(async () => {
            const { link } = await admin('POST', `/people/${id}/link`);
            const text = `Hi ${x.name.split(' ')[0]}, this is your private BASCI link. Open it once on your phone and you can choose your position, join games and pay with one tap${x.balance < 0 ? `. You currently owe ${euro(-x.balance)}` : ''}. Please don’t share it: ${link}`;
            await copy(text, 'Copied. Send it to this player only.');
        });
        openPanel(true,
            el('div', { cls: 'bar' }, el('span', { cls: 'who-face' }, face({ name: x.name, avatar: p.avatar })), el('h2', { style: 'margin-right:auto' }, x.name), money ? balance(x.balance) : null, button('Close', () => dialog.close(), 'small')),
            el('p', { cls: 'muted' }, [POSITIONS[x.position], `${starRating(x.rating)}`, count(x.games, 'game'), x.member ? (x.ends_on ? `Member until ${longDay(x.ends_on)}` : 'Member discount on') : 'Not a member', p.email, p.phone].filter(Boolean).join(' · ')),
            el('p', { cls: 'muted' }, [birthday(p) && `Birthday ${birthday(p)}`, p.age && `Age ${p.age}`, GENDERS[p.gender], p.size && `Size ${p.size}`, p.interests.map((i) => SPORTS[i]).join(', '), p.show_on_site ? 'Shown on the website' : 'Not shown on the website'].filter(Boolean).join(' · ')),
            p.is_new ? el('div', { cls: 'note' }, el('p', {}, 'Signed up on the website. Is this someone already in your list?'), el('div', { cls: 'bar' }, button('They’re new', patch({ is_new: false }, 'Marked as checked.')), owner && button('Merge with an existing player', () => merge(x, list)))) : null,
            el('div', { cls: 'bar' }, money && button('Add payment', () => paymentForm(x), 'primary'), owner && button('Copy private link', share),
                button('Edit', () => openForm(`Edit ${x.name}`, [{ name: 'name', label: 'Name', value: x.name, full: true }, { name: 'position', label: 'Position', options: POSITION_OPTIONS, value: x.position }, { name: 'rating', label: 'Rating (only staff see it)', options: [1, 2, 3, 4, 5].map((n) => [n, starRating(n)]), value: x.rating }, { name: 'email', label: 'Email', type: 'email', required: false, value: p.email }, { name: 'phone', label: 'Phone', type: 'tel', required: false, value: p.phone }, ...(money ? [{ name: 'member_flag', label: 'Give the member discount', options: YESNO, value: x.member_flag ? 'yes' : 'no', hint: 'On top of any membership with dates.' }] : []), { name: 'archived', label: 'Hide from lists', options: YESNO, value: x.archived ? 'yes' : 'no', hint: 'Keeps their history.' }],
                    async (v) => { await admin('PATCH', '/people/' + id, { ...v, rating: Number(v.rating), ...(money ? { member_flag: v.member_flag === 'yes' } : {}), archived: v.archived === 'yes' }); done('Player saved.'); })),
                button('Details and avatar', () => detailsForm(p)),
                money && button('Correct balance', () => openForm(`Correct ${x.name}’s balance`, [{ name: 'way', label: 'Change', options: [['1', 'Add'], ['-1', 'Take away']] }, { name: 'amount_cents', label: 'Amount (€)', type: 'money', min: 0.01 }, { name: 'note', label: 'Reason', full: true }], async (v) => { await admin('POST', `/people/${id}/adjust`, { amount_cents: v.amount_cents * Number(v.way), note: v.note }); done('Balance corrected.'); }, 'Save', `Balance now: ${x.balance < 0 ? 'owes ' : ''}${euro(Math.abs(x.balance))}. This is not counted as money received.`)),
                money && button('Add membership', () => memberForm(x)), owner && button('Merge', () => merge(x, list)),
                owner && button('Replace link', () => confirmForm(`Replace ${x.name}’s private link?`, 'Their old link stops working on every device. Use this if it was shared by mistake.', 'Replace link', async () => { await admin('POST', `/people/${id}/link`, { renew: true }); done('Old link cancelled. Copy the new one from their page.'); }))),
            el('h3', {}, 'Days played'), history(p.games, money),
            p.memberships.length ? [el('h3', {}, 'Memberships'), table(['Plan', 'From', 'Until', ...(money ? ['#Paid'] : []), ''], p.memberships.map((m) => [m.plan, longDay(m.starts_on), longDay(m.ends_on), ...(money ? [m.amount_cents ? euro(m.amount_cents) : '–'] : []), m.status === 'cancelled' ? pill('Ended', 'bad') : m.ends_on < todayIso() ? pill('Run out') : pill('Active', 'good')]))] : null,
            p.orders.length ? [el('h3', {}, 'Jerseys'), table(['Paid on', 'Size', 'On the back', ...(money ? ['#Paid'] : []), 'Status'], p.orders.map((o) => [longDay(o.paid_on), o.size, [o.print_name, o.print_number].filter(Boolean).join(' ') || 'Plain', ...(money ? [euro(o.amount_cents)] : []), o.status === 'cancelled' ? 'Refunded' : ORDER_STATUS[o.status]]))] : null,
            money ? el('h3', {}, 'Money') : null,
            money && table(['Date', 'What', '#Amount'], p.ledger.map((l) => [el('span', { cls: 'nowrap' }, longDay(l.on_date)), l.note, el('span', { cls: l.amount_cents < 0 ? '' : 'plus' }, `${l.amount_cents > 0 ? '+' : ''}${euro(l.amount_cents)}`)]), 'No payments or games yet.'));
    }
    function detailsForm(p) {
        const more = profile(p, { self: false, show: p.show_on_site });
        openForm(`${p.name.trim()}’s details`, [], async () => { await admin('PATCH', '/people/' + p.id, more.read()); done('Details saved.'); }, 'Save', null, { extra: () => more.node });
    }
    function history(games, money = true) {
        const played = games.filter((g) => g.status !== 'cancelled' && g.attended !== 0 && g.starts_at.slice(0, 10) <= todayIso());
        if (!games.length) return el('p', { cls: 'muted' }, 'No games yet.');
        const year = todayIso().slice(0, 4);
        const days = WEEKDAYS.map((n, i) => [n, played.filter((g) => weekday(g.starts_at) === i).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([n, c]) => count(c, n));
        const months = Object.entries(played.reduce((o, g) => { const k = day(g.starts_at, { month: 'short', year: 'numeric' }); o[k] = (o[k] || 0) + 1; return o; }, {})).map(([m, n]) => `${m}: ${n}`);
        return el('div', {}, el('div', { cls: 'tiles' }, tile('Days played', played.length, days.join(', ') || 'None yet'), tile(`In ${year}`, played.filter((g) => g.starts_at.startsWith(year)).length), tile('No-shows', games.filter((g) => g.attended === 0).length), tile('Last played', played.length ? day(played[0].starts_at, { day: 'numeric', month: 'short' }) : '–', played.length ? `First: ${longDay(played.at(-1).starts_at.slice(0, 10))}` : '')),
            el('details', { cls: 'more' }, el('summary', {}, 'Every day'), el('div', {}, months.length ? el('p', { cls: 'muted' }, months.join(' · ')) : null, table(['Date', 'Game', 'Place', ...(money ? ['#Charged'] : []), ''], games.map((g) => [el('span', { cls: 'nowrap' }, day(g.starts_at, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })), button(g.title, () => openSession(g.id), 'textlink'), g.venue || '–', ...(money ? [g.charged_cents ? euro(g.charged_cents) : g.free ? 'Free' : '–'] : []),
                g.status === 'cancelled' ? pill('Cancelled', 'bad') : g.attended === 0 ? pill('No-show', 'warn') : g.starts_at.slice(0, 10) > todayIso() ? pill('Signed up') : pill('Played', 'good')])))));
    }
    const merge = (x, list) => openForm(`Merge ${x.name}`, [{ name: 'into', label: 'Keep this player', options: list.filter((p) => p.id !== x.id).map((p) => [p.id, `${p.name} (${p.balance < 0 ? 'owes ' : ''}${euro(Math.abs(p.balance))})`]), full: true }],
        async (v) => { await admin('POST', `/people/${x.id}/merge`, { into: v.into }); done('Players merged.'); }, 'Merge', `All of ${x.name}’s games, payments and balance move to the player you choose, and ${x.name} is removed. This can’t be undone.`, { danger: true });
    /** Someone already in the list, or a new name. */
    const pickPerson = (people, name) => {
        const hits = people.filter((p) => !p.archived && p.name.toLowerCase() === name.trim().toLowerCase());
        if (hits.length > 1) throw new Error('Two players have that name. Open the right one under Players and add it there.');
        return hits.length ? { person_id: hits[0].id } : { name: name.trim() };
    };
    const nameField = (people) => ({ name: 'name', label: 'Name', full: true, suggest: people.filter((p) => !p.archived).map((p) => p.name), hint: 'Start typing to find someone, or type a new name.' });
    /** Boxes left empty for someone already in the list don't wipe what is known about them. */
    const sent = (v) => Object.fromEntries(Object.entries(v).filter(([k, y]) => k === 'avatar' || (y !== null && !(Array.isArray(y) && !y.length))));
    async function memberForm(x = null) {
        const [plans, people, known] = await Promise.all([admin('GET', '/plans'), x ? null : admin('GET', '/people').then((d) => d.rows), x && can('players') ? admin('GET', '/people/' + x.id) : null]);
        const more = profile(x ? { ...known, name: x.name } : {}, { self: false, adult: true, show: true });
        const inputs = openForm(x ? `Membership for ${x.name}` : 'Add a member', [...(x ? [] : [nameField(people), { name: 'email', label: 'Email (optional)', type: 'email', required: false }, { name: 'phone', label: 'Phone (optional)', type: 'tel', required: false }]), { name: 'plan_id', label: 'Plan', options: plans.map((p) => [p.id, p.name]) }, { name: 'amount_cents', label: 'Amount paid (€)', type: 'money', min: 0, value: plans[0].price_cents, hint: '0 if the payment is already recorded.' }, { name: 'method', label: 'Paid by', options: MANUAL }, { name: 'starts_on', label: 'Paid / started on', type: 'date', value: todayIso(), max: todayIso(), hint: 'For Wix members, use their original date.' }],
            async (v) => { const r = await admin('POST', '/memberships', { ...v, ...sent(more.read()), ...(x ? { person_id: x.id } : pickPerson(people, v.name)) }); done(`Member until ${longDay(r.ends_on)}.`); }, 'Add membership', 'Lasts 12 months. If they are already a member, the new year follows on. Members must be 18 or over.', { extra: () => more.node });
        inputs.plan_id.addEventListener('change', () => { inputs.amount_cents.value = (plans.find((p) => p.id === inputs.plan_id.value).price_cents / 100).toFixed(2); });
    }

    /* ---------- Payments ---------- */
    const filter = { search: '', kind: '', method: '', from: '', to: '', unfinished: '' };
    function refundForm(p, suggested = null) {
        const left = p.amount_cents - p.refunded_cents;
        openForm(`Refund ${p.payer_name}`, [{ name: 'amount_cents', label: 'Amount (€)', type: 'money', value: suggested ?? left, full: true, min: 0.01 }], async (v) => { const r = await admin('POST', `/payments/${p.id}/refund`, v); done(r.warning || 'Refund recorded.'); }, 'Refund',
            `${p.description}. Up to ${euro(left)} can be refunded. ${p.method === 'sumup' ? 'The money goes back to their card and this can’t be undone.' : 'This only records the refund: return the money yourself.'} ${p.wallet ? 'It comes off their balance.' : 'A full refund also ends the membership or cancels the order.'}`, { danger: true });
    }
    const HAND = [...MANUAL.map(([v]) => v), 'sheet'];
    const paymentEdit = (p) => openForm(`Payment from ${p.payer_name}`, [{ name: 'amount_cents', label: 'Amount (€)', type: 'money', min: 0.01, value: p.amount_cents }, { name: 'method', label: 'Paid by', options: p.method === 'sheet' ? [['sheet', NAMES.sheet], ...MANUAL] : MANUAL, value: p.method }, { name: 'paid_on', label: 'Date', type: 'date', value: p.paid_on, max: todayIso() }, { name: 'description', label: 'What for', value: p.description, full: true }],
        async (v) => { await admin('PATCH', '/payments/' + p.id, v); done('Payment changed.'); }, 'Save', p.wallet ? 'Their balance changes with it.' : null, { extra: () => isAdmin() && el('div', {}, button('Delete this payment', () => confirmForm(`Delete ${euro(p.amount_cents)} from ${p.payer_name}?`, `Use this for a payment typed in by mistake.${p.wallet ? ' It comes off their balance.' : ''} This can’t be undone.`, 'Delete', async () => { await admin('DELETE', '/payments/' + p.id); done('Payment deleted.'); }), 'danger')) });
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
                table(['Date', 'Name', 'For', 'Paid by', '#Amount', 'Status', ''], d.rows.map((p) => [el('span', { cls: 'nowrap' }, longDay(p.paid_on || p.created_at.slice(0, 10))), nameLink(p.payer_name, p.person_id), p.description, NAMES[p.method],
                    [euro(p.amount_cents), p.refunded_cents ? el('small', {}, `−${euro(p.refunded_cents)}`) : null], pill(...status[p.status]), el('span', { cls: 'bar' }, HAND.includes(p.method) && !p.refunded_cents ? button('Change', () => paymentEdit(p), 'small') : null, isAdmin() && ['paid', 'partly_refunded'].includes(p.status) ? button('Refund', () => refundForm(p), 'small') : null)]), 'No payments match.')),
        ];
    }

    /* ---------- Jerseys ---------- */
    const ORDER_STATUS = { ordered: 'Paid, to order', ready: 'Ready to collect', delivered: 'Handed over' };
    async function jerseys() {
        const [orders, [item]] = await Promise.all([admin('GET', '/orders'), admin('GET', '/products')]);
        const open = orders.filter((o) => ['ordered', 'ready'].includes(o.status));
        const sizes = item.sizes.split(',').map((s) => [s, orders.filter((o) => o.status === 'ordered' && o.size === s).length]).filter(([, n]) => n);
        const STATUS = Object.entries(ORDER_STATUS);
        const kept = (o) => o.amount_cents - o.refunded_cents;
        const backFields = (o = {}) => [{ name: 'size', label: 'Size', options: [...new Set([...item.sizes.split(','), o.size].filter(Boolean))].map((x) => [x, x]), value: o.size }, { name: 'print_name', label: 'Name on the back (optional)', value: o.print_name, required: false }, { name: 'print_number', label: 'Number (optional)', type: 'text', value: o.print_number, required: false }];
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Jerseys'), button('Add an order', act(async () => {
                const people = (await admin('GET', '/people')).rows;
                openForm('Add a jersey order', [nameField(people), ...backFields(), { name: 'amount_cents', label: 'Amount paid (€)', type: 'money', min: 0.01, value: item.price_cents }, { name: 'method', label: 'Paid by', options: MANUAL }, { name: 'paid_on', label: 'Paid on', type: 'date', value: todayIso(), max: todayIso() }],
                    async ({ name, ...v }) => { await admin('POST', '/orders', { ...v, ...pickPerson(people, name) }); done('Order added.'); }, 'Add order', 'For jerseys paid by cash, bank or the old link. Orders on the website are added by themselves.');
            }), 'primary'), button('Copy list for the printer', act(() => copy(orders.filter((o) => o.status === 'ordered').map((o) => [o.size, o.print_name, o.print_number].filter(Boolean).join(', ')).join('\n') || 'No jerseys to order', 'Copied.'))),
                isAdmin() && button('Price and sizes', () => openForm('Jersey', [...itemFields(item), { name: 'sizes', label: 'Sizes, with commas', value: item.sizes, full: true }], async (v) => { await admin('PUT', '/products/' + item.id, { ...v, active: v.active === 'yes' }); done('Jersey saved.'); }))),
            el('div', { cls: 'tiles' }, tile('Price', euro(item.price_cents), item.active ? 'On sale' : 'Hidden'), tile('To order', orders.filter((o) => o.status === 'ordered').length, sizes.map(([s, n]) => `${n} × ${s}`).join(', ') || 'Nothing waiting'), tile('Ready to collect', orders.filter((o) => o.status === 'ready').length), tile('Ordered so far', orders.filter((o) => o.status !== 'cancelled').length, `${euro(orders.reduce((n, o) => n + kept(o), 0))} paid`)),
            card('Orders', open.length ? null : 'New orders appear here as soon as they are paid.', table(['Paid on', 'Name', 'Size', 'On the back', '#Paid', 'Status', ''], orders.map((o) => [longDay(o.paid_on), nameLink(o.name, o.person_id), o.size, [o.print_name, o.print_number].filter(Boolean).join(' ') || 'Plain', [euro(o.amount_cents), el('small', {}, NAMES[o.method])],
                o.status === 'cancelled' ? pill('Refunded', 'bad') : select({ 'aria-label': `Status of ${o.name}’s order`, onchange: async (e) => { try { await admin('PATCH', '/orders/' + o.id, { status: e.target.value }); done('Order updated.'); } catch (err) { toast(err.message); } } }, STATUS, o.status),
                o.status !== 'cancelled' && button('Change', () => openForm(`${o.name}’s jersey`, backFields(o), async (v) => { await admin('PATCH', '/orders/' + o.id, v); done('Order changed.'); }), 'small')]), 'No jersey orders yet.')),
        ];
    }
    const itemFields = (p = {}) => [{ name: 'name', label: 'Name', value: p.name, full: true }, { name: 'description', label: 'Description', value: p.description, full: true }, { name: 'price_cents', label: 'Price (€)', type: 'money', min: 1, value: p.price_cents }, { name: 'active', label: 'On sale', options: YESNO, value: p.active === 0 ? 'no' : 'yes' }];

    /* ---------- Costs ---------- */
    const CATEGORIES = ['Pitch hire', 'Court hire', 'Equipment', 'Kit and T-shirts', 'Referee', 'Food and drink', 'Insurance', 'Events', 'Trophies', 'Travel', 'Website and fees', 'Other'];
    const PAY = [['', 'Not noted'], ['card', 'Card'], ['cash', 'Cash'], ['bank', 'Bank transfer']];
    const autoCost = (e) => e.id.startsWith('pitch-');
    /**
     * Add or change a cost. `fixed` is the game or event it belongs to when it is added from that game's page.
     * `from` is a cost to copy. A Captain/Coach can only add what they spent on a game: the Super Admin pays them back.
     */
    function costForm(e, { types = [], payees = [], names = [], games = [], fixed = null, from = null } = {}) {
        const v = e || from, captain = !can('money');
        return openForm(e ? 'Change this cost' : fixed ? `Add a cost for ${fixed.title}` : 'Add a cost', [
            { name: 'description', label: 'What was it?', full: true, value: v?.description, placeholder: 'Two match balls' }, { name: 'amount_cents', label: 'Amount (€)', type: 'money', min: 0.01, value: v?.amount_cents }, { name: 'spent_on', label: 'Date', type: 'date', value: e?.spent_on || todayIso(), max: todayIso() },
            { name: 'category', label: 'Type', value: v?.category || 'Equipment', suggest: [...new Set([...CATEGORIES, ...types])], hint: 'Pick one or write your own.' },
            ...(captain ? [] : [{ name: 'to_pay', label: 'Is it paid?', options: [['no', 'Yes, paid'], ['yes', 'No, still to pay']], value: e?.to_pay ? 'yes' : 'no' }]),
            { name: 'paid_by', label: captain ? 'Who paid' : 'Who paid for the club', required: false, value: v ? v.paid_by : captain ? user.name : null, suggest: names, hint: captain ? 'The Super Admin sees this and pays that person back.' : 'If someone paid from their own pocket, write their name and choose “still to pay” until the club pays them back.', full: true, more: !captain },
            { name: 'paid_to', label: 'Paid to', required: false, value: v?.paid_to, suggest: payees, placeholder: 'Venue, shop or person', more: true }, { name: 'method', label: 'How', options: PAY, required: false, value: v?.method || '', more: true },
            { name: 'receipt_ref', label: 'Receipt or invoice number', required: false, value: e?.receipt_ref, more: true },
            ...(fixed || (e && autoCost(e)) ? [] : [{ name: 'session_id', label: 'For a game or event', options: [['', 'Not for one game'], ...games.map((g) => [g.id, `${longDay(g.starts_at.slice(0, 10))}, ${g.title}`])], required: false, value: v?.session_id || '', more: true }]),
            { name: 'note', label: 'Note', type: 'area', rows: 3, required: false, value: v?.note, placeholder: 'Anything worth remembering', full: true, more: true }],
        async (x) => { await admin(e ? 'PUT' : 'POST', '/expenses' + (e ? '/' + e.id : ''), { ...x, to_pay: captain || x.to_pay === 'yes', ...(fixed ? { session_id: fixed.id } : {}) }); done(e ? 'Cost changed.' : captain ? 'Cost added. The Super Admin can see it.' : 'Cost added.'); }, 'Save',
        e && autoCost(e) ? 'This was added when the game was charged. Changing it here doesn’t change what players were charged.' : captain ? 'Bought something for this game, such as bibs, balls or a referee? Add it here.' : e || fixed ? null : 'Pitch hire is added for you when a game is charged. Add everything else here: equipment, referees, food, trophies, fees.');
    }
    let costFilter = { year: '', type: '' };
    async function expenses() {
        const [list, people, games] = await Promise.all([admin('GET', '/expenses'), admin('GET', '/people').then((d) => d.rows), admin('GET', '/sessions')]);
        const seen = (k) => [...new Set(list.map((e) => e[k]).filter(Boolean))].sort();
        const lists = { types: seen('category'), payees: seen('paid_to'), names: people.map((p) => p.name), games: games.filter((g) => g.starts_at.slice(0, 10) <= shift(todayIso(), 60)).slice(0, 80) };
        const form = (e = null, from = null) => costForm(e, { ...lists, from });
        const paidNow = (e) => act(async () => { await admin('PUT', '/expenses/' + e.id, { ...e, to_pay: false }); done('Marked as paid.'); });
        const year = todayIso().slice(0, 4), due = list.filter((e) => e.to_pay), total = (l) => l.reduce((n, e) => n + e.amount_cents, 0);
        const years = [...new Set(list.map((e) => e.spent_on.slice(0, 4)))].sort().reverse();
        if (costFilter.year && !years.includes(costFilter.year)) costFilter.year = '';
        if (costFilter.type && !lists.types.includes(costFilter.type)) costFilter.type = '';
        const rows = list.filter((e) => (!costFilter.year || e.spent_on.startsWith(costFilter.year)) && (!costFilter.type || e.category === costFilter.type));
        const byType = Object.entries(rows.reduce((m, e) => ({ ...m, [e.category]: (m[e.category] || 0) + e.amount_cents }), {})).sort((x, y) => y[1] - x[1]);
        const pick = (key, label, options) => el('label', {}, label, select({ onchange: (ev) => { costFilter = { ...costFilter, [key]: ev.target.value }; render(); } }, options, costFilter[key]));
        const filtered = costFilter.year || costFilter.type;
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Costs'), el('a', { cls: 'button', href: '/api/admin/export/costs', download: true }, 'Export'), button('Add a cost', () => form(), 'primary')),
            el('div', { cls: 'tiles' }, tile(`Spent in ${year}`, euro(total(list.filter((e) => e.spent_on.startsWith(year))))), tile('Of that, pitch and court hire', euro(total(list.filter((e) => e.spent_on.startsWith(year) && /hire/.test(e.category))))), tile('Still to pay', euro(total(due)), due.length ? count(due.length, 'cost') : 'Nothing waiting')),
            due.length ? card('Still to pay', 'Venues, or people who paid for the club.', table(['Date', 'What', 'Pay', '#Amount', ''], due.map((e) => [longDay(e.spent_on), [e.description, e.added_by && e.added_by !== 'Super Admin' ? el('small', {}, `Added by ${e.added_by}`) : null], e.paid_by || e.paid_to || '–', euro(e.amount_cents), button('Mark as paid', paidNow(e), 'small')]))) : null,
            card('Everything the club has spent', filtered ? `${count(rows.length, 'cost')}, ${euro(total(rows))} in all` : null,
                list.length ? el('div', { cls: 'bar filters' }, pick('year', 'Year', [['', 'Every year'], ...years.map((y) => [y, y])]), pick('type', 'Type', [['', 'Every type'], ...lists.types.map((t) => [t, t])])) : null,
                table(['Date', 'What', 'Type', 'Paid to', '#Amount', '', ''], rows.map((e) => [el('span', { cls: 'nowrap' }, longDay(e.spent_on)), [e.description, e.session_id && !autoCost(e) ? el('small', {}, `For ${e.session_title}, ${day(e.session_starts)}`) : null, e.note ? el('small', {}, e.note) : null, e.receipt_ref ? el('small', {}, `Receipt ${e.receipt_ref}`) : null], e.category, [e.paid_to || '–', e.paid_by ? el('small', {}, `by ${e.paid_by}`) : null], euro(e.amount_cents), e.to_pay ? pill('To pay', 'warn') : pill('Paid', 'good'),
                    el('span', { cls: 'bar' }, button('Change', () => form(e), 'small'), autoCost(e) ? button('See game', () => openSession(e.session_id), 'small') : [button('Copy', () => form(null, e), 'small'), isAdmin() && button('Delete', () => confirmForm('Delete this cost?', `${e.description}, ${euro(e.amount_cents)}. This can’t be undone.`, 'Delete', async () => { await admin('DELETE', '/expenses/' + e.id); done('Cost deleted.'); }), 'small danger')])]), list.length ? 'No costs match.' : 'No costs yet.')),
            byType.length > 1 ? card(filtered ? 'These costs by type' : 'All costs by type', null, table(['Type', '#Amount', '#Share'], byType.map(([t, c]) => [t, euro(c), pct(c / total(rows))]))) : null,
        ];
    }
    /** What was spent on one game or event, on its own page. Both logins can add to it. */
    function gameCosts(s) {
        const costs = s.costs || [], sum = costs.reduce((n, e) => n + e.amount_cents, 0);
        const c = card(s.event ? 'Costs for this event' : 'Costs for this game', can('money') ? (s.event ? 'Hall hire, food, prizes and anything else.' : 'The pitch cost is added when the game is charged. Add anything else: a referee, bibs, balls.') : 'Paid for something for this? Add it and the Super Admin will pay you back.',
            table(['Date', 'What', 'Who paid', '#Amount', ''], costs.map((e) => [el('span', { cls: 'nowrap' }, longDay(e.spent_on)), [e.description, el('small', {}, e.category), e.note ? el('small', {}, e.note) : null], e.paid_by || e.paid_to || '–', euro(e.amount_cents), e.to_pay ? pill('To pay', 'warn') : pill('Paid', 'good')]), 'Nothing added yet.'),
            costs.length > 1 ? el('p', { cls: 'muted' }, `${euro(sum)} in all.`) : null);
        c.querySelector('header').append(el('span', { cls: 'bar' }, can('money') && costs.length ? button('All costs', () => { location.hash = 'expenses'; }, 'small') : null, button('Add a cost', () => costForm(null, { fixed: s }), 'small')));
        return c;
    }

    /* ---------- Memberships ---------- */
    async function memberships() {
        const [d, plans] = await Promise.all([admin('GET', '/memberships'), admin('GET', '/plans')]);
        const active = d.rows.filter((m) => m.status === 'active' && m.ends_on >= d.today && m.starts_on <= d.today);
        const later = (m) => d.rows.some((n) => n.person_id === m.person_id && n.status === 'active' && n.starts_on > m.ends_on);
        const soon = active.filter((m) => m.ends_on <= shift(d.today, 45) && !later(m));
        const state = (m) => (m.status === 'cancelled' ? pill('Ended', 'bad') : m.ends_on < d.today ? pill('Run out') : m.starts_on > d.today ? pill('Starts later') : soon.includes(m) ? pill('Renew soon', 'warn') : pill('Active', 'good'));
        const edit = (m) => openForm(`${m.name}’s membership`, [{ name: 'plan_id', label: 'Plan', options: plans.map((p) => [p.id, p.name]), value: m.plan_id }, { name: 'status', label: 'Status', options: [['active', 'Counts as a member'], ['cancelled', 'Ended early']], value: m.status }, { name: 'starts_on', label: 'From', type: 'date', value: m.starts_on }, { name: 'ends_on', label: 'Until', type: 'date', value: m.ends_on }],
            async (v) => { await admin('PATCH', '/memberships/' + m.id, v); done('Membership changed.'); }, 'Save', 'This changes the plan and dates only. To give money back, use Payments.');
        const sizes = Object.entries(active.reduce((o, m) => { if (m.size) o[m.size] = (o[m.size] || 0) + 1; return o; }, {}));
        const month = Number(d.today.slice(5, 7)), cakes = active.filter((m) => m.birth_month === month).sort((a, b) => a.birth_day - b.birth_day);
        const money = d.rows.reduce((n, m) => n + (m.amount_cents || 0) - (m.refunded_cents || 0), 0);
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Memberships'), el('a', { cls: 'button', href: '/api/admin/export/memberships', download: true }, 'Export'), button('Add a member', act(() => memberForm()), 'primary')),
            el('div', { cls: 'tiles' }, tile('Active members', active.length), tile('Renew within 45 days', soon.length, soon.map((m) => m.name).slice(0, 3).join(', ')), tile('Paid so far', euro(money), 'After refunds'), tile('No plan or dates yet', d.undated.length, 'They still get the member discount'), tile('T-shirt sizes', sizes.length ? sizes.reduce((n, [, c]) => n + c, 0) : '–', sizes.map(([s, n]) => `${n} × ${s}`).join(', ') || 'None given yet'), tile(`Birthdays in ${MONTHS[month - 1]}`, cakes.length, cakes.map((m) => `${m.name}, ${m.birth_day}`).join('; '))),
            card('Members', 'Memberships bought on the website are added by themselves.', table(['', 'Member', 'Details', 'Plan', 'From', 'Until', '#Paid', '', ''], d.rows.map((m) => [el('span', { cls: 'who-face' }, face(m)), [nameLink(m.name, m.person_id), m.email ? el('small', {}, m.email) : null, m.show_on_site && m.status === 'active' ? pill('On the website') : null], [[m.age && `Age ${m.age}`, m.size && `Size ${m.size}`].filter(Boolean).join(', ') || '–', el('small', {}, m.interests.map((i) => SPORTS[i]).join(', '))], m.plan, longDay(m.starts_on), longDay(m.ends_on), m.amount_cents ? [euro(m.amount_cents - m.refunded_cents), el('small', {}, NAMES[m.method])] : '–', state(m), button('Change', () => edit(m), 'small')]), 'No memberships with dates yet. Add each member with their plan and the date they paid.')),
            d.undated.length ? card('Members without a plan or dates', 'They are marked as members, mostly from the old spreadsheet. Add their plan and start date when you have them.', table(['Name', ''], d.undated.map((p) => [nameLink(p.name, p.id), button('Add plan and dates', act(() => memberForm(p)), 'small')]))) : null,
        ];
    }

    /* ---------- Money: one page that adds it all up ---------- */
    let moneyYear = null;
    async function money() {
        const thisYear = todayIso().slice(0, 4);
        moneyYear ||= thisYear;
        const span = moneyYear === 'all' ? { to: todayIso() } : { from: `${moneyYear}-01-01`, to: moneyYear === thisYear ? todayIso() : `${moneyYear}-12-31` };
        const [d, costs] = await Promise.all([admin('GET', '/insights?' + new URLSearchParams(span)), admin('GET', '/expenses')]);
        const t = d.totals, due = costs.filter((e) => e.to_pay).reduce((n, e) => n + e.amount_cents, 0);
        const years = Array.from({ length: Number(thisYear) - 2024 }, (_, i) => String(2025 + i)).reverse();
        const line = (name, cents, cls) => el('tr', { cls }, el('td', {}, name), el('td', { cls: 'num' }, euro(cents)));
        const go = (tab, title, text) => el('button', { type: 'button', cls: 'more-item', onclick: () => { location.hash = tab; } }, el('strong', {}, title), el('span', {}, text));
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Money'), select({ 'aria-label': 'Year', onchange: (e) => { moneyYear = e.target.value; render(); } }, [...years.map((y) => [y, y]), ['all', 'All years']], moneyYear), button('Add a cost', () => { location.hash = 'expenses'; }), button('Add a payment', () => { location.hash = 'people'; toast('Choose the player, then Add payment.'); })),
            el('div', { cls: 'tiles' }, tile('Money in', euro(t.income - t.refunds), 'After refunds'), tile('Costs', euro(t.expenses + t.fees)), tile(t.net < 0 ? 'Short by' : 'Left', euro(Math.abs(t.net))), tile('Players owe the club', euro(d.balances.owed), `${count(d.balances.debtors, 'player')}, today`), tile('Held for players', euro(d.balances.credit), 'Unused balances, today'), tile('The club still has to pay', euro(due), 'Costs not paid yet')),
            el('div', { cls: 'grid' }, card(moneyYear === 'all' ? 'Accounts, all years' : `Accounts for ${moneyYear}`, null, el('table', { cls: 'accounts' }, el('tbody', {},
                line('Money in', t.income, 'head'), d.kinds.filter((k) => k.cents).map((k) => line(NAMES[k.name], k.cents)), t.refunds ? line('Refunds', -t.refunds) : null,
                line('Costs', -(t.expenses + t.fees), 'head'), d.expense_categories.map((c) => line(c.name, -c.cents)), t.fees ? line('Card fees', -t.fees) : null,
                line(t.net < 0 ? 'Shortfall' : 'Left at the end', t.net, 'sum')))),
            el('div', { cls: 'hub' }, go('payments', 'Payments', 'Everything paid to the club. Refund or correct a payment.'), go('expenses', 'Costs', 'Pitch hire, equipment and anything still to pay.'), go('memberships', 'Memberships', 'Plans, dates and who should renew.'), go('jerseys', 'Jerseys', 'Orders, sizes and what was paid.'), go('overview', 'Reports', 'Charts of money and turnout.'))),
        ];
    }

    /* ---------- Captain/Coach logins ---------- */
    function staffCard(staff) {
        const PASSWORD = { name: 'password', label: 'Password', type: 'password', full: true, required: false, hint: 'At least 12 characters, and not your own. Leave it empty and we make one up.' };
        const show = (name, code) => { render(); if (!code) { done(`${name} can sign in with the password you chose.`); return; }
            openPanel(false, el('h2', {}, `${name}’s password`), el('p', { cls: 'code' }, code), el('p', {}, 'Send it to them privately now. For safety it isn’t shown again. If it’s lost, make a new one.'), el('div', { cls: 'actions' }, button('Copy', act(() => copy(`Your BASCI Captain/Coach password: ${code}\nSign in at ${location.origin}/club-admin.html`, 'Copied.'))), button('Done', () => dialog.close(), 'primary'))); };
        const picks = (now = []) => Object.entries(EXTRAS).map(([k, [label, hint]]) => ({ name: 'can_' + k, label, options: [['no', 'No'], ['yes', 'Yes']], value: now.includes(k) ? 'yes' : 'no', hint, full: true }));
        const picked = (v) => Object.keys(EXTRAS).filter((k) => v['can_' + k] === 'yes');
        const uses = (m) => ['Games and events', ...m.can.map((k) => EXTRAS[k][0])].join(', ');
        return card('Who can sign in', 'Two kinds of login, each with its own password. Choose what each Captain/Coach login can use.', table(['Login', 'Can use', ''], [
            [[el('strong', {}, 'Super Admin'), el('small', {}, 'You')], 'Everything', ''],
            ...staff.map((m) => [[el('strong', {}, m.name), el('small', {}, `Captain/Coach, since ${longDay(m.created_at.slice(0, 10))}`)], uses(m), el('span', { cls: 'bar' },
                button('What they can use', () => openForm(`What ${m.name} can use`, picks(m.can), async (v) => { await admin('PUT', `/staff/${m.id}/can`, { can: picked(v) }); done(`Saved. It applies to ${m.name} straight away.`); }, 'Save', 'Every Captain/Coach login runs games and events: players, teams, attendance and “Who’s free?”. Switch on anything more this login should use.'), 'small'),
                button('New password', () => openForm(`New password for ${m.name}`, [PASSWORD], async (v) => show(m.name, (await admin('PATCH', '/staff/' + m.id, v)).code), 'Change password', 'The old password stops working straight away, and anyone signed in with it is signed out.'), 'small'),
                button('Remove', () => confirmForm(`Remove ${m.name}?`, 'They are signed out and their password stops working straight away.', 'Remove', async () => { await admin('DELETE', '/staff/' + m.id); done('Login removed.'); }), 'small danger'))])]),
            el('p', { cls: 'muted' }, 'Only you can refund, delete payments or costs, merge players, send private links, change prices and rules, manage logins and download the backup.'),
            button('Add a Captain/Coach login', () => openForm('Add a Captain/Coach login', [{ name: 'name', label: 'Name', full: true, placeholder: 'Captain, or the person’s name' }, PASSWORD, ...picks().map((f) => ({ ...f, more: true }))], async ({ name, password, ...v }) => show(name, (await admin('POST', '/staff', { name, password, can: picked(v) })).code), 'Add login', 'Give each person their own, or share one between all captains and coaches. They run games and events; under More options you can let them use more.')));
    }

    /* ---------- Website: what the Super Admin can change on the public pages ---------- */
    const GROUPS = { committee: 'The committee', coach: 'Coaches and managers', women: 'The Women’s Wing' };
    /** Choose a photo for the team page. It is cut to the shape of the cards here, before it is sent. */
    function photoPicker(current) {
        let value; // undefined: keep what is there, null: remove it, text: the new picture
        const img = el('img', { cls: 'team-thumb', alt: '', src: current || '', hidden: !current });
        const input = el('input', { type: 'file', accept: 'image/*', 'aria-label': 'Photo' });
        const status = el('small', {}, current ? '' : 'No photo yet. The person’s initials show instead.');
        const remove = button('Remove photo', () => { value = null; img.hidden = true; input.value = ''; remove.hidden = true; status.textContent = 'The photo goes when you save.'; }, 'small');
        remove.hidden = !current;
        input.addEventListener('change', async () => {
            const file = input.files[0];
            if (!file) return;
            try {
                const bmp = await createImageBitmap(file);
                const W = 480, H = 640, scale = Math.max(W / bmp.width, H / bmp.height), w = bmp.width * scale, h = bmp.height * scale;
                const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
                c.getContext('2d').drawImage(bmp, (W - w) / 2, (H - h) * 0.25, w, h); // keep the upper part, where faces usually are
                value = c.toDataURL('image/jpeg', 0.8);
                img.src = value; img.hidden = false; remove.hidden = false; status.textContent = 'New photo. Save to use it.';
            } catch { input.value = ''; status.textContent = 'That file isn’t a picture we can use. Try a JPEG or PNG.'; }
        });
        return { node: el('div', { cls: 'full photo-pick' }, el('strong', {}, 'Photo'), el('div', { cls: 'bar' }, img, input, remove), status, el('small', {}, 'Use a photo the person is happy to have on the website.')), value: () => value };
    }
    function teamForm(p = null, group = 'committee') {
        let photo;
        openForm(p ? p.name : 'Add a person', [{ name: 'name', label: 'Name', value: p?.name }, { name: 'role', label: 'Role', value: p?.role, placeholder: 'Treasurer' }, { name: 'section', label: 'Group', options: Object.entries(GROUPS), value: p?.section || group, full: true },
            { name: 'about', label: 'A few words about them', type: 'area', rows: 4, required: false, value: p?.about, full: true, hint: 'Optional.' }],
        async (v) => { const picture = photo.value(); await admin(p ? 'PUT' : 'POST', '/team' + (p ? '/' + p.id : ''), { ...v, ...(picture === undefined ? {} : { picture }) }); done(p ? 'Saved. The Our Team page shows it now.' : `${v.name} is on the Our Team page.`); }, 'Save', null,
        { extra: () => (photo = photoPicker(p?.photo)).node });
    }
    async function website() {
        const [rules, people] = await Promise.all([admin('GET', '/settings'), admin('GET', '/team')]);
        const save = (message = 'Saved. The website shows it within a minute.') => async (v) => { await admin('PUT', '/settings', v); done(message); };
        const change = (title, fields, intro, label = 'Change') => button(label, () => openForm(title, fields, save(), 'Save', intro), 'small');
        const noticeOn = rules.notice_text && (!rules.notice_until || rules.notice_until >= todayIso());
        const noticeFields = [{ name: 'notice_text', label: 'What should it say?', type: 'area', rows: 3, value: rules.notice_text, full: true, placeholder: 'No game this Saturday: the pitch is closed.', hint: 'Up to 160 characters.' },
            { name: 'notice_link', label: 'Link for more (optional)', type: 'url', required: false, value: rules.notice_link, full: true, placeholder: 'https://' },
            { name: 'notice_until', label: 'Last day to show it (optional)', type: 'date', required: false, value: rules.notice_until, min: todayIso(), full: true, hint: 'Empty keeps it up until you take it down.' }];
        const contact = (label, key, type, hint, optional = true) => [label, rules[key] ? el(type === 'url' ? 'a' : 'span', { cls: 'wrap', ...(type === 'url' ? { href: rules[key], target: '_blank', rel: 'noopener' } : {}) }, rules[key].replace('https://', '')) : pill('Not shown'),
            change(label, [{ name: key, label, type, required: !optional, value: rules[key], full: true, hint: optional ? `${hint ? hint + ' ' : ''}Leave it empty to take it off the website.` : hint }])];
        const part = (label, key, text, sw = false) => { const on = rules[key] !== '0'; return [[label, el('small', {}, text)], on ? pill(sw ? 'On' : 'Showing', 'good') : pill(sw ? 'Off' : 'Hidden'), button(on ? (sw ? 'Switch off' : 'Hide') : sw ? 'Switch on' : 'Show', act(() => save(on ? (sw ? 'Switched off.' : 'Hidden.') : sw ? 'Switched on.' : 'Showing again.')({ [key]: !on })), 'small')]; };
        const move = (p, up) => act(async () => { await admin('POST', `/team/${p.id}/move`, { up }); render(); });
        const group = (key) => {
            const list = people.filter((p) => p.section === key);
            return [el('h3', {}, GROUPS[key]), table(['', 'Name', 'Role', 'Order', ''], list.map((p, i) => [p.photo ? el('img', { cls: 'team-thumb', src: p.photo, alt: '', loading: 'lazy' }) : el('span', { cls: 'team-thumb team-thumb--none', 'aria-hidden': 'true' }, p.name[0]), el('strong', {}, p.name), p.role,
                el('span', { cls: 'bar' }, el('button', { type: 'button', cls: 'small', 'aria-label': `Move ${p.name} up`, disabled: i === 0, onclick: move(p, true) }, '↑'), el('button', { type: 'button', cls: 'small', 'aria-label': `Move ${p.name} down`, disabled: i === list.length - 1, onclick: move(p, false) }, '↓')),
                el('span', { cls: 'bar' }, button('Change', () => teamForm(p), 'small'), button('Remove', () => confirmForm(`Take ${p.name} off the page?`, 'They disappear from the Our Team page. You can add them again later.', 'Remove', async () => { await admin('DELETE', '/team/' + p.id); done(`${p.name} removed.`); }), 'small danger'))]), 'Nobody here, so this part of the page is hidden.'),
            button(`Add to ${GROUPS[key].replace(/^The /, 'the ')}`, () => teamForm(null, key), 'small')];
        };
        return [
            el('div', { cls: 'bar' }, el('h1', {}, 'Website'), el('a', { cls: 'button', href: 'index.html', target: '_blank', rel: 'noopener' }, 'Open the website')),
            el('p', { cls: 'muted' }, 'Change what visitors see, without touching any code. Changes show on the website within a minute.'),
            el('div', { cls: 'grid' },
                card('Notice on every page', 'A short message at the bottom of every page, for news that can’t wait.',
                    noticeOn ? el('p', { cls: 'notice-now' }, rules.notice_text, rules.notice_until ? el('small', {}, `Until ${longDay(rules.notice_until)}`) : null) : el('p', { cls: 'empty' }, rules.notice_text ? 'The last notice has ended.' : 'No notice is showing.'),
                    el('div', { cls: 'bar' }, change('Notice on every page', noticeFields, null, noticeOn ? 'Change' : 'Write a notice'), noticeOn ? button('Take it down', act(() => save('Notice taken down.')({ notice_text: '' })), 'small') : null)),
                card('What the website shows', null, table(['Part', 'Now', ''], [part('Members', 'show_members', 'Members who agreed to be shown, on the homepage and Our Team.'), part('Penalty of the day', 'show_penalty', 'The game on the homepage.'),
                    part('Line-ups as soon as a game is confirmed', 'teams_on_confirm', 'Off: teams show only when a Captain/Coach presses Show on website.', true), part('Pop-up for the next game and event', 'show_popup', 'Opens once a day on the homepage. Visitors can close it.'),
                    part('Weather for each game', 'show_weather', 'The forecast for the day and place, from Open-Meteo.'), part('Football headlines', 'show_news', 'Small cards on the homepage that link to BBC Sport. Visitors can close them.'), part('Sounds', 'sounds', 'Short sounds when moving around the website. Visitors can mute them.', true),
                    part('Stars by themselves', 'auto_report', 'The morning after a game nobody reported on, each player gets the suggested stars and a friendly line from the club. A Captain/Coach can still change them.', true)])),
                card('Contact details and links', 'Used in the footer, on the Contact page and wherever the website links to them.', table(['', 'Now', ''], [
                    contact('Email', 'email', 'email', 'Where people write to the club.', false), contact('Phone', 'phone', 'tel', ''), contact('WhatsApp group', 'whatsapp', 'url', 'The invite link to the group.', false),
                    contact('Facebook', 'facebook', 'url', ''), contact('Instagram', 'instagram', 'url', ''), contact('YouTube', 'youtube', 'url', '')])),
                card('Homepage', 'The first words under “One club.”', el('p', {}, rules.home_intro), change('Homepage words', [{ name: 'home_intro', label: 'Opening words', type: 'area', rows: 4, value: rules.home_intro, full: true, hint: 'Up to 220 characters.' }]))),
            card('People on the Our Team page', 'Add people, change their role or photo, and choose the order.', ...Object.keys(GROUPS).flatMap(group)),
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
                    ['Show teams on the website', off(rules.teams_hours, `${rules.teams_hours} hours before the game`), change('Showing teams', [number('teams_hours', 'Hours before the game', 72, '0 waits until someone chooses Show on website.')])],
                    ['SumUp’s fee, for the reports', `${rules.fee_pct}%`, change('SumUp fee', [number('fee_pct', 'Fee (%)', 20, 'Find it in your SumUp account.')])]])),
                staffCard(staff),
                card('Membership plans', null, table(['Plan', '#12 months', 'On sale', ''], plans.map((p) => [p.name, euro(p.price_cents), p.active ? pill('Yes', 'good') : pill('No'), button('Change', () => planForm(p), 'small')])), button('Add plan', () => planForm())),
                card('Backup', 'One file with everything the club has recorded: players, games, payments, costs and settings. It holds personal details, so keep it somewhere private.', el('a', { cls: 'button', href: '/api/admin/backup', download: true }, 'Download a backup'), el('p', { cls: 'muted' }, 'A good habit is one backup a month. Passwords are never in the file.')),
                card('Old payment links', 'Only used if card payments on the website are ever switched off. The WhatsApp link is now under Website.', table(['Link', 'Address', ''], [['Old SumUp football link', 'football_link'], ['Old SumUp jersey link', 'jersey_link']].map(([label, key]) => [label, el('a', { href: rules[key], target: '_blank', rel: 'noopener', cls: 'wrap' }, rules[key].replace('https://', '')), change(label, [{ name: key, label: 'Address', type: 'url', value: rules[key], full: true }])])))),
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
            const KIND = { ready: ['Book the pitch', 'warn'], new_player: ['New player', 'warn'], jersey: ['Jersey', 'good'], membership: ['Member', 'good'], problem: ['Check this', 'bad'], cost: ['Cost to pay back', 'warn'], cancelled: ['Cancelled'], charged: ['Charged', 'good'] };
            openPanel(true, el('div', { cls: 'bar' }, el('h2', { style: 'margin-right:auto' }, 'Alerts'), button('Close', () => dialog.close(), 'small')),
                table(['When', '', 'What happened', ''], rows.map((n) => [el('span', { cls: 'nowrap' }, stamp(n.at)), pill(...(KIND[n.kind] || [n.kind])), n.is_read ? n.message : el('strong', {}, n.message), n.person_id ? button('Open', () => openPerson(n.person_id), 'small') : null]), 'Nothing yet. New players, jersey orders, games ready to confirm and problems appear here.'));
            await admin('POST', '/notifications/read');
            countAlerts();
        } catch (e) { toast(e.message); }
    });

    /* ---------- Navigation ---------- */
    const TABS = { home: ['Home', home], sessions: ['Games', sessions], events: ['Events', events], people: ['Players', people], money: ['Money', money], website: ['Website', website], settings: ['Settings', settings],
        log: ['Game log', log, 'sessions'], payments: ['Payments', payments, 'money'], expenses: ['Costs', expenses, 'money'], memberships: ['Memberships', memberships, 'money'], jerseys: ['Jerseys', jerseys, 'money'], overview: ['Reports', overview, 'money'] };
    const parent = (tab) => TABS[tab][2] || tab;
    /** Which pages a login gets. Games and events for everyone; the rest as the Super Admin switched on. */
    // Every login gets the Players page, for positions, ratings and notes: contact details and money show only where switched on.
    const NEEDS = { money: ['money'], log: ['money'], payments: ['money'], expenses: ['money'], memberships: ['money'], jerseys: ['money'], overview: ['money'], website: ['website'], settings: [] };
    const allowed = () => Object.keys(TABS).filter((k) => isAdmin() || (NEEDS[k] ? NEEDS[k].some(can) : true));
    /** The pages that belong together, shown above them. */
    function related(tab, id) {
        const top = parent(tab);
        const list = allowed().filter((k) => k === top || TABS[k][2] === top);
        if (list.length < 2 || id) return null;
        return el('nav', { cls: 'subnav', 'aria-label': `${TABS[top][0]} pages` }, list.map((k) => el('button', { type: 'button', cls: 'small', 'aria-current': k === tab ? 'page' : null, onclick: () => { location.hash = k; } }, k === top ? { sessions: 'All games', money: 'Summary' }[k] : TABS[k][0])));
    }
    const current = () => { const [tab, id] = location.hash.slice(1).split('/'); return allowed().includes(tab) ? [tab, id] : [allowed()[0]]; };
    let ticket = 0;
    async function render({ quiet = false } = {}) {
        const mine = ++ticket;
        const [tab, id] = current();
        for (const b of $('tabs').children) b.toggleAttribute('aria-current', b.dataset.tab === parent(tab));
        if (!quiet) view.classList.add('loading');
        try {
            const nodes = [related(tab, id), ...(await TABS[tab][1](id)).flat()].filter(Boolean);
            if (mine === ticket) { view.replaceChildren(...nodes); typed = false; }
        } catch (e) {
            if (mine === ticket) view.replaceChildren(el('p', { cls: 'card error', role: 'alert' }, e.message));
        } finally { if (mine === ticket) view.classList.remove('loading'); }
        countAlerts();
    }
    window.addEventListener('hashchange', () => { if (!$('app').hidden) { dialog.close(); render(); scrollTo(0, 0); } });
    const drawTabs = () => {
        $('who').textContent = isAdmin() ? 'Super Admin' : `${user.name}, Captain/Coach`;
        $('alerts').hidden = !isAdmin();
        $('tabs').replaceChildren(...allowed().filter((k) => !TABS[k][2]).map((k) => el('button', { type: 'button', 'data-tab': k, onclick: () => { if (location.hash === '#' + k) render(); else location.hash = k; } }, TABS[k][0])));
    };
    async function start() {
        user = await api('GET', '/admin/me');
        drawTabs();
        $('login').hidden = true;
        $('app').hidden = false;
        render();
    }
    /** The Super Admin may change what a login can use while it is signed in: pick that up without a new sign-in. */
    async function refreshUser() {
        if (isAdmin()) return;
        try { const now = await api('GET', '/admin/me'); if (now.can.join() === user.can.join() && now.name === user.name) return; user = now; drawTabs(); render(); } catch { /* next time */ }
    }
    /** Sign-ups and payments made on the website show on the game screens that are already open: within a minute, or on coming back.
     *  Never while something is being typed, a list is opened or a window is open, so nothing is lost. */
    let typed = false; // something on the screen was filled in or changed since it was drawn
    for (const kind of ['input', 'change']) view.addEventListener(kind, () => { typed = true; });
    const follow = () => { if (['home', 'sessions', 'events'].includes(parent(current()[0])) && !typed && !dialog.open && !view.querySelector('details[open]') && !(view.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName))) render({ quiet: true }); };
    setInterval(() => { if (user && !$('app').hidden && !document.hidden) { countAlerts(); refreshUser(); follow(); } }, 60000);
    document.addEventListener('visibilitychange', () => { if (user && !$('app').hidden && !document.hidden) { refreshUser(); follow(); } });
    start().catch(showLogin);
})();
