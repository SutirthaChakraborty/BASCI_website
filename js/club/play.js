(async () => {
    'use strict';
    const { el, api, euro, day, time, pitch, map, POSITIONS, remember, profile, face, whatsapp, inviteText } = window.Club;
    const $ = (id) => document.getElementById(id);
    const dialog = $('bookDialog');
    const form = $('bookForm');
    let group = 'https://chat.whatsapp.com/BxOEwjvvwfD2DPd3N13Vkd';
    let player = null;
    let chosen = null;
    if (new URLSearchParams(location.search).has('cancelled')) say('Your payment was cancelled and you have not been charged.');

    function say(message) { $('notice').textContent = message; $('notice').hidden = false; $('notice').scrollIntoView({ block: 'center' }); }
    const whatsappLink = () => el('a', { cls: 'btn btn--primary', href: group, target: '_blank', rel: 'noopener' }, 'Join the WhatsApp group');
    /** Run an action from a button: no double clicks, errors shown on the page. */
    const act = (fn) => async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        try { await fn(); } catch (err) { say(err.message); b.disabled = false; if (err.status === 409) load(); }
    };
    const go = (r) => { if (r.url) location.href = r.url; else return load(); };

    /* ---------- My card ---------- */
    function myCard(p) {
        const owes = p.available < 0;
        const topUp = (cents, label, cls = 'btn--outline') => el('button', { type: 'button', cls: `btn btn--sm ${cls}`, onclick: act(async () => go(await api('POST', '/topup', { amount_cents: cents }))) }, label);
        const position = el('select', { 'aria-label': 'Your position', onchange: async () => { try { await api('PUT', '/me', { position: position.value, phone: p.phone }); say('Position saved. It’s used to make fair teams.'); } catch (e) { say(e.message); } } }, Object.entries(POSITIONS).map(([v, l]) => el('option', { value: v }, l)));
        position.value = p.position;
        const amount = el('input', { type: 'number', min: 1, max: 500, step: '0.01', inputmode: 'decimal', placeholder: 'Other €', 'aria-label': 'Other amount in euro' });
        // Asked once, the first time an existing player opens their private link.
        const ask = p.ask_position ? el('div', { cls: 'my-card__ask', role: 'group', 'aria-labelledby': 'askPosition' }, el('h3', { id: 'askPosition' }, 'Where do you play?'), el('p', {}, 'We use this to make fair teams. You can change it any time.'),
            el('div', { cls: 'my-card__pay' }, Object.entries(POSITIONS).map(([v, l]) => el('button', { type: 'button', cls: 'btn btn--sm btn--outline', onclick: act(async () => { await api('PUT', '/me', { position: v, phone: p.phone }); await load(); say('Position saved.'); }) }, l)))) : null;
        return el('section', { cls: 'my-card', 'aria-label': 'Your account' }, ask, window.Matchday?.clubCard(p),
            p.called_off.map((g) => el('p', { cls: 'my-card__off' }, `${g.title} on ${day(g.starts_at)} isn’t going ahead. Anything you paid is on your balance. If you’d like it back instead, ask the club.`)),
            el('div', { cls: 'my-card__top' },
                el('div', { cls: 'my-card__me' }, p.avatar ? face(p) : null, el('div', {}, el('h2', {}, 'Your account'), el('p', {}, `${p.name} · ${p.games} ${p.games === 1 ? 'game' : 'games'} played`, p.member ? ' · Club member' : ''))),
                el('div', { cls: `my-card__balance ${owes ? 'is-owed' : ''}` }, el('span', {}, owes ? 'You owe' : 'Your balance'), el('strong', {}, euro(Math.abs(p.available))), p.reserved ? el('small', {}, `after ${euro(p.reserved)} for booked games`) : null)),
            el('div', { cls: 'my-card__pay' }, owes ? topUp(Math.max(100, -p.available), `Pay ${euro(Math.max(100, -p.available))} now`, 'btn--primary') : null,
                [1000, 2000, 5000].map((c) => topUp(c, `Add ${euro(c)}`)),
                el('form', { cls: 'my-card__other', onsubmit: (e) => { e.preventDefault(); act(async () => go(await api('POST', '/topup', { amount_cents: Math.round(Number(amount.value) * 100) })))({ currentTarget: e.submitter || e.target.querySelector('button') }); } }, amount, el('button', { cls: 'btn btn--sm btn--outline' }, 'Add'))),
            el('div', { cls: 'my-card__row' }, p.ask_position ? null : el('label', {}, 'I play as ', position)), myDetails(p),
            p.ledger.length ? el('details', {}, el('summary', {}, 'Payments and games'), el('ul', { cls: 'my-ledger' }, p.ledger.map((l) => el('li', {}, el('span', {}, l.note, el('small', {}, day(l.on_date, { day: 'numeric', month: 'short', year: 'numeric' }))), el('strong', { cls: l.amount_cents < 0 ? 'is-out' : '' }, `${l.amount_cents > 0 ? '+' : ''}${euro(l.amount_cents)}`))))) : null);
    }

    /** Birthday, size, sports and avatar. What is saved here is what the club sees. */
    function myDetails(p) {
        const mine = profile(p, { show: p.member ? p.show_on_site : null });
        const error = el('p', { cls: 'club-form__error', role: 'alert' }), save = el('button', { cls: 'btn btn--primary' }, 'Save my details');
        return el('details', {}, el('summary', {}, 'My details and avatar'), el('form', { cls: 'club-form my-card__details', onsubmit: async (e) => {
            e.preventDefault();
            save.disabled = true;
            error.textContent = '';
            try { await api('PUT', '/me', mine.read()); await load(); say('Your details are saved.'); } catch (err) { error.textContent = err.message; save.disabled = false; }
        } }, mine.node, error, el('div', {}, save)));
    }

    /** Above the games: whose account this is, and why the page knows. */
    function whoIs(p) {
        const owes = p.available < 0;
        return el('p', { cls: 'club-who' }, 'You’re booking as ', el('strong', {}, p.name), '. ', owes ? `You owe ${euro(-p.available)}. ` : p.available > 0 ? `You have ${euro(p.available)} to use. ` : '',
            'This device remembers you because your details were filled in on it. Nobody else sees this. ',
            el('button', { type: 'button', cls: 'club-link', onclick: () => { remember(null); location.reload(); } }, 'Not you? Forget me here'));
    }

    /* ---------- Sessions ---------- */
    function buttons(s) {
        const mine = player?.bookings.find((b) => b.session_id === s.id);
        const cancel = (label) => el('button', { type: 'button', cls: 'club-link', onclick: act(async () => { await api('POST', `/bookings/${mine.id}/cancel`, {}); say('You’re off the list. Anything you paid stays on your balance.'); await load(); }) }, label);
        if (mine?.status === 'confirmed') return [el('span', { cls: 'ticket__in' }, s.confirmed ? 'You’re in' : 'You’re signed up'), mine.can_cancel ? cancel('Can’t make it?') : el('small', {}, 'To cancel now, message the club.')];
        if (mine?.checkout_url) return [el('a', { cls: 'btn btn--primary', href: mine.checkout_url }, 'Finish paying'), cancel('Give up my place')];
        if (!s.open) return el('span', { cls: 'ticket__closed' }, 'Booking closed');
        if (s.taken >= s.capacity) return el('span', { cls: 'ticket__closed' }, 'Full');
        const join = (extra) => act(async () => go(await api('POST', '/book', { session_id: s.id, ...extra })));
        const joinWord = s.confirmed ? 'Join' : 'Register';
        if (!player) return el('button', { type: 'button', cls: 'btn btn--primary', onclick: () => open(s) }, s.price_cents ? `${joinWord} and pay ${euro(s.price_cents)}` : joinWord);
        const price = Math.round(s.price_cents * (1 - player.discount_pct / 100));
        const left = player.available - price;
        if (left >= 0) return [el('button', { type: 'button', cls: 'btn btn--primary', onclick: join() }, joinWord), price ? el('small', {}, `About ${euro(price)} from your balance`) : null];
        const due = Math.max(100, -left);
        const pay = el('button', { type: 'button', cls: 'btn btn--primary', onclick: join({ amount_cents: due }) }, `${joinWord} and pay ${euro(due)}`);
        return s.confirmed && left >= -player.can_owe_cents ? [pay, el('button', { type: 'button', cls: 'club-link', onclick: join() }, 'Join and pay later')] : [pay, player.available < 0 ? el('small', {}, 'Includes what you owe') : null];
    }
    /** Directions open in the phone's map app. The map itself only loads when asked for. */
    function place(s) {
        const w = s.where;
        if (!w) return null;
        const holder = el('div', { hidden: true });
        const toggle = w.lat === null ? null : el('button', { type: 'button', cls: 'club-link', 'aria-expanded': 'false', onclick: () => {
            if (!holder.firstChild) holder.append(map(w, s.venue));
            holder.hidden = !holder.hidden;
            toggle.textContent = holder.hidden ? 'Show map' : 'Hide map';
            toggle.setAttribute('aria-expanded', String(!holder.hidden));
        } }, 'Show map');
        return el('div', { cls: 'ticket__place' }, w.eircode ? el('span', {}, w.eircode) : null, el('a', { cls: 'club-link', href: w.directions, target: '_blank', rel: 'noopener' }, w.exact ? 'Directions' : 'Find on Google Maps'), toggle, holder);
    }
    /** Where the game stands: collecting players, waiting for the pitch, or on. */
    /** "9 more players needed": how many are still missing, in plain words. */
    const missing = (s) => { const n = s.needed - s.players.length, w = s.event ? ['person', 'people'] : ['player', 'players']; return `${n} ${s.players.length ? 'more ' : ''}${n === 1 ? w[0] : w[1]} needed`; };
    function stage(s) {
        const n = s.players.length;
        if (s.event && s.confirmed) return null;
        if (s.confirmed) return el('p', { cls: 'stage stage--on' }, el('strong', {}, s.event ? 'It’s going ahead' : 'Game on'), s.event ? '' : ' The pitch is booked.');
        const enough = n >= s.needed;
        return el('div', { cls: 'stage' }, el('p', {}, el('strong', {}, enough ? (s.event ? 'Enough people.' : 'Enough players.') : `${missing(s)}.`), enough ? ` The club is booking ${s.event ? 'it' : 'the pitch'} now.` : ` ${n ? `${n} of ${s.needed} signed up so far.` : 'Be the first to sign up.'} The club books ${s.event ? 'it' : 'the pitch'} once ${s.needed === 1 ? 'one has' : `all ${s.needed} have`} signed up.`),
            el('div', { cls: 'stage__bar', 'aria-hidden': 'true' }, el('i', { style: `width: ${Math.min(100, Math.round(n / s.needed * 100))}%` })));
    }
    const MD = window.Matchday;
    const EVENTS = { tournament: 'Tournament', women: 'Women’s event', social: 'Meet and greet', badminton: 'Badminton', cricket: 'Cricket', hike: 'Hike', other: 'Event' };
    function card(s) {
        const left = Math.max(0, s.capacity - s.taken);
        const waiting = s.taken - s.players.length;
        return el('article', { cls: 'ticket', id: `game-${s.id}` },
            el('div', { cls: 'ticket__date' }, el('span', {}, day(s.starts_at, { weekday: 'short' })), el('strong', {}, day(s.starts_at, { day: 'numeric' })), el('span', {}, day(s.starts_at, { month: 'short' }))),
            el('div', { cls: 'ticket__body' }, s.event ? el('p', { cls: 'ticket__kind' }, s.event_label || EVENTS[s.event]) : null, el('h3', {}, s.title), el('p', {}, `${time(s.starts_at)}–${time(s.ends_at)}, ${s.venue}`), MD?.weather(s.weather, s.starts_at), s.moved_from ? el('p', { cls: 'ticket__moved' }, `New time. It was ${day(s.moved_from)}, ${time(s.moved_from)}.`) : null, s.about ? el('p', { cls: 'ticket__about' }, s.about) : null, place(s), stage(s),
                s.capacity <= 30 ? el('div', { cls: 'spots', role: 'img', 'aria-label': `${s.taken} of ${s.capacity} places taken` }, Array.from({ length: s.capacity }, (_, i) => el('i', { cls: i < s.players.length ? 'is-in' : i < s.taken ? 'is-paying' : '' }))) : null,
                el('p', { cls: 'ticket__count' }, left ? `${left} of ${s.capacity} places left` : 'Full', waiting > 0 ? `, ${waiting} paying now` : ''),
                s.players.length && !s.teams ? el('details', {}, el('summary', {}, `${s.confirmed && !s.event ? 'Who’s playing' : 'Who’s signed up'} (${s.players.length})`), el('ul', { cls: 'club-players' }, s.players.map((p) => el('li', {}, p.name || 'Player')))) : null),
            el('div', { cls: 'ticket__buy' }, el('strong', {}, s.price_cents ? `${s.pricing === 'split' ? 'About ' : ''}${euro(s.price_cents)}` : 'Free'), buttons(s), s.open ? whatsapp(inviteText(s)) : null),
            s.teams ? el('div', { cls: 'ticket__teams' }, el('h4', {}, 'The teams'), pitch(s.teams)) : null,
            s.plan && MD ? el('div', { cls: 'ticket__plan' }, el('details', {}, el('summary', {}, `The training plan (${s.plan.parts.length} parts, ${s.plan.minutes} minutes)`), MD.plan(s.plan, s.starts_at))) : null);
    }

    /* ---------- Who's free? Dates the club is thinking about ---------- */
    const FREE = [['yes', 'I’m free'], ['maybe', 'Maybe'], ['no', 'Can’t']];
    function ask(p) {
        const chosen = Object.fromEntries(p.dates.map((d) => [d.id, player?.answers[d.id]]).filter(([, a]) => a));
        const error = el('p', { cls: 'club-form__error', role: 'alert' });
        const send = el('button', { cls: 'btn btn--primary' }, Object.keys(chosen).length ? 'Change my answer' : 'Send my answer');
        const tally = (d) => [d.yes ? `${d.yes} free` : null, d.maybe ? `${d.maybe} maybe` : null].filter(Boolean).join(', ') || 'No answers yet';
        const row = (d) => {
            const label = `${day(d.starts_at, { weekday: 'long', day: 'numeric', month: 'long' })}${d.starts_at.length > 10 ? `, ${time(d.starts_at)}` : ''}`;
            const options = FREE.map(([v, l]) => el('button', { type: 'button', cls: 'ask__pick', 'aria-pressed': String(chosen[d.id] === v), onclick: (e) => { chosen[d.id] = v; for (const b of options) b.setAttribute('aria-pressed', String(b === e.currentTarget)); error.textContent = ''; } }, l));
            return el('div', { cls: 'ask__date', role: 'group', 'aria-label': label }, el('div', {}, el('strong', {}, label), el('small', {}, tally(d))), el('div', { cls: 'ask__picks' }, options));
        };
        return el('form', { cls: 'club-form ask', id: `ask-${p.id}`, onsubmit: async (e) => {
            e.preventDefault();
            const f = e.currentTarget;
            if (!Object.keys(chosen).length) { error.textContent = 'Choose an answer for at least one date.'; return; }
            send.disabled = true;
            try { await api('POST', `/polls/${p.id}/answer`, { answers: chosen, ...window.Club.details(f) }); await load(); say('Thanks! Your answer is saved. You can change it here any time.'); } catch (err) { error.textContent = err.message; send.disabled = false; }
        } }, el('h3', {}, p.title), p.venue ? el('p', {}, p.venue) : null, p.note ? el('p', {}, p.note) : null, p.dates.map(row),
        player ? null : el('div', { cls: 'ask__who' }, el('label', {}, 'Your name ', el('input', { name: 'name', autocomplete: 'name', maxlength: 80, required: true })), el('label', {}, 'Email ', el('input', { name: 'email', type: 'email', autocomplete: 'email', maxlength: 200, required: true }))),
        error, el('div', { cls: 'club-form__actions' }, send));
    }
    async function polls() {
        let list = [];
        try { list = await api('GET', '/polls'); } catch { /* no booking service here */ }
        $('polls').replaceChildren(...(list.length ? [el('h2', {}, 'Are you free?'), el('p', { cls: 'club-hint' }, 'We’re thinking about these dates. Tell us if you could come. You don’t pay anything, and other visitors only see how many are free.'), ...list.map(ask)] : []));
        if (list.length && location.hash === '#polls' && !asked) $('polls').scrollIntoView();
        asked = true;
    }
    let asked = false;

    function open(s) {
        chosen = s;
        $('bookError').textContent = '';
        $('bookTitle').textContent = s.title;
        $('bookWhen').textContent = `${day(s.starts_at)}, ${time(s.starts_at)}–${time(s.ends_at)}, ${s.venue}`;
        $('bookTerms').textContent = s.confirmed ? '' : `This ${s.event ? 'event' : 'game'} goes ahead once ${s.needed} ${s.event ? 'people' : 'players'} have signed up and the ${s.event ? 'place' : 'pitch'} is booked. If it doesn’t, ${s.price_cents ? 'your money stays on your balance for another game, or you can ask us for it back' : 'we’ll take it off the list'}.`;
        $('bookTerms').hidden = s.confirmed;
        const position = form.elements.position; // only football teams need it
        if (position) position.closest('label').hidden = s.sport !== 'football';
        $('bookSubmit').textContent = s.price_cents ? `${s.confirmed ? 'Pay' : 'Register and pay'} ${euro(s.price_cents)}` : s.confirmed ? 'Join' : 'Register';
        $('bookSubmit').disabled = false;
        dialog.showModal();
    }
    /** Arriving from the homepage with a game, and maybe a position, already chosen: #book=<game>&position=DEF */
    let arrived = false;
    function arrive(list) {
        const want = new URLSearchParams(location.hash.slice(1));
        const s = list.find((g) => g.id === want.get('book'));
        if (!arrived && want.has('book') && !s) { arrived = true; say('That game is over or was called off. Here’s what’s coming up.'); }
        if (arrived || !s) return;
        arrived = true;
        if (POSITIONS[want.get('position')]) form.elements.position.value = want.get('position');
        if (!player && s.open && s.taken < s.capacity) { open(s); return; }
        const ticket = $(`game-${s.id}`);
        ticket.classList.add('is-chosen');
        ticket.scrollIntoView({ block: 'center' });
    }
    let drawn = '';
    async function load({ quiet = false } = {}) {
        player = await window.Club.me();
        if (!quiet || !$('me').querySelector('details[open]')) $('me').replaceChildren(player ? myCard(player) : '');
        $('whoIs').replaceChildren(player ? whoIs(player) : '');
        $('split').hidden = true;
        const asking = quiet ? null : polls(); // answers being typed are left alone
        try {
            const list = await api('GET', '/sessions');
            $('split').hidden = !list.some((s) => s.pricing === 'split');
            const now = JSON.stringify(list);
            if (quiet && now === drawn) { await asking; return; } // nothing new: leave the page as the visitor has it
            drawn = now;
            const open = [...$('sessions').querySelectorAll('article:has(details[open])')].map((a) => a.id);
            $('sessions').replaceChildren(...(list.length ? list.map(card) : [el('div', { cls: 'club-empty' }, el('h3', {}, 'No sessions open yet'), el('p', {}, 'New sessions are announced in the WhatsApp group.'), whatsappLink())]));
            for (const id of open) document.getElementById(id)?.querySelector('details')?.setAttribute('open', '');
            await asking;
            arrive(list);
        } catch (e) {
            // Until the booking service is live, the club's own SumUp page still takes football payments.
            $('sessions').replaceChildren(el('div', { cls: 'club-empty' }, el('h3', {}, e.offline ? 'Join this week’s game' : e.message), el('p', {}, 'Say you’re playing in the WhatsApp group, then pay your share by card.'), el('div', { cls: 'btn-row' }, whatsappLink(), el('a', { cls: 'btn btn--outline', href: 'https://pay.sumup.com/b2c/QS089B64', target: '_blank', rel: 'noopener' }, 'Pay for weekly football'))));
        }
    }

    $('bookClose').addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        $('bookSubmit').disabled = true;
        $('bookError').textContent = '';
        try {
            const r = await api('POST', '/book', { session_id: chosen.id, ...window.Club.details(form), hide_name: new FormData(form).has('hide_name') });
            if (!r.url) { dialog.close(); say(chosen.confirmed ? `You’re in! See you ${chosen.event ? 'there' : 'on the pitch'}.` : 'You’re signed up! Check back here to see when it’s confirmed.'); }
            await go(r);
        } catch (err) {
            $('bookError').textContent = err.message;
            $('bookSubmit').disabled = false;
            if (err.status === 409) load();
        }
    });
    // Coming back to the page: show the places and games as they are now.
    let left = 0;
    document.addEventListener('visibilitychange', () => { if (document.hidden) left = Date.now(); else if (left && Date.now() - left > 15000 && !dialog.open) load({ quiet: true }); });
    window.addEventListener('pageshow', (e) => { if (e.persisted) load(); }); // coming back from the payment page
    // Someone else signs up or pays while this page is open: the places and names follow within a minute.
    setInterval(() => { if (!document.hidden && !dialog.open) load({ quiet: true }); }, 60000);
    api('GET', '/club').then((c) => { group = c.whatsapp; }).catch(() => { /* keep the built-in link */ });
    load();
})();
