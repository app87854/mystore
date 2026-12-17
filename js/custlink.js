import { S } from './state.js';
import { sb } from './db.js';
import { waNumber } from './images.js';
import { openDialog, toast } from './ui.js';
import { $, dt, esc, num, timeoutSignal } from './util.js';

/* ============ رابط العميل السري (كشف حساب للقراءة فقط) ============ */
export const custLinkUrl = token => new URL('statement.html', location.href).href + '#' + token;

export async function renderCustLink(c){
  const head = $('#profile-head');
  let box = $('#cust-link');
  if (!box){ box = document.createElement('div'); box.id = 'cust-link'; head.after(box); }
  if (!S.admin){ box.innerHTML = ''; return; }
  // لا نمسح الرابط الظاهر مرة واحدة إن أعيد رسم الملف (تحديث لحظي) لنفس العميل
  if (box.dataset.cid === String(c.id) && $('#cust-link-out')?.children.length) return;
  box.dataset.cid = String(c.id);
  box.innerHTML = '<div class="card" style="margin:12px 0"><b>رابط العميل</b><div class="hint">جارٍ التحقق…</div></div>';
  const { data, error } = await sb.from('customer_access_tokens')
    .select('created_at,last_used_at')
    .eq('customer_id', c.id).is('revoked_at', null).maybeSingle().abortSignal(timeoutSignal(15000));
  if (S.detailCustomerId !== c.id) return;               // غادر المستخدم الملف أثناء الجلب
  if (error){ box.innerHTML = '<div class="card" style="margin:12px 0"><b>رابط العميل</b><div class="hint">تعذّر التحقق من الرابط</div></div>'; return; }
  const status = data
    ? `يوجد رابط فعّال منذ ${dt(data.created_at)}${data.last_used_at ? ' · آخر فتح ' + dt(data.last_used_at) : ' · لم يُفتح بعد'}`
    : 'لا يوجد رابط فعّال لهذا العميل';
  box.innerHTML = `<div class="card" style="margin:12px 0">
    <b>رابط العميل</b>
    <div class="hint" id="cust-link-status" style="margin:6px 0">${esc(status)}</div>
    <div id="cust-link-out"></div>
    <div id="cust-link-btns" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      <button class="btn sm" data-cust-link-gen="${c.id}">${data ? 'توليد رابط جديد' : 'توليد رابط'}</button>
      ${data ? `<button class="btn del sm" data-cust-link-revoke="${c.id}">إلغاء الرابط</button>` : ''}
    </div>
    <div class="hint" style="margin-top:8px">من يملك الرابط يرى حساب العميل، لا ترسله إلا للعميل نفسه. توليد رابط جديد يلغي القديم فورًا، والرابط يظهر مرة واحدة فقط.</div>
  </div>`;
}

export async function genCustLink(id){
  if (S.custLinkBusy) return; S.custLinkBusy = true;
  try {
    const { data: token, error } = await sb.rpc('create_customer_token', { p_customer_id: id });
    if (error || !token) return toast('تعذّر توليد الرابط: ' + (error?.message || 'خطأ غير معروف'), false);
    const c = S.C.find(x => String(x.id) === String(id));
    const url = custLinkUrl(token);
    const num = waNumber(c?.phone);
    const text = `السلام عليكم ${c?.name || ''}، هذا رابط كشف حسابك عندنا، تستطيع فتحه في أي وقت لمعرفة رصيدك وحركاتك:\n${url}`;
    const wa = num ? `https://wa.me/${num}?text=${encodeURIComponent(text)}`
                   : `https://wa.me/?text=${encodeURIComponent(text)}`;
    const out = $('#cust-link-out');
    if (out) out.innerHTML = `<input readonly dir="ltr" value="${esc(url)}" style="margin:8px 0">
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn alt sm" data-cust-link-copy="${esc(url)}">نسخ الرابط</button>
        <a class="btn sm" style="text-decoration:none" target="_blank" rel="noopener" href="${esc(wa)}">إرسال واتساب</a>
      </div>`;
    toast('تم توليد الرابط، انسخه أو أرسله الآن فلن يظهر مرة أخرى');
    // حدّث الحالة وأظهر زر الإلغاء دون إعادة رسم القسم (حتى لا يختفي الرابط الظاهر)
    const st = $('#cust-link-status'); if (st) st.textContent = 'يوجد رابط فعّال الآن · لم يُفتح بعد';
    const bt = $('#cust-link-btns');
    if (bt && !bt.querySelector('[data-cust-link-revoke]')) bt.insertAdjacentHTML('beforeend', `<button class="btn del sm" data-cust-link-revoke="${esc(String(id))}">إلغاء الرابط</button>`);
  } finally { S.custLinkBusy = false; }
}

export async function revokeCustLink(id){
  const ok = await openDialog({ title: 'إلغاء رابط العميل', message: 'سيتوقف الرابط الحالي فورًا ولن يستطيع العميل فتح كشفه به.', confirmText: 'إلغاء الرابط', danger: true });
  if (!ok) return;
  const { error } = await sb.rpc('revoke_customer_token', { p_customer_id: id });
  if (error) return toast('تعذّر الإلغاء: ' + error.message, false);
  toast('أُلغي الرابط');
  const bx = $('#cust-link'); if (bx) bx.dataset.cid = '';
  const c = S.C.find(x => String(x.id) === String(id));
  if (c) renderCustLink(c);
}
