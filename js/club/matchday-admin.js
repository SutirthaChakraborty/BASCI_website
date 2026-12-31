/** Club Admin: the match report, the training plan, the player of the month and the coach's note.
 *  Loaded before admin.js, which hands over its helpers. Every Captain/Coach login can use all of it. */
window.ClubMatchday = (h) => {
    'use strict';
    const { el, admin, card, table, select, button, pill, act, toast, done, openForm, copy, count, day, time, render } = h;
    /** Tells the page something here is being edited, so it is not refreshed away. */
    const touched = (node) => node.dispatchEvent(new Event('change', { bubbles: true }));
    const STARS = [5, 4, 3, 2, 1].map((n) => [n, '★'.repeat(n) + '☆'.repeat(5 - n)]);
    const clock = (start, minutes) => { const [hh, mm] = start.split(':').map(Number), t = hh * 60 + mm + minutes; return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

    /* ---------- After the game: score, player of the match, stars and a remark for everyone ---------- */
    async function reportCard(s) {
        const r = await admin('GET', `/sessions/${s.id}/report`);
        if (!r.started || r.rows.length < 2) return null;
        const live = Boolean(r.published_at), goals = (r.score || '').split('-');
        const scores = r.teams.map((t, i) => el('label', { cls: 'score' }, el('span', {}, t.name), el('input', { type: 'number', min: 0, max: 99, inputmode: 'numeric', value: goals[i] ?? '', 'aria-label': `Goals for ${t.name}` })));
        const best = select({ 'aria-label': 'Player of the match', onchange: () => { const x = rows.find((y) => y.id === best.value); if (x) x.pick.value = '5'; } }, [['', 'Not chosen yet'], ...r.rows.map((x) => [x.id, x.name])], r.potm || ''); // the player of the match gets five stars
        const note = el('input', { maxlength: 300, value: r.note || '', placeholder: 'Close game, great spirit…', style: 'width:100%' });
        const rows = r.rows.map((x) => ({ ...x, pick: select({ cls: 'stars', 'aria-label': `Stars for ${x.name}` }, STARS, String(x.stars)), words: el('input', { maxlength: 200, value: x.remark, 'aria-label': `Remark for ${x.name}`, style: 'width:100%;min-width:220px' }) }));
        const read = (publish) => {
            const g = scores.map((l) => l.querySelector('input').value.trim());
            if (g.some(Boolean) && !g.every(Boolean)) throw new Error('Fill in the goals for every team, or leave them all empty.');
            return { publish, score: g.length && g.every(Boolean) ? g.join('-') : null, potm: best.value || null, note: note.value, rows: rows.map((x) => ({ id: x.id, stars: Number(x.pick.value), remark: x.words.value })) };
        };
        const send = (publish, message) => act(async () => { await admin('PUT', `/sessions/${s.id}/report`, read(publish)); done(message); });
        const summary = () => {
            const d = read(false), star = rows.filter((x) => Number(x.pick.value) === 5 && x.id !== d.potm).map((x) => x.name.split(' ')[0]);
            return [`*${s.title}, ${day(s.starts_at)}*`, d.score && r.teams.length ? r.teams.map((t, i) => `${t.name} ${d.score.split('-')[i]}`).join(' – ') : null,
                d.potm ? `⭐ Player of the match: ${rows.find((x) => x.id === d.potm).name.split(' ')[0]}` : null, star.length ? `Five stars: ${star.join(', ')}` : null, d.note || null, `See it on the website: ${location.origin}/#matchday`].filter(Boolean).join('\n');
        };
        return card('Match report', r.auto ? 'These stars went out by themselves, because nobody had written a report. Check them, change what you like and save: then the report is yours.' : live ? 'On the website now. Each player sees their own stars and remark in their own area. Everyone sees the score, the player of the match and the five-star players, by first name.'
            : 'Stars and remarks are filled in to start you off. Change anything you like. Nothing shows on the website until you publish.',
        el('div', { cls: 'report' },
            scores.length ? el('div', { cls: 'bar report__score' }, el('strong', {}, 'Score'), scores) : null,
            el('label', { cls: 'report__row' }, el('strong', {}, 'Player of the match'), best),
            el('label', { cls: 'report__row' }, el('strong', {}, 'A line about the game (optional)'), note),
            table(['Player', 'Stars', 'Remark, for that player only'], rows.map((x) => [[x.name, x.suggested ? null : pill('Saved', 'good')], x.pick, x.words])),
            el('div', { cls: 'bar' },
                button(live ? 'Save changes' : 'Publish on the website', send(true, live ? 'Report saved. The website shows it now.' : 'Published. The website shows it now.'), 'primary'),
                live ? button('Take off the website', send(false, 'Report taken off the website. It is still saved here.')) : button('Save for later', send(false, 'Saved. Not on the website yet.')),
                button('Copy for WhatsApp', act(() => copy(summary(), 'Copied. Paste it into WhatsApp.'))))));
    }

    /* ---------- Before a practice: the drills, with minutes ---------- */
    async function planCard(s) {
        const p = await admin('GET', `/sessions/${s.id}/plan`);
        const toggle = (training, message) => act(async () => { await admin('PUT', `/sessions/${s.id}/plan`, { training }); done(message); });
        if (!p.training) return card('Training plan', 'Is this a coached practice? Switch on a plan and the drills, with minutes and a video for each, go on the website for the players.', el('div', { cls: 'bar' }, button('Make a training plan', toggle(true, 'Plan made. Change anything you like.'))));
        const lib = await admin('GET', '/drills');
        const byId = new Map(lib.drills.map((d) => [d.id, d]));
        let parts = p.parts.map((x) => ({ ...x })), dirty = false, auto = p.auto;
        const box = el('div', { cls: 'plan' });
        const change = () => { dirty = true; draw(); touched(box); };
        const payload = () => parts.map((x) => { const d = byId.get(x.id); return { id: x.id, minutes: x.minutes, name: x.name, how: x.how, note: x.note, ...(x.video && x.video !== d?.video ? { video: x.video } : {}) }; });
        const fromLibrary = (d) => ({ id: d.id, name: d.name, phase: d.phase, how: d.how, coach: d.coach, note: '', video: d.video || null, by: d.by || null, search: d.search });
        const picker = (label, onpick) => { const sel = el('select', { 'aria-label': label, onchange: (e) => { const v = e.target.value; e.target.value = ''; if (v) onpick(v); } }, el('option', { value: '' }, label),
            Object.entries(lib.phases).map(([k, name]) => el('optgroup', { label: name }, lib.drills.filter((d) => d.phase === k).map((d) => el('option', { value: d.id }, d.name)))), el('option', { value: 'own' }, 'Our own drill…')); return sel; };
        const edit = (x, fresh = false) => openForm(fresh ? 'Our own drill' : x.name, [{ name: 'name', label: 'Name', value: x.name, full: true }, { name: 'how', label: 'What to do', type: 'area', rows: 4, value: x.how, required: false, full: true },
            { name: 'note', label: 'Note for the players (optional)', value: x.note, required: false, full: true, placeholder: 'Bring bibs. Two touch only.' },
            { name: 'video', label: 'YouTube video (optional)', type: 'url', value: x.video || '', required: false, full: true, placeholder: 'https://www.youtube.com/watch?v=…', hint: 'Paste a link to a video that shows it. Empty: the website links to a search for this drill.' }],
        async (v) => { if (v.video && !/^https:\/\/(www\.|m\.)?(youtube\.com\/watch\?|youtu\.be\/)/.test(v.video)) throw new Error('Paste a YouTube link, like https://www.youtube.com/watch?v=…'); Object.assign(x, { name: v.name, how: v.how, note: v.note, video: v.video || null }); if (fresh) parts.splice(Math.max(0, parts.length - 1), 0, x); h.dialog.close(); change(); }, fresh ? 'Add' : 'Done', 'Saved with the plan when you press Save plan.');
        function draw() {
            const total = parts.reduce((n, x) => n + x.minutes, 0);
            let at = 0;
            box.replaceChildren(
                el('ol', { cls: 'plan__list' }, parts.map((x, i) => {
                    const from = at; at += x.minutes;
                    return el('li', { cls: `plan__part plan__part--${x.phase}` },
                        el('span', { cls: 'plan__time' }, clock(time(s.starts_at), from)),
                        el('div', { cls: 'plan__what' }, el('strong', {}, x.name), el('small', {}, lib.phases[x.phase] || 'Drill'), el('p', { cls: 'muted' }, x.how), x.note ? el('p', {}, el('b', {}, 'Note: '), x.note) : null,
                            el('a', { href: x.video || x.search, target: '_blank', rel: 'noopener' }, x.video ? `Watch the video${x.by ? ` (${x.by})` : ''}` : 'Find a video on YouTube')),
                        el('div', { cls: 'bar plan__tools' },
                            el('label', {}, el('input', { type: 'number', min: 1, max: 180, value: x.minutes, 'aria-label': `Minutes for ${x.name}`, style: 'width:72px', onchange: (e) => { x.minutes = Math.max(1, Math.min(180, Number(e.target.value) || x.minutes)); change(); } }), 'min'),
                            el('button', { type: 'button', cls: 'small', 'aria-label': `Move ${x.name} earlier`, disabled: i === 0, onclick: () => { parts.splice(i - 1, 0, parts.splice(i, 1)[0]); change(); } }, '↑'),
                            el('button', { type: 'button', cls: 'small', 'aria-label': `Move ${x.name} later`, disabled: i === parts.length - 1, onclick: () => { parts.splice(i + 1, 0, parts.splice(i, 1)[0]); change(); } }, '↓'),
                            picker('Swap for…', (v) => { if (v === 'own') return edit({ id: null, name: '', phase: 'technical', how: '', note: '', video: null, minutes: x.minutes, search: '' }, true); parts[i] = { ...fromLibrary(byId.get(v)), minutes: x.minutes }; change(); }),
                            button('Edit', () => edit(x), 'small'),
                            parts.length > 1 ? el('button', { type: 'button', cls: 'small danger', 'aria-label': `Remove ${x.name}`, onclick: () => { parts.splice(i, 1); change(); } }, 'Remove') : null));
                })),
                el('p', { cls: total === p.minutes ? 'muted' : 'error', role: 'status' }, total === p.minutes ? `${total} minutes: it fills the session.` : `The plan is ${total} minutes and the session is ${p.minutes}. ${total > p.minutes ? 'Shorten' : 'Lengthen'} a part by ${Math.abs(total - p.minutes)} minutes, or leave it if that is what you want.`),
                el('div', { cls: 'bar' },
                    dirty ? button('Save plan', act(async () => { await admin('PUT', `/sessions/${s.id}/plan`, { plan: payload() }); done('Plan saved. The website shows it now.'); }), 'primary') : null,
                    button('New mix', act(async () => { parts = (await admin('PUT', `/sessions/${s.id}/plan`, { suggest: true })).parts; toast('A fresh mix. Save it if you like it.'); change(); })),
                    picker('Add a drill…', (v) => { if (v === 'own') return edit({ id: null, name: '', phase: 'technical', how: '', note: '', video: null, minutes: 10, search: '' }, true); parts.splice(Math.max(0, parts.length - 1), 0, { ...fromLibrary(byId.get(v)), minutes: 10 }); change(); }),
                    !auto || dirty ? button('Back to automatic', act(async () => { await admin('PUT', `/sessions/${s.id}/plan`, { plan: null }); done('The plan is automatic again.'); })) : null,
                    button('Not a training session', toggle(false, 'Plan removed from this game.'))));
        }
        draw();
        return card('Training plan', auto ? 'Made automatically to fill the session: warm-up, practice, a game and a cool-down. Players see it on the website. Change anything you like.' : 'Your saved plan. Players see it on the website.', box);
    }

    /* ---------- Player of the month ---------- */
    async function awardsCard() {
        const [months, people] = await Promise.all([admin('GET', '/awards'), admin('GET', '/people')]);
        const choose = (m) => {
            const seen = new Set(m.board.map((x) => x.id));
            const options = [...m.board.map((x) => [x.id, `${x.name} · ${x.potm ? `${count(x.potm, 'award')}, ` : ''}${count(x.stars, 'star')} in ${count(x.games, 'game')}`]), ...people.rows.filter((x) => !seen.has(x.id) && !x.archived).map((x) => [x.id, x.name])];
            if (!options.length) return toast('Add players first.');
            openForm(`Player of the month, ${m.label}`, [{ name: 'person_id', label: 'Player', options, value: m.chosen?.id || m.auto?.id || options[0][0], full: true }, { name: 'note', label: 'Why (shown on the website, optional)', value: m.chosen?.note || '', required: false, full: true, placeholder: 'Never missed a week and lifted everyone around them.' }],
                async (v) => { await admin('PUT', '/awards/' + m.period, v); done('Saved. The website shows it now.'); }, 'Save', 'Players who had a match report this month are listed first, best first.');
        };
        return card('Player of the month', 'Worked out from the match reports: most player of the match awards, then most stars. You can choose someone else.', table(['Month', 'Player', ''], months.map((m) => [
            m.label, m.chosen ? [el('strong', {}, m.chosen.name), pill('Chosen by you', 'good'), m.chosen.note ? el('small', {}, m.chosen.note) : null] : m.auto ? [el('strong', {}, m.auto.name), pill('From the reports')] : el('span', { cls: 'muted' }, 'No match reports yet'),
            el('span', { cls: 'bar' }, button(m.chosen ? 'Change' : 'Choose', () => choose(m), 'small'), m.chosen ? button('Back to automatic', act(async () => { await admin('PUT', '/awards/' + m.period, {}); done('Back to the one the reports point to.'); }), 'small') : null)])));
    }

    /* ---------- A standing note for one player ---------- */
    const noteButton = (p) => button(p.coach_note ? 'Edit note' : 'Write note', () => openForm(`A note for ${p.name.trim().split(' ')[0]}`, [{ name: 'coach_note', label: 'From their coach', type: 'area', rows: 4, value: p.coach_note || '', required: false, full: true, placeholder: 'Your first touch is getting better every week. Keep working on the weaker foot.', hint: 'Up to 400 characters. Empty: they see a friendly line from the club instead.' }],
        async (v) => { await admin('PATCH', '/people/' + p.id, { coach_note: v.coach_note }); done('Note saved. They see it in their own area.'); }, 'Save', 'Only this player sees it, in their own area on the booking page.'), 'small');

    /** Games of the last ten days that have no report on the website yet. */
    const reportDue = (list, today) => { const from = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10); return list.filter((g) => g.source === 'web' && g.status !== 'cancelled' && g.confirmed_at && !g.report_at && !g.event && g.players >= 2 && g.starts_at.slice(0, 10) <= today && g.starts_at.slice(0, 10) >= from && g.starts_at <= `${today}T${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Dublin', hour: '2-digit', minute: '2-digit' }).format(new Date())}`); };

    return { reportCard, planCard, awardsCard, noteButton, reportDue, render };
};
