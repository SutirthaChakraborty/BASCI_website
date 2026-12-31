/* Small sounds that go with moving around the website: a tap, a whoosh between pages, a whistle when the
   line-ups run out, a little fanfare for an award. They are made here, in the browser: nothing is downloaded.
   Quiet by design, off at one tap on the sound button (remembered on this device), and off for everyone
   when Club Admin switches Sounds off. Browsers only allow sound after a first tap or key press. */
(() => {
    'use strict';
    const club = window.BASCI || (window.BASCI = {});
    if (club.sfx) return;
    const KEY = 'basci-sound';
    let muted = false, allowed = club.site?.sounds !== false, ctx = null, master = null, last = 0;
    try { muted = localStorage.getItem(KEY) === '0'; } catch { /* private browsing */ }
    const Audio = window.AudioContext || window.webkitAudioContext;

    function wake() {
        if (!Audio || muted || !allowed) return null;
        if (!ctx) { ctx = new Audio(); master = ctx.createGain(); master.gain.value = .5; master.connect(ctx.destination); }
        if (ctx.state === 'suspended') ctx.resume().catch(() => { /* not yet allowed */ });
        return ctx.state === 'running' ? ctx : null;
    }
    /** One note: from one pitch to another, fading out. */
    function tone(t, { from, to = from, len = .12, gain = .08, type = 'sine' }) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + len);
        g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + len);
        o.connect(g).connect(master); o.start(t); o.stop(t + len + .02);
    }
    /** A breath of noise swept through a filter: the whoosh. */
    function air(t, { from, to, len = .22, gain = .06 }) {
        const n = Math.floor(ctx.sampleRate * len), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < n; i += 1) d[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        src.buffer = buf; f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len);
        g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + len * .3); g.gain.exponentialRampToValueAtTime(.0001, t + len);
        src.connect(f).connect(g).connect(master); src.start(t);
    }
    const SOUNDS = {
        tap: (t) => tone(t, { from: 620, to: 430, len: .06, gain: .05, type: 'triangle' }),
        nav: (t) => { air(t, { from: 500, to: 2600 }); tone(t, { from: 300, to: 520, len: .16, gain: .03 }); },
        open: (t) => { tone(t, { from: 440, len: .09, gain: .05 }); tone(t + .07, { from: 660, len: .14, gain: .05 }); },
        close: (t) => { tone(t, { from: 620, len: .08, gain: .045 }); tone(t + .06, { from: 415, len: .12, gain: .045 }); },
        reveal: (t) => air(t, { from: 1800, to: 700, len: .16, gain: .025 }),
        cheer: (t) => [523, 659, 784, 1047].forEach((f, i) => tone(t + i * .085, { from: f, len: .22, gain: .055, type: 'triangle' })),
        whistle: (t) => { for (const [at, len] of [[0, .16], [.22, .34]]) { tone(t + at, { from: 2250, to: 2180, len, gain: .03 }); tone(t + at, { from: 2400, to: 2330, len, gain: .02, type: 'triangle' }); } },
    };
    /** Play a sound by name. At most one every 60 ms, so a burst never piles up. */
    club.sfx = (name) => {
        const c = wake();
        if (!c || !SOUNDS[name]) return;
        const now = performance.now();
        if (now - last < 60) return;
        last = now;
        try { SOUNDS[name](c.currentTime + .005); } catch { /* this browser cannot: stay quiet */ }
    };

    /* ---------- What makes a sound ---------- */
    const pressable = 'a[href], button, summary, select, [role=button], input[type=checkbox], input[type=radio]';
    document.addEventListener('pointerdown', (e) => { wake(); if (e.target.closest?.(pressable)) club.sfx('tap'); }, { passive: true });
    document.addEventListener('keydown', () => { wake(); }, { passive: true, once: true });
    // Going to another page of the site.
    document.addEventListener('click', (e) => {
        const a = e.target.closest?.('a[href]');
        if (!a || a.target === '_blank' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
        const to = new URL(a.href, location.href);
        if (to.origin === location.origin && (to.pathname !== location.pathname)) club.sfx('nav');
    });
    // Parts that open and close, and windows that come up.
    document.addEventListener('toggle', (e) => { if (e.target.tagName === 'DETAILS') club.sfx(e.target.open ? 'open' : 'close'); }, true);
    new MutationObserver((list) => { for (const m of list) if (m.target.tagName === 'DIALOG' && !m.target.classList.contains('md-pop')) club.sfx(m.target.open ? 'open' : 'close'); }).observe(document.documentElement, { attributes: true, attributeFilter: ['open'], subtree: true });
    // A soft breath as each new part of the page comes into view, once the visitor is scrolling.
    let scrolled = false, breath = 0;
    addEventListener('scroll', () => { scrolled = true; }, { passive: true, once: true });
    const seen = new IntersectionObserver((list) => {
        for (const e of list) { if (!e.isIntersecting) continue; seen.unobserve(e.target); if (scrolled && performance.now() - breath > 900) { breath = performance.now(); club.sfx('reveal'); } }
    }, { threshold: .5 });
    for (const head of document.querySelectorAll('.section-header, .page-header h1')) seen.observe(head);

    /* ---------- The sound button ---------- */
    const NS = 'http://www.w3.org/2000/svg';
    const draw = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sfx-toggle';
    const icon = draw('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    icon.append(draw('path', { d: 'M11 5 6 9H3v6h3l5 4V5Z', fill: 'currentColor' }), draw('path', { class: 'sfx-waves', d: 'M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13' }), draw('path', { class: 'sfx-off', d: 'm16 9 5 6m0-6-5 6' }));
    button.append(icon, Object.assign(document.createElement('span'), { textContent: 'FX' })); // the speaker in the header is the club anthem: this one says what it is
    const tell = () => { button.setAttribute('aria-pressed', String(!muted)); button.setAttribute('aria-label', muted ? 'Sounds are off. Turn them on' : 'Sounds are on. Turn them off'); button.title = muted ? 'Sounds off' : 'Sounds on'; };
    button.addEventListener('click', () => { muted = !muted; try { localStorage.setItem(KEY, muted ? '0' : '1'); } catch { /* until the page closes */ } tell(); if (!muted) { wake(); setTimeout(() => club.sfx('open'), 60); } });
    tell();
    const place = () => { if (allowed) { if (!button.isConnected) document.body.append(button); } else button.remove(); };
    place();
    document.addEventListener('basci:site', (e) => { allowed = e.detail?.sounds !== false; place(); });
})();
