import { REGIONS } from './pricing.mjs';
import { paidSum } from './accounts.mjs';

const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const scale = (r) => REGIONS[r.quote.region]?.scale || 1;
const usd = (amount, r) => amount / scale(r); // every figure is reported in USD
export const VOICE_AGENT = 'voice-agent';

// Week (Monday to Sunday), month or year around a date, as local YYYY-MM-DD strings.
export function period(range, date) {
  const d = new Date(`${date}T00:00:00Z`), ymd = (x) => x.toISOString().slice(0, 10), y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (range === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (range === 'month') return { from: ymd(new Date(Date.UTC(y, m, 1))), to: ymd(new Date(Date.UTC(y, m + 1, 0))) };
  const start = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000);
  return { from: ymd(start), to: ymd(new Date(start.getTime() + 6 * 86400000)) };
}

// Who picked up and worked how much in a week, month or year, plus every visit in that period for the calendar.
export function workload(records, team, { range = 'week', date, today } = {}) {
  const day = Number.isNaN(+new Date(`${date}T00:00:00Z`)) ? today : date;
  const { from, to } = period(range, day);
  const inP = (iso) => iso.slice(0, 10) >= from && iso.slice(0, 10) <= to;
  const list = records.filter((r) => !r.spam);
  const finished = (r) => ['completed', 'invoiced', 'paid'].includes(r.status);
  const visits = list.filter((r) => r.visit?.status === 'booked' && inP(r.visit.start));
  const people = team.filter((m) => m.role === 'worker').map((m) => {
    const mine = visits.filter((r) => r.visit.workerId === m.id);
    return { id: m.id, name: m.name, skills: m.skills || '', picked: list.filter((r) => r.assignees?.worker === m.id && inP(r.assignedAt?.worker || r.createdAt)).length,
      visits: mine.length, done: mine.filter(finished).length, revenue: round(mine.reduce((s, r) => s + usd(paidSum(r), r), 0)) };
  });
  return {
    range, from, to, today, people,
    unassigned: visits.filter((r) => !people.some((p) => p.id === r.visit.workerId)).length,
    visits: visits.map((r) => ({ id: r.id, customer: r.customer.name, job: r.job.slice(0, 80), address: r.address || '', start: r.visit.start, end: r.visit.end, workerId: r.visit.workerId || '', done: finished(r) })).sort((a, b) => a.start.localeCompare(b.start))
  };
}


export function analytics(records, { from, to, team = [], today = new Date().toISOString().slice(0, 10), calls = [] } = {}) {
  const inRange = (iso) => (!from || iso.slice(0, 10) >= from) && (!to || iso.slice(0, 10) <= to);
  const dated = records.filter((r) => inRange(r.createdAt));
  const list = dated.filter((r) => !r.spam); // spam never counts towards revenue, funnel or conversion
  const spamBlocked = dated.length - list.length;
  const sumUsd = (arr, f) => round(arr.reduce((s, r) => s + usd(f(r), r), 0));
  const inQueue = (q) => list.filter((r) => r.queue === q);
  const delivery = inQueue('delivery');
  const submitted = list.filter((r) => r.submittedAt);
  const paid = delivery.filter((r) => r.status === 'paid');
  const rated = list.filter((r) => r.review).map((r) => r.review.rating);
  const pct = (a, b) => (b ? round((a / b) * 100) : 0);

  const monthly = new Map();
  const month = (iso) => iso.slice(0, 7);
  for (const r of list) {
    const row = (m) => monthly.get(m) || monthly.set(m, { month: m, requests: 0, revenue: 0 }).get(m);
    row(month(r.createdAt)).requests += 1;
    for (const p of r.payments || []) row(month(p.at)).revenue = round(row(month(p.at)).revenue + usd(p.amount, r));
  }

  const counts = new Map();
  for (const r of list) counts.set(`${r.queue}:${r.status}`, (counts.get(`${r.queue}:${r.status}`) || 0) + 1);
  const bySource = {};
  for (const r of list) bySource[r.source] = (bySource[r.source] || 0) + 1;
  const priority = { hot: 0, warm: 0, cold: 0, unscored: 0 };
  for (const r of list) priority[r.triage?.priority in priority ? r.triage.priority : 'unscored'] += 1;
  priority.spam = spamBlocked;

  const callList = calls.filter((c) => inRange(c.at));
  const inbound = callList.filter((c) => c.dir === 'in');
  const outbound = callList.filter((c) => c.dir === 'out');
  const booked = inbound.filter((c) => c.outcome === 'booked');
  const seconds = inbound.filter((c) => c.duration > 0);
  const byAgent = [{ id: VOICE_AGENT, name: 'Maya (voice agent)', role: 'agent', inbound: inbound.length, booked: booked.length, outbound: 0 }];
  for (const c of outbound) {
    const m = team.find((t) => t.id === c.agentId);
    const id = m ? m.id : c.agentId || 'other';
    let row = byAgent.find((a) => a.id === id);
    if (!row) byAgent.push(row = { id, name: m ? m.name : id === 'crm' ? 'Manager (CRM)' : 'Automation', role: m?.role || 'system', inbound: 0, booked: 0, outbound: 0 });
    row.outbound += 1;
  }

  const visits = list.filter((r) => r.visit?.status === 'booked');
  const people = team.map((m) => {
    const mine = list.filter((r) => Object.values(r.assignees || {}).includes(m.id));
    return { id: m.id, name: m.name, role: m.role, open: mine.filter((r) => r.queue === 'delivery' && r.status !== 'paid').length, done: mine.filter((r) => r.queue === 'delivery' && ['completed', 'invoiced', 'paid'].includes(r.status)).length,
      revenue: round(mine.reduce((s, r) => s + usd(paidSum(r), r), 0)), visits: visits.filter((r) => r.visit.workerId === m.id).length, calls: outbound.filter((c) => c.agentId === m.id).length };
  });

  const revenue = round(list.reduce((s, r) => s + usd(paidSum(r), r), 0));
  const outstanding = round(delivery.filter((r) => r.status === 'invoiced').reduce((s, r) => s + usd(r.quote.total - paidSum(r), r), 0));
  return {
    currency: 'USD',
    kpis: {
      requests: list.length,
      openLeads: inQueue('lead').filter((r) => r.status !== 'lost').length,
      inDelivery: delivery.filter((r) => r.status !== 'paid').length,
      openExceptions: inQueue('exception').filter((r) => r.status !== 'rejected').length,
      followUpsDue: list.filter((r) => r.next && r.next.due <= today).length,
      unreadMessages: list.filter((r) => r.unread).length,
      revenue, outstanding,
      pipelineValue: sumUsd(list.filter((r) => (r.queue === 'lead' && r.status !== 'lost') || (r.queue === 'delivery' && !['invoiced', 'paid'].includes(r.status))), (r) => r.quote.total),
      avgJobValue: paid.length ? round(revenue / paid.length) : 0,
      conversionRate: pct(submitted.length, list.length),
      winRate: pct(paid.length, submitted.length),
      avgRating: rated.length ? round(rated.reduce((a, b) => a + b, 0) / rated.length) : 0,
      reviews: rated.length,
      hot: list.filter((r) => r.triage?.priority === 'hot' && r.queue !== 'delivery').length,
      spamBlocked,
      visitsBooked: visits.length,
      callsIn: inbound.length, callsOut: outbound.length, callsBooked: booked.length,
      callBookingRate: pct(booked.length, inbound.length),
      avgCallSeconds: seconds.length ? Math.round(seconds.reduce((s, c) => s + c.duration, 0) / seconds.length) : 0
    },
    funnel: [['Quotes created', list.length], ['Submitted', submitted.length], ['Approved', list.filter((r) => r.approvedAt).length], ['Completed', delivery.filter((r) => ['completed', 'invoiced', 'paid'].includes(r.status)).length], ['Paid', paid.length]],
    byStatus: [...counts].map(([k, count]) => ({ queue: k.split(':')[0], status: k.split(':')[1], count })),
    bySource,
    priority,
    monthly: [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-6),
    calls: { inbound: inbound.length, outbound: outbound.length, booked: booked.length, byAgent },
    team: people
  };
}
