// Calendar: business hours, free visit slots, field-worker availability and .ics files.
// Times are local wall-clock strings like "2026-12-28T09:00" in BUSINESS_TZ, so the phone agent, the CRM and the emails all say the same time.
// Optional env: BUSINESS_TZ (default America/New_York), OPEN_HOUR (9), CLOSE_HOUR (17), SLOT_HOURS (2), WORKING_DAYS ("1-6", Monday=1, Sunday=0),
// MIN_NOTICE_HOURS (2), DEFAULT_CAPACITY (visits at once when no workers are on the team, default 1).
const pad = (n) => String(n).padStart(2, '0');
const num = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== '' ? Number(v) : d);
const toDate = (s) => new Date(`${s}:00Z`);
const fmt = (d) => d.toISOString().slice(0, 16);
export const SLOT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export const addHours = (s, h) => fmt(new Date(toDate(s).getTime() + h * 3600000));

export function settings(env = {}) {
  const days = new Set(String(env.WORKING_DAYS || '1-6').split(',').flatMap((part) => {
    const [a, b] = part.split('-').map(Number);
    return Number.isInteger(b) ? Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i) : Number.isInteger(a) ? [a] : [];
  }));
  return { tz: env.BUSINESS_TZ || 'America/New_York', open: num(env.OPEN_HOUR, 9), close: num(env.CLOSE_HOUR, 17), slotHours: Math.max(1, num(env.SLOT_HOURS, 2)), notice: num(env.MIN_NOTICE_HOURS, 2), days, capacity: Math.max(1, num(env.DEFAULT_CAPACITY, 1)) };
}

export function localNow(now, tz) {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  } catch {
    return new Date(now).toISOString().slice(0, 16);
  }
}

// "2026-12-28T09:00" in the business time zone, as a UTC instant (for services that want UTC, like Cal.com).
export function toUtc(local, tz) {
  let t = toDate(local).getTime();
  for (let i = 0; i < 2; i++) t = toDate(local).getTime() - (toDate(localNow(t, tz)).getTime() - t);
  return new Date(t).toISOString();
}

// "Monday, December 28 at 9:00 AM"
export function describeSlot(start) {
  const d = toDate(start);
  return `${d.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' })} at ${d.toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' })}`;
}

// Every bookable slot in the next `days` calendar days (working days only, after the minimum notice).
export function slotList(cfg, now, days = 7) {
  const nowLocal = localNow(now, cfg.tz);
  const earliest = addHours(nowLocal, cfg.notice);
  const out = [];
  for (let i = 0; i < days; i++) {
    const date = fmt(new Date(toDate(`${nowLocal.slice(0, 10)}T00:00`).getTime() + i * 86400000)).slice(0, 10);
    if (!cfg.days.has(toDate(`${date}T00:00`).getUTCDay())) continue;
    for (let h = cfg.open; h + cfg.slotHours <= cfg.close; h += cfg.slotHours) {
      const start = `${date}T${pad(h)}:00`;
      if (start >= earliest) out.push({ start, end: addHours(start, cfg.slotHours) });
    }
  }
  return out;
}

const active = (r) => r.visit && r.visit.status === 'booked';
const overlaps = (a, b) => a.start < b.end && b.start < a.end;
export const workersOf = (team) => team.filter((m) => m.role === 'worker');

// Adds how many people are free in each slot. `exceptId` ignores one request (when moving its own visit).
export function annotate(slots, records, team, cfg, exceptId) {
  const workers = workersOf(team);
  const visits = records.filter((r) => active(r) && r.id !== exceptId).map((r) => ({ id: r.id, ...r.visit }));
  return slots.map((s) => {
    const hit = visits.filter((v) => overlaps(s, v));
    const busy = new Set(hit.filter((v) => v.workerId).map((v) => v.workerId));
    const unassigned = hit.filter((v) => !v.workerId).length;
    const freeWorkers = workers.filter((w) => !busy.has(w.id)).map((w) => w.id);
    const free = workers.length ? Math.max(0, freeWorkers.length - unassigned) : Math.max(0, cfg.capacity - hit.length);
    return { ...s, free, freeWorkers };
  });
}

// The other job this person is already booked on at that time, if any.
export const workerConflict = (visit, workerId, records, exceptId) =>
  records.find((r) => r.id !== exceptId && active(r) && r.visit.workerId === workerId && overlaps(visit, r.visit)) || null;

// Who is free for one visit window, and how loaded their day is.
export function workerStatus(visit, team, records, exceptId) {
  return workersOf(team).map((w) => {
    const clash = workerConflict(visit, w.id, records, exceptId);
    const sameDay = records.filter((r) => r.id !== exceptId && active(r) && r.visit.workerId === w.id && r.visit.start.slice(0, 10) === visit.start.slice(0, 10)).length;
    return { id: w.id, name: w.name, free: !clash, conflict: clash ? { id: clash.id, start: clash.visit.start, customer: clash.customer.name } : null, jobsThatDay: sameDay };
  });
}
// Skills are a comma list on the team member ("plumbing, hvac"). A worker fits a job when a skill is named in the job text
// (or hinted by it, e.g. "leak" -> plumbing), or when it is shared with the person being replaced.
export const skillsOf = (m) => String(m?.skills || '').toLowerCase().split(/[,;]/).map((s) => s.trim()).filter(Boolean);
const HINTS = [['plumb', /pipe|leak|drain|toilet|faucet|\btap\b|water heater|sink|clog/], ['electr', /wir(e|ing)|socket|outlet|breaker|fuse|switch|light|power|spark/], ['hvac', /\bac\b|a\/c|heat|furnace|cool|boiler|thermostat|vent/], ['paint', /paint|wall|ceiling|stain/]];
const jobHit = (skill, text) => text.includes(skill) || HINTS.some(([k, re]) => skill.includes(k) && re.test(text));
export function fit(member, { ref, job = '' } = {}) {
  const want = new Set(skillsOf(ref)), text = job.toLowerCase();
  return skillsOf(member).filter((s) => want.has(s) || jobHit(s, text)).length;
}

// People free for one visit window: best skills match first, then the lightest day.
export function rankWorkers(visit, team, records, exceptId, opts) {
  return workerStatus(visit, team, records, exceptId).filter((w) => w.free).map((w) => {
    const m = team.find((x) => x.id === w.id);
    return { id: w.id, name: w.name, skills: skillsOf(m), fit: fit(m, opts), jobsThatDay: w.jobsThatDay };
  }).sort((a, b) => b.fit - a.fit || a.jobsThatDay - b.jobsThatDay);
}

// When a booking cannot be made: who else is free at that time, and the next openings (for this person, or for anyone).
export function suggest(visit, worker, team, records, cfg, now, { exceptId, job } = {}) {
  const later = slotList(cfg, now, 31).filter((s) => s.start > visit.start);
  const free = worker ? later.filter((s) => !workerConflict(s, worker.id, records, exceptId)) : annotate(later, records, team, cfg, exceptId).filter((s) => s.free > 0);
  return {
    workers: rankWorkers(visit, team, records, exceptId, { ref: worker, job }).filter((w) => w.id !== worker?.id).slice(0, 3),
    slots: free.slice(0, 3).map((s) => ({ start: s.start, end: s.end }))
  };
}



const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (line) => (line.match(/.{1,70}/gu) || ['']).map((p, i) => (i ? ` ${p}` : p)).join('\r\n');
const icsTime = (s) => s.replace(/[-:]/g, '') + '00';

export function ics(rec, cfg, now) {
  const v = rec.visit;
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QuoteHawk//Visits//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${rec.id}-visit@quotehawk`, `DTSTAMP:${stamp}`, `DTSTART;TZID=${cfg.tz}:${icsTime(v.start)}`, `DTEND;TZID=${cfg.tz}:${icsTime(v.end)}`,
    `SUMMARY:${icsText(`Field visit: ${rec.customer.name}`)}`, `LOCATION:${icsText(rec.address || '')}`,
    `DESCRIPTION:${icsText(`${rec.job}\nCustomer: ${rec.customer.name} ${rec.customer.phone}\nReference ${rec.id}`)}`,
    'END:VEVENT', 'END:VCALENDAR'
  ].map(fold).join('\r\n') + '\r\n';
}
