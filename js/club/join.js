(async () => {
    'use strict';
    const { el, api, euro } = window.Club;
    const params = new URLSearchParams(location.search);
    const plansBox = document.getElementById('plans');
    const form = document.getElementById('joinForm');
    const error = document.getElementById('joinError');
    const submit = document.getElementById('joinSubmit');
    let plans;
    if (params.has('cancelled')) document.getElementById('notice').hidden = false;

    const label = () => {
        const plan = plans.find((p) => p.id === new FormData(form).get('plan'));
        submit.textContent = plan ? `Pay ${euro(plan.price_cents)}` : 'Choose a plan';
    };
    try {
        let club;
        [plans, club] = await Promise.all([api('GET', '/plans'), api('GET', '/club')]);
        if (!club.payments) throw new Error('Online payment is not switched on yet.');
    } catch {
        // This copy of the site has no booking service, or it isn't answering.
        const live = 'https://basci.basci-backend.workers.dev/pages/join.html';
        form.replaceWith(el('div', { cls: 'club-empty' }, el('h3', {}, 'Joining isn’t available here right now'), el('p', {}, 'Nothing has been charged. Please try again in a few minutes, or message the club.'),
            el('div', { cls: 'btn-row' }, el('a', { cls: 'btn btn--primary', href: live }, 'Try again'), el('a', { cls: 'btn btn--outline', href: 'contact.html' }, 'Contact the club'))));
        return;
    }
    const wanted = plans.some((p) => p.id === params.get('plan')) ? params.get('plan') : plans[0]?.id;
    plansBox.append(...plans.map((p) => el('label', { cls: 'club-plan' },
        el('input', { type: 'radio', name: 'plan', value: p.id, required: true, checked: p.id === wanted }),
        el('span', { cls: 'club-plan__name' }, p.name), el('span', { cls: 'club-plan__price' }, euro(p.price_cents)), el('span', { cls: 'club-plan__text' }, p.description))));
    const player = await window.Club.me();
    window.Club.whoFields(player, document.getElementById('who'));
    const profile = window.Club.profile(player || {}, { required: true, adult: true, show: player?.show_on_site || false });
    document.getElementById('profile').append(profile.node);
    form.hidden = false;
    form.addEventListener('change', label);
    label();
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        submit.disabled = true;
        error.textContent = '';
        try {
            location.href = (await api('POST', '/join', { plan_id: new FormData(form).get('plan'), ...window.Club.details(form), ...profile.read() })).url;
        } catch (err) {
            error.textContent = err.message;
            submit.disabled = false;
        }
    });
    window.addEventListener('pageshow', () => { submit.disabled = false; });
})();
