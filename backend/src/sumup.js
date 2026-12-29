import { HttpError } from './util.js';

async function call(env, method, path, data) {
  const base = env.SUMUP_API_BASE || 'https://api.sumup.com'; // overridden only by the automated tests
  let res;
  try {
    res = await fetch(base + path, { method, headers: { authorization: `Bearer ${env.SUMUP_API_KEY}`, ...(data ? { 'content-type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined });
  } catch {
    throw Object.assign(new HttpError(502, 'Could not reach SumUp. Please try again.'), { unknown: true });
  }
  if (!res.ok) {
    console.error('SumUp error', method, path.split('/')[2], res.status);
    // A 5xx leaves it unclear whether SumUp acted on the request.
    throw Object.assign(new HttpError(502, 'SumUp could not complete that request.'), { unknown: res.status >= 500 });
  }
  return res.json().catch(() => ({}));
}

/** A payment page hosted by SumUp for one payment. `payment.id` comes back as checkout_reference. */
export const createCheckout = (env, { payment, origin, expiresAt, notifyUrl }) => call(env, 'POST', '/v0.1/checkouts', {
  checkout_reference: payment.id, amount: payment.amount / 100, currency: 'EUR', merchant_code: env.SUMUP_MERCHANT_CODE,
  description: payment.description, valid_until: expiresAt, hosted_checkout: { enabled: true },
  redirect_url: `${origin}/pages/payment.html?ref=${payment.id}`, ...(notifyUrl ? { return_url: notifyUrl } : {}),
});
export const getCheckout = (env, checkoutId) => call(env, 'GET', `/v0.1/checkouts/${encodeURIComponent(checkoutId)}`);
export const refund = (env, transactionId, cents) => call(env, 'POST', `/v1.0/merchants/${encodeURIComponent(env.SUMUP_MERCHANT_CODE)}/payments/${encodeURIComponent(transactionId)}/refunds`, { amount: cents });
