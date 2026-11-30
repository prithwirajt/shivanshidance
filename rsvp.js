(() => {
'use strict';
const form = document.getElementById('nativeRsvp');
const attendance = document.getElementById('attendance');
const party = document.getElementById('party');
const adults = document.getElementById('adults');
const children = document.getElementById('children');
const blessing = document.getElementById('blessing');
function updateParty() {
  const attending = attendance.value === 'yes';
  party.hidden = !attending;
  party.disabled = !attending;
  const a = Number(adults.value), c = Number(children.value);
  const valid = Number.isInteger(a) && Number.isInteger(c) && a >= 0 && c >= 0 && a + c >= 1 && a + c <= 100;
  adults.setCustomValidity(attending && !valid ? 'Please enter a total of 1 to 100 guests, including yourself.' : '');
  document.getElementById('total').textContent = attending && valid ? String(a + c) : '0';
}
attendance.addEventListener('change', updateParty);
adults.addEventListener('input', updateParty);
children.addEventListener('input', updateParty);
blessing.addEventListener('input', () => {
  const count = Array.from(blessing.value).length;
  document.getElementById('blessingCounter').textContent = count + ' / 200';
  blessing.setCustomValidity(count > 200 ? 'Please keep your blessing within 200 characters.' : '');
});
form.addEventListener('submit', event => {
  event.preventDefault();
  document.getElementById('rsvpStatus').textContent = 'This form is not accepting replies yet. No information has been submitted.';
});
updateParty();
})();