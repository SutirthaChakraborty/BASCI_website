/** Keep membership prices on the home page in step with the prices set by the club admin. */
fetch('/api/plans').then((r) => (r.ok ? r.json() : [])).then((plans) => {
    for (const plan of plans) {
        document.querySelectorAll(`[data-plan-price="${CSS.escape(plan.id)}"]`).forEach((n) => { n.textContent = String(plan.price_cents / 100); });
    }
}).catch(() => { /* keep the prices written in the page */ });
