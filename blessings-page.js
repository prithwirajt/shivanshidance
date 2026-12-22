(() => {
  const wall = document.getElementById('blessingsWall');
  const status = document.getElementById('blessingsStatus');

  // The language switch re-translates the current status, never the guest messages.
  function showStatus(key) {
    status.hidden = !key;
    if (key) {
      status.dataset.i18n = key;
      status.textContent = t(key);
    } else {
      delete status.dataset.i18n;
      status.textContent = '';
    }
  }

  async function refresh() {
    showStatus('blessings_loading');
    try {
      const response = await fetch('/rsvp-blessings.json', { cache: 'no-store' });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!Array.isArray(data.blessings)) throw Error();

      const fragment = document.createDocumentFragment();
      const seen = new Set();
      for (const b of data.blessings) {
        if (!b || typeof b.name !== 'string' || typeof b.message !== 'string' || !b.message.trim()) continue;
        const key = JSON.stringify([b.name, b.message]);
        if (seen.has(key)) continue;
        seen.add(key);
        const card = document.createElement('blockquote');
        const p = document.createElement('p');
        const cite = document.createElement('cite');
        p.textContent = b.message;
        cite.textContent = '— ' + b.name;
        card.append(p, cite);
        fragment.append(card);
      }
      wall.replaceChildren(fragment);
      showStatus(seen.size ? null : 'blessings_empty');
    } catch {
      showStatus('blessings_refresh_error');
    }
  }
  document.getElementById('blessingsRefresh').addEventListener('click', refresh);
  refresh();
})();
