(() => {
'use strict';
const url = typeof SITE_CONFIG !== 'undefined' ? SITE_CONFIG.rsvpAppsScriptUrl : '';
if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url || '')) return;
// Open as a top-level page: Google account/cookie state can break embedded apps.
const link = document.getElementById('directForm');
if (link) link.href = url;
})();
