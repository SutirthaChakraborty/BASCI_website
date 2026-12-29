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
        // Until online payment is switched on, the old club checkout still takes memberships.
        const old = {
            Adult: 'd9fb9027-8572-481a-b776-dfb44f57b684&checkoutFlowId=ec7a5031-2735-4154-a69f-60202ebfb0b1',
            Student: '5fdcb3ad-5449-43f6-8287-dcb9a12242a8&checkoutFlowId=813a0807-f6d7-43f9-b6c7-a7775ceec9ee',
            Associate: 'c8f70f39-6ea5-4ce7-bc02-32e4730a7c5b&checkoutFlowId=2a083c18-3196-4915-8b5a-3f13ae06b6b8',
        };
        form.replaceWith(el('div', { cls: 'club-empty' }, el('h3', {}, 'Choose your membership'), el('p', {}, 'You will pay on our current club checkout.'),
            el('div', { cls: 'btn-row' }, Object.entries(old).map(([name, id]) => el('a', { cls: 'btn btn--primary', href: `https://www.bascisports.com/pricing-plans/checkout-1?planId=${id}` }, name)))));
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
