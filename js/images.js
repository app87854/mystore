import { S } from './state.js';
import { buildStatement, fetchAll } from './data.js';
import { sb } from './db.js';
import { closeInvoice, customerNoLabel } from './render.js';
import { TX, TX_INV, TX_PAY } from './state.js';
import { closeDialog, toast } from './ui.js';
import { $, STORE_NAME, dt, esc, fmt, timeoutSignal } from './util.js';

/* ============ حفظ كشف الحساب والإيصالات كصور ============ */
export const IMG_W = 800, IMG_H = 1130, IMG_SC = 1.5, IMG_FONT = 'Cairo, Tahoma, Arial, sans-serif';
export const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export const palette = () => ({ main: cssv('--main') || '#0f5c4d', bad: cssv('--bad') || '#b3261e', ok: cssv('--ok') || '#166534', line: cssv('--line') || '#d9dfdc' });
export const tripoliDate = (d, dateOnly = false) => dateOnly
  ? new Date(d).toLocaleDateString('ar', { timeZone: 'Africa/Tripoli' })
  : new Date(d).toLocaleString('ar', { timeZone: 'Africa/Tripoli', hourCycle: 'h23' });
export function newCanvas(h){
  const c = document.createElement('canvas'); c.width = IMG_W * IMG_SC; c.height = h * IMG_SC;
  const x = c.getContext('2d');
  if (!x) throw new Error('تعذّر إنشاء لوحة الصورة');
  x.scale(IMG_SC, IMG_SC); x.fillStyle = '#fff'; x.fillRect(0, 0, IMG_W, h); x.direction = 'rtl'; x.textBaseline = 'middle';
  return { c, x };
}
export function T(x, s, px, py, o = {}){ x.font = `${o.w || 400} ${o.s || 15}px ${IMG_FONT}`; x.fillStyle = o.col || '#111'; x.textAlign = o.al || 'right'; x.fillText(String(s), px, py); }
export function wrapText(x, s, maxW, font, maxLines = 99){
  x.font = font; const out = [];
  String(s).split('\n').forEach(par => { let cur = ''; par.split(/\s+/).forEach(w => { const t = cur ? cur + ' ' + w : w; if (cur && x.measureText(t).width > maxW){ out.push(cur); cur = w; } else cur = t; }); out.push(cur); });
  if (out.length > maxLines){ out.length = maxLines; out[maxLines - 1] += '…'; }
  return out;
}
export function rrect(x, rx, ry, w, h, r, fill, stroke){
  x.beginPath(); x.roundRect ? x.roundRect(rx, ry, w, h, r) : x.rect(rx, ry, w, h);
  if (fill){ x.fillStyle = fill; x.fill(); } if (stroke){ x.strokeStyle = stroke; x.lineWidth = 2; x.stroke(); }
}
export function drawHead(x, title){
  const p = palette(); rrect(x, 24, 24, IMG_W - 48, 64, 10, p.main);
  T(x, STORE_NAME, IMG_W - 44, 56, { w: 800, s: 24, col: '#fff' });
  T(x, title, 44, 56, { w: 800, s: 20, col: '#fff', al: 'left' });
  return 108;
}
export function drawAmountBox(x, bx, y, label, value){
  const p = palette(); rrect(x, bx, y, 240, 84, 12, '#fff', p.main); rrect(x, bx, y, 240, 32, 12, p.main);
  T(x, label, bx + 120, y + 17, { w: 800, s: 14, col: '#fff', al: 'center' });
  T(x, value, bx + 120, y + 58, { w: 900, s: 28, col: p.main, al: 'center' });
}
export function drawSign(x, y, stamp){
  if (stamp){ const k = Math.min(180 / stamp.width, 110 / stamp.height); x.drawImage(stamp, IMG_W - 44 - stamp.width * k, y, stamp.width * k, stamp.height * k); }
  x.strokeStyle = '#555'; x.lineWidth = 1; x.beginPath(); x.moveTo(44, y + 90); x.lineTo(284, y + 90); x.stroke();
  T(x, 'توقيع العميل', 164, y + 108, { s: 14, al: 'center' });
}
export const loadStamp = () => new Promise(res => {
  const i = new Image(); let done = false;
  const finish = value => { if (done) return; done = true; clearTimeout(timer); res(value); };
  const timer = setTimeout(() => finish(null), 2500);
  i.onload = () => finish(i); i.onerror = () => finish(null); i.src = 'stamp.png';
});
export const toBlob = c => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('تعذّر ترميز الصورة')), 'image/png'));
export function closeImageModal(fromPop = false){
  const hadHistoryEntry = S.imagePreviewHistoryEntry;
  S.imagePreviewHistoryEntry = false;
  $('#img-modal').classList.add('hidden'); $('#img-list').replaceChildren();
  S.imagePreviewUrls.forEach(u => URL.revokeObjectURL(u)); S.imagePreviewUrls = [];
  $('#img-wa').onclick = null; $('#img-save').onclick = null;
  $('#img-wa-help').classList.add('hidden'); $('#img-wa-help').textContent = '';
  if (hadHistoryEntry && !fromPop){ S.ignoreImagePreviewPop = true; history.back(); }
}
export function downloadImage(index){
  const file = document.querySelectorAll('#img-list img')[index], url = S.imagePreviewUrls[index];
  if (!file || !url) return;
  const a = document.createElement('a'); a.href = url; a.download = file.dataset.filename || 'مستند.png';
  document.body.appendChild(a); a.click(); a.remove();
}
$('#img-close').onclick = closeImageModal;
$('#img-modal').addEventListener('click', e => { if (e.target.id === 'img-modal') closeImageModal(); });
window.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('#dialog-modal').classList.contains('hidden')) return closeDialog(null);
  if (!$('#img-modal').classList.contains('hidden')) return closeImageModal();
  if (!$('#invoice-modal').classList.contains('hidden')) return closeInvoice();
});

export const WA_COUNTRY = '218'; // رمز ليبيا للأرقام المحلية؛ الأرقام الدولية تُحفظ كما هي.
export function waNumber(phone){
  const raw = String(phone || '').trim();
  let d = raw.replace(/[٠-٩]/g, n => String('٠١٢٣٤٥٦٧٨٩'.indexOf(n)))
    .replace(/[۰-۹]/g, n => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(n))).replace(/\D/g, '');
  if (!d) return '';
  const international = raw.startsWith('+') || d.startsWith('00');
  if (d.startsWith('00')) d = d.slice(2);
  if (international && d.startsWith('0')) return '';
  if (!international && d.startsWith('0')) d = WA_COUNTRY + d.slice(1);
  else if (!international && !d.startsWith(WA_COUNTRY) && d.length <= 10) return '';
  return d.length >= 8 && d.length <= 15 ? d : '';
}

export async function showImages(blobs, name, { phone = '', text = '' } = {}){
  const safe = String(name).replace(/[\\/:*?"<>|]/g, '').trim() || 'مستند';
  const files = blobs.map((blob, i) => new File([blob], `${safe}${blobs.length > 1 ? '-' + (i + 1) : ''}.png`, { type: 'image/png' }));
  closeImageModal();
  S.imagePreviewUrls = files.map(f => URL.createObjectURL(f));
  const list = $('#img-list');
  files.forEach((file, i) => {
    const card = document.createElement('article'); card.className = 'img-page';
    const img = document.createElement('img'); img.src = S.imagePreviewUrls[i]; img.alt = `${safe} — الصفحة ${i + 1}`; img.dataset.filename = file.name; img.loading = 'lazy';
    card.appendChild(img);
    if (files.length > 1){
      const actions = document.createElement('div'); actions.className = 'img-page-actions';
      const label = document.createElement('span'); label.textContent = `الصفحة ${i + 1} من ${files.length}`;
      const link = document.createElement('a'); link.className = 'btn alt sm'; link.href = S.imagePreviewUrls[i]; link.download = file.name; link.textContent = 'حفظ الصورة';
      actions.append(label, link); card.appendChild(actions);
    }
    list.appendChild(card);
  });
  const wa = $('#img-wa'), save = $('#img-save'), shareText = String(text || safe); let canShare = false;
  try { canShare = !!navigator.share && !!navigator.canShare && navigator.canShare({ files }); } catch { canShare = false; }
  save.classList.toggle('hidden', files.length !== 1);
  const actionBar = document.querySelector('#img-modal .img-actions'), visibleActions = 1 + Number(files.length === 1);
  actionBar.classList.toggle('hidden', visibleActions === 0); actionBar.classList.toggle('single', visibleActions === 1);
  wa.onclick = async () => {
    if (canShare){
      try { await navigator.share({ files, title: safe, text: shareText }); }
      catch (err) { if (err?.name !== 'AbortError') { $('#img-wa-help').textContent = 'تعذّرت المشاركة المباشرة؛ احفظ الصورة وأرفقها يدويًا في واتساب.'; $('#img-wa-help').classList.remove('hidden'); } }
      return;
    }
    const number = waNumber(phone), target = number ? `https://wa.me/${number}` : 'https://wa.me/';
    if (files.length === 1) downloadImage(0);
    window.open(`${target}?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener,noreferrer');
    const recipientHint = number ? '' : ' لم نتمكن من تحديد رقم دولي؛ اختر جهة الاتصال يدويًا.';
    $('#img-wa-help').textContent = (files.length === 1
      ? 'فتحنا واتساب وبدأ حفظ الصورة؛ أرفقها في المحادثة قبل الإرسال.'
      : 'فتحنا واتساب برسالة جاهزة؛ احفظ كل صفحة من زرها أسفل الصورة ثم أرفقها قبل الإرسال.') + recipientHint;
    $('#img-wa-help').classList.remove('hidden');
  };
  save.onclick = () => downloadImage(0);
  $('#img-modal-title').textContent = safe;
  try {
    const current = history.state && typeof history.state === 'object' ? history.state : {};
    history.pushState({ ...current, imagePreview: true }, ''); S.imagePreviewHistoryEntry = true;
  } catch { S.imagePreviewHistoryEntry = false; }
  $('#img-modal').classList.remove('hidden');
}

/* يبدأ الكشف المختصر بعد آخر دفعة مهما كان الرصيد؛ لا يغيّر هذا الحساب الأصلي أو بياناته. */
export function sinceSettlement(st){
  let cut = -1;
  st.rows.forEach((r, i) => { if (!r.voided && r.credit > 0) cut = i; });
  if (cut < 0) return { ...st, periodStart: null };
  const settlement = st.rows[cut];
  const opening = {
    src: 'opening', id: null, d: settlement.d, voided: false, edited: false,
    type: 'opening', title: 'آخر دفعة — رصيد مرحّل بعدها', note: settlement.note || null, by: settlement.by || '—',
    debit: 0, credit: settlement.credit, balance: settlement.balance
  };
  return { ...st, rows: [opening, ...st.rows.slice(cut + 1)], periodStart: settlement.d };
}

export async function printStatement(customerId, btn, full = false){
  btn = btn || document.querySelector(full ? `[data-print-full="${customerId}"]` : `[data-print-statement="${customerId}"]`);
  const label = full ? 'حفظ الكشف الكامل' : 'حفظ كشف الحساب كصورة';
  if (btn) { btn.disabled = true; btn.textContent = 'جارٍ التجهيز…'; }
  try {
    const [cRes, iRes, yRes] = await Promise.all([
      sb.from('customers').select('id,name,phone,customer_no').eq('id', customerId).single().abortSignal(timeoutSignal(15000)),
      fetchAll('invoices', TX_INV, customerId), fetchAll('payments', TX_PAY, customerId)
    ]);
    if (cRes.error) return toast('تعذّر تجهيز كشف الحساب: ' + (cRes.error.message || 'خطأ غير معروف'), false);
    if (!cRes.data) return toast('العميل غير موجود', false);
    if (!iRes.complete || !yRes.complete) return toast('تعذّر جلب كشف الحساب كاملاً — لم تُنشأ الصور', false);
    const completeStatement = buildStatement(iRes.rows, yRes.rows);
    const st = full ? completeStatement : sinceSettlement(completeStatement);
    const reportTitle = full ? 'كشف حساب كامل' : st.periodStart ? 'كشف حساب منذ آخر دفعة' : 'كشف حساب عميل';
    const customer = cRes.data;
    const customerLabel = [customer.name, customerNoLabel(customer)].filter(Boolean).join(' ');
    const p = palette();
    if (document.fonts?.ready) await document.fonts.ready;
    const stamp = await loadStamp(), cols = [290, 120, 100, 110, 132];
    const probe = newCanvas(10).x, noteFont = `400 14px ${IMG_FONT}`;
    const rowHeight = r => Math.max(36, wrapText(probe, r.title + (r.note ? ' — ' + r.note : ''), cols[0] - 14, noteFont, 3).length * 20 + 16);
    let total = 1, estimateY = 282;
    if (!st.rows.length) estimateY += 60;
    for (const r of st.rows){
      const rh = rowHeight(r);
      if (estimateY + rh > IMG_H - 50){ total++; estimateY = 154; }
      estimateY += rh;
    }
    if (estimateY + 270 > IMG_H - 30) total++;

    const blobs = []; let pg = null, x, y;
    const finishPage = async () => {
      const g = pg.x; g.setTransform(IMG_SC, 0, 0, IMG_SC, 0, 0); g.direction = 'rtl';
      T(g, `صفحة ${blobs.length + 1} من ${total}`, IMG_W / 2, IMG_H - 20, { s: 12, col: '#6b7280', al: 'center' });
      blobs.push(await toBlob(pg.c)); pg.c.width = 0; pg.c.height = 0; pg = null;
    };
    const begin = async (first, table = true) => {
      if (pg) await finishPage();
      pg = newCanvas(IMG_H); x = pg.x; y = drawHead(x, reportTitle) + 8;
      if (first){
        [`العميل: ${customerLabel}`, `الهاتف: ${customer.phone || '—'}`, `الرصيد الحالي: ${fmt(st.finalBalance)}`, `تاريخ الإصدار: ${tripoliDate(new Date())}`]
          .forEach(s => { T(x, s, IMG_W - 44, y + 14, { s: 16 }); y += 30; });
        y += 8;
      }
      if (table){
        rrect(x, 24, y, IMG_W - 48, 32, 6, p.main); let cx = IMG_W - 24;
        ['الملاحظة', 'القيمة', 'التاريخ', 'البائع', 'الرصيد'].forEach((h, i) => { T(x, h, cx - cols[i] / 2, y + 17, { w: 800, s: 14, col: '#fff', al: 'center' }); cx -= cols[i]; });
        y += 38;
      }
    };
    await begin(true);
    if (!st.rows.length){ T(x, 'لا توجد حركات', IMG_W / 2, y + 30, { s: 16, col: '#6b7280', al: 'center' }); y += 60; }
    for (const [i, r] of st.rows.entries()){
      const lines = wrapText(probe, r.title + (r.note ? ' — ' + r.note : ''), cols[0] - 14, noteFont, 3), rh = rowHeight(r);
      if (y + rh > IMG_H - 50) await begin(false);
      if (i % 2) { x.fillStyle = '#eef4f1'; x.fillRect(24, y, IMG_W - 48, rh); }
      const col = r.voided ? '#6b7280' : '#111', mid = y + rh / 2;
      lines.forEach((s, k) => T(x, s, IMG_W - 32, y + 18 + k * 20, { s: 14, col }));
      const isIn = r.type === 'pay' || r.type === 'settlement' || (r.type === 'opening' && r.credit > 0);
      const val = r.voided ? '—' : isIn ? '− ' + fmt(r.credit) : r.type === 'opening' ? '—' : '+ ' + fmt(r.debit);
      let cx = IMG_W - 24 - cols[0];
      [[val, r.voided ? col : isIn ? p.ok : r.type === 'opening' ? col : p.bad, 800], [tripoliDate(r.d, true), col, 400], [r.by || '—', col, 400], [fmt(r.balance), col, 400]]
        .forEach(([s, color, w], k) => { T(x, s, cx - cols[k + 1] / 2, mid, { s: 14, col: color, w, al: 'center' }); cx -= cols[k + 1]; });
      x.strokeStyle = p.line; x.lineWidth = 1; x.beginPath(); x.moveTo(24, y + rh); x.lineTo(IMG_W - 24, y + rh); x.stroke(); y += rh;
    }
    if (y + 270 > IMG_H - 30) await begin(false, false);
    y += 24; drawAmountBox(x, IMG_W - 24 - 240, y, 'الرصيد النهائي', fmt(st.finalBalance)); drawSign(x, y + 110, stamp);
    await finishPage();
    await showImages(blobs, `${customerLabel} - ${reportTitle}`, {
      phone: customer.phone,
      text: `${STORE_NAME} — ${reportTitle} ${customerLabel}، الرصيد الحالي ${fmt(st.finalBalance)}`
    });
  } catch (err) {
    toast('تعذّر تجهيز كشف الحساب: ' + (err?.message || err), false);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

export async function printReceipt(src, id){
  const cid = String(S.detailCustomerId), c = S.C.find(x => String(x.id) === cid);
  const r = TX[cid]?.st.rows.find(x => x.src === src && String(x.id) === String(id));
  if (!c || !r || r.voided) return toast('تعذّر تجهيز الإيصال', false);
  try {
    let phone = c.phone || '';
    if (!phone){ try { const { data } = await sb.from('customers').select('phone').eq('id', cid).maybeSingle().abortSignal(timeoutSignal(15000)); phone = data?.phone || ''; } catch {} }
    if (document.fonts?.ready) await document.fonts.ready;
    const stamp = await loadStamp(), isIn = r.src === 'pay' || r.type === 'settlement';
    const title = r.type === 'settlement' ? 'فاتورة سداد' : r.src === 'pay' ? 'إيصال قبض' : 'فاتورة دين';
    const rows = [`الرقم: ${r.id}`, `التاريخ: ${tripoliDate(r.d)}`, `العميل: ${c.name}`, `البائع: ${r.by || '—'}`, `الرصيد بعد الحركة: ${fmt(r.balance)}`];
    const note = r.note ? wrapText(newCanvas(10).x, 'البيان: ' + r.note, IMG_W - 88, `400 17px ${IMG_FONT}`) : [];
    const n = rows.length + note.length, pg = newCanvas(500 + n * 36), x = pg.x;
    let y = drawHead(x, title) + 20;
    [...rows, ...note].forEach(s => { T(x, s, IMG_W - 44, y + 18, { s: 17 }); y += 36; });
    y += 20; drawAmountBox(x, (IMG_W - 240) / 2, y, 'المبلغ', fmt(isIn ? r.credit : r.debit));
    T(x, isIn ? 'طُرح المبلغ المذكور من رصيد الحساب.' : 'أضيف المبلغ المذكور أعلاه إلى دين العميل.', IMG_W - 44, y + 116, { s: 16 });
    drawSign(x, y + 150, stamp);
    const blob = await toBlob(pg.c); pg.c.width = 0; pg.c.height = 0;
    await showImages([blob], `${c.name} - ${title} ${r.id}`, {
      phone,
      text: `${STORE_NAME} — ${title} رقم ${r.id} بمبلغ ${fmt(isIn ? r.credit : r.debit, { oblique: true })}`
    });
  } catch (err) { toast('تعذّر تجهيز الإيصال: ' + (err?.message || err), false); }
}


/* ---- بطاقة حركة مختصرة (للإحصائيات) ---- */
export function txCardHTML(r){
  const amtClass = r.k === 'pay' || r.k === 'settlement' ? 'style="color:var(--ok)"' : r.k === 'void' ? '' : 'style="color:var(--bad)"';
  const sign = r.k === 'pay' || r.k === 'settlement' ? '− ' : r.k === 'void' ? '' : '+ ';
  const clickable = r.id != null;
  const seller = r.by ? ` · البائع: ${esc(r.by)}` : (r.k !== 'pay' ? ' · البائع: —' : '');
  const target = r.src === 'pay' ? 'data-open-payment' : 'data-open-invoice';
  return `<div class="tx ${r.k} ${r.edited ? 'edited' : ''}" ${clickable ? `${target}="${r.id}" style="cursor:pointer"` : ''}>
    <div class="t1 tx-head"><span class="tx-customer">${esc(r.who || '—')}</span><span class="tx-amount" ${amtClass}>${sign}${fmt(r.amt)}</span></div>
    <div class="t2 tx-details"><span class="tx-description">${esc(r.title)}</span><span class="tx-date">${esc(dt(r.d))}</span></div>
    ${(r.by || r.totalDebt != null) ? `<div class="tx-seller"><span>${r.by ? `البائع: ${esc(r.by)}` : ''}</span>${r.totalDebt != null ? `<span class="tx-total-debt">الدين الكلي: ${fmt(r.totalDebt)}</span>` : ''}</div>` : ''}
  </div>`;
}
