// Connects SumUp locally: finds the merchant code for the key in .dev.vars, checks that the key can take payments, and saves the code.
// Never prints the key. The check opens one €1 payment page and cancels it at once; nobody is charged.
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
const file = readFileSync('.dev.vars', 'utf8');
const read = (k) => file.match(new RegExp(`^\\s*${k}\\s*=[ \\t]*(.*)$`, 'm'))?.[1].trim().replace(/^(["'])(.*)\1$/, '$2') || '';
const key = read('SUMUP_API_KEY');
const stop = (m) => { console.error(m); process.exit(1); };
if (!key.startsWith('sup_sk_')) stop('Put the secret key (it starts with sup_sk_) after SUMUP_API_KEY= in backend/.dev.vars first.');
const call = async (method, path, data) => {
  const res = await fetch('https://api.sumup.com' + path, { method, signal: AbortSignal.timeout(15000), headers: { authorization: `Bearer ${key}`, ...(data ? { 'content-type': 'application/json' } : {}) }, body: data && JSON.stringify(data) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) stop(`SumUp refused ${method} ${path.split('?')[0]}: ${res.status} ${JSON.stringify(out).slice(0, 400)}`);
  return out;
};
const { items = [] } = await call('GET', '/v0.1/memberships?kind=merchant&status=accepted');
const found = items.map((m) => ({ code: m.resource?.id, name: m.resource?.name, sandbox: m.resource?.attributes?.sandbox }));
console.log('Accounts for this key:', found);
const code = process.argv[2] || read('SUMUP_MERCHANT_CODE') || (found.length === 1 ? found[0].code : '');
if (!code) stop('More than one account. Run again with the right code: node scripts/sumup.mjs <code>');
if (!found.some((m) => m.code === code)) stop(`${code} is not one of this key's accounts.`);
const c = await call('POST', '/v0.1/checkouts', { checkout_reference: randomUUID(), amount: 1, currency: 'EUR', merchant_code: code, description: 'Connection check', hosted_checkout: { enabled: true } });
console.log('Payment page:', c.hosted_checkout_url ? 'works' : 'MISSING', '| status', c.status, '| currency', c.currency);
const x = await call('DELETE', `/v0.1/checkouts/${encodeURIComponent(c.id)}`);
console.log('Test page cancelled:', x.status);
if (!c.hosted_checkout_url) stop('Not saved.');
writeFileSync('.dev.vars', /^\s*SUMUP_MERCHANT_CODE\s*=/m.test(file) ? file.replace(/^\s*SUMUP_MERCHANT_CODE\s*=.*$/m, `SUMUP_MERCHANT_CODE=${code}`) : `${file.trimEnd()}\nSUMUP_MERCHANT_CODE=${code}\n`, { mode: 0o600 });
console.log('Saved the merchant code in backend/.dev.vars.');
