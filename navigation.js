const navToggle = document.querySelector('.nav-toggle');
const navLinks = document.querySelector('.nav-links');
const mobileNav = window.matchMedia('(max-width: 1080px)');
function closeMenu(returnFocus = true) {
  const wasOpen = navLinks?.classList.contains('open');
  navLinks?.classList.remove('open');
  document.body.classList.remove('menu-open');
  navToggle?.setAttribute('aria-expanded', 'false');
  if (wasOpen && returnFocus && mobileNav.matches) navToggle.focus();
}
navToggle?.addEventListener('click', () => {
  if (navLinks.classList.contains('open')) { closeMenu(); return; }
  navLinks.classList.add('open');
  document.body.classList.add('menu-open');
  navToggle.setAttribute('aria-expanded', 'true');
  navLinks.querySelector('a[href], button')?.focus();
});
navLinks?.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
  closeMenu(false);
  const target = link.getAttribute('href').startsWith('#') && document.getElementById(link.hash.slice(1));
  if (target) {
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }
}));
document.addEventListener('keydown', event => {
  if (!mobileNav.matches || !navLinks.classList.contains('open')) return;
  if (event.key === 'Escape') { event.preventDefault(); closeMenu(); }
  if (event.key === 'Tab') {
    const items = [...navLinks.querySelectorAll('a[href], button:not([disabled])')];
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); navToggle.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); navToggle.focus(); }
    else if (document.activeElement === navToggle) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
  }
});
document.addEventListener('click', event => {
  if (navLinks.classList.contains('open') && !event.target.closest('#navbar nav')) closeMenu(navLinks.contains(document.activeElement));
});
mobileNav.addEventListener('change', () => {
  const focusedInPanel = navLinks.contains(document.activeElement);
  closeMenu(false);
  if (mobileNav.matches && focusedInPanel) navToggle.focus();
  if (!mobileNav.matches && document.activeElement === navToggle) navLinks.querySelector('a[href]')?.focus();
});

// Track the top of the reading area, including after deep links and language changes.
const navbar = document.getElementById('navbar');
const sectionLinks = [...navLinks.querySelectorAll('a[href^="#"]')]
  .map(link => [link, document.getElementById(link.hash.slice(1))])
  .filter(([, section]) => section);
let currentLink;
let scheduled = false;
function updateNavigation() {
  scheduled = false;
  navbar.classList.toggle('scrolled', window.scrollY > 20);
  const edge = navbar.offsetHeight + Math.min(150, innerHeight / 4);
  let active;
  for (const [link, section] of sectionLinks) {
    const rect = section.getBoundingClientRect();
    if (rect.top <= edge && rect.bottom > edge) active = link;
  }
  if (active !== currentLink) {
    currentLink?.removeAttribute('aria-current');
    active?.setAttribute('aria-current', 'location');
    currentLink = active;
  }
}
function scheduleNavigation() {
  if (!scheduled) requestAnimationFrame(updateNavigation);
  scheduled = true;
}
window.addEventListener('scroll', scheduleNavigation, { passive: true });
window.addEventListener('resize', scheduleNavigation);
window.addEventListener('pageshow', scheduleNavigation);
document.addEventListener('sia-language-change', scheduleNavigation);
updateNavigation();
