/* The One Day Tournament on the events page: the finalists' shirts and the film. */
(() => {
    'use strict';
    const T = window.Today;
    const $ = (s, el = document) => el.querySelector(s);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    /* Fetched whole: Safari won't play a video from a host that can't send it in pieces. */
    const clip = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return URL.createObjectURL(await r.blob()); };

    /* ---------- Shirts from everywhere: light one player at a time ---------- */
    function lineup() {
        const players = window.LINEUP;
        const svg = $('#lineup');
        if (!players || !svg) return;
        const NS = 'http://www.w3.org/2000/svg';
        const clip = $('#lineupClip path');
        const label = $('#shirtText');
        const pan = $('#lineupPan');
        let on = T.number % players.length;
        const hits = players.map((p, i) => {
            const path = document.createElementNS(NS, 'path');
            path.setAttribute('d', p.d);
            path.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') light(i); });
            path.addEventListener('click', () => light(i));
            svg.append(path);
            return path;
        });
        function light(i, move = false) {
            on = (i + players.length) % players.length;
            clip.setAttribute('d', players[on].d);
            const lit = $('.lineup__lit', svg);
            if (!calm) lit.animate([{ opacity: .2 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
            label.textContent = players[on].shirt;
            if (move && pan.scrollWidth > pan.clientWidth) {
                const b = hits[on].getBBox();
                pan.scrollTo({ left: (b.x + b.width / 2) / 2000 * pan.scrollWidth - pan.clientWidth / 2, behavior: calm ? 'auto' : 'smooth' });
            }
        }
        $('#shirtPrev').addEventListener('click', () => light(on - 1, true));
        $('#shirtNext').addEventListener('click', () => light(on + 1, true));
        light(on, true);
    }

    /* ---------- The film plays only while you're looking at it ---------- */
    function film() {
        const video = $('#film');
        const button = $('#filmButton');
        let ready;
        const play = async () => {
            try {
                ready ||= clip('../assets/video/match-day.mp4').then((url) => { video.src = url; });
                await ready;
                if (wanted) await video.play();
            } catch { ready = null; }
        };
        let wanted = false;
        let stopped = calm; // the visitor's choice wins over scrolling
        const draw = () => { button.textContent = video.paused ? 'Play the film' : 'Pause the film'; };
        video.addEventListener('play', draw);
        video.addEventListener('pause', draw);
        button.addEventListener('click', () => { stopped = !video.paused; wanted = !stopped; if (stopped) video.pause(); else play(); });
        button.hidden = false;
        if ('IntersectionObserver' in window) {
            new IntersectionObserver(([e]) => { wanted = e.isIntersecting && !stopped; if (wanted) play(); else video.pause(); }, { threshold: .25 }).observe(video);
        }
    }

    for (const part of [lineup, film]) {
        try { part(); } catch (err) { console.error(`BASCI: ${part.name} failed`, err); }
    }
})();
