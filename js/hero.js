/* Today's hero picture. Runs before the page is drawn so the right photo is the
   first one to load. Each photo is two layers, the hall and the cut-out player,
   and the headline stands between them.
     wide   width of the larger file, if it isn't 2000
     x, m   which part of the photo to keep in view: wide screens, phones
     group  a team photo: both layers move together and the words stay clear of the front row
     lines  the headline (flat: on one line on wide screens)
     at     where it sits on wide screens: left, top, size (vw), indent of line 2
     phone  size (vw), then the photo's top and height (svh), then 1 for a one-line headline,
            then how far in from the left (vw) */
(() => {
    'use strict';
    const pick = window.Today.pick([
        { name: 'saturday', group: true, x: '50% 45%', m: '50% 50%', lines: ['One', 'club.'], at: [8.5, 3.5, 14.6, 0], phone: [16.4, 6.5, 49.5, 1], flat: true, alt: 'Thirteen players in bibs and football shirts of every colour, arms round shoulders, on a sunny green pitch with two footballs' },
        { name: 'strike', x: '50% 40%', m: '27% 50%', lines: ['Hit it.'], at: [6, 12, 21.5, 0], phone: [27, -8, 100, 0], alt: 'A player in blue about to strike the ball, a defender closing in' },
        { name: 'ten', x: '50% 12%', m: '94% 50%', lines: ['Pull it', 'on.'], at: [4, 15, 17.5, 0], phone: [17.2, 9, 82, 1], alt: 'A player in the BASCI number 10 jersey, seen from behind' },
        { name: 'sunny', wide: 1280, x: '50% 0%', m: '50% 50%', lines: ['See you', 'Saturday.'], at: [4, 5.5, 10.6, 0], phone: [15.5, 18, 38, 0], alt: 'Eleven players and a ball on a green pitch under a clear blue sky' },
        { name: 'silver', x: '50% 60%', m: '27% 50%', lines: ['Play for', 'this.'], at: [4, 10, 15, 36], phone: [18.5, -8, 106, 0], alt: 'Two trophies and a match ball on the pitch' },
        { name: 'runup', x: '50% 45%', m: '27% 50%', lines: ['Step', 'up.'], at: [27, 13, 18, 0], phone: [27, 0, 100, 0], alt: 'A player walking up to the ball, the goalkeeper waiting far off' },
        { name: 'team', wide: 2328, group: true, x: '50% 45%', m: '45% 50%', lines: ['Room for', 'you.'], at: [4.5, 4, 10.9, 0], phone: [10.9, 5.5, 47.5, 1], flat: true, alt: 'Sixteen BASCI players in red and gold on a green pitch, smiling, with the Derby Cup shield and a match ball' },
        { name: 'dribble', x: '50% 25%', m: '0% 50%', lines: ['Take', 'them on.'], at: [25, 14, 13.5, 0], phone: [18, 15, 86, 0], alt: 'A player in blue running at two defenders with the ball' },
        { name: 'boot', x: '50% 60%', m: '48% 50%', lines: ['Boots', 'on.'], at: [38, 14, 16, 0], phone: [17, -30, 122, 0, 30], alt: 'A boot resting on the match ball, the hall lights above' }
    ], 1);
    const IMG = 'assets/images/film/';
    const make = (layer, alt) => {
        const i = new Image();
        i.className = `hero__${layer}`;
        i.alt = alt;
        i.decoding = 'async';
        i.fetchPriority = 'high';
        i.sizes = '(max-aspect-ratio: 4/3) 134svh, 106vw';
        i.srcset = `${IMG}${pick.name}-${layer}-1100.webp 1100w, ${IMG}${pick.name}-${layer}-${pick.wide || 2000}.webp ${pick.wide || 2000}w`;
        i.src = `${IMG}${pick.name}-${layer}-1100.webp`;
        return i;
    };
    const back = make('bg', pick.alt);
    const front = make('fg', '');
    window.drawHero = () => {
        const hero = document.getElementById('hero');
        const title = hero.querySelector('h1');
        hero.dataset.pic = pick.name;
        hero.classList.toggle('hero--group', !!pick.group);
        const [left, top, size, indent] = pick.at;
        for (const [k, v] of Object.entries({ '--x': pick.x, '--m': pick.m, '--left': `${left}vw`, '--top': `${top}svh`, '--size': `${size}vw`, '--indent': `${indent}vw`, '--phone': `${pick.phone[0]}vw`, '--drop': `${pick.phone[1]}svh`, '--tall': `${pick.phone[2]}svh`, '--row': pick.phone[3] ? 'inline' : 'block', '--row-wide': pick.flat ? 'inline' : 'block', '--in': `${pick.phone[4] || 0}vw` })) hero.style.setProperty(k, v);
        // every letter runs in on its own; screen readers get the headline whole
        let n = 0;
        title.setAttribute('aria-label', pick.lines.join(' '));
        title.replaceChildren(...pick.lines.map((l, i) => {
            const s = document.createElement('span');
            s.setAttribute('aria-hidden', 'true');
            for (const word of l.split(' ')) {
                if (s.childNodes.length) s.append(' ');
                for (const c of word) { const b = document.createElement('i'); b.textContent = c; b.style.setProperty('--i', n); n += 1; s.append(b); }
            }
            if (i < pick.lines.length - 1) s.append(' ');
            return s;
        }));
        hero.querySelectorAll('.hero__bg, .hero__fg').forEach((n) => n.remove());
        title.before(back);
        title.after(front);
    };
})();
