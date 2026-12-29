/**
 * What day is it in Dublin? Everything on the site that changes daily asks here.
 * Add ?date=2027-01-02 to a page's address to see how it will look on another day.
 */
window.Today = (() => {
    'use strict';
    const DAY = 864e5;
    const inDublin = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Dublin' }).replace(' ', 'T'); // 2026-12-29T13:05:00
    const real = inDublin(Date.now()).slice(0, 10);
    const asked = new URLSearchParams(location.search).get('date');
    const day = /^\d{4}-\d{2}-\d{2}$/.test(asked || '') && !Number.isNaN(Date.parse(asked)) ? asked : real;
    const shift = Date.parse(day) - Date.parse(real);
    const number = Math.round(Date.parse(day) / DAY);

    /** Irish wall-clock time ("2027-01-02T15:00") to a moment in time, summer time included. */
    const at = (wall) => {
        const guess = Date.parse(`${wall.slice(0, 16)}:00Z`);
        return guess - (Date.parse(`${inDublin(guess)}Z`) - guess);
    };
    const now = () => Date.now() + shift;
    const daysTo = (wall) => Math.round((Date.parse(wall.slice(0, 10)) - Date.parse(day)) / DAY);
    /** Written as it is on the club's clock, whatever time zone the visitor is in. */
    const say = (wall, opts) => new Intl.DateTimeFormat('en-IE', { timeZone: 'UTC', ...opts }).format(new Date(`${wall.slice(0, 10)}T12:00Z`));
    const inWords = (wall) => { const n = daysTo(wall); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`; };

    /** The next date (today included) that falls on a weekday: 0 is Sunday. */
    const next = (weekday, from = day) => { const d = new Date(`${from}T12:00Z`); d.setUTCDate(d.getUTCDate() + ((weekday - d.getUTCDay() + 7) % 7)); return d.toISOString().slice(0, 10); };

    /** Games open for booking. null means there is no booking service here (for example on GitHub Pages). */
    let asking, known;
    const current = (list) => (Array.isArray(list) ? list.filter((g) => at(g.ends_at) > now()) : null);
    const off = new Set(); // weekly dates that were called off
    const read = (path) => fetch(path).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    async function ask() {
        const [list, days] = await Promise.all([read('/api/sessions'), read('/api/days-off')]);
        if (Array.isArray(days)) { off.clear(); for (const d of days) off.add(d); }
        return current(list);
    }
    const games = () => (asking ||= ask().then((list) => { known = state(list); return list; }));

    const state = (list) => JSON.stringify([list, [...off]]);

    /* What is changed in Club Admin shows on pages that are already open, within a minute or when the visitor comes back to them. */
    const watching = [];
    async function refresh(always = false) {
        await games();
        const list = await ask();
        if (!list || (!always && state(list) === known)) return; // nothing new, or no connection for a moment
        known = state(list);
        asking = Promise.resolve(list);
        for (const fn of watching) try { fn(list); } catch (err) { console.error('BASCI: refresh failed', err); }
    }
    /** Run `fn` with the games now, and again whenever they change. */
    const live = (fn) => { watching.push(fn); return games().then(fn).catch((err) => console.error('BASCI: games failed', err)); };
    setInterval(() => { if (watching.length && !document.hidden) refresh(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (watching.length && !document.hidden) refresh(); });

    return { day, real, number, now, at, say, daysTo, inWords, next, games, off, live, refresh, pick: (list, salt = 0) => list[(((number + salt) % list.length) + list.length) % list.length] };
})();
