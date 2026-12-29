/* ==========================================================================
   BASCI Website - shared behaviour for every page.
   Every part checks that its elements exist, so any page can load this file.
   ========================================================================== */
(() => {
    'use strict';

    const root = document.documentElement;
    root.classList.add('js');

    const $ = (sel, el = document) => el.querySelector(sel);
    const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

    // Path from the current page to the site root, worked out from our own <script> tag
    const scriptSrc = document.currentScript ? document.currentScript.getAttribute('src') : '';
    const base = (scriptSrc || 'js/main.js').replace(/js\/main\.js.*$/, '');

    const SVG_NS = 'http://www.w3.org/2000/svg';
    function icon(paths, size = 24) {
        const svg = document.createElementNS(SVG_NS, 'svg');
        const attrs = { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
        for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
        for (const d of paths) {
            const p = document.createElementNS(SVG_NS, 'path');
            p.setAttribute('d', d);
            svg.append(p);
        }
        return svg;
    }

    // ---------- Navigation ----------
    function initNav() {
        const toggle = $('.nav__toggle');
        const menu = $('.nav__menu');
        if (!toggle || !menu) return;
        const isOpen = () => menu.classList.contains('nav__menu--open');
        const set = open => {
            menu.classList.toggle('nav__menu--open', open);
            toggle.classList.toggle('nav__toggle--active', open);
            toggle.setAttribute('aria-expanded', String(open));
            root.classList.toggle('nav-open', open);
        };
        if (!menu.id) menu.id = 'navMenu';
        toggle.setAttribute('aria-controls', menu.id);
        toggle.setAttribute('aria-expanded', 'false');
        toggle.addEventListener('click', () => set(!isOpen()));
        menu.addEventListener('click', e => { if (e.target.closest('a')) set(false); });
        document.addEventListener('click', e => {
            if (isOpen() && !menu.contains(e.target) && !toggle.contains(e.target)) set(false);
        });
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && isOpen()) { set(false); toggle.focus(); }
        });
        window.matchMedia('(min-width: 1100px)').addEventListener('change', () => set(false));
    }

    // ---------- Reveal on scroll ----------
    function initReveal() {
        if (calm.matches || !('IntersectionObserver' in window)) return;
        const io = new IntersectionObserver(entries => {
            for (const { target, isIntersecting, boundingClientRect } of entries) {
                if (!isIntersecting && boundingClientRect.top > 0) continue;
                io.unobserve(target);
                const delay = Math.min(Number(target.dataset.animateDelay) || 0, 500);
                target.style.transitionDelay = `${delay}ms`;
                target.classList.add('is-revealed');
                target.classList.remove('will-reveal');
                // hand transforms back to the component's own hover styles
                setTimeout(() => {
                    target.classList.remove('is-revealed');
                    target.style.transitionDelay = '';
                }, delay + 950);
            }
        }, { rootMargin: '0px 0px -8% 0px' });
        for (const el of $$('[data-animate]')) {
            if (el.getBoundingClientRect().top < window.innerHeight) continue;
            el.classList.add('will-reveal');
            io.observe(el);
        }
        // keyboard focus must never land on something invisible
        document.addEventListener('focusin', e => {
            const hidden = e.target.closest('.will-reveal');
            if (hidden) hidden.classList.remove('will-reveal');
        });
    }

    // ---------- Pause animation while off screen ----------
    function initOffscreen() {
        if (!('IntersectionObserver' in window)) return;
        const io = new IntersectionObserver(entries => {
            for (const { target, isIntersecting } of entries) {
                target.classList.toggle('is-offscreen', !isIntersecting);
            }
        }, { rootMargin: '80px' });
        $$('.hero').forEach(el => io.observe(el));
    }

    // ---------- Photo viewer ----------
    function initLightbox() {
        const links = $$('a[data-lightbox]');
        if (!links.length || !('HTMLDialogElement' in window)) return;
        const box = document.createElement('dialog');
        box.className = 'lightbox';
        box.setAttribute('aria-label', 'Photo viewer');
        const img = document.createElement('img');
        img.alt = '';
        const bar = document.createElement('div');
        bar.className = 'lightbox__bar';
        const text = document.createElement('p');
        const button = (label, paths, act) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn btn--sm btn--outline';
            b.setAttribute('aria-label', label);
            b.append(icon(paths));
            b.addEventListener('click', act);
            return b;
        };
        let at = 0;
        const show = i => {
            at = (i + links.length) % links.length;
            img.src = links[at].href;
            img.alt = $('img', links[at])?.alt || '';
            text.textContent = links[at].dataset.lightbox || img.alt;
        };
        bar.append(text);
        if (links.length > 1) {
            bar.append(
                button('Previous photo', ['M15 5l-7 7 7 7'], () => show(at - 1)),
                button('Next photo', ['M9 5l7 7-7 7'], () => show(at + 1))
            );
        }
        bar.append(button('Close', ['M6 6l12 12M18 6L6 18'], () => box.close()));
        box.append(img, bar);
        document.body.append(box);
        links.forEach((a, i) => a.addEventListener('click', e => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            show(i);
            box.showModal();
        }));
        box.addEventListener('click', e => { if (e.target === box) box.close(); });
        box.addEventListener('keydown', e => {
            if (e.key === 'ArrowLeft') show(at - 1);
            if (e.key === 'ArrowRight') show(at + 1);
        });
        box.addEventListener('close', () => links[at].focus());
    }

    // ---------- Forms ----------
    const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    function checkField(field) {
        const value = field.value.trim();
        const ok = !(field.required && !value) && !(field.type === 'email' && value && !EMAIL.test(value));
        const group = field.closest('.form-group');
        const message = group && $('.error-message', group);
        group?.classList.toggle('has-error', !ok);
        field.setAttribute('aria-invalid', String(!ok));
        if (message) {
            if (!message.id) message.id = `${field.id || field.name}-error`;
            if (ok) field.removeAttribute('aria-describedby');
            else field.setAttribute('aria-describedby', message.id);
        }
        return ok;
    }
    function checkForm(form) {
        const bad = $$('input, select, textarea', form).filter(f => !checkField(f));
        bad[0]?.focus();
        return !bad.length;
    }

    function initForms() {
        for (const form of $$('form[data-validate]')) {
            form.addEventListener('submit', e => { if (!checkForm(form)) e.preventDefault(); });
        }

        // Contact: this site has no server for messages, so it writes the email and
        // the visitor sends it from their own email app. It never claims to have sent.
        const form = $('#contactForm');
        const status = $('#formStatus');
        if (!form || !status) return;
        let draft = '';
        form.addEventListener('input', e => {
            if (e.target.closest('.has-error')) checkField(e.target);
        });
        form.addEventListener('submit', e => {
            e.preventDefault();
            if (!checkForm(form)) return;
            const get = name => form.elements[name].value.trim();
            const name = `${get('firstName')} ${get('lastName')}`;
            const topic = form.elements.subject.selectedOptions[0].textContent;
            draft = [get('message'), '', name, get('email'), get('phone')].filter((l, i) => l || i === 1).join('\n');
            const subject = `${topic}: ${name}`;
            status.hidden = false;
            status.focus();
            window.location.href = `mailto:bengalsportsireland@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(draft.replace(/\n/g, '\r\n'))}`;
        });
        const copy = $('#copyMessage');
        copy?.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(draft);
                copy.textContent = 'Message copied';
            } catch {
                copy.textContent = 'Could not copy';
            }
            setTimeout(() => { copy.textContent = 'Copy my message'; }, 2500);
        });
    }

    // ---------- Club anthem: silent until the visitor presses the button ----------
    function initSound() {
        const nav = $('.nav');
        if (!nav || $('.nav__sound')) return;
        const KEY = 'basci_anthem';
        const store = {
            get: () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; } },
            set: v => { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } }
        };
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nav__sound';
        let audio = null;
        const draw = on => {
            btn.replaceChildren(icon(on
                ? ['M11 5L6 9H2v6h4l5 4z', 'M15.5 8.5a5 5 0 0 1 0 7', 'M19 5a10 10 0 0 1 0 14']
                : ['M11 5L6 9H2v6h4l5 4z', 'M22 9l-6 6M16 9l6 6']));
            btn.setAttribute('aria-pressed', String(on));
            btn.setAttribute('aria-label', 'Club anthem');
            btn.title = on ? 'Stop the club anthem' : 'Play the club anthem';
        };
        const save = () => store.set({ on: audio && !audio.paused, at: audio ? audio.currentTime : 0 });
        const play = async at => {
            if (!audio) {
                audio = new Audio(`${base}assets/audio/Baskey%20Anthem.mp3`);
                audio.loop = true;
                audio.volume = .6;
                if (at) audio.currentTime = at;
                audio.addEventListener('play', () => draw(true));
                audio.addEventListener('pause', () => draw(false));
            }
            try { await audio.play(); } catch { draw(false); }
        };
        btn.addEventListener('click', async () => {
            if (audio && !audio.paused) audio.pause();
            else await play();
            save();
        });
        window.addEventListener('pagehide', () => { if (audio) save(); });
        draw(false);
        nav.insertBefore(btn, $('.nav__toggle', nav));
        // carry on across pages only if the visitor had switched it on
        const was = store.get();
        if (was.on) play(was.at);
    }

    // ---------- Small things ----------
    function initMisc() {
        $$('#currentYear').forEach(el => { el.textContent = new Date().getFullYear(); });

        const top = $('.back-to-top');
        const update = () => {
            document.body.classList.toggle('is-scrolled', window.scrollY > 40);
            top?.classList.toggle('is-visible', window.scrollY > 700);
        };
        window.addEventListener('scroll', update, { passive: true });
        top?.addEventListener('click', () => window.scrollTo({ top: 0 }));
        update();

        const loader = $('.page-loader');
        if (loader) {
            const hide = () => loader.classList.add('is-hidden');
            if (document.readyState === 'complete') hide();
            else window.addEventListener('load', hide);
            setTimeout(hide, 2000);
        }

        const tabs = $$('[data-social-tab]');
        tabs.forEach(tab => tab.addEventListener('click', () => {
            for (const t of tabs) {
                const on = t === tab;
                t.setAttribute('aria-pressed', String(on));
                t.classList.toggle('btn--primary', on);
                t.classList.toggle('btn--outline', !on);
                document.getElementById(t.dataset.socialTab)?.classList.toggle('is-active', on);
            }
        }));
    }

    function init() {
        // one part failing must not take the others down
        for (const part of [initNav, initMisc, initReveal, initOffscreen, initLightbox, initForms, initSound]) {
            try { part(); } catch (err) { console.error(`BASCI: ${part.name} failed`, err); }
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
