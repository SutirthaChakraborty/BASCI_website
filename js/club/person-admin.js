// Club Admin: one player's profile. Everything the club knows about them on one screen:
// who they are, how to reach them, what they paid by week and by month, and how they play.
// The server sends only what this login may see; this file draws whatever arrives.
window.ClubPerson = (h) => {
    'use strict';
    const { el, button, pill, table, tile, balance, face, euro, day, longDay, count, starRating, columns, bars, openSession, POSITIONS, GENDERS, SPORTS, NAMES, ORDER_STATUS, WEEKDAYS, birthday } = h;
    const KIND = { payment: 'Payment', game: 'Game', refund: 'Refund', adjustment: 'Correction', opening: 'Opening balance' };
    const STATE = { refunded: ['Refunded', 'bad'], partly_refunded: ['Part refunded', 'warn'] };
    const short = (d) => day(d, { day: 'numeric', month: 'short' });
    const monthName = (k, o = { month: 'short', year: 'numeric' }) => day(k + '-01', o);
    const axisEuro = (v) => (Math.abs(v) >= 1000000 ? `€${v / 100000}K` : `€${v / 100}`);
    const stars = (n) => (n ? el('span', { cls: 'pf-stars', title: `${n} of 5` }, '★'.repeat(n), el('i', {}, '★'.repeat(5 - n))) : '–');
    /** A number as it would be dialled on WhatsApp: Irish mobiles written 08… become 3538… */
    const wa = (phone) => { const d = String(phone || '').replace(/[^\d+]/g, ''); const n = d.startsWith('+') ? d.slice(1) : d.startsWith('00') ? d.slice(2) : d.startsWith('08') ? '353' + d.slice(1) : d.startsWith('353') ? d : ''; return /^\d{9,15}$/.test(n) ? n : ''; };
    const fact = (label, value) => (value || value === 0 ? el('div', {}, el('dt', {}, label), el('dd', {}, value)) : null);
    const section = (title, note, ...body) => el('section', { cls: 'pf-part' }, el('h3', {}, title), note ? el('p', { cls: 'muted' }, note) : null, ...body);

    /** A part that opens and closes, and stays as the reader left it when the screen refreshes itself. */
    const fold = (state, key, title, ...body) => el('details', { cls: 'more', open: Boolean(state.open[key]), ontoggle: (e) => { state.open[key] = e.target.open; } }, el('summary', {}, title), el('div', {}, ...body));

    function head(p, close) {
        const m = p.member;
        return el('header', { cls: 'pf-head' }, el('span', { cls: 'pf-face' }, face({ name: p.name, avatar: p.avatar })),
            el('div', { cls: 'pf-name' }, el('h2', {}, p.name),
                el('p', {}, pill(POSITIONS[p.position] || 'Any position'), m?.is ? pill(m.ends_on ? `Member until ${longDay(m.ends_on)}` : 'Member', 'good') : m ? pill('Not a member') : null, p.is_new ? pill('New sign-up', 'warn') : null, p.archived ? pill('Hidden', 'bad') : null, p.sees.money ? balance(p.money.balance) : null),
                el('p', { cls: 'muted' }, [`With the club since ${longDay(p.play.first && p.play.first < p.since ? p.play.first : p.since)}`, count(p.play.played, 'day') + ' played', p.play.last && `last on ${longDay(p.play.last)}`].filter(Boolean).join(' · '))),
            button('Close', close, 'small'));
    }

    function details(p) {
        if (!p.sees.contact) return section('About', 'Contact details and money are shown to logins that have Players or Money switched on.',
            el('dl', { cls: 'pf-facts' }, fact('Position', `${POSITIONS[p.position]}${p.position_chosen ? ' (their choice)' : ''}`), fact('Rating (only staff see it)', starRating(p.rating)), fact('Coach’s note', p.coach_note || 'None yet')));
        const n = wa(p.phone);
        return section('Contact and details', null, el('dl', { cls: 'pf-facts' },
            fact('Email', p.email ? el('a', { href: `mailto:${p.email}` }, p.email) : 'Not given'),
            fact('Phone', p.phone ? el('span', {}, el('a', { href: `tel:${p.phone.replace(/[^\d+]/g, '')}` }, p.phone), n ? [' · ', el('a', { href: `https://wa.me/${n}`, target: '_blank', rel: 'noopener' }, 'WhatsApp')] : null) : 'Not given'),
            fact('Birthday', birthday(p) || 'Not given'), fact('Age', p.age), fact('Gender', GENDERS[p.gender]),
            fact('T-shirt size', p.size), fact('Likes to play', (p.interests || []).map((i) => SPORTS[i] || i).join(', ')),
            fact('18 or over', p.adult ? 'Confirmed' : 'Not confirmed'), fact('On the website', p.show_on_site ? 'Shown among the members' : 'Not shown'),
            fact('Position', `${POSITIONS[p.position]}${p.position_chosen ? ' (their choice)' : ''}`), fact('Rating (only staff see it)', starRating(p.rating)),
            el('div', { cls: 'wide' }, el('dt', {}, 'Coach’s note (they see this in their own area)'), el('dd', {}, p.coach_note || 'None yet'))));
    }

    /** What they paid, week by week or month by month, as a chart and as a table of the same numbers. */
    function periods(p, state, redraw) {
        const byWeek = state.unit === 'week', rows = byWeek ? p.weeks : p.months, money = p.sees.money;
        const label = (r) => (byWeek ? short(r.from) : monthName(r.key, { month: 'short' }));
        const full = (r) => (byWeek ? `${short(r.from)} to ${longDay(r.to)}` : monthName(r.key, { month: 'long', year: 'numeric' }));
        const row = (r) => (byWeek ? `${short(r.from)} – ${short(r.to)}` : monthName(r.key)); // short, so the table fits a phone
        const width = Math.max(300, Math.min(640, window.innerWidth - 84)); // drawn at the size it is shown, so the labels stay readable
        const used = rows.some((r) => r.games || r.paid_cents || r.refunded_cents), back = rows.some((r) => r.refunded_cents); // the Refunded column only when there is one
        const old = [...rows].reverse(); // charts read left to right, oldest first
        const chart = !used ? null : money
            ? columns(old.map((r) => ({ label: label(r), title: full(r), parts: [{ name: 'paid', value: r.paid_cents, color: 'var(--up)' }], extra: [{ name: 'games', text: String(r.games) }, { name: 'charged', text: euro(r.charged_cents) }] })), { format: euro, axis: axisEuro, label: `Paid by ${state.unit}`, width })
            : columns(old.map((r) => ({ label: label(r), title: full(r), parts: [{ name: 'games', value: r.games, color: 'var(--up)' }] })), { format: (v) => String(v), axis: (v) => String(v), label: `Games by ${state.unit}`, width });
        const pick = (unit, text) => button(text, () => { state.unit = unit; redraw(); }, `small${state.unit === unit ? ' is-on' : ''}`);
        const tab = el('div', { cls: 'bar pf-switch', role: 'group', 'aria-label': 'Show by' }, pick('week', 'By week'), pick('month', 'By month'));
        tab.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.classList.contains('is-on'))));
        return el('div', { cls: 'pf-periods' }, tab, chart ? el('div', { cls: 'pf-chart' }, chart) : null,
            table([byWeek ? 'Week' : 'Month', ...(money ? ['#Paid', ...(back ? ['#Refunded'] : [])] : []), '#Games', ...(money ? ['#Charged'] : [])],
                rows.map((r) => [el('span', { cls: 'nowrap', title: full(r) }, row(r)), ...(money ? [r.paid_cents ? el('strong', {}, euro(r.paid_cents)) : '–', ...(back ? [r.refunded_cents ? euro(r.refunded_cents) : '–'] : [])] : []), r.games || '–', ...(money ? [r.charged_cents ? euro(r.charged_cents) : '–'] : [])])),
            el('p', { cls: 'muted' }, byWeek ? 'The last 12 weeks, Monday to Sunday.' : 'The last 12 months.', money ? ' Paid is money received from them. Charged is what their games cost them.' : ''));
    }

    function money(p, state, redraw) {
        const m = p.money;
        const owes = m.balance < 0;
        return section('Money', null,
            el('div', { cls: 'tiles' },
                tile(owes ? 'Owes the club' : 'Balance', euro(Math.abs(m.balance)), m.reserved ? `${euro(m.reserved)} of it is held for games not charged yet` : owes ? 'To be paid' : m.balance ? 'In credit' : 'Nothing owed', owes ? 'pf-bad' : ''),
                tile('Paid this week', euro(m.week_cents)), tile('Paid this month', euro(m.month_cents)), tile(`Paid in ${p.today.slice(0, 4)}`, euro(m.year_cents)),
                tile('Paid in all', euro(m.net_cents), [m.payments ? `${count(m.payments, 'payment')} since ${longDay(m.first_on)}` : 'No payments yet', m.refunded_cents ? `${euro(m.refunded_cents)} refunded` : ''].filter(Boolean).join(' · ')),
                tile('Charged for games', euro(m.charged_cents), m.per_game_cents ? `About ${euro(m.per_game_cents)} a game` : ''),
                tile('Last payment', m.last ? euro(m.last.amount_cents) : '–', m.last ? `${longDay(m.last.on)}, ${NAMES[m.last.method] || m.last.method}` : '')),
            periods(p, state, redraw),
            m.by_kind.length ? el('div', { cls: 'pf-two' }, el('div', {}, el('h4', {}, 'What they paid for'), bars(m.by_kind.map((x) => ({ name: NAMES[x.name] || x.name, value: x.cents })), euro)), el('div', {}, el('h4', {}, 'How they paid'), bars(m.by_method.map((x) => ({ name: NAMES[x.name] || x.name, value: x.cents })), euro))) : null,
            fold(state, 'payments', `Every payment (${p.payments.length})`, table(['Date', 'What for', 'How', '#Amount', ''], p.payments.map((x) => [el('span', { cls: 'nowrap' }, longDay(x.paid_on)), `${NAMES[x.kind] || x.kind}: ${x.description}`, NAMES[x.method] || x.method, euro(x.amount_cents),
                STATE[x.status] ? [pill(...STATE[x.status]), x.status === 'partly_refunded' ? ` ${euro(x.refunded_cents)} back` : null] : x.wallet ? pill('To balance') : null]), 'No payments yet.')),
            fold(state, 'ledger', 'Balance, line by line', table(['Date', '', 'What', '#Amount'], p.ledger.map((l) => [el('span', { cls: 'nowrap' }, longDay(l.on_date)), KIND[l.kind] || l.kind, l.note, el('span', { cls: l.amount_cents < 0 ? '' : 'plus' }, `${l.amount_cents > 0 ? '+' : ''}${euro(l.amount_cents)}`)]), 'No payments or games yet.')));
    }

    function playing(p, state, redraw) {
        const a = p.play, games = p.games, withMoney = p.sees.money;
        const played = games.filter((g) => g.played);
        const days = WEEKDAYS.map((n, i) => [n, played.filter((g) => new Date(g.starts_at.slice(0, 10) + 'T00:00:00Z').getUTCDay() === i).length]).filter(([, n]) => n).sort((x, y) => y[1] - x[1]).map(([n, c]) => count(c, n));
        return section('On the pitch', null,
            el('div', { cls: 'tiles' },
                tile('Days played', a.played, days.join(', ') || 'None yet'), tile('This month', a.this_month, `${a.this_year} in ${p.today.slice(0, 4)}`),
                tile('Weeks in a row', a.streak, a.streak > 1 ? 'Still going' : ''), tile('Average stars', a.stars_average ?? '–', a.stars_games ? `From ${count(a.stars_games, 'report')}, ${a.five_stars} with five stars` : 'No report yet'),
                tile('Player of the match', a.potm, a.months.length ? `Player of the month: ${a.months.map((m) => monthName(m.period)).join(', ')}` : ''),
                tile('Practices', a.practices, a.events ? `${count(a.events, 'event')} too` : ''), tile('No-shows', a.no_shows), tile('Signed up ahead', a.coming)),
            withMoney ? null : periods(p, state, redraw),
            fold(state, 'games', `Every game (${games.length})`, table(['Date', 'Game', 'Place', 'Stars', 'Remark', ...(withMoney ? ['#Charged'] : []), ''], games.map((g) => [el('span', { cls: 'nowrap' }, day(g.starts_at, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })), button(g.title, () => openSession(g.id), 'textlink'), g.venue || '–',
                [stars(g.stars), g.potm ? pill('Player of the match', 'good') : null], g.remark || '–', ...(withMoney ? [g.charged_cents ? euro(g.charged_cents) : g.free ? 'Free' : '–'] : []),
                g.status === 'cancelled' ? pill('Cancelled', 'bad') : g.attended === 0 ? pill('No-show', 'warn') : !g.played ? pill('Signed up') : pill('Played', 'good')]), 'No games yet.')));
    }

    function extras(p) {
        if (!p.memberships) return [];
        const m = p.sees.money;
        return [
            p.memberships.length ? section('Memberships', null, table(['Plan', 'From', 'Until', ...(m ? ['#Paid'] : []), ''], p.memberships.map((x) => [x.plan, longDay(x.starts_on), longDay(x.ends_on), ...(m ? [x.amount_cents ? euro(x.amount_cents) : '–'] : []), x.status === 'cancelled' ? pill('Ended', 'bad') : x.ends_on < p.today ? pill('Run out') : pill('Active', 'good')]))) : null,
            p.orders.length ? section('Jerseys', null, table(['Paid on', 'Size', 'On the back', ...(m ? ['#Paid'] : []), 'Status'], p.orders.map((o) => [longDay(o.paid_on), o.size, [o.print_name, o.print_number].filter(Boolean).join(' ') || 'Plain', ...(m ? [euro(o.amount_cents)] : []), o.status === 'cancelled' ? 'Refunded' : ORDER_STATUS[o.status]]))) : null];
    }

    /** The whole screen. `actions` are the buttons Club Admin puts under the name; `redraw` draws it again after a switch is pressed. */
    const view = (p, state, { actions, close, redraw }) => [head(p, close), ...[actions].flat(), details(p), p.sees.money ? money(p, state, redraw) : null, playing(p, state, redraw), ...extras(p),
        el('p', { cls: 'muted pf-foot' }, 'This screen follows the club’s records: it refreshes by itself while it is open.')];
    return { view };
};
