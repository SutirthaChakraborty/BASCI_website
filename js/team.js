/* The people on this page come from Club Admin, under Website. What is written in the page is the fallback. */
(() => {
    'use strict';
    const PLACE = { committee: '#committee .squad', coach: '#manager .container', women: '#womens-wing .squad' };
    const h = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) n.setAttribute(k, v); n.append(...kids.filter(Boolean)); return n; };
    const letters = (name) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
    const face = (p, cls) => (p.photo ? h('img', { src: p.photo, alt: p.name, width: 480, height: 640, loading: 'lazy' }) : h('span', { class: cls, 'aria-hidden': 'true' }, letters(p.name)));
    const card = (p) => h('article', { class: 'team-card' }, h('div', { class: 'team-card__image' }, face(p, 'team-card__letters')),
        h('div', { class: 'team-card__content' }, h('h3', { class: 'team-card__name' }, p.name), h('span', { class: 'team-card__role' }, p.role), p.about && h('p', { class: 'team-card__bio' }, p.about)));
    const feature = (p) => h('article', { class: 'manager' }, face(p, 'manager__letters'),
        h('div', { class: 'manager__body' }, h('h2', {}, p.name), h('p', { class: 'manager__role' }, p.role), p.about && h('p', {}, p.about), h('div', { class: 'btn-row' }, h('a', { class: 'btn btn--primary btn--lg', href: '../index.html#football' }, 'Train with the team'))));
    let last = '';
    async function load() {
        try {
            const r = await fetch('/api/team');
            if (!r.ok) return;
            const text = await r.text();
            if (text === last) return;
            const people = JSON.parse(text);
            last = text;
            for (const [group, where] of Object.entries(PLACE)) {
                const box = document.querySelector(where);
                if (!box) continue;
                const list = people.filter((p) => p.section === group);
                box.replaceChildren(...list.map(group === 'coach' ? feature : card));
                box.closest('section').hidden = !list.length;
            }
        } catch { /* no booking service here: the page stays as written */ }
    }
    load();
    setInterval(() => { if (!document.hidden) load(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
