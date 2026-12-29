(async () => {
    'use strict';
    const { el, api, euro } = window.Club;
    const ref = new URLSearchParams(location.search).get('ref') || '';
    const show = (title, message) => { document.getElementById('payTitle').textContent = title; document.getElementById('payText').textContent = message; };
    function celebrate() {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const colours = ['#f7b500', '#f0561d', '#0e6b3c', '#25327a', '#c8281e'];
        const box = el('div', { cls: 'confetti', 'aria-hidden': 'true' }, Array.from({ length: 70 }, (_, i) => el('i', { style: `left:${Math.random() * 100}%;background:${colours[i % 5]};animation-delay:${Math.random() * 0.6}s;animation-duration:${2 + Math.random() * 1.6}s;--x:${Math.random() * 160 - 80}px` })));
        document.body.append(box);
        setTimeout(() => box.remove(), 4500);
    }
    // The server checks each payment with SumUp, usually within a second or two.
    for (let i = 0; i < 15; i++) {
        try {
            const p = await api('GET', '/payment?ref=' + encodeURIComponent(ref));
            if (p.status === 'paid') {
                const paid = `${p.description}. We received ${euro(p.amount_cents)}. Thank you.`;
                celebrate();
                if (p.kind === 'membership') return show('Welcome to the club!', paid);
                if (p.kind === 'jersey') return show('Jersey ordered!', `${paid} The club will tell you when it’s ready.`);
                if (p.booking === 'confirmed') return p.game_confirmed ? show('You’re in!', paid) : show('You’re signed up!', `${paid} We’ll book the pitch when enough players have signed up. The Play page shows when the game is confirmed.`);
                if (p.booking) return show('Payment received', `${paid} Your place had already gone, so the money is on your balance for another game.`);
                return show('Balance topped up!', `We received ${euro(p.amount_cents)}. Thank you.`);
            }
            if (p.status.includes('refunded')) return show('This payment was refunded', `${p.description}. Contact the club if you have a question about it.`);
            if (p.status === 'expired') return show('This payment wasn’t finished', 'You have not been charged. You can try again.');
        } catch (e) {
            if (e.status === 404) return show('Payment not found', 'Contact the club if you think you have paid.');
        }
        await new Promise((r) => setTimeout(r, 2000));
    }
    show('We’re still waiting for confirmation', 'This can take a few minutes. Please don’t pay again. Check the Play page soon: your name will be on the list.');
})();
