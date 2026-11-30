(() => {
 const section = document.getElementById('blessings'), wall = document.getElementById('blessingsWall'), status = document.getElementById('blessingsStatus');
 if (!section || !wall || !status) return;
 async function refresh() {
   const oldOrigin = typeof SITE_CONFIG !== 'undefined' ? SITE_CONFIG.blessingsApiOrigin : '';
   const urls = ['/rsvp-blessings.json'];
   if (oldOrigin === 'https://sia-blessings.nmims-monalisa.chatgpt.site') urls.push(oldOrigin + '/api/blessings');
   const results = await Promise.allSettled(urls.map(async url => {
     const r = await fetch(url, {cache:'no-store'}); if (!r.ok) throw Error('Unavailable');
     const data = await r.json(); if (!Array.isArray(data.blessings)) throw Error('Invalid');
     return data.blessings;
   }));
   const fragment = document.createDocumentFragment(), seen = new Set();
   results.filter(r => r.status === 'fulfilled').flatMap(r => r.value).slice(0,1000).forEach(entry => {
     if (!entry || typeof entry.name !== 'string' || typeof entry.message !== 'string') return;
     const key = JSON.stringify([entry.name, entry.message]); if (seen.has(key)) return; seen.add(key);
     const card = document.createElement('blockquote'), body = document.createElement('p'), author = document.createElement('cite');
     body.textContent = entry.message; author.textContent = '— ' + entry.name; card.append(body, author); fragment.append(card);
   });
   wall.replaceChildren(fragment); status.hidden = wall.childElementCount > 0;
   const key = results.some(r => r.status === 'rejected') ? 'blessings_error' : 'blessings_empty';
   status.dataset.i18n = key; if (typeof t === 'function') status.textContent = t(key);
 }
 document.getElementById('blessingsRefresh').addEventListener('click', refresh);
 if ('IntersectionObserver' in window) { const observer = new IntersectionObserver(entries => {if(entries.some(e=>e.isIntersecting)){observer.disconnect();refresh();}}, {rootMargin:'200px'}); observer.observe(section); } else refresh();
})();
