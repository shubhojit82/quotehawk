// One branded HTML layout for every email QuoteHawk sends, styled like the website (dark panel, cyan HAWK, cyan button).
// Table layout and inline styles only, so it renders in Gmail, Outlook and phones. The plain-text version is always sent too.
export const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const C = { bg: '#05070f', card: '#0e1630', line: '#1f3a5c', text: '#eaf2ff', dim: '#93a4c4', cyan: '#3ee7ff', ink: '#04101c' };
const FONT = "Inter,-apple-system,'Segoe UI',Roboto,Arial,sans-serif";

// Plain text to safe HTML: blank line = new paragraph, newline = line break, web addresses become links.
const rich = (text) => String(text ?? '').split(/\n{2,}/).filter((p) => p.trim()).map((p) =>
  `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${C.text}">${h(p.trim()).replace(/\n/g, '<br>').replace(/https?:\/\/[^\s<]*[^\s<.,;:!?)]/g, (u) => `<a href="${u}" style="color:${C.cyan}">${u}</a>`)}</p>`).join('');

// opts: title, preheader, text (plain paragraphs), extra (ready-made HTML, already escaped), facts [[label, value]],
//       cta {label, url}, ref (request id), reply (true: tell the reader they can reply)
export function brandedEmail(env, { title, preheader = '', text = '', extra = '', facts = [], cta, ref, reply = true }) {
  const biz = env.BUSINESS_NAME || 'QuoteHawk', phone = env.PUBLIC_PHONE;
  const rows = facts.filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `<tr><td style="padding:7px 12px 7px 0;font-size:13px;color:${C.dim};white-space:nowrap">${h(k)}</td><td style="padding:7px 0;font-size:14px;color:${C.text};font-weight:600">${h(v)}</td></tr>`).join('');
  const button = cta ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:22px 0 4px"><tr><td bgcolor="${C.cyan}" style="border-radius:12px;background:linear-gradient(90deg,${C.cyan},#9d6bff)"><a href="${h(cta.url)}" style="display:inline-block;padding:13px 24px;font:700 15px ${FONT};color:${C.ink};text-decoration:none;border-radius:12px">${h(cta.label)}</a></td></tr></table>` : '';
  const foot = [`${h(biz)}${phone ? ` · ${h(phone)}` : ''}`, ref ? `Reference ${h(ref)}` : '', reply ? 'Reply to this email to reach us.' : ''].filter(Boolean).join('<br>');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${h(title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:${FONT}">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg}">${h(preheader || title)}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="${C.bg}" style="background:${C.bg}"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px">
<tr><td style="padding:0 4px 16px;font:700 21px ${FONT};letter-spacing:.04em;color:${C.text}">QUOTE<span style="color:${C.cyan}">HAWK</span></td></tr>
<tr><td bgcolor="${C.card}" style="background:${C.card};border:1px solid ${C.line};border-radius:18px;padding:28px 26px;color:${C.text}">
<div style="height:3px;width:56px;background:${C.cyan};border-radius:3px;margin:0 0 18px"></div>
<h1 style="margin:0 0 16px;font:700 22px/1.25 ${FONT};color:${C.text}">${h(title)}</h1>
${rich(text)}${rows ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:6px 0 10px;border-top:1px solid ${C.line}">${rows}</table>` : ''}${extra}${button}
</td></tr>
<tr><td style="padding:16px 8px 0;font-size:12px;line-height:1.6;color:${C.dim};text-align:center">${foot}</td></tr>
</table></td></tr></table></body></html>`;
}
