/* Match day on the website: line-ups on the pitch, results, awards, training plans, the weather,
   the pop-up for what is next and football headlines. Everything comes from what Club Admin holds
   and follows it within a minute. Names are first names only, and only of players who did not hide theirs. */
window.Matchday = (() => {
    'use strict';
    const NS = 'http://www.w3.org/2000/svg';
    /** Build a node. Words always go in as text, never as HTML. */
    const h = (tag, props = {}, ...kids) => {
        const n = ['svg', 'path', 'text'].includes(tag) ? document.createElementNS(NS, tag) : document.createElement(tag);
        for (const [k, v] of Object.entries(props)) { if (v === null || v === undefined || v === false) continue; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v); }
        n.append(...kids.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
        return n;
    };
    const say = (wall, opts) => new Intl.DateTimeFormat('en-IE', { timeZone: 'UTC', ...opts }).format(new Date(`${wall.slice(0, 10)}T12:00Z`));
    const time = (wall) => wall.slice(11, 16);
    const POSITIONS = { GK: 'Goalkeeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward', ANY: 'Anywhere' };
    const PHASES = { warmup: 'Warm-up', technical: 'Technique', passing: 'Passing', possession: 'Possession', finishing: 'Finishing', defending: 'Defending', game: 'Game', cooldown: 'Cool-down' };
    const sfx = (name) => { try { window.BASCI?.sfx?.(name); } catch { /* no sound */ } };

    /* ---------- The weather for the hour of the game ---------- */
    const sky = (code, night) => (code === 0 ? [night ? '🌙' : '☀️', 'Clear'] : code <= 2 ? [night ? '☁️' : '⛅', 'Partly cloudy'] : code === 3 ? ['☁️', 'Cloudy'] : code <= 48 ? ['🌫️', 'Fog'] : code <= 57 ? ['🌦️', 'Drizzle'] : code <= 67 ? ['🌧️', 'Rain'] : code <= 77 ? ['🌨️', 'Snow'] : code <= 82 ? ['🌧️', 'Showers'] : code <= 86 ? ['🌨️', 'Snow showers'] : ['⛈️', 'Thunderstorm']);
    function weather(w, startsAt) {
        if (!w || typeof w.temp !== 'number') return null;
        const hour = Number(startsAt.slice(11, 13)), [icon, words] = sky(w.code ?? 3, hour >= 18 || hour < 7);
        return h('span', { cls: 'wx', title: 'Forecast for the start of the game, from Open-Meteo' }, h('b', { 'aria-hidden': 'true' }, icon), `${w.temp}° ${words}`, h('small', {}, [w.rain !== null && w.rain !== undefined ? `rain ${w.rain}%` : null, `wind ${w.wind} km/h`].filter(Boolean).join(' · ')));
    }
    const stars = (n) => h('span', { cls: 'md-stars', role: 'img', 'aria-label': `${n} of 5 stars` }, '★'.repeat(n), h('i', {}, '★'.repeat(5 - n)));

    /* ---------- Line-ups ---------- */
    const KITS = [['#d9f23c', '#0d1f17'], ['#ffffff', '#0d1f17'], ['#f0561d', '#ffffff'], ['#3b57d6', '#ffffff']];
    function lineup(teams) {
        let i = 0;
        const shirt = (p, [fill, ink]) => h('li', { cls: 'md-shirt', style: `--i:${i++}`, 'aria-label': `${p.name || 'Player'}, ${POSITIONS[p.position]}` },
            h('svg', { viewBox: '0 0 48 44', 'aria-hidden': 'true' }, h('path', { d: 'M16 3 3 11l5 11 5-3v22h22V19l5 3 5-11L32 3c-2 4-14 4-16 0Z', fill, stroke: '#0d1f17', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }),
                h('text', { x: 24, y: 29, 'text-anchor': 'middle', fill: ink, 'font-size': p.position.length > 2 ? 10 : 12, 'font-weight': 800 }, p.position === 'ANY' ? '★' : p.position)),
            h('span', {}, p.name || 'Player'));
        const half = (t, k) => h('div', { cls: 'md-half' }, [['GK'], ['DEF'], ['MID', 'ANY'], ['FWD']].map((keys) => h('ul', { cls: 'md-line' }, t.players.filter((p) => keys.includes(p.position)).map((p) => shirt(p, KITS[k % 4])))));
        if (teams.length === 2) return h('div', { cls: 'md-pitch', role: 'group', 'aria-label': `${teams[0].name} against ${teams[1].name}` }, teams.map(half));
        return h('div', { cls: 'md-pitches' }, teams.map((t, k) => h('section', { cls: 'md-pitch', 'aria-label': t.name }, h('h4', {}, h('i', { style: `--kit:${KITS[k % 4][0]}` }), t.name), half(t, k))));
    }
    const teamNames = (teams) => (teams.length === 2 ? h('p', { cls: 'md-teams' }, h('span', {}, h('i', { style: `--kit:${KITS[0][0]}` }), teams[0].name), h('b', {}, 'v'), h('span', {}, h('i', { style: `--kit:${KITS[1][0]}` }), teams[1].name)) : null);

    /* ---------- A training plan: what, when and a video of each drill ---------- */
    function plan(p, startsAt) {
        const [hh, mm] = time(startsAt).split(':').map(Number);
        const at = (min) => { const t = hh * 60 + mm + min; return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
        return h('ol', { cls: 'plan-line' }, p.parts.map((d) => h('li', { 'data-phase': d.phase },
            h('time', {}, at(d.from)),
            h('div', {}, h('h4', {}, d.name, h('small', {}, `${d.minutes} min · ${PHASES[d.phase] || 'Drill'}`)),
                d.note ? h('p', {}, h('strong', {}, 'Coach’s note: '), d.note) : null,
                d.how ? h('details', {}, h('summary', {}, 'How it works'), h('p', {}, d.how), d.coach ? h('p', { cls: 'plan-tip' }, d.coach) : null) : null,
                h('a', { cls: `plan-watch ${d.video ? '' : 'plan-watch--find'}`, href: d.video || d.search, target: '_blank', rel: 'noopener', 'aria-label': d.video ? `Watch ${d.name} on YouTube${d.by ? `, by ${d.by}` : ''}` : `Find a video of ${d.name} on YouTube` }, d.video ? 'Watch the drill' : 'Find a video'),
                d.video && d.by ? h('small', { cls: 'plan-by' }, `Video by ${d.by}, on YouTube`) : null))));
    }

    /* ---------- The player's own club card, on the booking page. Only that player ever gets this. ---------- */
    function clubCard(p) {
        const c = p.card;
        if (!c) return null;
        const name = p.name.split(' ')[0], hour = new Date().getHours();
        const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Dublin' }).format(new Date());
        const birthday = p.birth_day && p.birth_month && Number(today.slice(5, 7)) === p.birth_month && Number(today.slice(8, 10)) === p.birth_day;
        const steps = [1, 5, 10, 25, 50, 100, 200], reached = steps.filter((n) => p.games >= n).pop(), ahead = steps.find((n) => p.games < n);
        const badges = [reached ? (reached === 1 ? 'First game played' : `${reached} games played`) : null, c.streak >= 2 ? `${c.streak} weeks in a row` : null, c.awards ? `Player of the match${c.awards > 1 ? ` × ${c.awards}` : ''}` : null, c.months ? `Player of the month${c.months > 1 ? ` × ${c.months}` : ''}` : null, p.member ? 'Club member' : null].filter(Boolean);
        const n = c.next;
        const role = !n ? 'No game booked yet. Pick one below and you’re in.' : n.team ? `You’re in ${n.team} as ${POSITIONS[p.position] === 'Anywhere' ? 'an all-rounder' : `a ${POSITIONS[p.position].toLowerCase()}`}${n.with ? `, with ${n.with} team-mate${n.with === 1 ? '' : 's'}` : ''}.`
            : n.training ? 'A coached practice. The plan of drills is on the game below.' : n.confirmed ? 'The game is on. The teams are being drawn.' : 'You’re signed up. Teams are drawn once the pitch is booked.';
        const cell = (label, ...kids) => h('div', { cls: 'club-card__cell' }, h('small', {}, label), kids);
        return h('section', { cls: 'club-card', 'aria-label': 'Your club card' },
            h('h3', {}, birthday ? `Happy birthday, ${name}!` : `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, ${name}`),
            badges.length || ahead ? h('ul', { cls: 'club-badges', 'aria-label': 'Your badges' }, badges.map((b) => h('li', {}, b)), ahead ? h('li', { cls: 'is-next' }, p.games ? `${ahead - p.games} more to ${ahead} games` : 'Play your first game for your first badge') : null) : null,
            h('div', { cls: 'club-card__grid' },
                cell('Next up', n ? h('strong', {}, `${n.title}, ${say(n.starts_at, { weekday: 'short', day: 'numeric', month: 'short' })} at ${time(n.starts_at)}`) : null, h('p', {}, role)),
                c.last ? cell(`Last game · ${say(c.last.on, { day: 'numeric', month: 'short' })}`, stars(c.last.stars), c.last.potm ? h('strong', {}, 'Player of the match') : null, c.last.remark ? h('p', { cls: 'md-quote' }, c.last.remark) : null, h('p', { cls: 'md-soft' }, c.last.from_coach ? 'From your coach' : 'From the club')) : null,
                cell(c.note ? 'A note from your coach' : 'From the club', h('p', {}, c.note || c.hello))),
            h('ul', { cls: 'md-stats' }, [[p.games, p.games === 1 ? 'game played' : 'games played'], c.streak ? [c.streak, c.streak === 1 ? 'week running' : 'weeks in a row'] : null, c.average ? [c.average.toFixed(1), 'average stars'] : null, c.since ? [say(c.since, { month: 'short', year: 'numeric' }), 'with us since'] : null].filter(Boolean).map(([v, l]) => h('li', {}, h('b', {}, String(v)), h('span', {}, l)))));
    }

    return { h, say, time, weather, stars, lineup, teamNames, plan, clubCard, sfx, POSITIONS };
})();

/* ---------- The homepage: the Match day section, the pop-up and the headlines ---------- */
(() => {
    'use strict';
    const section = document.getElementById('matchday'), box = document.getElementById('mdBoard');
    const T = window.Today;
    if (!section || !box || !T) return;
    const { h, say, time, weather, lineup, teamNames, plan, sfx } = window.Matchday;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const link = (g) => `/g/${g.id.slice(0, 8)}`;
    const when = (g) => `${say(g.starts_at, { weekday: 'long', day: 'numeric', month: 'long' })}, ${time(g.starts_at)}–${time(g.ends_at)}`;
    const missing = (g) => { const n = g.needed - g.players.length; return `${n} ${g.players.length ? 'more ' : ''}${n === 1 ? 'player' : 'players'} needed`; };
    /** What Club Admin says about the website, as soon as it is known. */
    const site = new Promise((done) => { const now = () => done(window.BASCI?.site || {}); document.addEventListener('basci:site', now, { once: true }); setTimeout(now, 2500); });

    let games = [], board = null, drawn = '';
    function draw() {
        const next = games.find((g) => !g.event && !g.training) || games.find((g) => !g.event);
        const practice = games.find((g) => g.training && g.plan);
        const result = board?.results?.[0], month = board?.month;
        const sign = JSON.stringify([next, practice, result, month]);
        if (sign === drawn) return;
        const first = !drawn;
        drawn = sign;
        section.hidden = !(next || practice || result || month);
        if (section.hidden) return;
        const parts = [];
        if (next) {
            const days = T.daysTo(next.starts_at);
            parts.push(h('article', { cls: `md-box md-stage ${first ? '' : 'is-in'}` }, h('p', { cls: 'md-kicker' }, next.teams ? 'The line-ups' : 'The pitch is waiting'),
                next.teams ? [teamNames(next.teams), lineup(next.teams)] : h('div', { cls: 'md-wait' }, h('strong', {}, next.confirmed ? 'Teams are drawn as players join' : 'Line-ups appear here once the pitch is booked'),
                    next.confirmed ? null : h('div', { cls: 'md-meter', role: 'img', 'aria-label': `${next.players.length} of ${next.needed} players signed up` }, h('i', { style: `width:${Math.min(100, Math.round(next.players.length / next.needed * 100))}%` })),
                    h('p', {}, next.confirmed ? `${next.players.length} signed up so far.` : next.players.length ? `${next.players.length} of ${next.needed} signed up. ${missing(next)}.` : `${next.needed} players needed. Be the first to sign up.`))),
            h('article', { cls: 'md-box md-next' }, h('p', { cls: 'md-kicker' }, 'Next game'), h('h3', {}, next.title),
                h('p', { cls: 'md-count' }, days <= 0 ? 'Today' : String(days), days <= 0 ? null : h('small', {}, days === 1 ? 'day to go' : 'days to go')),
                h('p', { cls: 'md-when' }, when(next)), h('p', { cls: 'md-soft' }, next.venue),
                h('div', { cls: 'md-pop__row' }, h('span', { cls: `md-tag ${next.confirmed ? 'md-tag--on' : ''}` }, next.confirmed ? 'Game on: the pitch is booked' : next.players.length >= next.needed ? 'Enough players: booking the pitch' : missing(next)), weather(next.weather, next.starts_at)),
                next.teams ? h('p', { cls: 'md-soft' }, 'Find your name on the pitch. The letters on the shirt are where you play: GK in goal, DEF at the back, MID in the middle, FWD up front.') : null,
                h('div', { cls: 'btn-row' }, h('a', { cls: 'btn btn--primary', href: link(next) }, next.open && next.taken < next.capacity ? (next.confirmed ? 'Join this game' : 'Register for this game') : 'See this game'))));
        }
        if (result) {
            const sc = result.score, named = sc && sc.every((x) => x.team);
            parts.push(h('article', { cls: 'md-box md-result' }, h('p', { cls: 'md-kicker' }, `${sc ? 'Full time' : 'Last time out'} · ${say(result.on, { weekday: 'short', day: 'numeric', month: 'short' })}`), h('h3', {}, result.title),
                sc ? (sc.length === 2 ? h('div', { cls: 'md-score', role: 'img', 'aria-label': named ? `${sc[0].team} ${sc[0].goals}, ${sc[1].team} ${sc[1].goals}` : `${sc[0].goals} to ${sc[1].goals}` }, h('span', {}, sc[0].team || ''), h('strong', {}, `${sc[0].goals}–${sc[1].goals}`), h('span', {}, sc[1].team || ''))
                    : h('div', { cls: 'md-score md-score--many' }, sc.map((x) => h('div', {}, h('strong', {}, String(x.goals)), h('span', {}, x.team || ''))))) : null,
                result.note ? h('p', { cls: 'md-quote' }, result.note) : null,
                result.potm ? h('div', { cls: 'md-hero' }, h('span', { cls: 'md-medal', 'aria-hidden': 'true' }, '★'), h('div', {}, h('small', {}, 'Player of the match'), h('strong', {}, result.potm.name || 'One of our players'))) : null,
                result.stars.length ? [h('p', { cls: 'md-soft' }, 'Five stars this week'), h('ul', { cls: 'md-five' }, result.stars.map((p) => h('li', {}, p.name || 'A player')))] : null));
        }
        if (month) parts.push(h('article', { cls: 'md-box md-month' }, h('p', { cls: 'md-kicker' }, `Player of the month · ${month.label}`),
            h('div', { cls: 'md-month__who' }, month.avatar ? h('img', { src: `/api/avatars/${month.avatar}`, alt: '', loading: 'lazy' }) : h('span', { cls: 'md-medal', 'aria-hidden': 'true' }, '★'), h('strong', {}, month.name || 'One of our players')),
            h('p', {}, month.why),
            h('ul', { cls: 'md-stats' }, [[month.games, month.games === 1 ? 'game' : 'games'], [month.stars, 'stars'], month.awards ? [month.awards, month.awards === 1 ? 'match award' : 'match awards'] : null].filter((x) => x && x[0]).map(([v, l]) => h('li', {}, h('b', {}, String(v)), h('span', {}, l))))));
        if (practice) parts.push(h('article', { cls: 'md-box md-train' }, h('p', { cls: 'md-kicker' }, 'Next practice: the plan'), h('h3', {}, `${practice.title}, ${say(practice.starts_at, { weekday: 'short', day: 'numeric', month: 'short' })}`),
            h('div', { cls: 'md-pop__row' }, h('span', { cls: 'md-when' }, `${time(practice.starts_at)}–${time(practice.ends_at)}, ${practice.venue}`), weather(practice.weather, practice.starts_at)),
            plan(practice.plan, practice.starts_at),
            h('div', { cls: 'btn-row' }, h('a', { cls: 'btn btn--primary', href: link(practice) }, 'Come to this practice'))));
        if (games.some((g) => g.weather)) parts.push(h('p', { cls: 'md-soft', style: 'grid-column:1/-1;font-size:.8125rem' }, 'Weather: ', h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Open-Meteo'), ', for the hour each game starts. It updates through the day.'));
        box.replaceChildren(...parts);
        const stage = box.querySelector('.md-stage:not(.is-in)');
        if (stage) new IntersectionObserver(([e], o) => { if (e.isIntersecting) { stage.classList.add('is-in'); if (stage.querySelector('.md-shirt')) sfx('whistle'); o.disconnect(); } }, { threshold: .3 }).observe(stage);
        const award = box.querySelector('.md-hero, .md-month');
        if (award && first) new IntersectionObserver(([e], o) => { if (e.isIntersecting) { sfx('cheer'); o.disconnect(); } }, { threshold: .6 }).observe(award);
    }
    const ask = async () => { try { const r = await fetch('/api/matchday'); if (r.ok) { board = await r.json(); draw(); } } catch { /* no booking service here */ } };
    T.live((list) => { games = list || []; draw(); popup(); });
    ask();
    setInterval(() => { if (!document.hidden) ask(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) ask(); });

    /* ---------- A pop-up for the next game and the next event: once a day, and gone at a tap ---------- */
    let asked = false;
    async function popup() {
        if (asked || !games.length) return;
        asked = true;
        const game = games.find((g) => !g.event), event = games.find((g) => g.event);
        const items = [game, event].filter(Boolean), key = `${T.real}:${items.map((g) => g.id.slice(0, 8)).join(',')}`;
        // Not for someone who is in the middle of something: back from paying, or sent straight to a part of the page.
        if (location.hash || [...new URLSearchParams(location.search).keys()].some((k) => !['date', 'intro', 'popup'].includes(k))) return;
        try { if (localStorage.getItem('basci-pop') === key && !new URLSearchParams(location.search).has('popup')) return; } catch { /* private browsing: it shows */ }
        if ((await site).popup === false) return;
        while (document.documentElement.classList.contains('intro-on')) await new Promise((r) => setTimeout(r, 300));
        await new Promise((r) => setTimeout(r, 1400));
        if (document.querySelector('dialog[open]')) return;
        const close = () => { try { localStorage.setItem('basci-pop', key); } catch { /* it shows again next time */ } pop.close(); };
        const item = (g) => h('article', { cls: 'md-pop__item' },
            h('div', { cls: 'md-pop__date', 'aria-hidden': 'true' }, h('span', {}, say(g.starts_at, { weekday: 'short' })), h('strong', {}, say(g.starts_at, { day: 'numeric' })), h('span', {}, say(g.starts_at, { month: 'short' }))),
            h('div', {}, h('p', { cls: 'md-kicker' }, g.event ? (g.event_label || 'Coming event') : g.training ? 'Next practice' : 'Next game'), h('h3', {}, g.title)),
            h('p', {}, `${when(g)}. ${g.venue}`),
            h('div', { cls: 'md-pop__row' }, g.event ? null : h('span', { cls: `md-tag ${g.confirmed ? 'md-tag--on' : ''}` }, g.confirmed ? 'Game on' : g.players.length >= g.needed ? 'Enough players' : missing(g)), weather(g.weather, g.starts_at),
                h('a', { cls: 'btn btn--primary btn--sm', href: link(g) }, g.event ? 'See the event' : g.confirmed ? 'Join' : 'Register')));
        const pop = h('dialog', { cls: 'md-pop', 'aria-labelledby': 'mdPopTitle' }, h('div', { cls: 'md-pop__in' },
            h('div', { cls: 'md-pop__top' }, h('div', {}, h('p', { cls: 'md-kicker' }, T.inWords(items[0].starts_at) === 'today' ? 'Today at BASCI' : 'Coming up at BASCI'), h('h2', { id: 'mdPopTitle' }, 'Don’t miss it')),
                h('button', { type: 'button', cls: 'md-pop__x', 'aria-label': 'Close', onclick: close }, '×')),
            items.map(item), h('div', { cls: 'md-pop__foot' }, h('button', { type: 'button', cls: 'md-pop__later', onclick: close }, 'Not now'))));
        pop.addEventListener('click', (e) => { if (e.target === pop) close(); }); // a tap outside the card
        pop.addEventListener('cancel', () => { try { localStorage.setItem('basci-pop', key); } catch { /* fine */ } });
        pop.addEventListener('close', () => pop.remove());
        document.body.append(pop);
        pop.showModal();
        sfx('open');
    }

    /* ---------- Football headlines, one small card at a time ---------- */
    (async () => {
        try { if (sessionStorage.getItem('basci-news-closed') === '1') return; } catch { /* private browsing */ }
        if ((await site).news === false) return;
        let data;
        try { const r = await fetch('/api/news'); if (!r.ok) return; data = await r.json(); } catch { return; }
        const items = (data.items || []).filter((n) => n.title && /^https:\/\//.test(n.link)).slice(0, 6);
        if (!items.length) return;
        await new Promise((r) => setTimeout(r, 6000));
        while (document.querySelector('dialog[open]') || document.documentElement.classList.contains('intro-on')) await new Promise((r) => setTimeout(r, 1500));
        const ago = (at) => { if (!at) return ''; const m = Math.max(1, Math.round((Date.now() - at) / 60000)); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
        const a = h('a', { target: '_blank', rel: 'noopener' }), told = h('span', {}), dots = h('span', { cls: 'md-news__dots', 'aria-hidden': 'true' }, items.map(() => h('i', {})));
        let i = 0, held = false;
        const show = (n, turn) => { i = (n + items.length) % items.length; a.textContent = items[i].title; a.href = items[i].link; told.textContent = ago(items[i].at); [...dots.children].forEach((d, k) => d.classList.toggle('is-on', k === i)); if (turn && !calm) { card.classList.remove('is-turning'); void card.offsetWidth; card.classList.add('is-turning'); } };
        const card = h('aside', { cls: 'md-news', 'aria-label': 'Football headlines' },
            h('div', { cls: 'md-news__top' }, h('span', {}, `Football news · ${data.source || 'BBC Sport'}`), h('button', { type: 'button', cls: 'md-news__x', 'aria-label': 'Close the football headlines', onclick: () => { clearInterval(timer); card.remove(); try { sessionStorage.setItem('basci-news-closed', '1'); } catch { /* back on the next page */ } sfx('close'); } }, '×')),
            a, h('div', { cls: 'md-news__foot' }, told, dots));
        for (const kind of ['mouseenter', 'focusin']) card.addEventListener(kind, () => { held = true; });
        for (const kind of ['mouseleave', 'focusout']) card.addEventListener(kind, () => { held = false; });
        show(0, false);
        document.body.append(card);
        const timer = setInterval(() => { if (!held && !document.hidden && !window.BASCI?.still?.()) show(i + 1, true); }, 9000);
    })();
})();
