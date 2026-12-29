(async () => {
    'use strict';
    const { el, api, euro } = window.Club;
    const $ = (id) => document.getElementById(id);
    const form = $('jerseyForm');
    const submit = $('jerseySubmit');
    if (new URLSearchParams(location.search).has('cancelled')) $('notice').hidden = false;
    const instead = (title, text, link) => form.replaceWith(el('div', { cls: 'club-empty' }, el('h3', {}, title), el('p', {}, text), link));

    let item;
    try {
        const club = await api('GET', '/club');
        if (!club.payments) throw new Error('Online payment is not switched on yet.');
        item = club.products.find((p) => p.id === 'jersey');
    } catch {
        // Until online payment is switched on, the club's own SumUp page still takes jersey payments.
        instead('Buy your jersey', 'Pay on the club’s SumUp page, then send your size to the club.', el('a', { cls: 'btn btn--primary', href: 'https://pay.sumup.com/b2c/QOBVAQXJ' }, 'Pay €15'));
        return;
    }
    if (!item) { instead('Jerseys are sold out', 'Check back soon.'); return; }
    $('jerseyName').textContent = item.name;
    $('jerseyText').textContent = item.description;
    $('sizes').append(...item.sizes.map((s) => el('label', { cls: 'club-size' }, el('input', { type: 'radio', name: 'size', value: s, required: true }), el('span', {}, s))));
    submit.textContent = `Pay ${euro(item.price_cents)}`;
    const draw = () => {
        const name = form.elements.print_name.value.toUpperCase();
        $('shirtName').textContent = name || 'YOUR NAME';
        $('shirtName').setAttribute('font-size', Math.min(26, 250 / Math.max(6, name.length || 9)));
        $('shirtNumber').textContent = form.elements.print_number.value || '10';
    };
    form.addEventListener('input', draw);
    window.Club.whoFields(await window.Club.me(), $('who'));
    form.hidden = false;
    draw();
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        submit.disabled = true;
        $('jerseyError').textContent = '';
        const f = new FormData(form);
        try {
            location.href = (await api('POST', '/order', { product_id: item.id, size: f.get('size'), print_name: f.get('print_name').toUpperCase(), print_number: f.get('print_number'), ...window.Club.details(form) })).url;
        } catch (err) { $('jerseyError').textContent = err.message; submit.disabled = false; }
    });
    window.addEventListener('pageshow', () => { submit.disabled = false; });
})();
