/** Shared helpers for the booking, membership, jersey and club admin pages. */
window.Club = (() => {
    'use strict';
    const SVG = ['svg', 'path', 'rect', 'line', 'text', 'g', 'circle'];

    /** Build DOM nodes. Text is always inserted as text, never as HTML. */
    function el(tag, props = {}, ...children) {
        const node = SVG.includes(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (v === null || v === undefined || v === false) continue;
            if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
            else if (k === 'value' || k === 'checked') node[k] = v;
            else node.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
        }
        node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
        return node;
    }

    /* The player's private link stands in for a password. This device remembers it. */
    const KEY = 'basci-player';
    const store = { get: () => { try { return localStorage.getItem(KEY); } catch { return null; } }, set: (t) => { try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* private browsing: works until the tab closes */ } } };
    let token = store.get();
    const remember = (t) => { token = t; store.set(t); };
    function openLink() {
        const link = location.hash.match(/^#me=([\w-]+\.\d+\.[0-9a-f]{64})$/);
        if (!link) return false;
        remember(link[1]);
        history.replaceState(null, '', location.pathname + location.search); // keep the private part out of the address bar
        return true;
    }
    openLink();
    window.addEventListener('hashchange', () => { if (openLink()) location.reload(); });

    async function api(method, path, data) {
        let res;
        let out;
        try {
            const headers = data ? { 'content-type': 'application/json' } : {};
            if (token && !path.startsWith('/admin')) headers.authorization = `Bearer ${token}`;
            res = await fetch('/api' + path, { method, headers, body: data ? JSON.stringify(data) : undefined });
            out = await res.json();
        } catch {
            // No JSON means there is no booking service at this address (for example on GitHub Pages).
            throw Object.assign(new Error('Online booking is not available right now.'), { offline: true });
        }
        if (!res.ok) throw Object.assign(new Error(out.error || 'Something went wrong.'), { status: res.status });
        if (out.token) remember(out.token);
        return out;
    }
    /** A small OpenStreetMap map with one pin. */
    function map(where, name) {
        const { lat, lng } = where, w = 0.008, h = 0.004;
        return el('iframe', { cls: 'club-map', title: `Map of ${name}`, loading: 'lazy', src: `https://www.openstreetmap.org/export/embed.html?bbox=${[lng - w, lat - h, lng + w, lat + h].map((n) => n.toFixed(5)).join('%2C')}&layer=mapnik&marker=${lat}%2C${lng}` });
    }
    /** The player this device belongs to, or null. */
    async function me() {
        if (!token) return null;
        try { return await api('GET', '/me'); } catch (e) { if (e.status === 401) remember(null); return null; }
    }
    /** Fill in or hide the "who are you" part of a form. */
    function whoFields(player, box) {
        if (!player) return;
        box.disabled = true; // disabled fields are neither required nor sent
        box.hidden = true;
        box.after(el('p', { cls: 'club-as' }, 'You’re signed in as ', el('strong', {}, player.name), '. ', el('button', { type: 'button', cls: 'club-link', onclick: () => { remember(null); location.reload(); } }, 'Not you?')));
    }
    const details = (form) => { const f = new FormData(form); return Object.fromEntries(['name', 'email', 'phone', 'position'].filter((k) => f.has(k)).map((k) => [k, f.get(k)])); };

    const euro = (cents) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
    // Session times are Irish wall-clock times, so format them as written, whatever the visitor's time zone.
    const asUtc = (s) => new Date((s.length === 10 ? s + 'T00:00' : s) + ':00Z');
    const day = (s, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('en-IE', { timeZone: 'UTC', ...opts }).format(asUtc(s));
    const time = (s) => s.slice(11, 16);
    /* The short link opens the game ready to pay, and shows its name, time and price in the chat. */
    const gameLink = (s) => `${location.origin}/g/${s.id.slice(0, 8)}`;
    const inviteText = (s) => {
        const left = s.capacity - s.taken;
        return [s.title, `${day(s.starts_at, { weekday: 'long', day: 'numeric', month: 'long' })}, ${time(s.starts_at)}–${time(s.ends_at)}`, s.venue,
            `${s.price_cents ? `${s.pricing === 'split' ? 'About ' : ''}${euro(s.price_cents)}` : 'Free'}, ${left} of ${s.capacity} places left.`, `Sign up${s.price_cents ? ' and pay' : ''} here: ${gameLink(s)}`].join('\n');
    };
    /** A link that opens WhatsApp with the message written: the sender only picks the chat. */
    const whatsapp = (text, label = 'Share on WhatsApp', cls = 'club-link') => el('a', { cls: `${cls} share`, href: `https://wa.me/?text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener' },
        el('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'currentColor' }, el('path', { d: 'M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.6 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-1.3-.6-2.4-1.5-3.2-2.8-.2-.3 0-.4.1-.6l.4-.5.2-.4v-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.8.8-1.1 1.8-.8 2.9.5 1.6 1.5 2.9 2.9 4 1.5 1.2 3 1.8 4.4 1.7.9-.1 1.9-.8 2.1-1.5.2-.4.2-.8.1-.9l-.5-.2Z' })), el('span', {}, label));
    const POSITIONS = { GK: 'Goalkeeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward', ANY: 'Anywhere' };

    /** Each team on its own half pitch, attackers at the top. `onpick` makes the shirts selectable. */
    const KITS = [['#f0561d', '#fff'], ['#25327a', '#fff'], ['#f7b500', '#14213d'], ['#ffffff', '#14213d']];
    function pitch(teams, { onpick = null, picked = null, title = (t) => el('h4', {}, t.name) } = {}) {
        return el('div', { cls: 'pitches' }, teams.map((t, i) => {
            const [fill, ink] = KITS[i % 4];
            const rows = [['FWD'], ['MID', 'ANY'], ['DEF'], ['GK']].map((keys) => t.players.filter((p) => keys.includes(p.position)));
            const shirt = (p) => {
                const inside = [el('svg', { viewBox: '0 0 48 44', 'aria-hidden': 'true' },
                    el('path', { d: 'M16 3 3 11l5 11 5-3v22h22V19l5 3 5-11L32 3c-2 4-14 4-16 0Z', fill, stroke: '#14213d', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }),
                    el('text', { x: 24, y: 29, 'text-anchor': 'middle', fill: ink, 'font-size': 12, 'font-weight': 800 }, p.position === 'ANY' ? '★' : p.position)), el('span', {}, p.name || 'Player')];
                return onpick ? el('button', { type: 'button', cls: 'shirt', 'aria-pressed': String(picked === p.id), 'aria-label': `${p.name}, ${POSITIONS[p.position]}, ${t.name}`, onclick: () => onpick(p, i) }, inside) : el('li', { cls: 'shirt', 'aria-label': `${p.name || 'Player'}, ${POSITIONS[p.position]}` }, inside);
            };
            return el('section', { cls: 'pitch' }, el('header', {}, title(t, i), el('small', {}, `${t.players.length} ${t.players.length === 1 ? 'player' : 'players'}`)),
                el('div', { cls: 'pitch__field' }, rows.map((r) => el(onpick ? 'div' : 'ul', { cls: 'pitch__row' }, r.map(shirt)))));
        }));
    }
    return { map, el, api, me, remember, whoFields, details, euro, day, time, pitch, gameLink, inviteText, whatsapp, POSITIONS };
})();
