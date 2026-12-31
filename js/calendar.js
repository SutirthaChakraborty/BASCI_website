/* The club calendar. It opens on today, mixes the club's big days
   (js/events-data.js) with the games open for booking, and moves things from
   "coming up" to "played" by itself as the days pass. */
(async () => {
    'use strict';
    const box = document.querySelector('[data-calendar]');
    const T = window.Today;
    if (!box || !T || !window.CLUB_EVENTS) return;
    const root = box.dataset.calendar; // path from this page to the site root
    const KINDS = { football: 'Weekly football', tournament: 'Tournaments', social: 'Social and more', women: 'Women', hike: 'Hikes', badminton: 'Badminton', cricket: 'Cricket' };
    const ONE = { football: 'Weekly football', tournament: 'Tournament', social: 'Social', women: 'Women', hike: 'Hike', badminton: 'Badminton', cricket: 'Cricket' };

    const h = (tag, props = {}, ...kids) => {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
            else if (v === true) n.setAttribute(k, '');
            else if (v !== false && v != null) n.setAttribute(k, v);
        }
        n.append(...kids.flat().filter((c) => c != null && c !== false));
        return n;
    };

    const missing = (g) => { const n = g.needed - g.players.length, w = g.event ? ['person', 'people'] : ['player', 'players']; return `${n} ${g.players.length ? 'more ' : ''}${n === 1 ? w[0] : w[1]} needed`; };
    let games = (await T.games()) || [];
    let events = [];
    // The weekly sessions, for the year ahead. A bookable game takes the place of the plain entry on its day.
    const limit = Date.parse(T.day) + 365 * 864e5;
    function gather() {
        events = [
            ...window.CLUB_EVENTS.map((e) => ({ ...e, start: e.on.length > 7 && e.from?.[0] ? `${e.on}T${e.from[0]}` : null, end: e.from?.[1] ? `${e.on}T${e.from[1]}` : null })),
            ...games.map((g) => ({
                on: g.starts_at.slice(0, 10), start: g.starts_at, end: g.ends_at, title: g.title, where: g.venue, game: g,
                kind: g.event ? (KINDS[g.event] ? g.event : 'social') : g.sport === 'other' ? 'social' : g.sport,
                note: !g.open ? 'Booking closed' : g.taken >= g.capacity ? 'Full' : `${g.moved_from ? 'New time. ' : ''}${g.confirmed ? (g.event ? 'It’s going ahead. ' : 'Game on. ') : `Signing up: ${g.players.length >= g.needed ? `enough ${g.event ? 'people' : 'players'}` : missing(g)}. `}${g.capacity - g.taken} of ${g.capacity} places left`
            }))
        ];
        for (const w of window.CLUB_WEEK || []) {
            for (let on = T.next(w.weekday); Date.parse(on) < limit; on = T.next(w.weekday, new Date(Date.parse(on) + 864e5).toISOString().slice(0, 10))) {
                if (!T.off.has(on) && !events.some((e) => (e.on === on && e.kind === w.kind) || e.game?.moved_from?.slice(0, 10) === on)) events.push({ ...w, on, start: null, end: null, weekly: true });
            }
        }
        events.sort((a, b) => a.on.localeCompare(b.on));
    }
    gather();
    // A month without a day counts as over once the month has passed.
    const isPast = (e) => (e.end ? T.at(e.end) < T.now() : e.on.length > 7 ? e.on < T.day : e.on < T.day.slice(0, 7));

    let kind = 'all';
    let month = T.day.slice(0, 7);
    let picked = null; // a day, or null
    let moved = false; // has the visitor left the opening view?
    const shown = () => events.filter((e) => kind === 'all' || e.kind === kind);
    const monthName = (m) => T.say(`${m}-01`, { month: 'long', year: 'numeric' });
    const step = (n) => { const d = new Date(`${month}-01T12:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

    /** A file any calendar app opens. Only offered for dates that are still to come. */
    function save(e) {
        const stamp = (wall) => new Date(T.at(wall)).toISOString().replace(/[-:]|\.\d{3}/g, '');
        const text = (s) => String(s).replace(/([\\;,])/g, '\\$1');
        const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BASCI//Club calendar//EN', 'BEGIN:VEVENT', `UID:${e.game?.id || `${e.on}-${e.kind}`}@basci`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')}`,
            e.start ? `DTSTART:${stamp(e.start)}` : `DTSTART;VALUE=DATE:${e.on.replace(/-/g, '')}`, e.end && `DTEND:${stamp(e.end)}`,
            `SUMMARY:${text(e.title)}`, e.where && `LOCATION:${text(e.where)}`, 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean);
        const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
        h('a', { href: url, download: `basci-${e.on}.ics` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function item(e) {
        const past = isPast(e);
        const time = e.start && `${e.start.slice(11)}${e.end ? `–${e.end.slice(11)}` : ''}`;
        return h('li', {},
            h('div', { class: 'cal__when' }, e.on.length > 7 ? [h('b', {}, String(Number(e.on.slice(8)))), T.say(e.on, { month: 'short', year: 'numeric' })] : [h('b', {}, T.say(`${e.on}-01`, { month: 'short' })), e.on.slice(0, 4)]),
            h('div', {},
                h('h4', {}, e.title),
                h('p', { class: 'cal__kind', style: `--kind: var(--${e.kind})` }, [e.game?.event_label || (e.game?.event === 'social' ? 'Meet and greet' : e.game?.event === 'other' ? 'Event' : ONE[e.kind]), !past && e.on.length > 7 ? T.inWords(e.on) : null].filter(Boolean).join(', ')),
                time || e.where ? h('p', {}, [time, e.where].filter(Boolean).join(', ')) : null,
                e.note ? h('p', {}, e.note) : null,
                h('div', { class: 'cal__links' },
                    e.game?.open && e.game.taken < e.game.capacity ? h('a', { href: `${root}pages/play.html#book=${e.game.id}` }, e.game.confirmed ? 'Book a place' : 'Register') : null,
                    e.weekly ? h('a', { href: 'https://chat.whatsapp.com/BxOEwjvvwfD2DPd3N13Vkd', target: '_blank', rel: 'noopener' }, 'Join on WhatsApp') : null,
                    !past && e.on.length > 7 && !e.weekly ? h('button', { type: 'button', 'aria-label': `Add ${e.title} to my calendar`, onclick: () => save(e) }, 'Add to my calendar') : null,
                    e.photo ? h('a', { href: `${root}assets/images/${e.photo}`, target: '_blank', rel: 'noopener', 'aria-label': `See the picture: ${e.title}` }, 'See the picture') : null)));
    }

    const filters = h('div', { class: 'cal__filters', role: 'group', 'aria-label': 'Show' },
        ['all', ...Object.keys(KINDS).filter((k) => events.some((e) => e.kind === k))].map((k) =>
            h('button', { type: 'button', 'data-kind': k, style: k === 'all' ? null : `--kind: var(--${k})`, onclick: () => { kind = k; picked = null; draw(); } }, k === 'all' ? 'Everything' : KINDS[k])));
    const months = h('div', { class: 'cal__months', role: 'group', 'aria-label': 'Month' });
    const title = h('h3', { 'aria-live': 'polite' });
    const go = (m) => { month = m; picked = null; moved = m !== T.day.slice(0, 7); draw(); };
    const body = h('tbody');
    const agenda = h('div', { class: 'cal__agenda' });
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    box.replaceChildren(filters, months, h('div', { class: 'cal__layout' },
        h('div', {},
            h('div', { class: 'cal__bar' }, title,
                h('button', { type: 'button', 'aria-label': 'Previous month', onclick: () => go(step(-1)) }, '←'),
                h('button', { type: 'button', onclick: () => go(T.day.slice(0, 7)) }, 'Today'),
                h('button', { type: 'button', 'aria-label': 'Next month', onclick: () => go(step(1)) }, '→')),
            h('table', {}, h('thead', {}, h('tr', {}, days.map((d) => h('th', { scope: 'col', abbr: d }, d.slice(0, 3))))), body)),
        agenda));

    function draw() {
        const list = shown();
        filters.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
        title.textContent = monthName(month);
        // The whole year at a glance: a dot for every big day in the month.
        months.replaceChildren(...Array.from({ length: 12 }, (_, i) => {
            const m = `${month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`;
            const big = list.filter((e) => e.on.startsWith(m) && !e.weekly && !e.game);
            return h('button', { type: 'button', 'aria-pressed': String(m === month), 'aria-label': `${monthName(m)}${big.length ? `: ${big.map((e) => e.title).join(', ')}` : ''}`, onclick: () => { go(m); months.children[i].focus(); } },
                T.say(`${m}-01`, { month: 'short' }), h('span', { 'aria-hidden': 'true' }, big.map((e) => h('i', { class: 'cal__dot', style: `--kind: var(--${e.kind})` }))));
        }));

        const first = new Date(`${month}-01T12:00Z`);
        first.setUTCDate(1 - ((first.getUTCDay() + 6) % 7)); // back to Monday
        const rows = [];
        for (let d = first; rows.length < 6 && (rows.length === 0 || d.toISOString().slice(0, 7) <= month);) {
            const cells = [];
            for (let i = 0; i < 7; i += 1) {
                const date = d.toISOString().slice(0, 10);
                const on = date.startsWith(month) ? list.filter((e) => e.on === date).sort((a, b) => !!a.weekly - !!b.weekly) : []; // a big day gives the cell its colour
                const n = String(Number(date.slice(8)));
                const cls = [!date.startsWith(month) && 'is-out', date < T.day && 'is-past', date === T.day && 'is-today'].filter(Boolean).join(' ');
                cells.push(h('td', { class: cls || null, 'aria-current': date === T.day ? 'date' : null }, on.length
                    ? h('button', { type: 'button', class: `cal__day${on.every((e) => e.weekly) ? ' is-weekly' : ''}`, style: `--kind: var(--${on[0].kind})`, 'data-day': date, 'aria-pressed': String(picked === date), 'aria-label': `${T.say(date, { day: 'numeric', month: 'long' })}: ${on.map((e) => e.title).join(', ')}`,
                        onclick: () => { picked = picked === date ? null : date; draw(); body.querySelector(`[data-day="${date}"]`)?.focus(); } }, n)
                    : h('span', { class: 'cal__day' }, n)));
                d = new Date(d.getTime() + 864e5);
            }
            rows.push(h('tr', {}, cells));
        }
        body.replaceChildren(...rows);

        const soon = list.filter((e) => !isPast(e));
        const past = list.filter(isPast).reverse();
        const ul = (items) => h('ul', {}, items.map(item));
        const jump = (e, label) => h('p', { class: 'cal__links' }, h('button', { type: 'button', onclick: () => go(e.on.slice(0, 7)) }, `${label}: ${e.title}, ${monthName(e.on.slice(0, 7))}`));
        if (picked) {
            agenda.replaceChildren(h('h3', {}, T.say(picked, { weekday: 'long', day: 'numeric', month: 'long' })), ul(list.filter((e) => e.on === picked)));
        } else if (moved) {
            const here = list.filter((e) => e.on.startsWith(month) && !e.weekly);
            const next = list.find((e) => e.on.slice(0, 7) > month && !e.weekly);
            const before = list.filter((e) => e.on.slice(0, 7) < month).pop();
            agenda.replaceChildren(h('h3', {}, monthName(month)),
                here.length ? ul(here) : h('p', {}, month >= T.day.slice(0, 7) ? 'No big days set for this month yet. The weekly sessions carry on: tap a day to see one.' : 'Nothing on the calendar this month.'),
                ...(here.length ? [] : [before && jump(before, 'Before'), next && jump(next, 'After')].filter(Boolean)));
        } else {
            agenda.replaceChildren(
                h('h3', {}, 'Coming up'),
                soon.length ? ul(soon.slice(0, 3)) : h('p', { class: 'cal__note' }, 'The next dates go on the WhatsApp group first, then here.'),
                ...(past.length ? [h('h3', { style: 'margin-top: 28px' }, 'Most recent'), ul(past.slice(0, soon.length > 1 ? 1 : 2))] : []));
        }
    }
    draw();
    const state = (list) => JSON.stringify([list, [...T.off]]);
    let drawn = state(games);
    T.live((list) => { if (!list || state(list) === drawn) return; drawn = state(list); games = list; gather(); draw(); });
})();
