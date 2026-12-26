// Sends quotes created on the main website to the team CRM.
(() => {
  const send = async (body) => {
    try {
      const res = await fetch('/api/intake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, ref: sessionStorage.getItem('qh-ref') }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Server unavailable');
      showToast(body.submit ? 'Request sent to our team.' : 'Saved to our team as a lead.', 'emerald');
    } catch (e) {
      showToast(`Not sent to the team: ${e.message}`, 'crimson');
    }
  };
  const lines = (items) => items.map((i) => ({ description: i.description, qty: i.quantity, unit: i.unit_price }));

  // Create Quote page: "Save Draft" = lead, "Save & Share" = submitted
  const save = window.saveDraftQuote;
  window.saveDraftQuote = (status) => {
    const d = state.draft;
    if (!d.line_items.length) return save(status);
    const phone = (d.phone || '').trim(), email = (d.email || '').trim();
    if (!d.customer_name.trim() || !(phone || email)) return showToast('Add the customer name and a phone or email.', 'crimson');
    send({ name: d.customer_name, phone, email, job: d.job_title || d.raw_notes, items: lines(d.line_items), region: state.countryCode, taxRate: d.tax_rate, submit: status === 'sent' });
    return save(status);
  };

  // Maya chat and the quick request form (simulator demos are not sent)
  const intake = window.completeIncomingLead;
  window.completeIncomingLead = async (lead) => {
    const simulated = state.mayaSimulating;
    const result = await intake(lead);
    if (!simulated && result.quote) {
      // the page fills blanks with placeholders; never send those as real contacts
      const email = lead.email === 'client@example.com' ? '' : lead.email;
      const phone = lead.phone === '(555) 201-8840' ? '' : lead.phone;
      if (email || phone) await send({ name: lead.name, phone, email, job: lead.jobText, items: lines(result.quote.line_items), region: state.countryCode, submit: true, website: lead.honeypot, fillSeconds: lead.fillSeconds });
      else showToast('Add a phone or email so our team can reach you.', 'crimson');
    }
    return result;
  };
})();
