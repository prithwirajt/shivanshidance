/* Sia RSVP. All helpers end in _ and are inaccessible to google.script.run. */
const RSVP = Object.freeze({
  sender: 'siamonaprt@gmail.com', backup: 'prithwirajt@yahoo.com',
  repo: 'prithwirajt/shivanshidance', branch: 'main',
  file: 'data/registrations.enc.txt', publicFile: 'rsvp-blessings.json',
  zone: 'America/Toronto', aad: 'shivanshi.ca/rsvp/v1',
  event: 'Saturday, April 24, 2027\nArrival: 4:00 PM Toronto time\nPerformance: 4:30 PM\nLester B. Pearson Memorial Theatre\n150 Central Park Drive, Brampton, ON L6T 1B4\nVegetarian dinner follows the recital.'
});
function props_() { return PropertiesService.getScriptProperties(); }
function sender_() {
  if (Session.getEffectiveUser().getEmail().toLowerCase() !== RSVP.sender) throw new Error('Run this project as ' + RSVP.sender);
}
function owner_() {
  sender_();
  if (Session.getActiveUser().getEmail().toLowerCase() !== RSVP.sender) throw new Error('Organizer sign-in required.');
}
function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw new Error('Busy. Please try again without closing the page.');
  try { return fn(); } finally { lock.releaseLock(); }
}
function key_() {
  const hex = props_().getProperty('ENCRYPTION_KEY');
  if (!/^[a-f0-9]{64}$/i.test(hex || '')) throw new Error('Encryption is not configured.');
  return sjcl.codec.hex.toBits(hex);
}
function keyId_() {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, props_().getProperty('ENCRYPTION_KEY').toLowerCase())
    .map(x => ('0' + (x & 255).toString(16)).slice(-2)).join('');
}
function seal_(records) {
  // Reserve counter BEFORE encryption/write; failed writes must never reuse a nonce.
  const p = props_(), current = Number(p.getProperty('NONCE_COUNTER'));
  if (!Number.isSafeInteger(current) || current < 0 || current >= Number.MAX_SAFE_INTEGER - 1) throw new Error('Invalid encryption counter.');
  const n = current + 1;
  p.setProperty('NONCE_COUNTER', String(n));
  const iv = [0, Math.floor(n / 4294967296), n >>> 0];
  const cipher = sjcl.mode.gcm.encrypt(new sjcl.cipher.aes(key_()), sjcl.codec.utf8String.toBits(JSON.stringify(records)), iv, sjcl.codec.utf8String.toBits(RSVP.aad), 128);
  return JSON.stringify({version: 1, algorithm: 'AES-256-GCM', keyId: keyId_(), counter: n,
    iv: sjcl.codec.base64.fromBits(iv), ciphertext: sjcl.codec.base64.fromBits(cipher)}) + '\n';
}
function unseal_(text) {
  const e = JSON.parse(text);
  if (e.version !== 1 || e.algorithm !== 'AES-256-GCM' || e.keyId !== keyId_() || !Number.isSafeInteger(e.counter) || e.counter < 1) throw new Error('Unexpected encrypted file or key.');
  const iv = sjcl.codec.base64.toBits(e.iv);
  if (sjcl.codec.hex.fromBits(iv) !== sjcl.codec.hex.fromBits([0, Math.floor(e.counter / 4294967296), e.counter >>> 0])) throw new Error('Invalid nonce.');
  const bits = sjcl.mode.gcm.decrypt(new sjcl.cipher.aes(key_()), sjcl.codec.base64.toBits(e.ciphertext), iv, sjcl.codec.utf8String.toBits(RSVP.aad), 128);
  const records = JSON.parse(sjcl.codec.utf8String.fromBits(bits));
  if (!Array.isArray(records)) throw new Error('Invalid registration file.');
  if (e.counter > Number(props_().getProperty('NONCE_COUNTER') || 0)) props_().setProperty('NONCE_COUNTER', String(e.counter));
  return records;
}
function github_(path, method, body) {
  const token = props_().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('GitHub access is not configured.');
  const options = {method: method || 'get', muteHttpExceptions: true,
    headers: {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'}};
  if (body) { options.contentType = 'application/json'; options.payload = JSON.stringify(body); }
  const response = UrlFetchApp.fetch('https://api.github.com/repos/' + RSVP.repo + '/contents/' + path + (method ? '' : '?ref=' + RSVP.branch), options);
  const status = response.getResponseCode();
  if (status === 404 && !method) return null;
  if (status < 200 || status >= 300) throw new Error('GitHub storage failed (' + status + ').');
  return JSON.parse(response.getContentText());
}
function read_() {
  const f = github_(RSVP.file);
  if (!f || !f.content) throw new Error('Registration storage is unavailable.');
  const records = unseal_(Utilities.newBlob(Utilities.base64Decode(f.content.replace(/\s/g, ''))).getDataAsString());
  return {records: records, sha: f.sha};
}
function write_(state) {
  const text = seal_(state.records);
  if (text.length > 900000) throw new Error('Registration storage is full. Please contact the family.');
  const result = github_(RSVP.file, 'put', {message: 'Update encrypted RSVP records', branch: RSVP.branch,
    content: Utilities.base64Encode(text), sha: state.sha});
  state.sha = result.content.sha;
}
function sign_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('rsvp-challenge:' + text, props_().getProperty('ENCRYPTION_KEY')));
}
function challenge_() {
  const payload = Date.now() + ':' + Utilities.getUuid();
  return payload + ':' + sign_(payload);
}
function verify_(token) {
  if (typeof token !== 'string' || token.length > 200) throw new Error('Please reload the form.');
  const parts = token.split(':'), payload = parts.slice(0, 2).join(':');
  if (parts.length !== 3 || parts[2] !== sign_(payload)) throw new Error('Please reload the form.');
  const age = Date.now() - Number(parts[0]);
  if (!Number.isFinite(age) || age < 1500 || age > 7200000) throw new Error('Please reload the form and try again.');
  return parts[1];
}
function clean_(x, max) {
  if (typeof x !== 'string' || x.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x)) throw new Error('Please check your information.');
  return x.trim();
}
function validate_(x) {
  if (!x || typeof x !== 'object' || x.website) throw new Error('Unable to accept this reply.');
  const name = clean_(x.name, 100), email = clean_(x.email, 254).toLowerCase(), phone = clean_(x.phone, 30);
  if (!name || /[\r\n]/.test(name) || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) || !/^[+\d ().-]{7,30}$/.test(phone) || phone.replace(/\D/g, '').length < 7) throw new Error('Enter a valid name, email address and phone number.');
  if (!['yes', 'no', 'blessing'].includes(x.attendance)) throw new Error('Choose an attendance option.');
  let adults = 0, children = 0;
  if (x.attendance === 'yes') {
    adults = Number(x.adults); children = Number(x.children);
    if (x.adults === '' || x.children === '' || !Number.isInteger(adults) || !Number.isInteger(children) || adults < 0 || children < 0 || adults + children < 1 || adults + children > 100) throw new Error('Enter 1–100 guests including yourself.');
  }
  const blessing = clean_(x.blessing || '', 400);
  if (Array.from(blessing).length > 200) throw new Error('Keep your blessing within 200 characters.');
  if (x.attendance === 'blessing' && !blessing) throw new Error('Please write a blessing or choose an attendance option.');
  return {name: name, email: email, phone: phone, attendance: x.attendance, adults: adults, children: children,
    total: adults + children, blessing: blessing, publishConsent: x.publishConsent === true,
    blessingStatus: blessing && x.publishConsent === true ? 'pending' : 'private'};
}
function doGet() {
  sender_();
  if (props_().getProperty('READY') !== 'yes') return HtmlService.createHtmlOutput('RSVP is being prepared. Please check back soon.');
  const template = HtmlService.createTemplateFromFile('Form');
  template.challenge = challenge_();
  return template.evaluate().setTitle('Sia’s Arangetram RSVP').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
function submitRsvp(input) {
  sender_();
  if (props_().getProperty('READY') !== 'yes') throw new Error('RSVP is not open yet.');
  const requestId = verify_(input && input.challenge), row = validate_(input);
  return locked_(() => {
    const state = read_();
    let record = state.records.find(r => r.requestId === requestId);
    if (!record) {
      const now = Date.now();
      const recent = state.records.filter(r => now - Date.parse(r.createdAt) < 86400000);
      if (recent.length >= 200 || recent.filter(r => now - Date.parse(r.createdAt) < 3600000).length >= 50 || recent.filter(r => r.email === row.email).length >= 3) throw new Error('Reply limit reached. Please try later or contact the family.');
      record = Object.assign(row, {id: Utilities.getUuid(), requestId: requestId, createdAt: new Date().toISOString(), emailStatus: 'pending', organizerEmailStatus: 'pending'});
      state.records.push(record);
      write_(state); // Receipt is returned ONLY after durable encrypted storage.
    }
    try { sendConfirmation_(state, record); } catch (_) { /* Saved reply remains valid; worker will handle pending mail. */ }
    try { notifyOrganizers_(state, record); } catch (_) { /* Preserve the guest receipt. */ }
    return {saved: true, reference: record.id, emailStatus: record.emailStatus};
  });
}
function sendConfirmation_(state, row) {
  if (row.emailStatus !== 'pending' || MailApp.getRemainingDailyQuota() <= 5) return;
  row.emailStatus = 'sending'; write_(state);
  const reply = row.attendance === 'yes' ? 'Attending' : row.attendance === 'no' ? 'Unable to attend' : 'Blessing only (no attendance reservation)';
  try {
    MailApp.sendEmail({to: row.email, name: 'Sia’s Arangetram', replyTo: RSVP.sender,
      subject: 'Your reply for Sia’s Arangetram',
      body: 'Thank you, ' + row.name + '!\n\nWe have saved your reply.\nReference: ' + row.id + '\nReply: ' + reply +
        '\nAdults: ' + row.adults + '\nChildren: ' + row.children + '\nTotal guests including you: ' + row.total +
        '\nEmail: ' + row.email + '\nPhone: ' + row.phone +
        (row.blessing ? '\n\nYour blessing: ' + row.blessing + '\n' + (row.publishConsent ? 'Awaiting family approval before public display.' : 'Your blessing will remain private.') : '') +
        '\n\n' + RSVP.event + '\n\nFor corrections, reply to this email.\nhttps://shivanshi.ca/'});
    row.emailStatus = 'sent'; row.emailSentAt = new Date().toISOString();
  } catch (_) { row.emailStatus = 'uncertain'; }
  write_(state); // If this fails, stored 'sending' is NOT automatically re-sent.
}


function reviewSignature_(value) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(
    'sia-organizer-review-v1:'+value, props_().getProperty('ENCRYPTION_KEY'))).replace(/=+$/,'');
}
function reviewContent_(r) { return reviewSignature_(JSON.stringify([r.name,r.blessing])); }
function reviewToken_(r) {
  const value = [r.id,Date.now()+14*86400000,reviewContent_(r)].join('.');
  return value+'.'+reviewSignature_(value);
}
function reviewFromMail_(req) {
  const fail = code => ({ok:false,code:code});
  if (!req || !['approve','hide'].includes(req.decision) || typeof req.token !== 'string'
    || !/^[a-f0-9-]{36}\.\d{13}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/i.test(req.token)) return fail('INVALID_LINK');
  const parts = req.token.split('.'), signature=reviewSignature_(parts.slice(0,3).join('.'));
  let diff=0; for(let i=0;i<43;i++) diff |= signature.charCodeAt(i)^parts[3].charCodeAt(i);
  if(diff || Number(parts[1]) < Date.now()) return fail('INVALID_LINK');
  return locked_(() => {
    const state=read_(), r=state.records.find(row=>row.id===parts[0]);
    if (!r || !r.blessing || r.publishConsent !== true || reviewContent_(r)!==parts[2]) return fail('INVALID_LINK');
    const next=req.decision==='approve'?'approved':'hidden';
    if (r.blessingStatus !== 'pending' && (r.blessingStatus!==next || r.mailDecision!==next)) return fail('ALREADY_REVIEWED');
    if (r.blessingStatus==='pending') {
      r.blessingStatus=next; r.mailDecision=next; r.wallSyncPending=next==='approved'; write_(state);
    }
    // Persist the decision first. A failed public write can be retried without changing it.
    if (r.wallSyncPending) { publishBlessings_(state); r.wallSyncPending=false; write_(state); }
    return {ok:true,status:next};
  });
}

function organizerBody_(r) {
  const answer = {yes:'Attending', no:'Not attending', blessing:'Blessing only'}[r.attendance];
  return ['New RSVP for Sia’s Arangetram', '', 'Guest: '+r.name, 'Reply: '+answer,
    'Adults: '+r.adults+'   Children: '+r.children+'   Total: '+r.total,
    'Email: '+r.email, 'Phone: '+r.phone, 'Reference: '+r.id,
    r.blessing ? '\nBlessing: '+r.blessing : '\nNo blessing included.',
    r.blessing ? (r.publishConsent ? 'Permission to publish: yes. Family review required.' : 'Private blessing — do not publish.') : ''].join('\n');
}
function notifyOrganizers_(state,r) {
  if (r.organizerEmailStatus !== 'pending' || MailApp.getRemainingDailyQuota() < 4) return;
  let body = organizerBody_(r);
  if (r.blessing && r.publishConsent === true && r.blessingStatus === 'pending') {
    const link='https://shivanshi.ca/blessing-review.html#'+reviewToken_(r);
    body += '\n\nApprove blessing: '+link+'/approve\nKeep off the wall: '+link+'/hide'+
      '\nConfirm your choice on the next screen. The first decision counts for all organizers. Links expire in 14 days; do not forward.';
  }
  r.organizerEmailStatus = 'sending'; write_(state);
  try {
    MailApp.sendEmail({to:'prithwirajt@yahoo.com,nmims.monalisa@gmail.com,siamonaprt@gmail.com',
      name:'Sia’s Arangetram',subject:'New RSVP for Sia’s Arangetram',body:body});
    r.organizerEmailStatus = 'sent';
  } catch (_) { r.organizerEmailStatus = 'uncertain'; }
  write_(state);
}

function csv_(records) {
  const fields = ['id','createdAt','name','email','phone','attendance','adults','children','total','blessing','publishConsent','blessingStatus','emailStatus'];
  const cell = x => {
    let value = x == null ? '' : String(x);
    if (/^[\s]*[=+@-]/.test(value) || /^[\t\r\n]/.test(value)) value = "'" + value;
    return '"' + value.replace(/"/g, '""') + '"';
  };
  return '\uFEFF' + [fields, ...records.map(r => fields.map(k => r[k]))].map(row => row.map(cell).join(',')).join('\r\n');
}
function backup_(state, stamp) {
  const p = props_();
  if (p.getProperty('BACKUP_ATTEMPT') === stamp || MailApp.getRemainingDailyQuota() < 1) return;
  // Fail closed on ambiguous mail delivery rather than repeatedly mailing the full guest list.
  p.setProperty('BACKUP_ATTEMPT', stamp);
  MailApp.sendEmail({to: RSVP.backup, name: 'Sia’s Arangetram', subject: 'Sia RSVP backup — ' + stamp,
    body: 'Attached is the complete current RSVP list. It contains private contact details and pending blessings. Keep it private.\n\nRecords: ' + state.records.length + '\nFor approval instructions, see apps-script/SETUP.md in the website repository.',
    attachments: [Utilities.newBlob(csv_(state.records), 'text/csv', 'sia-rsvp-' + stamp + '.csv')]});
  p.setProperty('BACKUP_SENT', stamp);
}
function maintenance_() {
  sender_();
  if (props_().getProperty('READY') !== 'yes') return;
  locked_(() => {
    const state = read_(), local = Utilities.formatDate(new Date(), RSVP.zone, 'yyyy-MM-dd|u|HH');
    const [date, day, hour] = local.split('|');
    if (day === '5' && Number(hour) >= 20) backup_(state, date);
    state.records.filter(r => r.emailStatus === 'pending').slice(0, 10).forEach(r => sendConfirmation_(state, r));
    if (state.records.some(r => r.wallSyncPending)) { publishBlessings_(state); state.records.forEach(r=>{ if(r.wallSyncPending) r.wallSyncPending=false; }); write_(state); }
    state.records.filter(r => r.organizerEmailStatus === 'pending').slice(0, 10).forEach(r => notifyOrganizers_(state,r));
  });
}
function setup_() {
  owner_();
  locked_(() => {
    key_();
    const p = props_(), fingerprint = keyId_();
    if (p.getProperty('KEY_ID') && p.getProperty('KEY_ID') !== fingerprint) throw new Error('Key changed. Restore the original ENCRYPTION_KEY.');
    const existing = github_(RSVP.file);
    if (existing) {
      // Never recover/reset a lost nonce counter automatically: unpublished failed writes may have consumed nonces.
      if (!p.getProperty('NONCE_COUNTER') || !p.getProperty('KEY_ID')) throw new Error('Existing data needs the original script properties. Do not reset counters or reuse this key in another project.');
      read_();
    } else {
      if (p.getProperty('STORAGE_INITIALIZED') === 'yes' || p.getProperty('READY') === 'yes') throw new Error('Previously initialized storage is missing. Restore data; do not reset.');
      if (p.getProperty('KEY_ID')) {
        // A failed first GitHub write may already have reserved a nonce.
        // Retry with the SAME key and the NEXT counter, never resetting it.
        const counter = Number(p.getProperty('NONCE_COUNTER'));
        if (!p.getProperty('NONCE_COUNTER') || !Number.isSafeInteger(counter) || counter < 1) throw new Error('Incomplete encryption state. Preserve the key and counter; contact the maintainer.');
      } else {
        if (p.getProperty('NONCE_COUNTER')) throw new Error('Unexpected encryption state. Do not reset the counter.');
        p.setProperties({KEY_ID: fingerprint, NONCE_COUNTER: '0'});
      }
      const content = seal_([]);
      github_(RSVP.file, 'put', {message: 'Initialize encrypted RSVP storage', branch: RSVP.branch, content: Utilities.base64Encode(content)});
    }
    p.setProperty('STORAGE_INITIALIZED', 'yes');
    p.setProperty('READY', 'yes');
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'maintenance_').forEach(t => ScriptApp.deleteTrigger(t));
    ScriptApp.newTrigger('maintenance_').timeBased().everyMinutes(5).create();
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('Email quota unavailable. Try again later.');
    MailApp.sendEmail({to: RSVP.sender, subject: 'Sia RSVP setup check', body: 'Your RSVP mail authorization is working. Publish the web app and send its /exec URL to finish connecting shivanshi.ca. Weekly CSV backups target Friday 8 PM America/Toronto.'});
  });
}
function publishBlessings_(state) {
  const blessings = state.records.filter(r => r.publishConsent && r.blessingStatus === 'approved' && r.blessing)
    .map(r => ({name: r.name, message: r.blessing}));
  const existing = github_(RSVP.publicFile);
  const body = {message: 'Publish family-approved blessings', branch: RSVP.branch, content: Utilities.base64Encode(JSON.stringify({blessings: blessings}, null, 2) + '\n')};
  if (existing) body.sha = existing.sha;
  github_(RSVP.publicFile, 'put', body);
}
function reviewBlessings_() {
  owner_();
  locked_(() => {
    const p = props_(), state = read_();
    const ids = key => (p.getProperty(key) || '').split(',').map(s => s.trim()).filter(Boolean);
    const approve = ids('APPROVE_IDS'), hide = ids('HIDE_IDS');
    if (approve.some(id => hide.includes(id))) throw new Error('An ID cannot be approved and hidden together.');
    [...approve, ...hide].forEach(id => { if (!state.records.some(r => r.id === id)) throw new Error('Unknown registration ID.'); });
    approve.forEach(id => { const r = state.records.find(r => r.id === id); if (!r.publishConsent || !r.blessing) throw new Error('Cannot publish a private or empty blessing.'); });
    state.records.forEach(r => { if (approve.includes(r.id)) r.blessingStatus = 'approved'; if (hide.includes(r.id)) r.blessingStatus = 'hidden'; });
    write_(state); publishBlessings_(state);
    p.deleteProperty('APPROVE_IDS'); p.deleteProperty('HIDE_IDS');
  });
}
function sendBackupNow_() {
  owner_(); locked_(() => backup_(read_(), 'manual-' + Utilities.formatDate(new Date(), RSVP.zone, 'yyyy-MM-dd-HHmmss')));
}
function retrySelectedEmails_() {
  owner_(); locked_(() => {
    const ids = (props_().getProperty('RETRY_EMAIL_IDS') || '').split(',').map(s => s.trim()).filter(Boolean), state = read_();
    ids.forEach(id => { const r = state.records.find(r => r.id === id); if (!r) throw new Error('Unknown registration ID.'); if (r.emailStatus !== 'sent') r.emailStatus = 'pending'; });
    write_(state); props_().deleteProperty('RETRY_EMAIL_IDS');
  });
}

// Visible organizer commands for the Apps Script Run menu.
// These are callable names, so authenticate BEFORE any privileged operation.
function runSetup() { owner_(); return setup_(); }
function sendBackupNow() { owner_(); return sendBackupNow_(); }
function reviewBlessings() { owner_(); return reviewBlessings_(); }
function retrySelectedEmails() { owner_(); return retrySelectedEmails_(); }
