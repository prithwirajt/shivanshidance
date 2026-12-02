/* Public RSVP transport for the website server. Email moderation requires a signed, expiring, single-blessing capability.
 * Existing installations: add this as Api.gs, then update the existing deployment.
 * New installations: this is already included in Install.gs; do not add it twice.
 */
function rsvpJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  const answer = value => rsvpJson_(Object.assign({api: 'sia-rsvp-v1'}, value));
  let request;
  try {
    const text = e && e.postData && e.postData.contents;
    if (typeof text !== 'string' || text.length > 12000) throw new Error('Invalid request.');
    request = JSON.parse(text);
    if (!request || request.api !== 'sia-rsvp-v1' || !['challenge', 'submit', 'email-review'].includes(request.action)) throw new Error('Invalid request.');
  } catch (_) { return answer({ok: false, code: 'INVALID_REQUEST'}); }
  try {
    sender_();
    if (props_().getProperty('READY') !== 'yes') return answer({ok: false, code: 'NOT_READY'});
    if (request.action === 'email-review') return answer(reviewFromMail_(request));
    if (request.action === 'challenge') return answer({ok: true, challenge: challenge_()});
  } catch (_) { return answer({ok: false, code: 'NOT_READY'}); }
  // Validate before any write, so field errors can safely unlock the form.
  try { verify_(request.input && request.input.challenge); }
  catch (_) { return answer({ok: false, code: 'SESSION_EXPIRED'}); }
  try { validate_(request.input); }
  catch (error) { return answer({ok: false, code: 'INVALID_INPUT', message: error.message}); }
  try {
    const receipt = submitRsvp(request.input);
    return answer({ok: true, saved: receipt.saved === true, reference: receipt.reference, emailStatus: receipt.emailStatus});
  } catch (_) {
    // A write might have completed: retry the SAME challenge and payload.
    // Do not expose stack traces, GitHub responses, or guest records.
    return answer({ok: false, code: 'RETRY_SAME_REPLY'});
  }
}
