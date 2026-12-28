// CRM users and access levels. The owner signs in with ADMIN_PASSWORD and is the only "superadmin".
// Everyone else is a user with one of the levels below, onboarded by an admin, who is told by email.
import { randomBytes } from 'node:crypto';
import { emailKey, hashPassword } from './accounts.mjs';
import { sendEmail } from './notify.mjs';
import { brandedEmail } from './email-template.mjs';

const day = 86400000;
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (status, error) => json({ error }, status);
const clip = (v, n) => String(v ?? '').trim().slice(0, n);

const PAGES = ['dashboard', 'calendar', 'lead', 'delivery', 'exception', 'spam', 'all', 'inbox', 'calls', 'customers', 'new', 'team', 'reports'];
export const LEVELS = {
  admin: { label: 'Admin', about: 'Everything, including managing users and seeing user analytics.', write: true, team: true, users: true, nav: [...PAGES, 'users'] },
  manager: { label: 'Assignment manager', about: 'Runs requests, the calendar, calls, reports and the team. Cannot manage users.', write: true, team: true, nav: PAGES },
  agent: { label: 'Customer service agent', about: 'Handles requests, messages, calls and bookings. Cannot change the team or see reports.', write: true, team: false, nav: PAGES.filter((p) => p !== 'reports') },
  finance: { label: 'Finance', about: 'Invoices, payments, customers and reports.', write: true, team: false, nav: ['dashboard', 'calendar', 'delivery', 'all', 'customers', 'reports'] },
  viewer: { label: 'View only', about: 'Can look at requests, the calendar and reports, but cannot change anything.', write: false, team: false, nav: PAGES.filter((p) => !['new', 'spam'].includes(p)) }
};
// What an actor may do. The owner (superadmin) can do everything.
export const access = (actor) => (actor.level === 'superadmin' ? { write: true, team: true, users: true, business: true, nav: [...PAGES, 'users', 'business'] } : { users: false, ...LEVELS[actor.level] });

export const publicUser = (u) => { const { pass, tv, recent, ...rest } = u; return rest; };

export async function noteAction(store, user, what, at) {
  user.actions = (user.actions || 0) + 1;
  user.lastActive = at;
  user.recent = [{ at, what }, ...(user.recent || [])].slice(0, 50);
  await store.set(`user/${user.id}`, user);
}

async function everyone(store) {
  const keys = await store.list('user/');
  return (await Promise.all(keys.map((k) => store.get(k)))).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

// Who is using the CRM: counts, per-person activity and a feed of recent changes.
function analyse(users, now) {
  const week = now - 7 * day, t = (s) => (s ? Date.parse(s) : 0);
  const rows = users.map((u) => ({ ...publicUser(u), status: !u.active ? 'disabled' : u.lastLogin ? 'active' : 'invited', actions7: (u.recent || []).filter((a) => t(a.at) >= week).length }));
  const byLevel = Object.fromEntries(Object.keys(LEVELS).map((l) => [l, users.filter((u) => u.level === l).length]));
  return {
    rows,
    summary: { total: users.length, active7: users.filter((u) => u.active && Math.max(t(u.lastLogin), t(u.lastActive)) >= week).length, invited: rows.filter((r) => r.status === 'invited').length, disabled: rows.filter((r) => r.status === 'disabled').length, actions7: rows.reduce((s, r) => s + r.actions7, 0), logins: users.reduce((s, u) => s + (u.logins || 0), 0), byLevel },
    feed: users.flatMap((u) => (u.recent || []).map((a) => ({ ...a, user: u.name, level: u.level }))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30)
  };
}

const tempPassword = () => randomBytes(9).toString('base64url');
// The temporary password is only returned to the admin when the email was not really sent (no email provider set up).
const sentOk = (res) => res.status === 'sent';

async function tell(ctx, user, subject, lines) {
  const body = `Hi ${user.name},\n\n${lines.join('\n')}`, url = `${ctx.origin}/admin/`;
  return sendEmail(ctx.env, { to: user.email, subject, text: `${body}\n\nQuoteHawk CRM: ${url}`, html: brandedEmail(ctx.env, { title: subject, preheader: lines[0], text: body, cta: { label: 'Open the CRM', url }, reply: false }) }, ctx.fetch);
}

// Routes under admin/users. The caller has already checked that the actor is an admin or the owner.
export async function handleUsers(path, method, body, ctx, actor, store) {
  const owner = actor.level === 'superadmin', iso = new Date(ctx.now).toISOString();
  const lvl = (l) => LEVELS[l] && l;

  if (path === 'admin/users' && method === 'GET') {
    const a = analyse(await everyone(store), ctx.now);
    return json({ users: a.rows, analytics: { summary: a.summary, feed: a.feed }, levels: Object.entries(LEVELS).map(([id, l]) => ({ id, label: l.label, about: l.about, write: l.write, team: l.team, users: Boolean(l.users) })), canMakeAdmins: owner });
  }

  if (path === 'admin/users' && method === 'POST') {
    const name = clip(body.name, 80), email = clip(body.email, 120).toLowerCase(), level = lvl(body.level);
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter their name and a valid email.');
    if (!level) return fail(400, 'Choose an access level.');
    if (level === 'admin' && !owner) return fail(403, 'Only the owner can create admins.');
    const id = emailKey(email);
    if (await store.get(`user/${id}`)) return fail(409, 'This email already has a user.');
    if ((await store.list('user/')).length >= 100) return fail(400, 'User limit reached.');
    const temp = tempPassword();
    const user = { id, name, email, level, active: true, pass: hashPassword(temp), mustChange: true, tv: 0, createdAt: iso, createdBy: actor.name, logins: 0, actions: 0, recent: [] };
    await store.set(`user/${id}`, user);
    const res = await tell(ctx, user, 'You have been added to the QuoteHawk CRM', [`${actor.name} added you as ${LEVELS[level].label}. ${LEVELS[level].about}`, '', `Sign in with your email (${email}) and this temporary password: ${temp}`, 'You will be asked to choose your own password the first time you sign in.']);
    return json({ user: publicUser(user), notified: res.status, ...(sentOk(res) ? {} : { tempPassword: temp }) }, 201);
  }

  const m = /^admin\/users\/([^/]+)$/.exec(path);
  if (!m) return fail(404, 'Not found');
  const user = await store.get(`user/${m[1]}`);
  if (!user) return fail(404, 'User not found');
  if (user.id === actor.id) return fail(400, 'You cannot change your own access. Ask another admin or the owner.');
  if (user.level === 'admin' && !owner) return fail(403, 'Only the owner can change an admin.');

  if (method === 'DELETE') { await store.delete(`user/${user.id}`); return json({ ok: true }); }
  if (method !== 'POST') return fail(405, 'Method not allowed');

  const notes = [];
  let reset = '';
  if (body.name !== undefined && clip(body.name, 80)) user.name = clip(body.name, 80);
  if (body.level !== undefined && body.level !== user.level) {
    const level = lvl(body.level);
    if (!level) return fail(400, 'Choose an access level.');
    if (level === 'admin' && !owner) return fail(403, 'Only the owner can make someone an admin.');
    user.level = level;
    notes.push(`Your access is now ${LEVELS[level].label}. ${LEVELS[level].about}`);
  }
  if (typeof body.active === 'boolean' && body.active !== user.active) {
    user.active = body.active; user.tv = (user.tv || 0) + 1; // signs them out everywhere
    notes.push(body.active ? 'Your access to the CRM has been turned back on.' : 'Your access to the CRM has been turned off.');
  }
  if (body.reset === true) {
    reset = tempPassword(); user.pass = hashPassword(reset); user.mustChange = true; user.tv = (user.tv || 0) + 1;
    notes.push(`Your password was reset. Sign in with your email and this temporary password: ${reset}`, 'You will be asked to choose your own password.');
  }
  await store.set(`user/${user.id}`, user);
  const res = notes.length ? await tell(ctx, user, 'Your QuoteHawk access changed', notes) : null;
  return json({ user: publicUser(user), ...(res ? { notified: res.status } : {}), ...(reset && !sentOk(res) ? { tempPassword: reset } : {}) });
}
