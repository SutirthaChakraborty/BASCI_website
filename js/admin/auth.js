/**
 * BASCI posters and formations: the same sign-in as Club Admin.
 * The password is checked by the server, so it is never in this file. Signing in here also signs you in to Club Admin.
 */
(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const call = async (method, path, data) => {
        const res = await fetch('/api/admin' + path, { method, headers: data ? { 'content-type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out) throw new Error((out && out.error) || 'Sign-in only works where the club’s booking service is running.');
        return out;
    };

    function unlock() {
        $('adminLoginScreen').classList.add('is-hidden');
        $('adminDashboard').classList.add('is-visible');
        document.dispatchEvent(new CustomEvent('basci:admin-unlocked'));
    }

    document.addEventListener('DOMContentLoaded', () => {
        const input = $('adminPasswordInput');
        const error = $('adminLoginError');
        call('GET', '/me').then(unlock, () => input.focus());

        $('adminLoginForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const button = e.target.querySelector('button');
            button.disabled = true;
            error.classList.remove('is-visible');
            try {
                await call('POST', '/login', { password: input.value });
                input.value = '';
                unlock();
            } catch (err) {
                error.textContent = err.message;
                error.classList.add('is-visible');
                input.value = '';
                input.focus();
            } finally { button.disabled = false; }
        });
        $('adminLogoutBtn').addEventListener('click', async () => {
            await call('POST', '/logout', {}).catch(() => { /* signed out on this page either way */ });
            window.location.reload();
        });
    });
})();
