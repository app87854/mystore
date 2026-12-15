import { S } from './state.js';
import { closeImageModal } from './images.js';
import { render } from './render.js';
import { loadUsers } from './users.js';
import { $, STORE_NAME } from './util.js';

export function toast(msg, ok = true){
  const t = $('#toast'); t.textContent = msg; t.className = ok ? 'ok' : 'err';
  clearTimeout(S.timer); S.timer = setTimeout(() => t.className = '', 3500);
}

export function closeDialog(result = null){
  const modal = $('#dialog-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  $('#dialog-fields').replaceChildren();
  const resolve = S.dialogResolver;
  S.dialogResolver = null;
  if (resolve) resolve(result);
}
export function openDialog({ title = 'تأكيد', message = '', fields = [], confirmText = 'تأكيد', danger = false } = {}){
  if (S.dialogResolver) closeDialog(null);
  $('#dialog-title').textContent = title;
  const msgEl = $('#dialog-msg');
  msgEl.textContent = message || '';
  msgEl.classList.toggle('hidden', !message);
  const fieldsBox = $('#dialog-fields');
  fieldsBox.replaceChildren();
  fields.forEach((f, idx) => {
    const lbl = document.createElement('label');
    lbl.textContent = f.label || '';
    const inp = document.createElement(f.multiline ? 'textarea' : 'input');
    inp.name = f.name || `field_${idx}`;
    if (!f.multiline) inp.type = f.type || 'text';
    if (f.inputMode) inp.inputMode = f.inputMode;
    if (f.dir) inp.dir = f.dir;
    if (f.placeholder) inp.placeholder = f.placeholder;
    if (f.min != null) inp.min = String(f.min);
    if (f.step != null) inp.step = String(f.step);
    inp.value = f.value ?? '';
    lbl.appendChild(inp);
    fieldsBox.appendChild(lbl);
  });
  const submitBtn = $('#dialog-submit');
  submitBtn.textContent = confirmText;
  submitBtn.className = danger ? 'btn del' : 'btn';
  $('#dialog-modal').classList.remove('hidden');
  const firstInput = fieldsBox.querySelector('input,textarea');
  if (firstInput) setTimeout(() => { firstInput.focus(); if (firstInput.select) firstInput.select(); }, 20);
  else setTimeout(() => submitBtn.focus(), 20);
  return new Promise(resolve => { S.dialogResolver = resolve; });
}
$('#dialog-close').onclick = () => closeDialog(null);
$('#dialog-cancel').onclick = () => closeDialog(null);
$('#dialog-modal').addEventListener('click', e => { if (e.target.id === 'dialog-modal') closeDialog(null); });
$('#dialog-form').addEventListener('submit', e => {
  e.preventDefault();
  const out = {};
  $('#dialog-fields').querySelectorAll('input,textarea').forEach(el => { out[el.name] = el.value; });
  closeDialog(out);
});


/* ============ التنقل بين الشاشات ============ */
export const TITLES = {
  stats: 'الإحصائيات',
  feed: 'آخر الحركات',
  new: 'فاتورة جديدة',
  customers: 'العملاء',
  customer: 'ملف العميل',
  users: 'المستخدمون'
};
export function goTo(name){
  S.screen = name;
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  const el = $('#screen-' + name);
  if (el) el.classList.remove('hidden');
  $('#screen-title').textContent = TITLES[name] || STORE_NAME;

  // شريط التنقل يظهر فقط على الشاشات الرئيسية
  const isDetail = name === 'customer';
  $('#bottom-nav').classList.toggle('hidden', isDetail);
  $('#btn-back').classList.toggle('hidden', !isDetail);
  document.body.classList.toggle('detail', isDetail);

  document.querySelectorAll('#bottom-nav button').forEach(b =>
    b.classList.toggle('on', b.dataset.screen === name));
  $('main').scrollTop = 0;
  if (name === 'users') loadUsers();
}
document.querySelectorAll('#bottom-nav button').forEach(b => b.onclick = () => goTo(b.dataset.screen));
/* الخروج من ملف العميل: يستهلك مدخل السجل الذي أضافه openCustomer، فيعمل زر الرجوع في الهاتف كزر الشاشة */
export function leaveCustomer(){
  if (!S.detailCustomerId) return;
  S.detailCustomerId = null;
  if (history.state && history.state.screen === 'customer') history.back();
  else { goTo('customers'); render(); }
}
window.addEventListener('popstate', () => {
  if (S.ignoreImagePreviewPop){ S.ignoreImagePreviewPop = false; return; }
  if (S.imagePreviewHistoryEntry && !$('#img-modal').classList.contains('hidden')) { closeImageModal(true); return; }
  if (S.screen === 'customer') { S.detailCustomerId = null; goTo('customers'); render(); }
});
$('#btn-back').onclick = leaveCustomer;
