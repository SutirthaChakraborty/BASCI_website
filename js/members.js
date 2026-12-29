/* The members who agreed to be shown, straight from Club Admin. Newest first. */
(() => {
    'use strict';
    const box = document.querySelector('[data-members]');
    if (!box) return;
    const SPORTS = { football: 'Football', cricket: 'Cricket', hiking: 'Hiking', badminton: 'Badminton', other: 'Other sports' };
    const most = Number(box.dataset.members) || Infinity; // how many to show on this page
    const h = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) n.setAttribute(k, v); n.append(...kids.filter(Boolean)); return n; };
    const face = (m) => (m.avatar ? h('img', { src: `/api/avatar/${m.avatar}`, alt: '', width: 320, height: 320, loading: 'lazy' }) : h('span', { class: 'member__letter', 'data-tone': [...m.name].reduce((n, c) => n + c.codePointAt(0), 0) % 4, 'aria-hidden': 'true' }, [...m.name][0].toUpperCase()));
    let last = '';
    async function load() {
        try {
            const r = await fetch('/api/members');
            if (!r.ok) return;
            const text = await r.text();
            if (text === last) return;
            const list = JSON.parse(text);
            last = text;
            box.hidden = !list.length;
            box.querySelector('.members').replaceChildren(...list.slice(0, most).map((m) => h('li', { class: 'member' }, face(m), h('strong', {}, m.name), h('small', {}, m.interests.map((i) => SPORTS[i]).join(', ') || (m.since ? `Since ${m.since}` : 'Member')))));
            const more = box.querySelector('[data-more]');
            if (more) more.hidden = list.length <= most;
        } catch { /* no booking service here, so there is nobody to show */ }
    }
    load();
    setInterval(() => { if (!document.hidden) load(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
