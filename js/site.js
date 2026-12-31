/* What the Super Admin sets in Club Admin, under Website, applied to every page:
   a notice, the contact details and links, the opening words, and which parts show. */
(() => {
    'use strict';
    const KEY = 'basci-site';
    // What is written in the pages. Links that match are swapped for what Club Admin says.
    const WRITTEN = { email: 'bengalsportsireland@gmail.com', phone: '+353879912745', whatsapp: 'https://chat.whatsapp.com/BxOEwjvvwfD2DPd3N13Vkd', facebook: 'https://www.facebook.com/profile.php?id=61572975043620', instagram: 'https://www.instagram.com/basci012025/', youtube: 'https://www.youtube.com/@bengalsportsireland' };
    const root = document.documentElement;
    const club = window.BASCI || (window.BASCI = {});
    // The sounds come with this file, so every page has them without a line of its own.
    const here = document.currentScript?.src;
    if (here) document.head.append(Object.assign(document.createElement('script'), { src: here.replace(/site\.js(\?.*)?$/, 'sfx.js'), defer: true }));
    const kindOf = (a) => {
        const href = a.getAttribute('href');
        if (href.startsWith(`mailto:${WRITTEN.email}`)) return 'email';
        if (href === `tel:${WRITTEN.phone}`) return 'phone';
        return ['whatsapp', 'facebook', 'instagram', 'youtube'].find((k) => href === WRITTEN[k]);
    };
    function links(s) {
        for (const a of document.querySelectorAll('a[href]')) {
            const kind = a.dataset.club || kindOf(a);
            if (!kind) continue;
            a.dataset.club = kind;
            const value = s[kind];
            // An empty value in Club Admin takes the link off the website, with the line it sits on.
            const line = a.closest('li');
            (line && line.querySelectorAll('a').length === 1 ? line : a).hidden = !value;
            if (!value) continue;
            const typed = a.textContent.trim();
            if (kind === 'email') {
                const rest = a.getAttribute('href').split('?')[1];
                a.setAttribute('href', `mailto:${value}${rest ? `?${rest}` : ''}`);
                if (typed.includes('@')) a.textContent = value;
            } else if (kind === 'phone') {
                a.setAttribute('href', `tel:${value.replace(/[^\d+]/g, '')}`);
                if (/^\+?[\d ()-]+$/.test(typed)) a.textContent = value;
            } else a.setAttribute('href', value);
        }
    }
    let shown = '';
    function notice(n) {
        const sign = n ? `${n.text}|${n.link || ''}` : '';
        if (sign === shown) return;
        shown = sign;
        document.querySelector('.site-notice')?.remove();
        let closed = null;
        try { closed = sessionStorage.getItem('basci-notice-closed'); } catch { /* private browsing */ }
        if (!n || closed === sign) return;
        const bar = document.createElement('aside');
        bar.className = 'site-notice';
        bar.setAttribute('aria-label', 'Club notice');
        const words = document.createElement('p');
        words.textContent = n.text;
        if (n.link) {
            const more = Object.assign(document.createElement('a'), { href: n.link, textContent: 'Read more', target: '_blank', rel: 'noopener' });
            words.append(' ', more);
        }
        const close = Object.assign(document.createElement('button'), { type: 'button', textContent: '×' });
        close.setAttribute('aria-label', 'Close this notice');
        close.addEventListener('click', () => { bar.remove(); try { sessionStorage.setItem('basci-notice-closed', sign); } catch { /* it comes back on the next page */ } });
        bar.append(words, close);
        document.body.append(bar);
    }
    function apply(s) {
        if (!s || typeof s !== 'object') return;
        club.site = s;
        links(s);
        notice(s.notice);
        const lead = document.querySelector('.hero__lead');
        if (lead && s.intro) lead.textContent = s.intro;
        root.classList.toggle('hide-members', s.members === false);
        root.classList.toggle('hide-penalty', s.penalty === false);
    }
    // What we knew last time goes on straight away, so nothing jumps; then we ask again.
    try { apply(JSON.parse(localStorage.getItem(KEY))); } catch { /* nothing kept */ }
    async function load() {
        try {
            const r = await fetch('/api/site');
            if (!r.ok) return;
            const s = await r.json();
            apply(s);
            document.dispatchEvent(new CustomEvent('basci:site', { detail: s })); // fresh from Club Admin
            try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* fine */ }
        } catch { /* no booking service here: the page stays as written */ }
    }
    load();
    setInterval(() => { if (!document.hidden) load(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
