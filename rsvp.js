(() => {
'use strict';
const api = 'https://sia-blessings.nmims-monalisa.chatgpt.site/api/rsvp';
const byId = id => document.getElementById(id), form = byId('nativeRsvp');
let challenge = '', issuedAt = 0, busy = false, saved = false, pending = null;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function request(path, payload) {
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 75000);
  try {
    const response = await fetch(api + path, {method: payload ? 'POST' : 'GET', credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer', signal:controller.signal,
      ...(payload ? {headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)} : {})});
    const result = await response.json();
    if (!result || typeof result !== 'object') throw new Error('Invalid response');
    return result;
  } finally { clearTimeout(timeout); }
}
function setupWhatsappButton(submitted, reference) {
  const btn = byId('rsvpWhatsappBtn');
  if (!btn) return;
  const rawPhone = (typeof window !== 'undefined' && window.SITE_CONFIG?.whatsappNumber)
    || (typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG?.whatsappNumber)
    || '';
  const phone = String(rawPhone).replace(/\D/g, '');
  if (!phone) { btn.hidden = true; return; }
  const statusLabels = { yes: 'Attending', no: 'Unable to attend', blessing: 'Sending blessings' };
  const lines = [
    "Thank you! I have completed my RSVP for Sia's Arangetram.",
    '',
    `Name: ${String(submitted?.name || '').trim()}`
  ];
  if (submitted?.attendance && statusLabels[submitted.attendance]) {
    lines.push(`Status: ${statusLabels[submitted.attendance]}`);
  }
  if (submitted?.attendance === 'yes') {
    const a = Number(submitted.adults) || 0, c = Number(submitted.children) || 0;
    if (a + c > 0) lines.push(`Guests: ${a + c} (${a} adult${a === 1 ? '' : 's'}, ${c} child${c === 1 ? '' : 'ren'})`);
  }
  if (reference) lines.push(`Reference: ${reference}`);
  lines.push(
    '',
    "Event: Sia's Arangetram (Saturday, April 24, 2027 · Arrival 4:00 PM · Performance 4:30 PM)",
    'Venue: Lester B. Pearson Memorial Theatre, Brampton',
    'Website: https://shivanshi.ca/'
  );
  btn.href = `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
  btn.hidden = false;
}

// Let the browser launch the chosen link or download before replacing the receipt.
function returnHomeAfterLink(event) {
  if (!saved || event.defaultPrevented || !event.target.closest('a[href]')) return;
  if (event.type === 'auxclick' && event.button !== 1) return;
  setTimeout(() => window.location.replace('/'), 0);
}
byId('success').addEventListener('click', returnHomeAfterLink);
byId('success').addEventListener('auxclick', returnHomeAfterLink);
if (new URLSearchParams(location.search).get('reply') === 'blessing') form.elements.attendance.value = 'blessing';
function party() {
  const yes = form.elements.attendance.value === 'yes';
  byId('party').hidden = !yes; byId('party').disabled = !yes;
  const a = Number(byId('adults').value), c = Number(byId('children').value);
  const valid = Number.isInteger(a) && Number.isInteger(c) && a >= 0 && c >= 0 && a+c >= 1 && a+c <= 100;
  byId('adults').setCustomValidity(yes && !valid ? 'Enter 1–100 total guests including yourself.' : '');
  byId('total').textContent = yes && valid ? a+c : 0;
  const required = form.elements.attendance.value === 'blessing';
  const message = byId('blessing');
  message.required = required;
  byId('blessingHint').textContent = required ? '(required)' : '(optional)';
  const empty = !message.value.trim();
  byId('consentRow').hidden = empty;
  if (empty) byId('publishConsent').checked = false;
  const n = Array.from(message.value).length;
  byId('blessingCounter').textContent = n + ' / 200';
  message.setCustomValidity(required && empty ? 'Please write a blessing for Sia.' : n > 200 ? 'Maximum 200 characters.' : '');
}
async function connect() {
  byId('retryConnection').hidden = true;
  byId('connectionNotice').hidden = false;
  byId('connectionStatus').textContent = 'Preparing your RSVP form…';
  try {
    const result = await request('/challenge');
    if (!result.ok || typeof result.challenge !== 'string') throw new Error('Unavailable');
    challenge = result.challenge; issuedAt = Date.now();
    byId('connectionNotice').hidden = true;
    byId('entryFields').disabled = false; byId('send').disabled = false;
    party(); return true;
  } catch {
    byId('connectionStatus').textContent = 'The RSVP service is temporarily unavailable. Please try again shortly.';
    byId('retryConnection').hidden = false;
    byId('entryFields').disabled = true; byId('send').disabled = true;
    return false;
  }
}
['attendance','adults','children'].forEach(id => byId(id).addEventListener('input',party));
byId('blessing').addEventListener('input', party);
byId('retryConnection').addEventListener('click',connect);
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || saved) return;
  if (!pending) { party(); if (!form.reportValidity()) return; }
  busy = true; byId('send').disabled = true;
  try {
    if (!pending) {
      // Refresh only before any submission attempt. Never replace a token after an ambiguous save.
      if (!challenge || Date.now()-issuedAt > 6000000) {
        if (!(await connect())) return;
        byId('send').disabled = true;
      }
      const input = {};
      ['name','email','phone','attendance','adults','children','blessing','website'].forEach(name => input[name] = form.elements[name].value);
      input.publishConsent = byId('publishConsent').checked; input.challenge = challenge;
      pending = Object.freeze(input);
    }
    byId('entryFields').disabled = true;
    byId('rsvpStatus').textContent = 'Saving your reply… Please keep this page open.';
    await wait(Math.max(0, 1700-(Date.now()-issuedAt)));
    const result = await request('/submit',pending);
    if (result.ok && result.saved === true && typeof result.reference === 'string') {
      saved = true; form.hidden = true; byId('success').hidden = false;
      byId('receipt').textContent = 'Reference: ' + result.reference;
      byId('emailResult').textContent = result.emailStatus === 'sent' ? 'Your confirmation email has been sent. Please check your inbox and spam folder.' : 'Your reply is saved. Your confirmation email is pending; please do not submit another reply.';
      const attending = pending.attendance === 'yes';
      byId('replySummary').textContent = attending
        ? 'Attending · Total guests: ' + (Number(pending.adults) + Number(pending.children)) + ' (Adults: ' + pending.adults + ', Children: ' + pending.children + ')'
        : pending.attendance === 'no' ? 'Unable to attend' : 'Blessing only';
      byId('visitLinks').hidden = !attending;
      if (pending.blessing.trim()) {
        byId('privacyResult').hidden = false;
        byId('privacyResult').textContent = pending.publishConsent ? 'Your blessing is awaiting family review before publication.' : 'Your blessing will stay private.';
      }
      setupWhatsappButton(pending, result.reference);
      byId('success').focus(); return;
    }
    if (result.code === 'INVALID_INPUT') {
      pending = null; byId('entryFields').disabled = false;
      byId('send').textContent = 'Send my reply';
      byId('rsvpStatus').textContent = result.message || 'Please check your information.';
      return;
    }
    if (result.code === 'SESSION_EXPIRED') {
      byId('rsvpStatus').textContent = 'This reply could not be confirmed because the session expired. Please contact siamonaprt@gmail.com before submitting again.';
      byId('send').hidden = true; return;
    }
    throw new Error('Save not confirmed');
  } catch {
    // Freeze fields and reuse the original token AND payload on every retry.
    byId('rsvpStatus').textContent = 'We could not confirm the save. Your entries are still here. Use “Retry this reply” to safely check or finish the same reply; please keep this page open.';
    byId('send').textContent = 'Retry this reply';
  } finally {
    busy = false;
    if (!saved && byId('connectionNotice').hidden) byId('send').disabled = false;
  }
});
party(); connect();
})();
