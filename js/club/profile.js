/**
 * Member details, the same on the join page, on a player's own card and in Club Admin:
 * birthday and age, gender, size, sports, and an avatar drawn from a photo.
 * The photo is only used here, on the device. The finished avatar is all that is sent.
 */
(() => {
    'use strict';
    const { el } = window.Club;
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const GENDERS = { woman: 'Woman', man: 'Man', other: 'Another gender', private: 'Rather not say' };
    const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
    const SPORTS = { football: 'Football', cricket: 'Cricket', hiking: 'Hiking', badminton: 'Badminton', other: 'Others' };
    const SIZE = 320;

    /* ---------- Photo to avatar ---------- */
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const STYLES = {
        colour: ['In colour', null],
        floodlight: ['Floodlight', ['#08160f', '#0f5a35', '#2f9a5c', '#d9f23c', '#f6fbe0'].map(rgb)],
        kickoff: ['Kick-off', ['#1d1033', '#7d1f3a', '#d8431a', '#f7b500', '#fff3d1'].map(rgb)]
    };
    const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
    /** Smooths skin and cloth into flat areas but keeps outlines sharp, like paint: each pixel takes the calmest of its four neighbouring squares. */
    function paint(px, n, r) {
        const w = n + 1;
        const sums = Array.from({ length: 5 }, () => new Float64Array(w * w)); // red, green, blue, brightness, brightness squared
        for (let y = 0; y < n; y += 1) {
            const row = [0, 0, 0, 0, 0];
            for (let x = 0; x < n; x += 1) {
                const i = (y * n + x) * 4, l = px[i] * .299 + px[i + 1] * .587 + px[i + 2] * .114, v = [px[i], px[i + 1], px[i + 2], l, l * l];
                for (let k = 0; k < 5; k += 1) { row[k] += v[k]; sums[k][(y + 1) * w + x + 1] = sums[k][y * w + x + 1] + row[k]; }
            }
        }
        const out = new Uint8ClampedArray(px.length);
        for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
            let best = Infinity, pick = null;
            for (let q = 0; q < 4; q += 1) {
                const x0 = Math.max(0, q % 2 ? x : x - r), x1 = Math.min(n, (q % 2 ? x + r : x) + 1), y0 = Math.max(0, q > 1 ? y : y - r), y1 = Math.min(n, (q > 1 ? y + r : y) + 1), area = (x1 - x0) * (y1 - y0);
                const sum = (k) => { const s = sums[k]; return s[y1 * w + x1] - s[y0 * w + x1] - s[y1 * w + x0] + s[y0 * w + x0]; };
                const mean = sum(3) / area, spread = sum(4) / area - mean * mean;
                if (spread < best) { best = spread; pick = [sum(0) / area, sum(1) / area, sum(2) / area]; }
            }
            const i = (y * n + x) * 4;
            out[i] = pick[0]; out[i + 1] = pick[1]; out[i + 2] = pick[2]; out[i + 3] = 255;
        }
        return out;
    }
    const light = (px) => { const l = new Float32Array(px.length / 4); for (let i = 0; i < l.length; i += 1) l[i] = px[i * 4] * .299 + px[i * 4 + 1] * .587 + px[i * 4 + 2] * .114; return l; };
    function blur(src, n, r) {
        const pass = (a, dx, dy) => { const b = new Float32Array(a.length); for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) { let t = 0, c = 0; for (let k = -r; k <= r; k += 1) { const X = x + k * dx, Y = y + k * dy; if (X >= 0 && Y >= 0 && X < n && Y < n) { const g = r + 1 - Math.abs(k); t += a[Y * n + X] * g; c += g; } } b[y * n + x] = t / c; } return b; };
        return pass(pass(src, 1, 0), 0, 1);
    }
    /** Lights the picture evenly, so a face in the shade or against a bright sky can still be seen. */
    function relight(canvas, image, n) {
        const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
        c.width = c.height = 14;
        x.imageSmoothingQuality = 'high';
        x.drawImage(canvas, 0, 0, 14, 14);
        const big = document.createElement('canvas'), y = big.getContext('2d', { willReadFrequently: true });
        big.width = big.height = n;
        y.imageSmoothingQuality = 'high';
        y.drawImage(c, 0, 0, n, n);
        const around = light(y.getImageData(0, 0, n, n).data), d = image.data;
        for (let i = 0; i < around.length; i += 1) {
            const lift = Math.min(2.6, Math.max(.75, (150 / Math.max(24, around[i])) ** .75));
            for (let k = i * 4; k < i * 4 + 3; k += 1) { const v = d[k] * lift; d[k] = v > 200 ? 200 + 55 * (1 - Math.exp((200 - v) / 55)) : v; }
        }
    }
    /** The painted picture and its ink lines, ready to be coloured in any of the styles. */
    function sketch(image, n) {
        const painted = paint(paint(image.data, n, 3), n, 2);
        const l = blur(light(painted), n, 1), sorted = Float32Array.from(l).sort();
        const low = sorted[Math.floor(l.length * .02)], span = Math.max(40, sorted[Math.floor(l.length * .98)] - low);
        const fine = light(image.data), a = blur(fine, n, 1), b = blur(fine, n, 3);
        const ink = a.map((v, i) => Math.min(.7, Math.max(0, (b[i] - v - 4) / 26)));
        return { painted, l, low, span, ink };
    }
    function colour(s, n, tones) {
        const out = new ImageData(n, n), STEPS = 7;
        for (let i = 0; i < s.l.length; i += 1) {
            const t = Math.min(1, Math.max(0, (s.l[i] - s.low) / s.span));
            const at = t ** .85 * STEPS, base = Math.floor(at), f = at - base, step = Math.min(1, (base + (f < .35 ? 0 : f > .65 ? 1 : (f - .35) / .3)) / STEPS); // flat tones with a soft edge between them
            const keep = 1 - s.ink[i];
            for (let k = 0; k < 3; k += 1) {
                let v;
                if (tones) { const p = step * (tones.length - 1), j = Math.min(tones.length - 2, Math.floor(p)); v = tones[j][k] + (tones[j + 1][k] - tones[j][k]) * (p - j); }
                else { const want = 16 + step * 232, lift = want / Math.max(12, s.l[i]); v = want + (s.painted[i * 4 + k] * lift - want) * 1.15; }
                out.data[i * 4 + k] = clamp(v * keep + (tones ? tones[0][k] : 14) * (1 - keep));
            }
            out.data[i * 4 + 3] = 255;
        }
        return out;
    }
    async function open(file) {
        const url = URL.createObjectURL(file);
        try { const img = new Image(); img.src = url; await img.decode(); if (!img.naturalWidth) throw new Error(); return img; } catch { throw new Error('This picture can’t be opened. Try a JPG or PNG, or take a new photo.'); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }

    /** A round picture of a member, or their initial. */
    const face = (m, cls = '') => (m.avatar ? el('img', { cls: `face ${cls}`, src: m.avatar.startsWith('data:') ? m.avatar : `/api/avatar/${m.avatar}`, alt: '', width: SIZE, height: SIZE, loading: 'lazy' })
        : el('span', { cls: `face face--letter ${cls}`, 'aria-hidden': 'true', style: `--tone: ${[...m.name].reduce((n, c) => n + c.codePointAt(0), 0) % 4}` }, [...m.name.trim()][0]?.toUpperCase() || '?'));

    function avatarPicker(current, name) {
        let result; // undefined: unchanged, null: removed, text: a new avatar
        let photo = null, style = 'colour', drawing = null, queued = false;
        const at = { x: .5, y: .5, zoom: 1 };
        const small = document.createElement('canvas'); small.width = small.height = SIZE;
        const ctx = small.getContext('2d', { willReadFrequently: true });
        const canvas = el('canvas', { cls: 'avatar__stage', width: SIZE, height: SIZE, tabindex: 0, role: 'img', 'aria-label': 'Your avatar. Drag to move it, or use the arrow keys.' });
        const error = el('p', { cls: 'club-form__error', role: 'alert' });
        const file = el('input', { type: 'file', accept: 'image/*', cls: 'sr-file', 'aria-label': 'Choose a photo' });
        const shown = el('div', { cls: 'avatar__now' });
        const zoom = el('input', { type: 'range', min: 1, max: 6, step: .01, value: 1, 'aria-label': 'Zoom', oninput: () => { at.zoom = Number(zoom.value); redraw(); } });
        const picks = Object.entries(STYLES).map(([key, [label]]) => { const c = el('canvas', { width: 96, height: 96, 'aria-hidden': 'true' }); return { key, c, b: el('button', { type: 'button', cls: 'avatar__style', 'aria-pressed': String(key === style), onclick: () => { style = key; show(); } }, c, el('span', {}, label)) }; });
        const editor = el('div', { cls: 'avatar__edit', hidden: true }, canvas, el('div', { cls: 'avatar__tools' }, el('label', { cls: 'avatar__zoom' }, 'Zoom', zoom), el('small', {}, 'Drag the picture so the face is in the middle, then pick a style.'), el('div', { cls: 'avatar__styles', role: 'group', 'aria-label': 'Style' }, picks.map((p) => p.b))));
        const choose = el('button', { type: 'button', cls: 'btn btn--sm btn--outline', onclick: () => file.click() }, 'Upload a photo');
        const remove = el('button', { type: 'button', cls: 'club-link', onclick: () => { photo = null; result = current ? null : undefined; file.value = ''; editor.hidden = true; now(); } }, 'Remove');
        const now = () => { const has = result ? { name, avatar: result } : result === null || !current ? { name } : { name, avatar: current }; shown.replaceChildren(face({ ...has, name: name || 'B' })); shown.hidden = Boolean(photo); remove.hidden = !photo && (result === null || !current); choose.textContent = photo || !remove.hidden ? 'Use another photo' : 'Upload a photo'; };
        function show() {
            for (const p of picks) p.b.setAttribute('aria-pressed', String(p.key === style));
            canvas.getContext('2d').putImageData(colour(drawing, SIZE, STYLES[style][1]), 0, 0);
            result = canvas.toDataURL('image/jpeg', .86);
        }
        function draw() {
            queued = false;
            if (!photo) return;
            const side = Math.min(photo.naturalWidth, photo.naturalHeight) / at.zoom, half = side / 2;
            at.x = Math.min(1 - half / photo.naturalWidth, Math.max(half / photo.naturalWidth, at.x)); at.y = Math.min(1 - half / photo.naturalHeight, Math.max(half / photo.naturalHeight, at.y));
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, SIZE, SIZE); ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(photo, at.x * photo.naturalWidth - half, at.y * photo.naturalHeight - half, side, side, 0, 0, SIZE, SIZE);
            const image = ctx.getImageData(0, 0, SIZE, SIZE);
            relight(small, image, SIZE);
            drawing = sketch(image, SIZE);
            show();
            for (const p of picks) { const t = document.createElement('canvas'); t.width = t.height = SIZE; t.getContext('2d').putImageData(colour(drawing, SIZE, STYLES[p.key][1]), 0, 0); p.c.getContext('2d').drawImage(t, 0, 0, 96, 96); }
        }
        const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
        const move = (dx, dy) => { const side = Math.min(photo.naturalWidth, photo.naturalHeight) / at.zoom; at.x -= dx * side / photo.naturalWidth; at.y -= dy * side / photo.naturalHeight; redraw(); };
        file.addEventListener('change', async () => {
            if (!file.files[0]) return;
            error.textContent = '';
            try { photo = await open(file.files[0]); Object.assign(at, { x: .5, y: photo.naturalHeight > photo.naturalWidth ? .4 : .5, zoom: 1 }); zoom.value = 1; editor.hidden = false; draw(); now(); } catch (e) { error.textContent = e.message; }
        });
        let held = null;
        canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); canvas.focus({ preventScroll: true }); held = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
        canvas.addEventListener('pointermove', (e) => { if (!held) return; move((e.clientX - held[0]) / canvas.clientWidth, (e.clientY - held[1]) / canvas.clientHeight); held = [e.clientX, e.clientY]; });
        for (const stop of ['pointerup', 'pointercancel']) canvas.addEventListener(stop, () => { held = null; });
        canvas.addEventListener('keydown', (e) => { const by = { ArrowLeft: [-.05, 0], ArrowRight: [.05, 0], ArrowUp: [0, -.05], ArrowDown: [0, .05] }[e.key]; if (by) { e.preventDefault(); move(...by); } });
        now();
        return { read: () => result, node: el('div', { cls: 'avatar' }, el('strong', {}, 'Photo (optional)'), el('small', {}, 'We draw an avatar from it. The photo itself stays on this device.'), el('div', { cls: 'avatar__row' }, shown, editor), el('div', { cls: 'avatar__buttons' }, choose, remove, file), error) };
    }

    /**
     * `p`: what is known already. `self`: the member fills it in (otherwise the Super Admin does).
     * `required`: everything but the photo is needed. `adult`: ask to confirm 18 or over. `show`: offer to appear on the website, and whether that starts ticked.
     */
    function profile(p = {}, { self = true, required = false, adult = false, show = null } = {}) {
        const pick = (label, options, value, hint) => { const s = el('select', { required, 'aria-label': label }, el('option', { value: '' }, hint || 'Choose'), options.map(([v, l]) => el('option', { value: v }, l))); s.value = value ?? ''; return s; };
        const dayOf = pick('Day of birth', Array.from({ length: 31 }, (_, i) => [i + 1, i + 1]), p.birth_day, 'Day'), month = pick('Month of birth', MONTHS.map((m, i) => [i + 1, m]), p.birth_month, 'Month');
        const age = el('input', { type: 'number', min: 18, max: 110, inputmode: 'numeric', required, value: p.age ?? '' });
        age.addEventListener('input', () => age.setCustomValidity(age.value && Number(age.value) < 18 ? 'Members must be 18 or over.' : ''));
        const gender = pick('Gender', Object.entries(GENDERS), p.gender), size = pick('Size', SIZES.map((s) => [s, s]), p.size);
        const sports = Object.entries(SPORTS).map(([v, l]) => { const box = el('input', { type: 'checkbox', value: v, checked: (p.interests || []).includes(v) }); return { box, node: el('label', { cls: 'chip' }, box, el('span', {}, l)) }; });
        const nag = () => sports[0].box.setCustomValidity(required && !sports.some((s) => s.box.checked) ? 'Choose at least one sport.' : '');
        for (const s of sports) s.box.addEventListener('change', nag);
        nag();
        const tick = (label, checked, need) => { const box = el('input', { type: 'checkbox', checked, required: need }); return { box, node: el('label', { cls: 'club-check' }, box, el('span', {}, label)) }; };
        const isAdult = adult ? tick(self ? 'I’m 18 or over, and the club may keep these details to run my membership.' : 'They’re 18 or over, and agree to the club keeping these details.', false, true) : null;
        const shown = show === null ? null : tick(self ? 'Show me among the members on the website: first name, avatar and sports only. (Optional)' : 'Show them among the members on the website: first name, avatar and sports. Untick if they’d rather not.', show, false);
        const picture = avatarPicker(p.avatar, p.name);
        const node = el('div', { cls: 'profile' },
            el('div', { cls: 'profile__grid' }, el('div', { cls: 'profile__set', role: 'group', 'aria-label': 'Birthday' }, el('strong', {}, 'Birthday'), el('div', { cls: 'profile__date' }, dayOf, month)), el('label', {}, 'Age', age), el('label', {}, 'Gender', gender), el('label', {}, 'T-shirt size', size)),
            el('div', { role: 'group', 'aria-label': 'Sports' }, el('strong', {}, self ? 'What would you like to play?' : 'Sports'), el('div', { cls: 'chips' }, sports.map((s) => s.node))),
            picture.node, isAdult?.node, shown?.node);
        const number = (i) => (i.value === '' ? null : Number(i.value));
        return { node, read() {
            const avatar = picture.read();
            return { birth_day: number(dayOf), birth_month: number(month), age: number(age), gender: gender.value || null, size: size.value || null, interests: sports.filter((s) => s.box.checked).map((s) => s.box.value), ...(avatar === undefined ? {} : { avatar }), ...(isAdult ? { adult: isAdult.box.checked } : {}), ...(shown ? { show_on_site: shown.box.checked } : {}) };
        } };
    }
    const birthday = (p) => (p.birth_day ? `${p.birth_day} ${MONTHS[p.birth_month - 1]}` : '');
    Object.assign(window.Club, { profile, face, birthday, GENDERS, SPORTS, MONTHS });
})();
