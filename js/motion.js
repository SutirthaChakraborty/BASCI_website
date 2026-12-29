/* Match-day movement on every page: a ball that rolls along the header as you scroll, the boards at
   the side of the pitch, and rubber crumb flying up when something lands. All of it stays still for
   visitors who prefer less movement; anything that moves by itself stops with the Pause button. */
(() => {
    'use strict';
    const root = document.documentElement;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const club = window.BASCI || (window.BASCI = {});
    const KEY = 'basci-still';
    try { root.classList.toggle('is-still', sessionStorage.getItem(KEY) === '1'); } catch { /* private browsing */ }
    club.still = () => calm || root.classList.contains('is-still');

    /** Crumb and grass thrown up from a point on the screen. */
    club.crumb = (x, y, count = 16) => {
        if (calm) return;
        const layer = document.createElement('div');
        layer.className = 'crumb';
        layer.setAttribute('aria-hidden', 'true');
        for (let i = 0; i < count; i += 1) {
            const bit = document.createElement('i');
            bit.style.cssText = `left: ${x}px; top: ${y}px; background: ${['#d9f23c', '#2f9a5c', '#f2f6f3'][i % 3]}`;
            layer.append(bit);
            const dx = (Math.random() - .5) * 240;
            const up = 50 + Math.random() * 130;
            bit.animate([
                { transform: 'translate(0, 0) rotate(0)' },
                { transform: `translate(${dx * .6}px, ${-up}px) rotate(${dx * 2}deg)`, offset: .4, easing: 'ease-in' },
                { transform: `translate(${dx}px, ${70 + Math.random() * 60}px) rotate(${dx * 4}deg)`, opacity: 0 }
            ], { duration: 650 + Math.random() * 350, easing: 'ease-out', fill: 'both' });
        }
        document.body.append(layer);
        setTimeout(() => layer.remove(), 1100);
    };

    /* ---------- The ball in the header shows how far down the page you are ---------- */
    function roll() {
        const header = document.querySelector('.header');
        if (!header || calm || !club.football) return;
        const run = document.createElement('div');
        run.className = 'run';
        run.setAttribute('aria-hidden', 'true');
        const line = document.createElement('i');
        const ball = club.football();
        run.append(line, ball);
        header.append(run);
        let queued = false;
        const draw = () => {
            queued = false;
            const far = root.scrollHeight - innerHeight;
            const p = far > 0 ? Math.min(1, Math.max(0, scrollY / far)) : 0;
            const x = p * (root.clientWidth - 22);
            line.style.transform = `scaleX(${p})`;
            ball.style.transform = `translateX(${x}px) rotate(${x / 11}rad)`;
            run.classList.toggle('is-on', scrollY > 8);
        };
        const ask = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
        addEventListener('scroll', ask, { passive: true });
        addEventListener('resize', ask);
        draw();
    }

    /* ---------- Pitch-side boards: they speed up with the scroll ---------- */
    function boards() {
        for (const board of document.querySelectorAll('.boards')) {
            const track = board.querySelector('.boards__run');
            const set = track.firstElementChild;
            if (calm) continue;
            for (let i = 0; i < 3; i += 1) { const copy = set.cloneNode(true); copy.setAttribute('aria-hidden', 'true'); track.append(copy); }
            const drift = track.animate([{ transform: 'none' }, { transform: 'translateX(-25%)' }], { duration: 26000, iterations: Infinity });
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'boards__stop';
            const tell = () => {
                const still = club.still();
                button.textContent = still ? 'Play' : 'Pause';
                button.setAttribute('aria-label', still ? 'Play the moving parts of this page' : 'Pause the moving parts of this page');
                if (still || !seen) drift.pause(); else drift.play();
            };
            button.addEventListener('click', () => {
                const still = root.classList.toggle('is-still');
                try { sessionStorage.setItem(KEY, still ? '1' : '0'); } catch { /* private browsing */ }
                tell();
            });
            board.append(button);
            let seen = false;
            new IntersectionObserver(([e]) => { seen = e.isIntersecting; tell(); }).observe(board);
            let was = scrollY;
            let rate = 1;
            addEventListener('scroll', () => { rate = Math.min(7, 1 + Math.abs(scrollY - was) / 12); was = scrollY; if (seen) drift.updatePlaybackRate(rate); }, { passive: true });
            setInterval(() => { if (rate > 1 && seen) { rate = Math.max(1, rate * .8); drift.updatePlaybackRate(rate); } }, 120);
        }
    }
    for (const part of [roll, boards]) {
        try { part(); } catch (err) { console.error(`BASCI: ${part.name} failed`, err); }
    }
})();
