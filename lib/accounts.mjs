import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export const emailKey = (email) => createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0, 32);
export const hashPassword = (pw) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(String(pw), salt, 32).toString('hex')}`;
};
export const DUMMY_HASH = hashPassword('not-a-real-password');
export function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  const a = scryptSync(String(pw), salt, 32), b = Buffer.from(hash || '', 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

// The "pizza tracker" a customer sees for each request.
export const STEPS = ['Received', 'Confirmed', 'Scheduled', 'In progress', 'Completed', 'Invoiced', 'Paid'];
const STEP_OF = { new: 0, confirmed: 1, scheduled: 2, in_progress: 3, completed: 4, invoiced: 5, paid: 6 };
export const paidSum = (rec) => Math.round((rec.payments || []).reduce((s, p) => s + p.amount, 0) * 100) / 100;

export function progress(rec) {
  if (rec.queue === 'lead') return { phase: 'draft', label: 'Draft: not submitted yet', step: -1 };
  if (rec.queue === 'exception') return rec.status === 'rejected' ? { phase: 'closed', label: 'Closed', step: -1 } : { phase: 'submitted', label: 'Under review by our team', step: 0 };
  const phase = { paid: 'paid', invoiced: 'payment_due', completed: 'completed', scheduled: 'in_progress', in_progress: 'in_progress' }[rec.status] || 'submitted';
  return { phase, label: STEPS[STEP_OF[rec.status]], step: STEP_OF[rec.status] };
}

export function invoiceOf(rec) {
  if (!rec.invoice) return null;
  const paid = paidSum(rec), balance = Math.max(0, Math.round((rec.quote.total - paid) * 100) / 100);
  return { ...rec.invoice, items: rec.quote.items, subtotal: rec.quote.subtotal, tax: rec.quote.tax, total: rec.quote.total, paid, balance, status: balance === 0 ? 'paid' : 'due', payments: rec.payments || [] };
}

// Everything a signed-in customer may see about their own request. No internal notes, scores or staff names.
export const customerView = (rec) => ({
  id: rec.id, token: rec.token, job: rec.job, quote: rec.quote, createdAt: rec.createdAt, updatedAt: rec.updatedAt,
  approved: Boolean(rec.approvedAt), progress: progress(rec), steps: STEPS, invoice: invoiceOf(rec),
  visit: rec.visit?.status === 'booked' ? { start: rec.visit.start, end: rec.visit.end } : null,
  messages: (rec.messages || []).filter((m) => !m.internal).map((m) => ({ dir: m.dir, channel: m.channel, at: m.at, subject: m.subject, text: m.text }))
});
