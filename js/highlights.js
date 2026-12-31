/* Events made in Club Admin, shown large from the moment they are added until they end.
   Put data-highlights on a section, with the path from that page to the site root. */
(() => {
    'use strict';
    const T = window.Today;
    const box = document.querySelector('[data-highlights]');
    if (!box || !T) return;
    const root = box.dataset.highlights;
    const KINDS = { tournament: 'Tournament', women: 'Women’s event', social: 'Meet and greet', badminton: 'Badminton', cricket: 'Cricket', hike: 'Hike', other: 'Event' };
    // Our own pictures of each kind of day.
    const PHOTOS = { tournament: ['film/the-finalists', '50% 30%'], women: ['club/womens-yoga-close', '50% 30%'], social: ['club/rendezvous-2026', '50% 35%'], badminton: ['club/shuttlecocks', '50% 50%'], cricket: ['club/cricket', '50% 40%'], hike: ['club/howth', '60% 50%'], other: ['club/awards-night-group-with-shield', '50% 35%'] };
    const h = (tag, props = {}, ...kids) => {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) if (v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
        n.append(...kids.flat().filter((c) => c !== null && c !== undefined && c !== false));
        return n;
    };
    const euro = (c) => `€${c % 100 ? (c / 100).toFixed(2) : c / 100}`;
    const long = (g) => T.say(g.starts_at, { weekday: 'long', day: 'numeric', month: 'long' });
    const hours = (g) => `${g.starts_at.slice(11)}–${g.ends_at.slice(11)}`;
    const kind = (g) => g.event_label || KINDS[g.event];
    const isOn = (g) => T.at(g.starts_at) <= T.now();
    const href = (g) => `${root}pages/play.html#book=${g.id}`;
    const missing = (g) => { const n = g.needed - g.players.length, w = g.event ? ['person', 'people'] : ['player', 'players']; return `${n} ${g.players.length ? 'more ' : ''}${n === 1 ? w[0] : w[1]} needed`; };
    const places = (g) => (g.confirmed ? `${g.capacity - g.taken} of ${g.capacity} places left` : g.players.length >= g.needed ? 'Enough have signed up' : `${missing(g)} to go ahead`);
    const can = (g) => g.open && g.taken < g.capacity;
    const invite = (g) => `https://wa.me/?text=${encodeURIComponent([g.title, `${long(g)}, ${hours(g)}`, g.venue, `${g.price_cents ? `Sign up and pay ${euro(g.price_cents)}` : 'Sign up, it’s free'}: ${location.origin}/g/${g.id.slice(0, 8)}`].join('\n'))}`;
    const photo = (g, sizes) => { const [name, at] = PHOTOS[g.event] || PHOTOS.other; return h('img', { src: `${root}assets/images/${name}.webp`, srcset: `${root}assets/images/${name}-sm.webp 640w, ${root}assets/images/${name}.webp 1400w`, sizes, alt: '', loading: 'lazy', style: `object-position: ${at}` }); };

    let timer = 0;
    function lead(g) {
        const cells = ['days', 'hours', 'minutes'].map((unit) => { const b = h('b', {}, '0'); return { b, box: h('span', {}, b, unit) }; });
        const tick = () => { const m = Math.max(0, Math.ceil((T.at(g.starts_at) - T.now()) / 60000)); [Math.floor(m / 1440), Math.floor(m / 60) % 24, m % 60].forEach((v, i) => { cells[i].b.textContent = String(v).padStart(2, '0'); }); if (!m) T.refresh(true); };
        clearInterval(timer);
        if (!isOn(g)) { tick(); timer = setInterval(tick, 10000); }
        return h('article', { class: 'show__lead' }, photo(g, '100vw'),
            h('div', { class: 'show__text' }, h('p', { class: 'show__kind' }, kind(g), h('span', {}, isOn(g) ? 'On now' : T.daysTo(g.starts_at) === 0 ? 'Today' : T.inWords(g.starts_at))), h('h3', {}, g.title),
                h('p', { class: 'show__when' }, h('strong', {}, `${long(g)}, ${hours(g)}`), g.venue), g.about ? h('p', { class: 'show__about' }, g.about) : null,
                h('div', { class: 'show__go' }, can(g) ? h('a', { class: 'btn btn--primary btn--lg', href: href(g) }, g.price_cents ? `Sign up, ${euro(g.price_cents)}` : 'Sign up, it’s free') : h('strong', {}, isOn(g) ? 'It’s happening now' : g.open ? 'Full' : 'Sign-up has closed'),
                    isOn(g) ? null : h('a', { class: 'btn btn--outline btn--lg', href: invite(g), target: '_blank', rel: 'noopener' }, 'Invite friends on WhatsApp'))),
            isOn(g) ? null : h('div', { class: 'show__side' }, h('div', { class: 'show__clock', 'aria-hidden': 'true' }, cells.map((c) => c.box)), can(g) ? h('p', {}, places(g)) : null));
    }
    const small = (g) => h('li', {}, h('a', { class: 'show__card', href: href(g) }, photo(g, '(min-width: 900px) 400px, 80vw'), h('span', { class: 'show__date' }, h('b', {}, String(Number(g.starts_at.slice(8, 10)))), T.say(g.starts_at, { month: 'short' })),
        h('span', { class: 'show__body' }, h('small', {}, kind(g)), h('strong', {}, g.title), h('span', {}, `${T.say(g.starts_at, { weekday: 'long' })}, ${g.starts_at.slice(11)}, ${g.venue}`), h('em', {}, can(g) ? `${g.price_cents ? euro(g.price_cents) : 'Free'}. ${places(g)}` : g.open ? 'Full' : 'Sign-up closed'))));
    T.live((games) => {
        const list = (games || []).filter((g) => g.event && T.at(g.ends_at) > T.now());
        box.hidden = !list.length;
        clearInterval(timer);
        const inside = box.querySelector('.show');
        const held = inside.contains(document.activeElement) && document.activeElement.href;
        inside.replaceChildren(...(list.length ? [lead(list[0]), list.length > 1 ? h('ul', { class: 'show__more' }, list.slice(1, 7).map(small)) : null].filter(Boolean) : []));
        if (held) [...inside.querySelectorAll('a')].find((a) => a.href === held)?.focus({ preventScroll: true });
    });
})();
