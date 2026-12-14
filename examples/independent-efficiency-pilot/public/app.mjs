import {bindBookingRoute} from './routing.mjs';
import {allowedApplicant,readCapacity} from './form.mjs';

const home = document.querySelector('#home');
const booking = document.querySelector('#booking');
const dialog = document.querySelector('#dialog');
const name = document.querySelector('#name');
const method = document.querySelector('#method');

function enterBooking() {
  home.hidden = true;
  booking.hidden = false;
}
function confirmApplicant() {
  document.querySelector('[data-testid="applicant-state"]').textContent =
    allowedApplicant(name.value) ? '申请人已确认' : '申请人待确认';
}
function updateSeat() {
  document.querySelector('[data-testid="seat-note"]').hidden = method.value !== '现场';
}
function openPreview() {
  booking.hidden = true;
  dialog.hidden = false;
}
function closePreview() {
  dialog.hidden = true;
  booking.hidden = false;
}
async function confirmCapacity() {
  const available = await readCapacity();
  document.querySelector('[data-testid="capacity-state"]').textContent =
    available === null ? '暂不可用' : '可预约 ' + String(available) + ' 位';
}

bindBookingRoute(document.querySelector('a'),enterBooking);
name.addEventListener('blur',confirmApplicant);
method.addEventListener('change',updateSeat);
document.querySelector('#preview').addEventListener('click',openPreview);
document.querySelector('#close').addEventListener('click',closePreview);
document.querySelector('#capacity').addEventListener('click',confirmCapacity);
