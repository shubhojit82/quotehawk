// The only place prices live. AI picks item codes; code does all the maths.
export const REGIONS = {
  US: { currency: 'USD', locale: 'en-US', taxLabel: 'Sales Tax', taxRate: 8.25, scale: 1 },
  IN: { currency: 'INR', locale: 'en-IN', taxLabel: 'GST', taxRate: 18, scale: 83 },
  GB: { currency: 'GBP', locale: 'en-GB', taxLabel: 'VAT', taxRate: 20, scale: 0.79 },
  CA: { currency: 'CAD', locale: 'en-CA', taxLabel: 'HST', taxRate: 13, scale: 1.36 },
  DE: { currency: 'EUR', locale: 'de-DE', taxLabel: 'MwSt', taxRate: 19, scale: 0.92 },
  ES: { currency: 'EUR', locale: 'es-ES', taxLabel: 'IVA', taxRate: 21, scale: 0.92 },
  AU: { currency: 'AUD', locale: 'en-AU', taxLabel: 'GST', taxRate: 10, scale: 1.52 }
};

export const CATALOG = {
  ac_gas:      { trade: 'HVAC', name: 'Refrigerant top-up and pressure check', price: 165, words: /\b(gas|refrigerant|r-?410a|not cooling|warm air)\b/i },
  ac_coil:     { trade: 'HVAC', name: 'Evaporator coil chemical clean', price: 120, words: /\b(coil|ac service|clean(ing)? (the )?(ac|unit))\b/i },
  thermostat:  { trade: 'HVAC', name: 'Thermostat check and calibration', price: 65, words: /\b(thermostat|furnace|heating)\b/i },
  valve:       { trade: 'Plumbing', name: 'Shut-off valve replacement', price: 115, words: /\b(valves?)\b/i },
  trap:        { trade: 'Plumbing', name: 'P-trap and seal replacement', price: 85, words: /\b(p-?trap|sinks?|drains?)\b/i },
  leak:        { trade: 'Plumbing', name: 'Leak repair and pressure test', price: 95, words: /\b(leak(s|ing)?|pipes?|faucets?|taps?|toilets?)\b/i },
  breaker:     { trade: 'Electrical', name: 'AFCI/GFCI breaker replacement', price: 95, words: /\b(breakers?|tripping)\b/i },
  panel:       { trade: 'Electrical', name: 'Electrical panel inspection', price: 145, words: /\b(panels?|wir(e|es|ing))\b/i },
  outlet:      { trade: 'Electrical', name: 'Outlet, switch or light fitting', price: 75, words: /\b(outlets?|sockets?|switch(es)?|lights?|fans?)\b/i },
  paint_prep:  { trade: 'Painting', name: 'Wall prep, patching and primer', price: 180, words: /\b((re)?paint(ing)?|primer)\b/i },
  paint_room:  { trade: 'Painting', name: 'Two-coat room painting (per room)', price: 195, words: /\b((re)?paint(ing)?)\b/i },
  diagnostic:  { trade: 'General', name: 'On-site diagnostic visit', price: 85, words: null }
};

const money = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export function priceQuote(selection, regionCode) {
  const code = Object.hasOwn(REGIONS, regionCode) ? regionCode : 'US';
  const r = REGIONS[code];
  const merged = new Map();
  for (const s of Array.isArray(selection) ? selection.slice(0, 20) : []) {
    if (!Object.hasOwn(CATALOG, s?.code)) continue;
    const qty = Math.min(20, Math.max(1, Math.round(Number(s.qty) || 1)));
    merged.set(s.code, qty);
  }
  const items = [...merged].map(([c, qty]) => {
    const unit = Math.round(CATALOG[c].price * r.scale);
    return { code: c, description: CATALOG[c].name, qty, unit, total: money(unit * qty) };
  });
  const subtotal = money(items.reduce((s, i) => s + i.total, 0));
  const tax = money(subtotal * r.taxRate / 100);
  return { region: code, currency: r.currency, locale: r.locale, taxLabel: r.taxLabel, taxRate: r.taxRate, items, subtotal, tax, total: money(subtotal + tax) };
}

// Quotes built on the main website carry their own lines; the team must verify those prices.
export function customQuote(lines, regionCode, taxRate) {
  const base = priceQuote([], regionCode);
  const num = (v, max) => Math.min(max, Math.max(0, Number(v) || 0));
  const items = (Array.isArray(lines) ? lines.slice(0, 20) : []).map((l) => {
    const qty = num(l?.qty, 100), unit = money(num(l?.unit, 1e7));
    return { code: 'custom', description: String(l?.description ?? '').trim().slice(0, 120) || 'Service', qty, unit, total: money(qty * unit) };
  }).filter((i) => i.qty > 0);
  const rate = taxRate === undefined ? base.taxRate : num(taxRate, 50);
  const subtotal = money(items.reduce((s, i) => s + i.total, 0));
  const tax = money(subtotal * rate / 100);
  return { ...base, items, taxRate: rate, subtotal, tax, total: money(subtotal + tax) };
}

export function keywordDraft(notes) {
  const rooms = Number(/\b(\d{1,2})[\s-]*(bed)?rooms?\b/i.exec(notes)?.[1]) || 1;
  const items = Object.entries(CATALOG)
    .filter(([, v]) => v.words?.test(notes))
    .map(([code]) => ({ code, qty: code === 'paint_room' ? rooms : 1 }));
  return items.length ? items : [{ code: 'diagnostic', qty: 1 }];
}
