/** Small SVG column and bar charts with tooltips. Every chart also offers its data as a table. */
window.ClubCharts = (() => {
    'use strict';
    const { el } = window.Club;
    const tip = document.getElementById('tip');

    function hover(node, title, rows) {
        const show = (x, y) => {
            tip.replaceChildren(el('div', { cls: 'muted' }, title), ...rows.map((r) => el('div', {}, r.color && el('span', { cls: 'key', style: `background:${r.color}` }), el('strong', {}, r.text), el('span', { cls: 'muted' }, r.name))));
            tip.hidden = false;
            const box = tip.getBoundingClientRect();
            tip.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - box.width - 8))}px`;
            tip.style.top = `${Math.max(8, y - box.height - 12)}px`;
        };
        node.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
        node.addEventListener('pointerleave', () => { tip.hidden = true; });
        node.addEventListener('focus', () => { const b = node.getBoundingClientRect(); show(b.x + b.width / 2, b.y + 20); });
        node.addEventListener('blur', () => { tip.hidden = true; });
    }

    function ticks(lo, hi) {
        const raw = (hi - lo) / 4 || 1;
        const mag = 10 ** Math.floor(Math.log10(raw));
        const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && Number.isInteger(s)) || 10 * mag);
        const out = [];
        for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(v);
        return out;
    }
    // Rounded at the data end, square at the baseline.
    const bar = (x, y, w, h, r, up) => (up
        ? `M${x},${y + h}V${y + r}q0,${-r} ${r},${-r}H${x + w - r}q${r},0 ${r},${r}V${y + h}Z`
        : `M${x},${y}V${y + h - r}q0,${r} ${r},${r}H${x + w - r}q${r},0 ${r},${-r}V${y}Z`);

    /** groups: [{ label, title, parts: [{ name, value, color }], extra: [{ name, text }] }]; parts are stacked. */
    function columns(groups, { format, axis, label, width = 640 }) {
        const H = 250, L = 52, B = 26, T = 10, W = width;
        const tops = groups.map((g) => g.parts.reduce((t, p) => t + Math.max(0, p.value), 0));
        const lows = groups.map((g) => g.parts.reduce((t, p) => t + Math.min(0, p.value), 0));
        const tk = ticks(Math.min(0, ...lows), Math.max(1, ...tops));
        const min = tk[0], max = tk.at(-1);
        const y = (v) => T + (H - T - B) * (1 - (v - min) / (max - min));
        const band = (W - L) / groups.length;
        const bw = Math.min(24, band * 0.66);
        const every = Math.ceil(groups.length / Math.floor((W - L) / 58));
        const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': label });
        for (const v of tk) svg.append(el('line', { x1: L, x2: W, y1: y(v), y2: y(v), stroke: v === 0 ? '#c2c2c2' : '#e7e7e7' }), el('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, axis(v)));
        groups.forEach((g, i) => {
            const cx = L + band * (i + 0.5);
            const shown = g.parts.filter((p) => p.value);
            const rows = [...(shown.length ? shown : g.parts.slice(0, 1)).map((p) => ({ name: p.name, text: format(p.value), color: p.color })), ...(g.extra || [])];
            const col = el('g', { cls: 'col', tabindex: 0, role: 'img', 'aria-label': `${g.title}: ${rows.map((r) => `${r.name} ${r.text}`).join(', ')}` }, el('rect', { x: L + band * i, y: T, width: band, height: H - T - B, fill: 'transparent' }));
            let sum = 0;
            shown.forEach((p, k) => {
                const up = p.value > 0;
                const a = y(sum), b = y(sum + p.value);
                const top = Math.min(a, b);
                const h = Math.max(1, Math.abs(a - b) - (k ? 2 : 0)); // 2px gap between stacked parts
                const outer = k === shown.length - 1;
                col.append(outer ? el('path', { cls: 'mark', d: bar(cx - bw / 2, top, bw, h, Math.min(4, h, bw / 2), up), fill: p.color }) : el('rect', { cls: 'mark', x: cx - bw / 2, y: top, width: bw, height: h, fill: p.color }));
                sum += p.value;
            });
            hover(col, g.title, rows);
            svg.append(col);
            if (i % every === 0) svg.append(el('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, g.label));
        });
        return el('div', { cls: 'chart' }, svg);
    }
    const legend = (items) => el('div', { cls: 'legend' }, items.map((i) => el('span', {}, el('i', { style: `background:${i.color}` }), i.name)));
    function bars(items, format) {
        const max = Math.max(1, ...items.map((i) => i.value));
        return el('div', { cls: 'hbars' }, items.map((i) => el('div', {}, el('span', {}, i.name), el('span', {}, el('i', { style: `width:${(i.value / max) * 100}%` })), el('strong', { cls: 'num' }, format(i.value)))));
    }
    return { columns, legend, bars };
})();
