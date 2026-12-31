import { HttpError, body, clientIp, json, rateLimit } from './util.js';
import { allowed, clearCookie, readStaff, signIn, staffCookie } from './auth.js';
import { chargeFinished, dropUnconfirmed, syncAll } from './payments.js';
import * as open from './public.js';
import * as admin from './admin.js';
import { insights } from './insights.js';
import { findPlaces } from './places.js';
import { moved, page } from './site.js';
import * as website from './website.js';
import { addWeekly, daysOff, getWeekly, saveWeekly } from './weekly.js';
import * as polls from './polls.js';
import * as records from './records.js';
import { avatarImage } from './profile.js';
import { sharePage } from './share.js';
import * as matchday from './matchday.js';
import { personProfile } from './person.js';
import { news, refreshExtras } from './extras.js';

async function login({ request, env, url, data }) {
  await rateLimit(env.DB, `login:${clientIp(request)}`, 8, 15);
  const user = await signIn(env, data.password);
  // Each sign-in button only takes its own password. The poster page has one box for both.
  if (!user || (data.role && data.role !== user.role)) throw new HttpError(401, data.role === 'captain' ? 'That isn’t a Captain/Coach password.' : data.role === 'admin' ? 'That isn’t the Super Admin password.' : 'Incorrect password.');
  return json({ role: user.role }, 200, { 'set-cookie': await staffCookie(env, user, url.protocol === 'https:') });
}

// Who may use a route: anyone; 'captain' (every login); 'players', 'money' or 'website', which the Super Admin switches on
// for a Captain/Coach login (a list means any of them will do); or nothing, which is the Super Admin only.
// Refunds, deleting, merging, prices, rules, logins and the backup always stay with the Super Admin.
const routes = [
  ['GET', '/api/plans', open.plans, 'anyone'],
  ['GET', '/api/club', open.club, 'anyone'],
  ['GET', '/api/sessions', open.sessions, 'anyone'],
  ['GET', '/api/days-off', daysOff, 'anyone'],
  ['GET', '/api/members', open.members, 'anyone'],
  ['GET', '/api/site', website.site, 'anyone'],
  ['GET', '/api/team', website.team, 'anyone'],
  ['GET', '/api/matchday', matchday.matchday, 'anyone'],
  ['GET', '/api/news', news, 'anyone'],
  ['GET', '/api/team-photo/:id', website.teamPhoto, 'anyone'],
  ['GET', '/api/avatar/:id', avatarImage, 'anyone'],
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
  ['GET', '/api/admin/me', ({ user }) => json(user), 'captain'],
  ['GET', '/api/admin/sessions', admin.listSessions, 'captain'],
  ['GET', '/api/admin/sessions/:id', admin.getSession, 'captain'],
  ['POST', '/api/admin/sessions/:id/players', admin.addPlayers, 'captain'],
  ['PUT', '/api/admin/sessions/:id/teams', admin.saveTeams, 'captain'],
  ['GET', '/api/admin/sessions/:id/report', matchday.getReport, 'captain'],
  ['PUT', '/api/admin/sessions/:id/report', matchday.saveReport, 'captain'],
  ['GET', '/api/admin/sessions/:id/plan', matchday.getPlan, 'captain'],
  ['PUT', '/api/admin/sessions/:id/plan', matchday.savePlan, 'captain'],
  ['GET', '/api/admin/drills', matchday.drills, 'captain'],
  ['GET', '/api/admin/awards', matchday.listAwards, 'captain'],
  ['PUT', '/api/admin/awards/:id', matchday.saveAward, 'captain'],
  ['PATCH', '/api/admin/bookings/:id', admin.updateBooking, 'captain'],
  ['GET', '/api/admin/people', admin.listPeople, 'captain'],
  ['PATCH', '/api/admin/people/:id', admin.updatePerson, 'captain'],
  ['POST', '/api/admin/positions', admin.updatePositions, 'players'],
  ['GET', '/api/admin/polls', polls.listPolls, 'captain'],

  ['GET', '/api/admin/insights', insights, 'money'],
  ['GET', '/api/admin/places', findPlaces, 'captain'],
  ['GET', '/api/admin/weekly', getWeekly, 'captain'],
  ['PUT', '/api/admin/weekly/:id', saveWeekly, 'captain'],
  ['POST', '/api/admin/sessions', admin.createSessions, 'captain'],
  ['PUT', '/api/admin/sessions/:id', admin.updateSession, 'captain'],
  ['POST', '/api/admin/sessions/:id/confirm', admin.confirmSession, 'captain'],
  ['POST', '/api/admin/sessions/:id/move', admin.moveSession, 'captain'],
  ['POST', '/api/admin/polls', polls.createPoll, 'captain'],
  ['PATCH', '/api/admin/polls/:id', polls.updatePoll, 'captain'],
  ['DELETE', '/api/admin/polls/:id', polls.deletePoll, 'captain'],
  ['POST', '/api/admin/sessions/:id/settle', admin.settle, 'money'],
  ['POST', '/api/admin/sessions/:id/unsettle', admin.unsettle, 'money'],
  ['GET', '/api/admin/payments', admin.listPayments, 'money'],
  ['POST', '/api/admin/payments', admin.addPayment, 'money'],
  ['POST', '/api/admin/payments/:id/refund', admin.refundPayment],
  ['POST', '/api/admin/check-payments', admin.checkPayments, 'money'],
  ['POST', '/api/admin/people', admin.addPerson, 'players'],
  ['GET', '/api/admin/people/:id', admin.getPerson, 'players'],
  ['GET', '/api/admin/people/:id/profile', personProfile, 'captain'],
  ['POST', '/api/admin/people/:id/adjust', admin.adjustBalance, 'money'],
  ['POST', '/api/admin/people/:id/link', admin.personLink],
  ['POST', '/api/admin/people/:id/merge', admin.mergePeople],
  ['GET', '/api/admin/memberships', records.listMemberships, 'money'],
  ['POST', '/api/admin/memberships', records.addMembership, 'money'],
  ['PATCH', '/api/admin/memberships/:id', records.updateMembership, 'money'],
  ['GET', '/api/admin/log', records.gameLog, 'money'],
  ['POST', '/api/admin/log/fill', records.fillRecords, 'money'],
  ['PATCH', '/api/admin/sessions/:id/record', records.updateRecord, 'captain'],
  ['PATCH', '/api/admin/payments/:id', records.updatePayment, 'money'],
  ['DELETE', '/api/admin/payments/:id', records.deletePayment],
  ['GET', '/api/admin/orders', records.listOrders, 'money'],
  ['POST', '/api/admin/orders', records.addOrder, 'money'],
  ['PATCH', '/api/admin/orders/:id', records.updateOrder, 'money'],
  ['GET', '/api/admin/expenses', records.listExpenses, 'money'],
  ['POST', '/api/admin/expenses', records.addExpense, 'captain'],
  ['PUT', '/api/admin/expenses/:id', records.updateExpense, 'money'],
  ['DELETE', '/api/admin/expenses/:id', records.deleteExpense],
  ['GET', '/api/admin/plans', admin.listPlans, 'money'],
  ['POST', '/api/admin/plans', admin.addPlan],
  ['PUT', '/api/admin/plans/:id', admin.updatePlan],
  ['GET', '/api/admin/products', admin.listProducts, 'money'],
  ['PUT', '/api/admin/products/:id', admin.updateProduct],
  ['GET', '/api/admin/settings', admin.getSettings, ['money', 'website']],
  ['PUT', '/api/admin/settings', admin.updateSettings, ['money', 'website']],
  ['GET', '/api/admin/staff', admin.listStaff],
  ['POST', '/api/admin/staff', admin.addStaff],
  ['PATCH', '/api/admin/staff/:id', admin.updateStaff],
  ['PUT', '/api/admin/staff/:id/can', admin.setStaffCan],
  ['DELETE', '/api/admin/staff/:id', admin.removeStaff],
  ['GET', '/api/admin/notifications', admin.listNotifications],
  ['POST', '/api/admin/notifications/read', admin.readNotifications],
  ['GET', '/api/admin/audit', admin.listAudit],
  ['GET', '/api/admin/export/:id', admin.exportCsv, ['players', 'money']],
  ['GET', '/api/admin/team', website.listTeam, 'website'],
  ['POST', '/api/admin/team', website.addTeam, 'website'],
  ['PUT', '/api/admin/team/:id', website.updateTeam, 'website'],
  ['DELETE', '/api/admin/team/:id', website.removeTeam, 'website'],
  ['POST', '/api/admin/team/:id/move', website.moveTeam, 'website'],
  ['GET', '/api/admin/backup', website.backup],
].map(([method, path, run, role = 'admin']) => ({ method, run, role, re: new RegExp(`^${path.replace(':id', '([\\w-]+)')}$`) }));

async function handle(request, env) {
  const url = new URL(request.url);
  const elsewhere = moved(request, url);
  if (elsewhere) return elsewhere;
  if (url.pathname === '/demo-checkout') return open.demoCheckout({ request, env, url });
  if (url.pathname === '/api/sumup-webhook' && request.method === 'POST') return open.sumupWebhook({ request, env });
  if (url.pathname.startsWith('/g/')) return sharePage({ env, url });
  if (!url.pathname.startsWith('/api/')) return page(request, env, url);

  const route = routes.find((r) => r.method === request.method && r.re.test(url.pathname));
  let user = null;
  if (route?.role !== 'anyone' && url.pathname.startsWith('/api/admin/')) user = await readStaff(request, env);
  if (!route) throw new HttpError(404, 'Not found.');
  if (user && !allowed(user, route.role)) throw new HttpError(403, route.role === 'admin' ? 'Only the Super Admin can do this.' : 'Your login can’t do this. Ask the Super Admin to switch it on.');
  const write = request.method !== 'GET';
  // Browsers always send Origin on cross-site writes, so this blocks other sites from acting for a signed-in admin.
  const origin = request.headers.get('origin');
  if (write && origin && origin !== url.origin) throw new HttpError(403, 'Request blocked.');
  // A team photo is the one thing that is bigger than a form.
  const data = write && request.method !== 'DELETE' ? await body(request, url.pathname.startsWith('/api/admin/team') ? 300000 : 60000) : {};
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
    await addWeekly(env);
    await refreshExtras(env);
    try { await matchday.autoReports(env); } catch (e) { console.error('auto reports', e); }
  },
};
