(() => {
'use strict';
const url = typeof SITE_CONFIG !== 'undefined' ? SITE_CONFIG.rsvpAppsScriptUrl : '';
if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url || '')) return;
const frame = document.getElementById('rsvpFrame');
document.getElementById('nativeRsvp').hidden = true;
document.getElementById('setupNotice').hidden = true;
document.getElementById('formHelp').hidden = false;
document.getElementById('directForm').href = url;
frame.src = url; frame.hidden = false;
})();
