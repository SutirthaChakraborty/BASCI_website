/* The homepage. What it shows depends on the day in Dublin (js/today.js). */
(() => {
    'use strict';
    const T = window.Today;
    const $ = (s, el = document) => el.querySelector(s);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const h = (tag, props = {}, ...kids) => {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) if (v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
        n.append(...kids.flat().filter((c) => c !== null && c !== undefined && c !== false));
        return n;
    };
    /* Fetched whole: not every host lets a video be skipped through, and Safari won't play one that can't. */
    const clip = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return URL.createObjectURL(await r.blob()); };
    const WHATSAPP = 'https://chat.whatsapp.com/BxOEwjvvwfD2DPd3N13Vkd';
    const euro = (c) => `€${c % 100 ? (c / 100).toFixed(2) : c / 100}`;

    /* ---------- The closing picture changes daily ---------- */
    function shot() {
        const [name, alt, from] = T.pick([
            ['film/derby-2026-everyone', 'Both teams and the referees together after the Roy Sinha Memorial Derby Cup', '50% 35%'],
            ['club/football-team-sunny-2', 'Players in bibs on a green pitch in the sun', '50% 62%'],
            ['film/the-strike', 'A player swings at the ball with the goal ahead', '50% 40%'],
            ['club/football-team-winter-wide', 'Players lined up on the pitch on a grey day', '50% 60%'],
            ['film/red-and-white', 'Two teams lined up together on the pitch', '50% 40%'],
            ['film/on-the-run', 'A player on the run with the ball', '50% 40%']
        ]);
        const img = $('#shotImg');
        img.src = `assets/images/${name}.webp`;
        img.alt = alt;
        img.style.objectPosition = from;
    }

    /* ---------- The next Wednesday and the next Saturday ---------- */
    const nice = (wall) => { const n = T.daysTo(wall); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : T.say(wall, n < 7 ? { weekday: 'long' } : { weekday: 'long', day: 'numeric', month: 'long' }); };
    /** One entry for each weekly session, with the bookable game on that day if there is one, plus any other game coming up. */
    function sessions(games) {
        const open = (games || []).filter((g) => g.sport === 'football' && !g.event);
        const list = (window.CLUB_WEEK || []).map((w) => {
            let on = T.next(w.weekday);
            while (T.off.has(on)) on = T.next(w.weekday, new Date(Date.parse(on) + 864e5).toISOString().slice(0, 10)); // called off this week
            const was = (g) => g.moved_from?.slice(0, 10) === on; // this week's session, moved to another day
            const game = open.find(was) || open.find((g) => !g.moved_from && new Date(`${g.starts_at.slice(0, 10)}T12:00Z`).getUTCDay() === w.weekday && T.daysTo(g.starts_at) < 14);
            return { on: game ? game.starts_at.slice(0, 10) : on, title: w.title, where: game ? game.venue : w.where, game };
        });
        for (const game of open) {
            const day = new Date(`${game.starts_at.slice(0, 10)}T12:00Z`).getUTCDay();
            if (T.daysTo(game.starts_at) < 14 && !list.some((s) => s.game === game) && (game.moved_from || !(window.CLUB_WEEK || []).some((w) => w.weekday === day))) list.push({ on: game.starts_at.slice(0, 10), title: game.title, where: game.venue, game });
        }
        return list.sort((a, b) => a.on.localeCompare(b.on));
    }

    /* ---------- Hero: today, and a clock running down to the next bookable game ---------- */
    const missing = (g) => { const n = g.needed - g.players.length, w = g.event ? ['person', 'people'] : ['player', 'players']; return `${n} ${g.players.length ? 'more ' : ''}${n === 1 ? w[0] : w[1]} needed`; };
    const needs = (g) => (g.players.length >= g.needed ? 'We have enough players and are booking the pitch.' : `Sign-ups are open: ${g.players.length ? `${g.players.length} signed up, ` : ''}${missing(g)}.`);
    let clock = 0;
    function hero(list, games) {
        const board = $('#heroBoard'), join = $('#heroJoin');
        clearInterval(clock); // drawn again when the games change
        board.replaceChildren();
        board.hidden = true;
        join.href = 'pages/play.html';
        join.textContent = 'Join the next game';
        const live = list.find((s) => s.game && T.at(s.game.starts_at) <= T.now())?.game;
        const next = list.filter((s) => s.game && T.at(s.game.starts_at) > T.now()).sort((a, b) => a.game.starts_at.localeCompare(b.game.starts_at))[0]?.game;
        const today = T.say(T.day, { weekday: 'long', day: 'numeric', month: 'long' });
        const event = (games || []).find((g) => g.event && g.starts_at.slice(0, 10) === T.day);
        const big = (window.CLUB_EVENTS || []).find((e) => e.on === T.day) || (event && { title: event.title, from: [event.starts_at.slice(11)], where: event.venue }); // a tournament or a club night beats an ordinary week
        const first = list[0];
        $('#heroToday').textContent = big ? `${today}. It’s the day of the ${big.title}${big.from?.[0] ? `, from ${big.from[0]}` : ''}${big.where ? ` at ${big.where}` : ''}.`
            : live ? `${today}. We’re playing right now at ${live.venue}, until ${live.ends_at.slice(11)}.`
                : first ? `${today}. Next up: ${first.title.replace('Coached', 'coached')}, ${nice(first.on)}${first.game ? ` at ${first.game.starts_at.slice(11)}` : ''}, ${first.where}.${first.game && !first.game.confirmed ? ` ${needs(first.game)}` : ''}` : `${today}.`;
        if (!next) return;
        if (next.open && next.taken < next.capacity) { join.href = `pages/play.html#book=${next.id}`; join.textContent = `${next.confirmed ? 'Join' : 'Register for'} ${T.daysTo(next.starts_at) < 7 ? `${T.say(next.starts_at, { weekday: 'long' })}’s` : 'the next'} game`; }

        const cells = ['days', 'hours', 'minutes', 'seconds'].map((unit) => { const b = h('b', {}, '00'); return { b, box: h('span', {}, b, unit) }; });
        const tick = () => {
            const s = Math.max(0, Math.floor((T.at(next.starts_at) - T.now()) / 1000));
            [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].forEach((v, i) => { const t = String(v).padStart(2, '0'); if (cells[i].b.textContent === t) return; cells[i].b.textContent = t; if (!calm && !document.hidden) cells[i].b.animate([{ transform: 'translateY(-22%) skewX(-8deg)', opacity: .35 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'ease-out' }); });
            if (s === 0) { clearInterval(clock); location.reload(); }
        };
        board.append(h('p', {}, `${T.say(next.starts_at, { weekday: 'long' })}’s ${next.confirmed ? 'kick-off' : 'planned kick-off'} in`), h('div', { class: 'clock', 'aria-hidden': 'true' }, cells.map((c) => c.box)));
        board.hidden = false;
        clock = setInterval(tick, 1000);
        tick();
    }

    /* the layers slide a little against each other as the pointer moves */
    function depth() {
        const stage = $('#hero');
        if (calm || !matchMedia('(hover: hover)').matches) return;
        let queued = false;
        stage.addEventListener('pointermove', (e) => {
            if (queued) return;
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                stage.style.setProperty('--px', (e.clientX / innerWidth - .5).toFixed(3));
                stage.style.setProperty('--py', (e.clientY / innerHeight - .5).toFixed(3));
            });
        });
    }

    /* ---------- Take your spot: a floodlit pitch with a shirt for every place ---------- */
    const SAY_POS = { GK: 'in goal', DEF: 'in defence', MID: 'in midfield', FWD: 'up front' };
    const NAME_POS = { GK: 'Goalkeeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward' };
    function spots(list) {
        const days = $('#spotDays');
        const field = $('#spotField');
        const text = $('#spotText');
        const join = $('#spotJoin');
        const phone = matchMedia('(max-width: 700px)');
        const NS = 'http://www.w3.org/2000/svg';
        let on = list[0];
        let mine = null; // { i, pos }
        if (!on) return;

        /** A place on the ground (across and away from us, both 0 to 1) as seen from the stand. */
        const see = (x, y) => {
            const k = phone.matches ? .42 : .75;
            const size = 1 / (1 + k * (1 - y));
            const far = 1 / (1 + k);
            return { x: .5 + (x - .5) * size, y: (size - far) / (1 - far), size };
        };
        /** Every place on the pitch, half on each side. */
        function places(n) {
            const out = [];
            [Math.ceil(n / 2), Math.floor(n / 2)].forEach((side, s) => {
                const rest = Math.max(0, side - 1);
                const fwd = Math.max(rest ? 1 : 0, Math.round(rest * .28));
                const def = Math.floor((rest - fwd) / 2);
                [['GK', side ? 1 : 0, .05], ['DEF', def, .17], ['MID', rest - fwd - def, .3], ['FWD', fwd, .425]].forEach(([pos, count, along]) => {
                    for (let i = 0; i < count; i += 1) {
                        const across = (i + .5) / count;
                        const a = s ? 1 - along : along;
                        out.push(phone.matches ? { pos, x: across, y: a } : { pos, x: a, y: .05 + across * .9 });
                    }
                });
            });
            return out;
        }
        function ground() {
            const W = 1000;
            const H = phone.matches ? 1350 : 520;
            const at = (x, y) => { const p = see(x, y); return `${(p.x * W).toFixed(1)} ${(p.y * H).toFixed(1)}`; };
            const shape = (...pts) => `M${pts.map(([x, y]) => (phone.matches ? at(y, x) : at(x, y))).join('L')}`; // x runs from goal to goal
            const make = (d, cls) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); return p; };
            const svg = document.createElementNS(NS, 'svg');
            svg.setAttribute('viewBox', `-6 -6 ${W + 12} ${H + 12}`);
            svg.setAttribute('aria-hidden', 'true');
            for (let i = 0; i < 10; i += 1) svg.append(make(`${shape([i / 10, 0], [(i + 1) / 10, 0], [(i + 1) / 10, 1], [i / 10, 1])}Z`, i % 2 ? 'grass grass--b' : 'grass'));
            const ring = Array.from({ length: 49 }, (_, i) => { const a = i / 48 * Math.PI * 2; return [.5 + Math.cos(a) * (phone.matches ? .1 : .085), .5 + Math.sin(a) * (phone.matches ? .15 : .17)]; });
            const box = (a, b, c, d) => `${shape([a, b], [c, b], [c, d], [a, d])}Z`;
            svg.append(make([box(0, 0, 1, 1), shape([.5, 0], [.5, 1]), shape(...ring), box(0, .22, .145, .78), box(1, .22, .855, .78), box(0, .37, .055, .63), box(1, .37, .945, .63)].join(''), 'line'));
            return svg;
        }
        const shirt = () => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 48 44'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M16 3 3 11l5 11 5-3v22h22V19l5 3 5-11L32 3c-2 4-14 4-16 0Z'); s.append(p); return s; };

        /* The ball goes round the team, and to you as soon as you have taken a spot. */
        let ball = null;
        let holder = null;
        let next = 0;
        const spot = (n) => ({ x: parseFloat(n.style.left) / 100 * field.clientWidth, y: parseFloat(n.style.top) / 100 * field.clientHeight, s: Number(n.style.getPropertyValue('--s')) });
        const hop = (n) => $('svg', n).animate([{ transform: 'none' }, { transform: 'translateY(-26%) rotate(-5deg)', offset: .4 }, { transform: 'none' }], { duration: 340, easing: 'ease-out' });
        function pass(to) {
            clearTimeout(next);
            if (!ball || !onScreen || document.hidden || window.BASCI.still()) return;
            const all = [...field.querySelectorAll('.place')];
            const from = holder || all[0];
            const a = spot(from);
            const near = all.filter((n) => n !== from).sort((m, n) => Math.hypot(spot(m).x - a.x, spot(m).y - a.y) - Math.hypot(spot(n).x - a.x, spot(n).y - a.y)).slice(1, 7);
            const target = to || near[Math.floor(Math.random() * near.length)];
            if (!target) return;
            const b = spot(target);
            const far = Math.hypot(b.x - a.x, b.y - a.y);
            const lift = far > field.clientWidth * .25 ? far * .28 : 0; // long ones go through the air
            const time = 260 + far * 1.1;
            const at = (k) => `translate(${a.x + (b.x - a.x) * k}px, ${a.y + (b.y - a.y) * k - lift * 4 * k * (1 - k)}px) scale(${(a.s + (b.s - a.s) * k) * (1 + (lift ? .5 : 0) * 4 * k * (1 - k))}) rotate(${(b.x - a.x) * k * 2}deg)`;
            ball.style.zIndex = 130;
            ball.animate([0, .2, .4, .6, .8, 1].map((k) => ({ transform: at(k), opacity: 1 })), { duration: time, fill: 'forwards', easing: 'linear' });
            holder = target;
            setTimeout(() => { if (holder === target && target.isConnected) hop(target); }, time - 60);
            next = setTimeout(pass, time + 420 + Math.random() * 500);
        }
        let onScreen = false;
        new IntersectionObserver(([e]) => {
            onScreen = e.isIntersecting;
            if (!onScreen) { clearTimeout(next); return; }
            if (!calm && !field.classList.contains('is-out')) {
                // the teams run out
                field.classList.add('is-out');
                field.querySelectorAll('.place').forEach((n, i) => $('svg', n).animate([{ transform: 'translateY(-260%) rotate(-20deg)', opacity: 0 }, { transform: 'translateY(10%) rotate(4deg)', opacity: 1, offset: .7 }, { transform: 'none', opacity: 1 }], { duration: 520, delay: i * 38, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'backwards' }));
                next = setTimeout(pass, 1400);
            } else pass();
        }, { threshold: .25 }).observe(field);
        document.addEventListener('visibilitychange', () => pass());
        document.addEventListener('click', (e) => { if (e.target.closest('.boards__stop')) setTimeout(pass, 50); });

        function draw() {
            days.replaceChildren(...list.map((s) => h('button', { type: 'button', class: 'day', 'aria-pressed': String(s === on), 'data-on': s.on },
                h('b', {}, T.say(s.on, { weekday: 'short' })),
                h('span', {}, h('strong', {}, s.title), `${T.say(s.on, { day: 'numeric', month: 'long' })}${s.game ? `, ${s.game.starts_at.slice(11)}` : ''}`,
                    h('em', {}, !s.game ? s.where : !s.game.open ? 'Booking closed' : s.game.taken >= s.game.capacity ? 'Full' : s.game.confirmed ? `${s.game.capacity - s.game.taken} of ${s.game.capacity} places left` : s.game.players.length >= s.game.needed ? 'Enough players, booking the pitch' : missing(s.game))))));
            const g = on.game;
            const size = Math.min(22, g ? g.capacity : 14);
            const all = places(size);
            const names = new Map();
            const free = (pos) => all.findIndex((p, i) => !names.has(i) && (!pos || p.pos === pos));
            for (const p of g?.players || []) { let i = free(p.position); if (i < 0) i = free(); if (i >= 0) names.set(i, p.name || 'Player'); }
            for (let n = (g?.players || []).length; g && n < g.taken; n += 1) { const i = free(); if (i >= 0) names.set(i, 'Paying'); }
            if (mine && (names.has(mine.i) || mine.i >= all.length)) mine = null;
            field.replaceChildren(ground(), ...all.map((p, i) => {
                const v = see(p.x, p.y);
                const style = `left: ${(v.x * 100).toFixed(2)}%; top: ${(v.y * 100).toFixed(2)}%; --s: ${v.size.toFixed(3)}; z-index: ${Math.round(v.y * 100) + 1}`;
                if (names.has(i)) return h('span', { class: 'place is-taken', style }, shirt(), h('small', {}, names.get(i)));
                const me = mine?.i === i;
                return h('button', { type: 'button', class: 'place', style, 'data-i': i, 'aria-pressed': String(me), 'aria-label': `${NAME_POS[p.pos]}, free${me ? ', your pick' : ''}` }, shirt(), h('small', {}, me ? 'You' : p.pos));
            }));
            field.hidden = false;
            if (!calm && window.BASCI?.football) { ball = h('span', { class: 'pass', 'aria-hidden': 'true' }, window.BASCI.football()); field.append(ball); holder = null; if (field.classList.contains('is-out')) pass(mine ? field.querySelector(`[data-i="${mine.i}"]`) : null); }

            const when = `${T.say(on.on, { weekday: 'long', day: 'numeric', month: 'long' })}${g ? `, ${g.starts_at.slice(11)}–${g.ends_at.slice(11)}` : ''}, ${on.where}.`;
            const can = g && g.open && g.taken < g.capacity;
            text.textContent = `${mine ? `You, ${SAY_POS[mine.pos]}. ` : ''}${when} ${can ? (g.price_cents ? `${g.pricing === 'split' ? 'About ' : ''}${euro(g.price_cents)}.` : 'Free.') + (g.confirmed ? '' : ` ${needs(g)}`) : g ? (g.open ? 'It’s full.' : 'Booking has closed.') : 'The time and price go up in the WhatsApp group.'}`;
            join.textContent = can ? (mine ? 'Take this spot' : `${g.confirmed ? 'Join' : 'Register for'} ${T.say(on.on, { weekday: 'long' })}`) : g ? 'See the game' : 'Say you’re in on WhatsApp';
            join.href = can ? `pages/play.html#book=${g.id}${mine ? `&position=${mine.pos}` : ''}` : g ? 'pages/play.html' : WHATSAPP;
            join.target = g ? '' : '_blank';
            join.rel = 'noopener';
            join.nextElementSibling.hidden = !g; // one WhatsApp button is enough
        }
        days.addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b) return;
            on = list.find((s) => s.on === b.dataset.on && $('strong', b).textContent === s.title) || on;
            draw();
            days.querySelector('[aria-pressed="true"]').focus();
        });
        field.addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b) return;
            const i = Number(b.dataset.i);
            const old = b.getBoundingClientRect();
            mine = mine?.i === i ? null : { i, pos: places(Math.min(22, on.game ? on.game.capacity : 14))[i].pos };
            draw();
            const now = field.querySelector(`[data-i="${i}"]`);
            now?.focus({ preventScroll: true });
            if (mine && old.width) setTimeout(() => window.BASCI?.crumb?.(old.x + old.width / 2, old.y + old.height * .7), 260);
            if (mine && !calm && old.width) $('svg', now).animate([{ transform: 'translateY(-160%) rotate(-14deg)', opacity: 0 }, { transform: 'translateY(8%) rotate(3deg)', opacity: 1, offset: .7 }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2, .8, .3, 1)' });
        });
        phone.addEventListener('change', () => { mine = null; draw(); });
        draw();
        return (fresh) => { const was = on; list = fresh; on = list.find((s) => s.game && s.game.id === was.game?.id) || list.find((s) => s.title === was.title) || list[0]; draw(); };
    }

    /* ---------- More than football: one door open at a time ---------- */
    function doors() {
        const all = [...document.querySelectorAll('.door')];
        const box = $('#doors');
        const show = (door) => all.forEach((d) => { const is = d === door; d.classList.toggle('is-open', is); $('button', d).setAttribute('aria-expanded', String(is)); });
        box.classList.add('is-live');
        const wide = matchMedia('(min-width: 900px) and (hover: hover)');
        all.forEach((d) => {
            d.addEventListener('click', (e) => { if (!e.target.closest('a')) show(d); });
            d.addEventListener('pointerenter', () => { if (wide.matches) show(d); });
        });
        const asked = () => all.find((d) => `#${d.id}` === location.hash);
        addEventListener('hashchange', () => { if (asked()) show(asked()); });
        show(asked() || T.pick(all)); // a different one stands open each day
    }

    /* ---------- The year in pictures opens at this time of year ---------- */
    function year() {
        const reel = $('#yearReel');
        const cards = [...reel.children];
        const to = (left, smooth) => reel.scrollTo({ left, behavior: smooth && !calm ? 'smooth' : 'auto' });
        const pad = () => parseFloat(getComputedStyle(reel).paddingLeft);
        const month = Number(T.day.slice(5, 7));
        const start = month === 12 ? cards[0] : cards.find((c) => Number(c.dataset.month) >= month) || cards[0];
        to(start.offsetLeft - pad());
        const move = (way) => { const step = cards[1].offsetLeft - cards[0].offsetLeft; to(reel.scrollLeft + way * step, true); };
        $('#yearBack').addEventListener('click', () => move(-1));
        $('#yearOn').addEventListener('click', () => move(1));
        // drag with a mouse; fingers and trackpads scroll it already
        let from = null;
        reel.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0) from = { x: e.clientX, left: reel.scrollLeft }; });
        addEventListener('pointermove', (e) => { if (from) { reel.classList.add('is-held'); reel.scrollLeft = from.left - (e.clientX - from.x); } });
        addEventListener('pointerup', () => { from = null; reel.classList.remove('is-held'); });
        reel.addEventListener('dragstart', (e) => e.preventDefault());
    }

    /* ---------- Penalty of the day: the film stops as the boot meets the ball ---------- */
    const KICKS = [
        { file: 'penalty-1', stop: 2.25, end: 'saved' },
        { file: 'penalty-2', stop: 2.45, end: 'goal' },
        { file: 'penalty-3', stop: 2.4, end: 'saved' },
        { file: 'penalty-4', stop: 2.3, end: 'post' },
        { file: 'penalty-5', stop: 2.4, end: 'saved' }
    ];
    const SAY = { goal: 'It’s in.', saved: 'Saved.', post: 'Off the post.' };
    function penalty() {
        const box = $('#penalty');
        const video = $('video', box);
        const start = $('#kickStart');
        const ask = $('#kickAsk');
        const done = $('#kickDone');
        const KEY = 'basci-kicks'; // { day, right, run }: how many days in a row were called right
        const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
        const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private browsing */ } };
        let at = 0; // 0 is today's kick, then the rest for fun
        let kick;
        let stage = 'ready';

        function load() {
            kick = T.pick(KICKS, at);
            stage = 'ready';
            video.poster = `assets/video/${kick.file}.webp`;
            if (video.src) URL.revokeObjectURL(video.src);
            video.removeAttribute('src');
            video.load();
            start.hidden = false;
            start.disabled = false;
            start.textContent = 'Take the penalty';
            ask.hidden = true;
            done.hidden = true;
        }
        function watch() {
            if (stage === 'run-up' && video.currentTime >= kick.stop) {
                video.pause();
                video.currentTime = kick.stop;
                stage = 'asking';
                box.classList.add('is-held');
                ask.hidden = false;
                $('button', ask).focus({ preventScroll: true });
                return;
            }
            if (stage === 'run-up' && !video.paused) requestAnimationFrame(watch);
        }
        start.addEventListener('click', async () => {
            start.disabled = true;
            start.textContent = 'Placing the ball…';
            try {
                video.src = await clip(`assets/video/${kick.file}.mp4`);
                stage = 'run-up';
                await video.play();
                start.hidden = true;
                watch();
            } catch {
                stage = 'ready';
                start.disabled = false;
                start.textContent = 'That didn’t load. Try again';
            }
        });
        ask.addEventListener('click', (e) => {
            const guess = e.target.closest('button')?.value;
            if (!guess || stage !== 'asking') return;
            stage = 'result';
            ask.hidden = true;
            box.classList.remove('is-held');
            const right = guess === kick.end;
            const told = () => {
                if (stage !== 'result') return;
                stage = 'over';
                let more = '';
                if (at === 0) {
                    const was = read();
                    if (was.day !== T.day) {
                        const yesterday = new Date(Date.parse(T.day) - 864e5).toISOString().slice(0, 10);
                        write({ day: T.day, run: right ? (was.day === yesterday ? was.run || 0 : 0) + 1 : 0 });
                    }
                    const { run } = read();
                    more = run > 1 ? ` That’s ${run} days in a row.` : ' There’s a new one tomorrow.';
                }
                $('p', done).textContent = `${SAY[kick.end]} ${right ? 'You called it.' : `You said ${{ goal: 'goal', saved: 'saved', post: 'post' }[guess]}.`}${more}`;
                done.hidden = false;
                $('button', done).focus({ preventScroll: true });
            };
            video.onended = told;
            video.play().catch(told);
        });
        done.addEventListener('click', (e) => {
            if (e.target.closest('#kickNext')) { at += 1; load(); start.click(); }
            else if (e.target.closest('#kickAgain')) {
                stage = 'over';
                video.currentTime = 1.2;
                video.play().catch(() => {});
            }
        });
        load();
    }

    for (const part of [shot, depth, doors, year, penalty]) {
        try { part(); } catch (err) { console.error(`BASCI: ${part.name} failed`, err); }
    }
    /* Dates the club is asking about */
    fetch('/api/polls').then((r) => (r.ok ? r.json() : [])).then((list) => {
        if (!Array.isArray(list) || !list.length) return;
        const p = list[0];
        const say = p.dates.slice(0, 3).map((d) => T.say(d.starts_at.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short' })).join(', ');
        $('#askFree').append(h('strong', {}, `Are you free for ${p.title}?`), ` ${say}. `, h('a', { href: 'pages/play.html#polls' }, list.length > 1 ? `Answer this and ${list.length - 1} more` : 'Tell us if you can come'));
        $('#askFree').hidden = false;
    }).catch(() => { /* no booking service here */ });
    let redraw = null;
    T.live((games) => { const list = sessions(games); hero(list, games); if (redraw) redraw(list); else redraw = spots(list); });
    // left open overnight? show the new day
    document.addEventListener('visibilitychange', () => {
        const now = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Dublin' }).slice(0, 10);
        if (!document.hidden && now !== T.real) location.reload();
    });
})();
