import { S } from './state.js';
import { genCustLink, revokeCustLink } from './custlink.js';
import { load, openCustomer } from './data.js';
import { sb } from './db.js';
import { printReceipt, printStatement } from './images.js';
import { closeInvoice, hint, openInvoice, openPayment } from './render.js';
import { leaveCustomer, openDialog, toast } from './ui.js';
import { setRole } from './users.js';
import { $, fmt, num, timeoutSignal } from './util.js';

/* منع تكرار العمليات المالية: مفتاح طلب واحد لكل محاولة مقصودة.
   إعادة الإرسال بنفس البيانات تستعمل المفتاح نفسه فيعيد الخادم العملية
   السابقة بدل إنشاء ثانية؛ وتغيير البيانات أو نجاح العملية يولّد مفتاحًا جديدًا. */
const pendingKeys = new Map();
function requestKey(scope, payload){
  const fingerprint = JSON.stringify(payload);
  const current = pendingKeys.get(scope);
  if (current && current.fingerprint === fingerprint) return current.key;
  const key = crypto.randomUUID();
  pendingKeys.set(scope, { fingerprint, key });
  return key;
}
function clearRequestKey(scope){ pendingKeys.delete(scope); }
const UNCERTAIN_MSG = 'النتيجة غير مؤكدة، تحقق من الحركات قبل إعادة الإرسال';
function isUncertain(error){
  const m = String(error?.message || error || '');
  return /abort|timeout|timed out|failed to fetch|network|load failed/i.test(m);
}

/* ============ النقر على البطاقات والأزرار ============ */
document.addEventListener('click', async e => {
  const btn = e.target.closest('button');   // الزر الذي بدأ العملية؛ يُعطَّل داخل run() حتى تنتهي
  if (e.target.closest('[data-close-invoice]') || e.target === $('#invoice-modal')) return closeInvoice();
  const invoiceCard = e.target.closest('[data-open-invoice]');
  if (invoiceCard && !e.target.closest('button')) return openInvoice(invoiceCard.dataset.openInvoice);
  const paymentCard = e.target.closest('[data-open-payment]');
  if (paymentCard && !e.target.closest('button')) return openPayment(paymentCard.dataset.openPayment);
  const open = e.target.closest('[data-open-customer]');
  if (open && !e.target.closest('button')) return openCustomer(open.dataset.openCustomer);

  const g = a => e.target.closest(`[data-${a}]`)?.dataset[a.replace(/-./g, m => m[1].toUpperCase())];
  let v;
  if ((v = g('print-full'))) return printStatement(v, e.target.closest('[data-print-full]'), true);
  if ((v = g('print-statement'))) return printStatement(v, e.target.closest('[data-print-statement]'));
  if ((v = g('cust-link-gen'))) return genCustLink(v);
  if ((v = g('cust-link-revoke'))) return revokeCustLink(v);
  if ((v = g('cust-link-copy'))) {
    try { await navigator.clipboard.writeText(v); toast('نُسخ الرابط'); }
    catch { toast('تعذّر النسخ، انسخ الرابط يدويًا', false); }
    return;
  }
  if ((v = g('receipt'))) { const [s, id] = v.split(':'); return printReceipt(s, id); }
  if ((v = g('pay'))) {
    const c = S.C.find(x => String(x.id) === String(v));
    if (!c) return;
    const res = await openDialog({
      title: 'تسديد دفعة',
      message: `العميل: ${c.name} · الرصيد الحالي: ${fmt(c.debt)}`,
      confirmText: 'حفظ التسديد',
      fields: [
        { name: 'amount', label: 'المبلغ المستلَم', value: Number(c.debt) > 0 ? String(Math.round(Number(c.debt) * 100) / 100) : '', inputMode: 'decimal', dir: 'ltr', placeholder: '0.00' },
        { name: 'note', label: 'ملاحظة التسديد (اختياري)', value: '', placeholder: 'بيان أو ملاحظة اختيارية' }
      ]
    });
    if (!res) return;
    const rawAmount = String(res.amount ?? '').trim()
      .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/٫/g, '.');
    if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(rawAmount)) return toast('أدخل مبلغاً صحيحاً', false);
    const m = Number(rawAmount);
    if (!(m > 0 && m < 10000000)) return toast('أدخل مبلغاً صحيحاً', false);
    const n = String(res.note ?? '').trim();
    const key = requestKey('payment', { customer: v, amount: m, note: n });
    return run(btn, sb.rpc('add_payment', {
      p_customer: v, p_amount: m, p_note: n || null, p_request_id: key
    }).abortSignal(timeoutSignal(20000)), 'تم تسجيل التسديد', null, 'payment');
  }
  if ((v = g('limit'))) {
    const c = S.C.find(x => String(x.id) === String(v));
    if (!c) return;
    const res = await openDialog({
      title: 'تعديل حد الائتمان',
      message: `العميل: ${c.name}`,
      confirmText: 'حفظ الحد',
      fields: [
        { name: 'limit', label: 'حد الائتمان الجديد (0 = بلا حد)', value: String(c.credit_limit ?? 0), inputMode: 'decimal', dir: 'ltr' }
      ]
    });
    if (!res) return;
    const nextLimit = num(res.limit);
    if (!(nextLimit >= 0 && nextLimit < 10000000)) return toast('قيمة غير صحيحة', false);
    return run(btn, sb.from('customers').update({ credit_limit: Math.round(nextLimit * 100) / 100 }).eq('id', v), 'تم تعديل الحد');
  }
  if ((v = g('block'))) {
    const c = S.C.find(x => String(x.id) === String(v));
    if (!c) return;
    const block = !c.blocked;
    const res = await openDialog({
      title: block ? 'إيقاف العميل' : 'إلغاء إيقاف العميل',
      message: block
        ? `إيقاف «${c.name}»؟ لن يمكن زيادة دينه، ويبقى السداد مسموحًا.`
        : `السماح بإضافة دين على «${c.name}» من جديد؟`,
      confirmText: block ? 'إيقاف' : 'إلغاء الإيقاف',
      danger: block
    });
    if (!res) return;
    return run(btn, sb.rpc('set_customer_blocked', { p_id: v, p_blocked: block }), block ? 'تم إيقاف العميل' : 'تم إلغاء الإيقاف');
  }
  if ((v = g('rename'))) {
    const c = S.C.find(x => String(x.id) === String(v));
    if (!c) return;
    const res = await openDialog({
      title: 'تعديل اسم العميل',
      confirmText: 'حفظ الاسم',
      fields: [
        { name: 'name', label: 'الاسم الجديد للعميل', value: c.name || '' }
      ]
    });
    if (!res) return;
    const n = String(res.name ?? '').trim();
    if (!n) return toast('الاسم غير صحيح', false);
    return run(btn, sb.rpc('rename_customer', { p_id: v, p_name: n }), 'تم تعديل الاسم');
  }
  if ((v = g('del'))) {
    const c = S.C.find(x => String(x.id) === String(v));
    if (!c) return;
    const res = await openDialog({
      title: 'حذف العميل',
      message: `حذف العميل «${c.name}» نهائياً؟
لا يُحذف إلا عميل بلا أي حركات مسجّلة.`,
      confirmText: 'حذف العميل',
      danger: true
    });
    if (!res) return;
    return run(btn, sb.rpc('delete_customer', { p_id: v }), 'تم حذف العميل', leaveCustomer);
  }
  if ((v = g('edit-invoice'))) return openInvoice(v);
  if ((v = g('void'))) {
    const res = await openDialog({
      title: `إلغاء الفاتورة #${v}`,
      message: 'سيعاد حساب رصيد العميل بناءً على إلغاء هذه الفاتورة.',
      confirmText: 'تأكيد الإلغاء',
      danger: true,
      fields: [
        { name: 'reason', label: 'سبب الإلغاء (اختياري)', value: '', placeholder: 'اكتب سبب الإلغاء إن وجد' }
      ]
    });
    if (!res) return;
    const why = String(res.reason ?? '').trim();
    return run(btn, sb.rpc('void_invoice', { p_id: Number(v), p_reason: why || null }), 'تم إلغاء الفاتورة', closeInvoice);
  }
  if ((v = g('save-invoice'))) {
    const rawAmount = String($('#edit-invoice-amount')?.value ?? '').trim()
      .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/٫/g, '.');
    if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(rawAmount)) return toast('القيمة غير صحيحة', false);
    const m = Number(rawAmount);
    if (!(m > 0 && m < 10000000)) return toast('القيمة غير صحيحة', false);
    const note = $('#edit-invoice-note')?.value || '';
    const res = await openDialog({
      title: `تعديل الفاتورة #${v}`,
      message: `تأكيد حفظ تعديل الفاتورة #${v} بقيمة ${fmt(m, { oblique: true })}؟`,
      confirmText: 'حفظ التعديل'
    });
    if (!res) return;
    return run(btn, sb.rpc('update_debt_invoice', { p_id: Number(v), p_amount: m, p_note: note.trim() || null }), 'تم تعديل الفاتورة', closeInvoice);
  }
  if ((v = g('edit-payment'))) return openPayment(v);
  if ((v = g('void-payment'))) {
    const res = await openDialog({
      title: `إلغاء التسديد #${v}`,
      message: 'سيعاد حساب رصيد العميل بناءً على إلغاء هذا التسديد.',
      confirmText: 'تأكيد الإلغاء',
      danger: true,
      fields: [
        { name: 'reason', label: 'سبب الإلغاء (اختياري)', value: '', placeholder: 'اكتب سبب الإلغاء إن وجد' }
      ]
    });
    if (!res) return;
    const why = String(res.reason ?? '').trim();
    return run(btn, sb.rpc('void_payment', { p_id: Number(v), p_reason: why || null }), 'تم إلغاء التسديد', closeInvoice);
  }
  if ((v = g('save-payment'))) {
    const rawAmount = String($('#edit-payment-amount')?.value ?? '').trim()
      .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/٫/g, '.');
    if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(rawAmount)) return toast('القيمة غير صحيحة', false);
    const m = Number(rawAmount);
    if (!(m > 0 && m < 10000000)) return toast('القيمة غير صحيحة', false);
    const note = $('#edit-payment-note')?.value || '';
    const res = await openDialog({
      title: `تعديل التسديد #${v}`,
      message: `تأكيد حفظ تعديل التسديد #${v} بقيمة ${fmt(m, { oblique: true })}؟`,
      confirmText: 'حفظ التعديل'
    });
    if (!res) return;
    return run(btn, sb.rpc('update_payment', { p_id: Number(v), p_amount: m, p_note: note.trim() || null }), 'تم تعديل التسديد', closeInvoice);
  }
  if ((v = g('convert-payment'))) {
    const amount = Number(btn.dataset.convertAmount);
    const cust = S.C.find(c => String(c.id) === String(btn.dataset.convertCustomer));
    const debt = Number(cust?.debt ?? 0);
    const after = Math.round((debt + 2 * amount) * 100) / 100;
    const res = await openDialog({
      title: `قلب التسديد #${v} إلى فاتورة دين`,
      message: `سيُلغى هذا التسديد وتُنشأ بدلًا منه فاتورة دين بنفس القيمة والتاريخ والملاحظة.
دين «${cust?.name || 'العميل'}» الحالي: ${fmt(debt, { oblique: true })}
بعد القلب: ${fmt(after, { oblique: true })} (زيادة ${fmt(2 * amount, { oblique: true })})`,
      confirmText: 'قلبها إلى دين',
      danger: true
    });
    if (!res) return;
    const key = requestKey('convert-payment', { id: Number(v) });
    return run(btn, sb.rpc('convert_payment_to_debt_invoice', { p_id: Number(v), p_request_id: key }), 'تم قلبها إلى فاتورة دين', closeInvoice, 'convert-payment');
  }
  if ((v = g('edit-user'))) {
    const u = S.U.find(x => String(x.id) === String(v)); if (!u) return;
    S.editingUserId = u.id;
    $('#user-form-title').textContent = 'تعديل مستخدم';
    $('#btn-save-user').textContent = 'حفظ التعديل';
    $('#btn-cancel-user').classList.remove('hidden');
    $('#u-username').value = u.username;
    $('#u-name').value = u.name;
    setRole(u.role);
    $('#u-password').value = '';
    $('main').scrollTop = 0;
  }
});


/* ============ الحفظ والعمل ============ */
export async function run(btn, p, okMsg, after, keyScope){
  if (btn) btn.disabled = true;
  try {
    const { error } = await p;
    if (error) return toast(isUncertain(error) ? UNCERTAIN_MSG : error.message, false);
    if (keyScope) clearRequestKey(keyScope);
    toast(okMsg);
    await load();
    if (typeof after === 'function') after();
  } catch (error) {
    toast(isUncertain(error) ? UNCERTAIN_MSG : String(error?.message || error), false);
  } finally {
    if (btn) btn.disabled = false;
  }
}


$('#inv-kind').onchange = hint;

$('#inv-keypad').addEventListener('pointerdown', e => {
  if (e.target.closest('button')) e.preventDefault();
});
$('#inv-keypad').addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button) return;
  const input = $('#inv-amount'), value = input.value;
  let start = input.selectionStart ?? value.length, end = input.selectionEnd ?? value.length;
  let insertion = button.dataset.amountKey;
  if (button.dataset.amountAction === 'backspace') {
    if (start === end && start > 0) start--;
    input.value = value.slice(0, start) + value.slice(end);
  } else {
    if (button.dataset.amountAction === 'decimal') {
      if (value.includes('.')) return;
      insertion = start === 0 && end === 0 ? '0.' : '.';
    }
    if (!insertion) return;
    const next = value.slice(0, start) + insertion + value.slice(end);
    const decimalAt = next.indexOf('.');
    if (decimalAt >= 0 && next.length - decimalAt - 1 > 2) return;
    if ((decimalAt >= 0 ? decimalAt : next.length) > 7) return;
    input.value = next;
    start += insertion.length;
  }
  input.focus({ preventScroll: true });
  input.setSelectionRange(start, start);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

$('#btn-save').onclick = async () => {
  const customer = $('#inv-customer').value;
  const rawAmount = String($('#inv-amount').value ?? '').trim()
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/٫/g, '.');
  if (!customer) return toast('اختر العميل', false);
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(rawAmount)) return toast('أدخل قيمة صحيحة', false);
  const amount = Number(rawAmount);
  if (!(amount > 0 && amount < 10000000)) return toast('أدخل قيمة صحيحة', false);
  const b = $('#btn-save'); if (b.disabled) return; b.disabled = true;
  const kind = $('#inv-kind').value;
  const note = $('#inv-note').value;
  const key = requestKey('invoice', { customer, amount, note, kind });
  let data, error;
  try {
    // تبويب فاتورة السداد اختصار يسجّل في خانة التسديدات نفسها
    ({ data, error } = kind === 'disbursement'
      ? await sb.rpc('add_payment', {
          p_customer: customer, p_amount: amount, p_note: note, p_request_id: key
        }).abortSignal(timeoutSignal(20000))
      : await sb.rpc('create_debt_invoice', {
          p_customer: customer, p_amount: amount, p_note: note, p_kind: kind, p_request_id: key
        }).abortSignal(timeoutSignal(20000)));
  } catch (e) { error = e; }
  b.disabled = false;
  if (error) return toast(isUncertain(error) ? UNCERTAIN_MSG : error.message, false);
  clearRequestKey('invoice');
  toast((kind === 'disbursement' ? 'تم حفظ التسديد رقم ' : 'تم حفظ فاتورة الدين رقم ') + data);
  $('#inv-amount').value = ''; $('#inv-note').value = '';
  load();
};


$('#btn-add-c').onclick = async () => {
  const btn = $('#btn-add-c'); if (btn.disabled) return;
  const name = $('#c-name').value.trim(), credit_limit = num($('#c-limit').value) || 0;
  if (!name) return toast('أدخل اسم العميل', false);
  const key = requestKey('customer', { name, credit_limit });
  btn.disabled = true;
  let error;
  try {
    ({ error } = await sb.rpc('add_customer', {
      p_name: name, p_credit_limit: credit_limit, p_request_id: key
    }).abortSignal(timeoutSignal(20000)));
  } catch (e) { error = e; }
  btn.disabled = false;
  if (error) return toast(isUncertain(error) ? UNCERTAIN_MSG : error.message, false);
  clearRequestKey('customer');
  $('#c-name').value = ''; $('#c-limit').value = 0;
  toast('تمت إضافة العميل'); load();
};
