// Cal.com: puts a booked visit on the field person's own Cal.com calendar (so it shows on their phone).
// Each field person has a Cal.com username and an event type slug (Team page). Set CAL_API_KEY to go live; without it this is simulated.
// QuoteHawk keeps its own slots and double-booking rules; a Cal.com failure never blocks a booking.
const TIMEOUT = 8000;

async function send(f, env, path, body) {
  try {
    const res = await f(`https://api.cal.com/v2/${path}`, {
      method: 'POST', signal: AbortSignal.timeout(TIMEOUT), body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'cal-api-version': '2026-02-25', authorization: `Bearer ${env.CAL_API_KEY}` }
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok) return { status: 'synced', uid: out.data?.uid };
    const why = out.error?.message || out.message;
    return { status: 'failed', error: `Cal.com answered ${res.status}${why ? `: ${String(why).slice(0, 120)}` : ''}` };
  } catch {
    return { status: 'failed', error: 'Cal.com unreachable' };
  }
}

export async function createBooking(env, { member, rec, startUtc, tz }, f = fetch) {
  if (!env.CAL_API_KEY) return { status: 'simulated' };
  return send(f, env, 'bookings', {
    start: startUtc, username: member.calUser, eventTypeSlug: member.calEvent || env.CAL_EVENT_SLUG || 'field-visit',
    attendee: { name: rec.customer.name, timeZone: tz, email: rec.customer.email || `${rec.id.toLowerCase()}@visits.invalid`, ...(rec.customer.phone && { phoneNumber: rec.customer.phone }) },
    bookingFieldsResponses: { notes: `${rec.id}: ${rec.job.slice(0, 200)}${rec.address ? ` at ${rec.address}` : ''}` },
    metadata: { quotehawk: rec.id }
  });
}

export async function cancelBooking(env, uid, f = fetch) {
  if (!env.CAL_API_KEY || !uid) return { status: 'simulated' };
  return send(f, env, `bookings/${encodeURIComponent(uid)}/cancel`, { cancellationReason: 'The visit was moved or cancelled in QuoteHawk' });
}
