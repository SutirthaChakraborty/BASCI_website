(async () => {
    'use strict';
    const { el, api, euro, day, time, pitch, map, POSITIONS, remember } = window.Club;
    const $ = (id) => document.getElementById(id);
    const dialog = $('bookDialog');
    const form = $('bookForm');
    let whatsapp = 'https://chat.whatsapp.com/BxOEwjvvwfD2DPd3N13Vkd';
    let player = null;
    let chosen = null;
    if (new URLSearchParams(location.search).has('cancelled')) say('Your payment was cancelled and you have not been charged.');

    function say(message) { $('notice').textContent = message; $('notice').hidden = false; $('notice').scrollIntoView({ block: 'center' }); }
    const whatsappLink = () => el('a', { cls: 'btn btn--primary', href: whatsapp, target: '_blank', rel: 'noopener' }, 'Join the WhatsApp group');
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
        return el('section', { cls: 'my-card', 'aria-label': 'Your account' }, ask,
            p.called_off.map((g) => el('p', { cls: 'my-card__off' }, `${g.title} on ${day(g.starts_at)} isn’t going ahead. Anything you paid is on your balance. If you’d like it back instead, ask the club.`)),
            el('div', { cls: 'my-card__top' },
                el('div', {}, el('h2', {}, 'Your account'), el('p', {}, `${p.name} · ${p.games} ${p.games === 1 ? 'game' : 'games'} played`, p.member ? ' · Club member' : '')),
                el('div', { cls: `my-card__balance ${owes ? 'is-owed' : ''}` }, el('span', {}, owes ? 'You owe' : 'Your balance'), el('strong', {}, euro(Math.abs(p.available))), p.reserved ? el('small', {}, `after ${euro(p.reserved)} for booked games`) : null)),
            el('div', { cls: 'my-card__pay' }, owes ? topUp(Math.max(100, -p.available), `Pay ${euro(Math.max(100, -p.available))} now`, 'btn--primary') : null,
                [1000, 2000, 5000].map((c) => topUp(c, `Add ${euro(c)}`)),
                el('form', { cls: 'my-card__other', onsubmit: (e) => { e.preventDefault(); act(async () => go(await api('POST', '/topup', { amount_cents: Math.round(Number(amount.value) * 100) })))({ currentTarget: e.submitter || e.target.querySelector('button') }); } }, amount, el('button', { cls: 'btn btn--sm btn--outline' }, 'Add'))),
            el('div', { cls: 'my-card__row' }, p.ask_position ? null : el('label', {}, 'I play as ', position)),
            p.ledger.length ? el('details', {}, el('summary', {}, 'Payments and games'), el('ul', { cls: 'my-ledger' }, p.ledger.map((l) => el('li', {}, el('span', {}, l.note, el('small', {}, day(l.on_date, { day: 'numeric', month: 'short', year: 'numeric' }))), el('strong', { cls: l.amount_cents < 0 ? 'is-out' : '' }, `${l.amount_cents > 0 ? '+' : ''}${euro(l.amount_cents)}`))))) : null);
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
    function stage(s) {
        const n = s.players.length;
        if (s.confirmed) return el('p', { cls: 'stage stage--on' }, el('strong', {}, 'Game on'), ' The pitch is booked.');
        const enough = n >= s.needed;
        return el('div', { cls: 'stage' }, el('p', {}, el('strong', {}, enough ? 'Enough players.' : `${n} of ${s.needed} players needed.`), enough ? ' The club is booking the pitch now.' : ' The club books the pitch when enough have signed up.'),
            el('div', { cls: 'stage__bar', 'aria-hidden': 'true' }, el('i', { style: `width: ${Math.min(100, Math.round(n / s.needed * 100))}%` })));
    }
    function card(s) {
        const left = Math.max(0, s.capacity - s.taken);
        const waiting = s.taken - s.players.length;
        return el('article', { cls: 'ticket', id: `game-${s.id}` },
            el('div', { cls: 'ticket__date' }, el('span', {}, day(s.starts_at, { weekday: 'short' })), el('strong', {}, day(s.starts_at, { day: 'numeric' })), el('span', {}, day(s.starts_at, { month: 'short' }))),
            el('div', { cls: 'ticket__body' }, el('h3', {}, s.title), el('p', {}, `${time(s.starts_at)}–${time(s.ends_at)}, ${s.venue}`), place(s), stage(s),
                s.capacity <= 30 ? el('div', { cls: 'spots', role: 'img', 'aria-label': `${s.taken} of ${s.capacity} places taken` }, Array.from({ length: s.capacity }, (_, i) => el('i', { cls: i < s.players.length ? 'is-in' : i < s.taken ? 'is-paying' : '' }))) : null,
                el('p', { cls: 'ticket__count' }, left ? `${left} of ${s.capacity} places left` : 'Full', waiting > 0 ? `, ${waiting} paying now` : ''),
                s.players.length && !s.teams ? el('details', {}, el('summary', {}, `${s.confirmed ? 'Who’s playing' : 'Who’s signed up'} (${s.players.length})`), el('ul', { cls: 'club-players' }, s.players.map((p) => el('li', {}, p.name || 'Player')))) : null),
            el('div', { cls: 'ticket__buy' }, el('strong', {}, s.price_cents ? `${s.pricing === 'split' ? 'About ' : ''}${euro(s.price_cents)}` : 'Free'), buttons(s)),
            s.teams ? el('div', { cls: 'ticket__teams' }, el('h4', {}, 'The teams'), pitch(s.teams)) : null);
    }

    function open(s) {
        chosen = s;
        $('bookError').textContent = '';
        $('bookTitle').textContent = s.title;
        $('bookWhen').textContent = `${day(s.starts_at)}, ${time(s.starts_at)}–${time(s.ends_at)}, ${s.venue}`;
        $('bookTerms').textContent = s.confirmed ? '' : `This game goes ahead once ${s.needed} players have signed up and the pitch is booked. If it doesn’t, ${s.price_cents ? 'your money stays on your balance for another game, or you can ask us for it back' : 'we’ll take it off the list'}.`;
        $('bookTerms').hidden = s.confirmed;
        $('bookSubmit').textContent = s.price_cents ? `${s.confirmed ? 'Pay' : 'Register and pay'} ${euro(s.price_cents)}` : s.confirmed ? 'Join' : 'Register';
        $('bookSubmit').disabled = false;
        dialog.showModal();
    }
    /** Arriving from the homepage with a game, and maybe a position, already chosen: #book=<game>&position=DEF */
    let arrived = false;
    function arrive(list) {
        const want = new URLSearchParams(location.hash.slice(1));
        const s = list.find((g) => g.id === want.get('book'));
        if (arrived || !s) return;
        arrived = true;
        if (POSITIONS[want.get('position')]) form.elements.position.value = want.get('position');
        if (!player && s.open && s.taken < s.capacity) { open(s); return; }
        const ticket = $(`game-${s.id}`);
        ticket.classList.add('is-chosen');
        ticket.scrollIntoView({ block: 'center' });
    }
    async function load() {
        player = await window.Club.me();
        $('me').replaceChildren(player ? myCard(player) : '');
        $('whoIs').replaceChildren(player ? whoIs(player) : '');
        $('split').hidden = true;
        try {
            const list = await api('GET', '/sessions');
            $('split').hidden = !list.some((s) => s.pricing === 'split');
            $('sessions').replaceChildren(...(list.length ? list.map(card) : [el('div', { cls: 'club-empty' }, el('h3', {}, 'No sessions open yet'), el('p', {}, 'New sessions are announced in the WhatsApp group.'), whatsappLink())]));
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
            if (!r.url) { dialog.close(); say(chosen.confirmed ? 'You’re in! See you on the pitch.' : 'You’re signed up! Check back here to see when the game is confirmed.'); }
            await go(r);
        } catch (err) {
            $('bookError').textContent = err.message;
            $('bookSubmit').disabled = false;
            if (err.status === 409) load();
        }
    });
    window.addEventListener('pageshow', (e) => { if (e.persisted) load(); }); // coming back from the payment page
    api('GET', '/club').then((c) => { whatsapp = c.whatsapp; }).catch(() => { /* keep the built-in link */ });
    load();
})();
