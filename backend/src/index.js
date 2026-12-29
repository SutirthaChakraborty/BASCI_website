import { HttpError, body, clientIp, json, rateLimit } from './util.js';
import { clearCookie, readStaff, signIn, staffCookie } from './auth.js';
import { chargeFinished, dropUnconfirmed, syncAll } from './payments.js';
import * as open from './public.js';
import * as admin from './admin.js';
import { insights } from './insights.js';
import { findPlaces } from './places.js';
import * as polls from './polls.js';
import * as records from './records.js';

async function login({ request, env, url, data }) {
  await rateLimit(env.DB, `login:${clientIp(request)}`, 8, 15);
  const user = await signIn(env, data.password);
  if (!user) throw new HttpError(401, 'Incorrect password or code.');
  return json({ role: user.role }, 200, { 'set-cookie': await staffCookie(env, user, url.protocol === 'https:') });
}

// Who may use a route: anyone, 'manager' (managers and the admin) or 'admin' only. Admin routes default to 'admin'.
const routes = [
  ['GET', '/api/plans', open.plans, 'anyone'],
  ['GET', '/api/club', open.club, 'anyone'],
  ['GET', '/api/sessions', open.sessions, 'anyone'],
  ['POST', '/api/book', open.book, 'anyone'],
  ['POST', '/api/join', open.join, 'anyone'],
  ['POST', '/api/order', open.order, 'anyone'],
  ['GET', '/api/payment', open.paymentStatus, 'anyone'],
  // These check the player's private link themselves.
  ['GET', '/api/me', open.me, 'anyone'],
  ['PUT', '/api/me', open.updateMe, 'anyone'],
  ['POST', '/api/topup', open.topUp, 'anyone'],
  ['POST', '/api/bookings/:id/cancel', open.cancelBooking, 'anyone'],

  ['GET', '/api/polls', polls.openPolls, 'anyone'],
  ['POST', '/api/polls/:id/answer', polls.answerPoll, 'anyone'],

  ['POST', '/api/admin/login', login, 'anyone'],
  ['POST', '/api/admin/logout', () => json({ ok: true }, 200, { 'set-cookie': clearCookie }), 'anyone'],
  ['GET', '/api/admin/me', ({ user }) => json(user), 'manager'],
  ['GET', '/api/admin/sessions', admin.listSessions, 'manager'],
  ['GET', '/api/admin/sessions/:id', admin.getSession, 'manager'],
  ['POST', '/api/admin/sessions/:id/players', admin.addPlayers, 'manager'],
  ['PUT', '/api/admin/sessions/:id/teams', admin.saveTeams, 'manager'],
  ['PATCH', '/api/admin/bookings/:id', admin.updateBooking, 'manager'],
  ['GET', '/api/admin/people', admin.listPeople, 'manager'],
  ['PATCH', '/api/admin/people/:id', admin.updatePerson, 'manager'],
  ['POST', '/api/admin/positions', admin.updatePositions, 'manager'],
  ['GET', '/api/admin/polls', polls.listPolls, 'manager'],

  ['GET', '/api/admin/insights', insights],
  ['GET', '/api/admin/places', findPlaces],
  ['POST', '/api/admin/sessions', admin.createSessions],
  ['PUT', '/api/admin/sessions/:id', admin.updateSession],
  ['POST', '/api/admin/sessions/:id/confirm', admin.confirmSession],
  ['POST', '/api/admin/sessions/:id/move', admin.moveSession],
  ['POST', '/api/admin/polls', polls.createPoll],
  ['PATCH', '/api/admin/polls/:id', polls.updatePoll],
  ['DELETE', '/api/admin/polls/:id', polls.deletePoll],
  ['POST', '/api/admin/sessions/:id/settle', admin.settle],
  ['POST', '/api/admin/sessions/:id/unsettle', admin.unsettle],
  ['GET', '/api/admin/payments', admin.listPayments],
  ['POST', '/api/admin/payments', admin.addPayment],
  ['POST', '/api/admin/payments/:id/refund', admin.refundPayment],
  ['POST', '/api/admin/check-payments', admin.checkPayments],
  ['POST', '/api/admin/people', admin.addPerson],
  ['GET', '/api/admin/people/:id', admin.getPerson],
  ['POST', '/api/admin/people/:id/adjust', admin.adjustBalance],
  ['POST', '/api/admin/people/:id/link', admin.personLink],
  ['POST', '/api/admin/people/:id/merge', admin.mergePeople],
  ['GET', '/api/admin/memberships', records.listMemberships],
  ['POST', '/api/admin/memberships', records.addMembership],
  ['PATCH', '/api/admin/memberships/:id', records.updateMembership],
  ['GET', '/api/admin/log', records.gameLog],
  ['POST', '/api/admin/log/fill', records.fillRecords],
  ['PATCH', '/api/admin/sessions/:id/record', records.updateRecord],
  ['PATCH', '/api/admin/payments/:id', records.updatePayment],
  ['DELETE', '/api/admin/payments/:id', records.deletePayment],
  ['GET', '/api/admin/orders', records.listOrders],
  ['POST', '/api/admin/orders', records.addOrder],
  ['PATCH', '/api/admin/orders/:id', records.updateOrder],
  ['GET', '/api/admin/expenses', records.listExpenses],
  ['POST', '/api/admin/expenses', records.addExpense],
  ['PUT', '/api/admin/expenses/:id', records.updateExpense],
  ['DELETE', '/api/admin/expenses/:id', records.deleteExpense],
  ['GET', '/api/admin/plans', admin.listPlans],
  ['POST', '/api/admin/plans', admin.addPlan],
  ['PUT', '/api/admin/plans/:id', admin.updatePlan],
  ['GET', '/api/admin/products', admin.listProducts],
  ['PUT', '/api/admin/products/:id', admin.updateProduct],
  ['GET', '/api/admin/settings', admin.getSettings],
  ['PUT', '/api/admin/settings', admin.updateSettings],
  ['GET', '/api/admin/staff', admin.listStaff],
  ['POST', '/api/admin/staff', admin.addStaff],
  ['DELETE', '/api/admin/staff/:id', admin.removeStaff],
  ['GET', '/api/admin/notifications', admin.listNotifications],
  ['POST', '/api/admin/notifications/read', admin.readNotifications],
  ['GET', '/api/admin/audit', admin.listAudit],
  ['GET', '/api/admin/export/:id', admin.exportCsv],
].map(([method, path, run, role = 'admin']) => ({ method, run, role, re: new RegExp(`^${path.replace(':id', '([\\w-]+)')}$`) }));

async function handle(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/demo-checkout') return open.demoCheckout({ request, env, url });
  if (url.pathname === '/api/sumup-webhook' && request.method === 'POST') return open.sumupWebhook({ request, env });
  if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

  const route = routes.find((r) => r.method === request.method && r.re.test(url.pathname));
  let user = null;
  if (route?.role !== 'anyone' && url.pathname.startsWith('/api/admin/')) user = await readStaff(request, env);
  if (!route) throw new HttpError(404, 'Not found.');
  if (route.role === 'admin' && user.role !== 'admin') throw new HttpError(403, 'Only the club admin can do this.');
  const write = request.method !== 'GET';
  // Browsers always send Origin on cross-site writes, so this blocks other sites from acting for a signed-in admin.
  const origin = request.headers.get('origin');
  if (write && origin && origin !== url.origin) throw new HttpError(403, 'Request blocked.');
  const data = write && request.method !== 'DELETE' ? await body(request) : {};
  return route.run({ request, env, url, data, user, who: user?.name, id: url.pathname.match(route.re)[1] });
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  },
  /** Every 10 minutes: check unfinished payments, call off games nobody confirmed, then charge games that ended a while ago. */
  async scheduled(_event, env) {
    await syncAll(env);
    await dropUnconfirmed(env);
    await chargeFinished(env);
  },
};
