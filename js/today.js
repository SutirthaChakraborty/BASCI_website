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
    let asking;
    const games = () => (asking ||= fetch('/api/sessions').then((r) => (r.ok ? r.json() : null)).then((list) => (Array.isArray(list) ? list.filter((g) => at(g.ends_at) > now()) : null)).catch(() => null));

    return { day, real, number, now, at, say, daysTo, inWords, next, games, pick: (list, salt = 0) => list[(((number + salt) % list.length) + list.length) % list.length] };
})();
