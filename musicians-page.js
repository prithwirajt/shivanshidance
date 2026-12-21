/* Event times use Toronto's UTC offset on April 24, 2027. */
const EVENT_DATE = new Date('2027-04-24T16:30:00-04:00');
const PERFORMANCE_END = new Date('2027-04-24T19:30:00-04:00');
let currentLang = 'en';
let preferredLang = 'en';
try { preferredLang = localStorage.getItem('sia_lang') === 'bn' ? 'bn' : 'en'; } catch (_) {}

function t(key) {
  const entry = I18N[key];
  return entry ? (entry[currentLang] ?? entry.en) : '';
}

function applyLanguage(lang) {
  currentLang = lang === 'bn' ? 'bn' : 'en';
  try { localStorage.setItem('sia_lang', currentLang); } catch (_) {}
  document.documentElement.lang = currentLang;
  document.body.classList.toggle('lang-bn', currentLang === 'bn');
  document.querySelectorAll('[data-i18n]').forEach(el => {
    if (I18N[el.dataset.i18n]) el.innerHTML = t(el.dataset.i18n);
  });
  document.querySelectorAll('.lang-opt').forEach(el => {
    el.classList.toggle('active', el.dataset.lang === currentLang);
  });
  document.querySelector('.nav-toggle').setAttribute('aria-label', currentLang === 'bn' ? 'মেনু' : 'Menu');
  document.querySelector('#langToggle').setAttribute('aria-label', currentLang === 'bn' ? 'Switch to English' : 'বাংলা ভাষা নির্বাচন করুন');
  renderCountdown();
}

let bengaliReady = false;
async function requestLanguage(lang) {
  const toggle = document.getElementById('langToggle');
  const status = document.getElementById('languageStatus');
  closeMenu();
  if (lang === 'bn' && !bengaliReady) {
    toggle.disabled = true;
    toggle.setAttribute('aria-busy', 'true');
    status.textContent = 'Loading Bengali…';
    try {
      const response = await fetch('i18n-bn.json?v=emcee-headshot-20261028');
      if (!response.ok) throw new Error('Language unavailable');
      const entries = await response.json();
      Object.entries(entries).forEach(([key, value]) => {
        if (I18N[key] && typeof value === 'string') I18N[key].bn = value;
      });
      const fonts = document.createElement('link');
      fonts.rel = 'stylesheet';
      fonts.href = 'https://fonts.googleapis.com/css2?family=Baloo+Da+2:wght@400;500;600;700&family=Hind+Siliguri:wght@300;400;500;600&display=swap';
      document.head.appendChild(fonts);
      bengaliReady = true;
    } catch (_) {
      status.textContent = 'Bengali could not load. Check your connection and try again.';
      return;
    } finally {
      toggle.disabled = false;
      toggle.removeAttribute('aria-busy');
    }
  }
  applyLanguage(lang);
  status.textContent = lang === 'bn' ? 'বাংলা ভাষা চালু হয়েছে।' : 'English selected.';
}
document.getElementById('langToggle')?.addEventListener('click', () => {
  requestLanguage(currentLang === 'en' ? 'bn' : 'en');
});

function renderCountdown() {
  const el = document.getElementById('countdown');
  if (!el) return;
  const now = new Date();
  let remaining = EVENT_DATE - now;
  if (remaining <= 0) {
    el.textContent = t(now >= PERFORMANCE_END ? 'cd_finished' : 'cd_arrived');
    return;
  }
  const days = Math.floor(remaining / 86400000); remaining %= 86400000;
  const hours = Math.floor(remaining / 3600000); remaining %= 3600000;
  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  const box = (n, key) => `<div class="cd-box"><span class="cd-num">${n}</span><span class="cd-label">${t(key)}</span></div>`;
  el.innerHTML = box(days, 'cd_days') + box(hours, 'cd_hours') + box(minutes, 'cd_mins') + box(seconds, 'cd_secs');
}

applyLanguage(currentLang);
if (preferredLang === 'bn') requestLanguage('bn');

