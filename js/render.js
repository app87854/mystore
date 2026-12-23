import { S } from './state.js';
import { renderCustLink } from './custlink.js';
import { load } from './data.js';
import { sb } from './db.js';
import { txCardHTML } from './images.js';
import { TX } from './state.js';
import { leaveCustomer, toast } from './ui.js';
import { $, coll, dt, esc, fmt, timeoutSignal } from './util.js';

/* ============ الرسم ============ */
export function render(){
  renderStats();
  renderNewInvoiceSelects();
  renderCustomersList();
  if (S.detailCustomerId) renderCustomerDetail(S.detailCustomerId);
}


/* ---- الإحصائيات ---- */
export function renderStats(){
  $('#kpi').innerHTML = `
    <div class="wide">إجمالي الديون الصافي<b class="${Number(S.state.total_debt) >= 0 ? 'debt' : 'ok'}">${fmt(S.state.total_debt)}</b></div>
    <div>إجمالي التسديدات<b class="ok">${fmt(S.state.total_paid)}</b></div>
    <div>صافي حركة اليوم<b class="${Number(S.state.today_debt) >= 0 ? 'debt' : 'ok'}">${fmt(S.state.today_debt)}</b></div>
    <div>تسديدات اليوم<b class="ok">${fmt(S.state.today_paid)}</b></div>
    <div>إجمالي الفواتير<b>${fmt(S.state.total_invoiced)}</b></div>
  `;


  renderFeedFilters();
  renderFeed();
  renderDebtDistribution();


  // أعلى 5 مدينين
  const top = [...S.C].filter(c => Number(c.debt) > 0).sort((a, b) => Number(b.debt) - Number(a.debt)).slice(0, 5);
  $('#top-debtors').innerHTML = top.length ? top.map(c => `
    <div class="cust-card" data-open-customer="${c.id}">
      <div class="top-row">
        <span class="cname">${esc(c.name)}</span>
        <span class="cdebt debt">${fmt(c.debt)}</span>
      </div>
    </div>`).join('')
    : '<div class="empty">لا توجد ديون حالياً.</div>';
}


/* ---- توزيع إجمالي الديون حسب العميل ---- */
export const DEBT_OTHERS_COLOR = '#9ca3af';
export const DEBT_COLORS = ['#0f766e', '#7c3aed', '#d97706', '#2563eb', '#be123c', '#65a30d', '#0891b2'];
// أول 7 عملاء بألوان ثابتة متباعدة، والبقية بدرجات لون موزّعة بالزاوية الذهبية
export const debtSliceColor = i => i < DEBT_COLORS.length
  ? DEBT_COLORS[i]
  : `hsl(${((i * 137.508 + 154) % 360).toFixed(1)} ${62 + (i % 3) * 5}% ${39 + (i % 4) * 4}%)`;

export function renderDebtDistribution(){
  const host = $('#debt-chart');
  const count = $('#debt-chart-count');
  if (!host) return;

  const debtors = [...S.C]
    .map(c => ({ name: c.name, value: Math.max(0, Number(c.debt) || 0) }))
    .filter(c => c.value > 0)
    .sort((a, b) => b.value - a.value);
  const total = debtors.reduce((sum, c) => sum + c.value, 0);
  if (count) count.textContent = `${debtors.length} عميل`;

  if (!debtors.length || total <= 0){
    host.classList.remove('has-active');
    host.innerHTML = '<div class="empty">لا توجد ديون لعرضها في الرسم البياني.</div>';
    return;
  }

  // الديون التي تقل عن 1٪ من الإجمالي تُجمع في شريحة «آخرون» (إن وُجد اثنان فأكثر)
  const small = debtors.filter(c => c.value / total < 0.01);
  const groupSmall = small.length >= 2;
  const main = groupSmall ? debtors.filter(c => c.value / total >= 0.01) : debtors;
  const items = main.map((c, i) => ({ ...c, color: debtSliceColor(i) }));
  if (groupSmall){
    items.push({ name: `آخرون (${small.length})`, value: small.reduce((sum, c) => sum + c.value, 0), color: DEBT_OTHERS_COLOR });
  }
  items.forEach(it => { it.share = (it.value / total) * 100; });

  // خزان ماء بسقف 20,000: طبقة ملونة لكل عميل بنفس خوارزمية الألوان، الأكبر في القاع
  const CAP = 20000;
  const fillPct = Math.min(100, (total / CAP) * 100);
  let bottom = 0;
  const segments = items.map((it, i) => {
    const h = (it.value / CAP) * 100;
    const seg = `<div class="debt-seg" data-i="${i}" tabindex="0" role="button" aria-label="${esc(it.name)}: ${fmt(it.value)}، ${it.share.toFixed(1)}٪" title="${esc(it.name)}" style="bottom:${bottom.toFixed(3)}%;height:${h.toFixed(3)}%;background:${it.color}"></div>`;
    bottom += h;
    return seg;
  }).join('');

  host.classList.remove('has-active');
  host.innerHTML = `
    <div class="debt-chart-visual">
      <div class="debt-tank-wrap">
        <div class="debt-tank-chart" role="group" aria-label="خزان دائري يوضح توزيع الديون على ${debtors.length} عميلاً، ممتلئ بنسبة ${fillPct.toFixed(1)} بالمئة من سقف عشرين ألف دينار">${segments}<div class="debt-tank-surface" style="bottom:${fillPct.toFixed(1)}%"></div><div class="debt-tank-ticks"></div>
          <div class="debt-tank-info"><span class="debt-hole-label">إجمالي الديون المستحقة</span><strong class="debt-hole-value">${fmt(total)}</strong><small class="debt-hole-share">من سقف 20,000 · ${fillPct.toFixed(1)}٪</small></div>
        </div>
      </div>
    </div>
    <div class="debt-chart-legend" aria-label="تفاصيل ديون العملاء">
      ${items.map((it, i) => `<div class="debt-legend-row" data-i="${i}" tabindex="0" role="button" title="${esc(it.name)}">
          <span class="debt-legend-dot" style="--slice-color:${it.color}"></span>
          <span class="debt-legend-name">${esc(it.name)}</span>
          <span class="debt-legend-share">${it.share.toFixed(1)}٪</span>
          <strong class="debt-legend-value">${fmt(it.value)}</strong>
        </div>`).join('')}
    </div>`;

  // تمييز شريحة: يعمل بالنقر/اللمس ولوحة المفاتيح؛ النقر على الشريحة نفسها مرة ثانية أو خارجها يلغي التمييز
  const labelEl = host.querySelector('.debt-hole-label');
  const valueEl = host.querySelector('.debt-hole-value');
  const shareEl = host.querySelector('.debt-hole-share');
  const setActive = i => {
    host.classList.toggle('has-active', i !== null);
    host.querySelectorAll('[data-i]').forEach(el => el.classList.toggle('active', Number(el.dataset.i) === i));
    const it = i === null ? null : items[i];
    labelEl.textContent = it ? it.name : 'إجمالي الديون المستحقة';
    valueEl.textContent = fmt(it ? it.value : total);
    shareEl.textContent = it ? `${it.share.toFixed(1)}٪ من الديون` : `من سقف 20,000 · ${fillPct.toFixed(1)}٪`;
  };
  let active = null;
  const toggle = i => { active = active === i ? null : i; setActive(active); };
  host.onclick = e => {
    const t = e.target.closest('[data-i]');
    if (t) toggle(Number(t.dataset.i)); else if (active !== null){ active = null; setActive(null); }
  };
  host.onkeydown = e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target.closest('[data-i]');
    if (t){ e.preventDefault(); toggle(Number(t.dataset.i)); }
  };
  // المؤشر (حاسوب فقط): معاينة مؤقتة عند المرور دون تغيير الحالة المثبَّتة
  host.onmouseover = e => {
    if (!window.matchMedia('(hover: hover)').matches) return;
    const t = e.target.closest('[data-i]');
    if (t) setActive(Number(t.dataset.i));
  };
  host.onmouseleave = () => setActive(active);
}

export function renderFeedFilters(){
  const sel = $('#feed-customer');
  if (!sel) return;
  const keep = sel.value;
  sel.innerHTML = '<option value="">كل العملاء</option>' + S.C.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  sel.value = keep;
}

export function feedRange(){
  const days = Number($('#feed-days')?.value) || 0, selected = $('#feed-date')?.value, selectedTo = $('#feed-date-to')?.value;
  let from = null, to = null;
  if (selected){
    from = new Date(selected + 'T00:00:00');
    to = selectedTo ? new Date(selectedTo + 'T00:00:00') : new Date(from); to.setDate(to.getDate() + 1);
  } else if (days > 0){
    from = new Date(); from.setHours(0, 0, 0, 0);
    from.setDate(from.getDate() - (days - 1));
  }
  return { from, to };
}

export function feedQueries(){
  const fc = $('#feed-customer')?.value || '', { from, to } = feedRange();
  let qi = sb.from('invoices').select('id,total,note,kind,created_at,voided_at,void_reason,edited_at,customer_id,customers(name),profiles!invoices_created_by_fkey(name)').order('id',{ascending:false}).limit(200);
  let qp = sb.from('payments').select('id,amount,note,created_at,voided_at,void_reason,edited_at,customer_id,customers(name),profiles!payments_created_by_fkey(name)').order('id',{ascending:false}).limit(200);
  for (const f of [q => fc ? q.eq('customer_id', fc) : q, q => from ? q.gte('created_at', from.toISOString()) : q, q => to ? q.lt('created_at', to.toISOString()) : q]) { qi = f(qi); qp = f(qp); }
  return [qi.abortSignal(timeoutSignal(15000)), qp.abortSignal(timeoutSignal(15000))];
}
export function renderFeed(){
  const box = $('#recent-tx');
  if (!box) return;
  const customer = $('#feed-customer')?.value || '', type = $('#feed-type')?.value || '';
  const { from, to } = feedRange();
  const inRange = d => { const date = new Date(d); return (!from || date >= from) && (!to || date < to); };
  const debtByCustomer = new Map((S.C || []).map(c => [String(c.id), Number(c.debt) || 0]));
  const rows = [
    ...(type === 'payment' ? [] : S.I.map(r => ({
      src: 'inv', k: r.voided_at ? 'void' : (r.kind === 'disbursement' ? 'settlement' : 'inv'), kind: r.kind, id: r.id, edited: Boolean(r.edited_at), d: r.created_at,
      cid: r.customer_id, who: r.customers?.name, amt: Number(r.total), by: r.profiles?.name, totalDebt: debtByCustomer.get(String(r.customer_id)),
      title: (r.kind === 'disbursement' ? 'فاتورة سداد' : 'فاتورة دين') + ' #' + r.id + (r.voided_at ? ' (ملغاة)' : '')
    }))),
    ...(type === 'invoice' || type === 'disbursement' ? [] : S.Y.map(r => ({
      src: 'pay', k: r.voided_at ? 'void' : 'pay', id: r.id, edited: Boolean(r.edited_at), d: r.created_at, cid: r.customer_id, who: r.customers?.name,
      amt: Number(r.amount), by: r.profiles?.name, totalDebt: debtByCustomer.get(String(r.customer_id)), title: 'إيصال قبض #' + r.id + (r.voided_at ? ' (ملغى)' : '')
    })))
  ].filter(r => (!customer || r.cid === customer) &&
    (!type || (type === 'payment' ? r.src === 'pay' : type === 'invoice' ? r.kind === 'invoice' : type === 'disbursement' ? r.kind === 'disbursement' : true)) && inRange(r.d))
   .sort((a, b) => new Date(b.d) - new Date(a.d));
  // افتراضيًا (بلا فترة ولا تاريخ محدد) تُعرض حركات اليوم فقط، والسابقة عند «عرض المزيد»
  // بدفعات 50. أما اختيار فترة أو تاريخ فيعرض نتيجة الفلتر كما هي بدفعات 50.
  const todayMode = !$('#feed-date')?.value && !$('#feed-date-to')?.value && !(Number($('#feed-days')?.value) > 0);
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const tomorrow = new Date(todayStart); tomorrow.setDate(tomorrow.getDate() + 1);
  const todayCount = todayMode ? rows.filter(r => { const d = new Date(r.d); return d >= todayStart && d < tomorrow; }).length : 0;
  const shown = todayMode
    ? Math.min(rows.length, todayCount + (S.feedOlderShown || 0))
    : Math.min(rows.length, S.feedShown || 50);
  const summary = $('#feed-summary');
  if (summary) summary.textContent = todayMode
    ? `حركات اليوم: ${todayCount} · المعروض: ${shown} من ${rows.length} (حتى 200 لكل نوع)`
    : `عدد الحركات المعروضة: ${rows.length} (حتى 200 لكل نوع) · ${from ? (to ? 'التاريخ المحدد' : 'من ' + from.toLocaleDateString('ar')) : 'كل التواريخ'}`;
  const moreBtn = rows.length > shown
    ? `<button class="btn alt" id="feed-more" style="width:100%">عرض المزيد (${rows.length - shown} متبقية${todayMode ? ' من الحركات السابقة' : ''})</button>` : '';
  box.innerHTML = rows.length
    ? (todayMode && !todayCount && !shown ? '<div class="empty">لا توجد حركات اليوم.</div>' : '') +
      rows.slice(0, shown).map(r => txCardHTML(r)).join('') + moreBtn
    : '<div class="empty">لا توجد حركات مطابقة.</div>';
  const more = $('#feed-more');
  if (more) more.onclick = () => {
    if (todayMode) S.feedOlderShown = (S.feedOlderShown || 0) + 50;
    else S.feedShown = shown + 50;
    renderFeed();
  };
}

const resetFeedShown = () => { S.feedShown = 50; S.feedOlderShown = 0; };

$('#feed-customer').onchange = () => { resetFeedShown(); load(); };
$('#feed-days').onchange = () => { resetFeedShown(); if ($('#feed-days').value !== '0'){ $('#feed-date').value = ''; $('#feed-date-to').value = ''; } load(); };
$('#feed-date').onchange = () => { resetFeedShown(); if ($('#feed-date').value) $('#feed-days').value = '0'; load(); };
$('#feed-date-to').onchange = () => { resetFeedShown(); if ($('#feed-date-to').value) $('#feed-days').value = '0'; load(); };
document.querySelectorAll('#screen-feed .leaf-tabs button').forEach(b => b.onclick = () => { document.querySelectorAll('#screen-feed .leaf-tabs button').forEach(x => x.classList.toggle('on', x === b)); $('#feed-days').value = b.dataset.days; $('#feed-days').onchange(); });

export function findInvoice(id){
  const fromFeed = S.I.find(x => String(x.id) === String(id));
  if (fromFeed) return fromFeed;
  for (const [cid, entry] of Object.entries(TX)){
    const hit = (entry.inv || []).find(x => String(x.id) === String(id));
    if (hit){
      const cust = S.C.find(c => String(c.id) === String(cid));
      return { ...hit, customer_id: cid, customers: { name: cust?.name || '—' } };
    }
  }
  return null;
}
export function findPayment(id){
  const fromFeed = S.Y.find(x => String(x.id) === String(id));
  if (fromFeed) return fromFeed;
  for (const [cid, entry] of Object.entries(TX)){
    const hit = (entry.pay || []).find(x => String(x.id) === String(id));
    if (hit){
      const cust = S.C.find(c => String(c.id) === String(cid));
      return { ...hit, customer_id: cid, customers: { name: cust?.name || '—' } };
    }
  }
  return null;
}
export function openInvoice(id){
  const r = findInvoice(id);
  if (!r) return toast('الفاتورة غير موجودة في القائمة الحالية', false);
  const kind = r.kind === 'disbursement' ? 'فاتورة سداد' : 'فاتورة دين';
  $('#movement-modal-title').textContent = kind;
  $('#invoice-detail').innerHTML = `
    <div class="invoice-meta">
      <div>الرقم: <b>${r.id}</b></div><div>النوع: <b>${kind}</b></div>
      <div>العميل: <b>${esc(r.customers?.name || '—')}</b></div><div>البائع: <b>${esc(r.profiles?.name || '—')}</b></div>
      <div>التاريخ: <b>${esc(dt(r.created_at))}</b></div><div>الحالة: <b>${r.voided_at ? 'ملغاة' : 'نشطة'}${r.edited_at ? ' · معدلة' : ''}</b></div>
    </div>
    ${S.admin && !r.voided_at ? `<div class="card ${r.edited_at ? 'edited' : ''}" style="margin:0 0 10px;background:var(--soft)"><label>قيمة الفاتورة<input id="edit-invoice-amount" type="number" min="0.01" step="0.01" inputmode="decimal" value="${esc(r.total)}"></label></div>` : `<div class="card ${r.edited_at ? 'edited' : ''}" style="margin:0 0 10px;background:var(--soft)"><div class="meta">القيمة</div><div style="font-size:28px;font-weight:800;color:var(${r.kind === 'disbursement' ? '--ok' : '--bad'})">${fmt(r.total)}</div></div>`}
    <div class="card" style="margin:0 0 14px;background:var(--soft)">${S.admin && !r.voided_at ? `<label>ملاحظة الفاتورة<textarea id="edit-invoice-note">${esc(r.note || '')}</textarea></label>` : `<div class="meta">الملاحظة</div><div style="white-space:pre-wrap">${esc(r.note || '—')}</div>`}
      ${r.voided_at && r.void_reason ? `<div class="meta" style="margin-top:8px">سبب الإلغاء: ${esc(r.void_reason)}</div>` : ''}</div>
    ${!r.voided_at ? `<div class="row2">${S.admin ? `<button class="btn" data-save-invoice="${r.id}">حفظ التعديل</button>` : '<span></span>'}<button class="btn del" data-void="${r.id}">إلغاء الفاتورة</button></div>` : ''}`;
  $('#invoice-modal').classList.remove('hidden');
}
export function openPayment(id){
  const r = findPayment(id);
  if (!r) return toast('التسديد غير موجود في القائمة الحالية', false);
  $('#movement-modal-title').textContent = 'إيصال قبض';
  $('#invoice-detail').innerHTML = `
    <div class="invoice-meta">
      <div>الرقم: <b>${r.id}</b></div><div>النوع: <b>تسديد</b></div>
      <div>العميل: <b>${esc(r.customers?.name || '—')}</b></div><div>البائع: <b>${esc(r.profiles?.name || '—')}</b></div>
      <div>التاريخ: <b>${esc(dt(r.created_at))}</b></div><div>الحالة: <b>${r.voided_at ? 'ملغى' : 'نشط'}${r.edited_at ? ' · معدل' : ''}</b></div>
    </div>
    ${S.admin && !r.voided_at ? `<div class="card ${r.edited_at ? 'edited' : ''}" style="margin:0 0 10px;background:var(--soft)"><label>قيمة التسديد<input id="edit-payment-amount" type="number" min="0.01" step="0.01" inputmode="decimal" value="${esc(r.amount)}"></label></div>` : `<div class="card ${r.edited_at ? 'edited' : ''}" style="margin:0 0 10px;background:var(--soft)"><div class="meta">القيمة</div><div style="font-size:28px;font-weight:800;color:var(--ok)">${fmt(r.amount)}</div></div>`}
    <div class="card" style="margin:0 0 14px;background:var(--soft)">${S.admin && !r.voided_at ? `<label>ملاحظة التسديد<textarea id="edit-payment-note">${esc(r.note || '')}</textarea></label>` : `<div class="meta">الملاحظة</div><div style="white-space:pre-wrap">${esc(r.note || '—')}</div>`}${r.voided_at && r.void_reason ? `<div class="meta" style="margin-top:8px">سبب الإلغاء: ${esc(r.void_reason)}</div>` : ''}</div>
    ${!r.voided_at ? `<div class="row2">${S.admin ? `<button class="btn" data-save-payment="${r.id}">حفظ التعديل</button>` : '<span></span>'}<button class="btn del" data-void-payment="${r.id}">إلغاء التسديد</button></div>` : ''}`;
  $('#invoice-modal').classList.remove('hidden');
}
export function closeInvoice(){ $('#invoice-modal').classList.add('hidden'); }


/* ---- اختيارات الفاتورة الجديدة ---- */
export function normalizeCustomerSearch(value){
  return String(value ?? '').trim().toLocaleLowerCase('ar')
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/^#\s*/, '').trim();
}
export function customerMatchesSearch(c, query){
  const q = normalizeCustomerSearch(query);
  if (!q) return true;
  const name = normalizeCustomerSearch(c?.name || '');
  const number = normalizeCustomerSearch(c?.customer_no ?? '');
  return name.includes(q) || (!!number && number.startsWith(q));
}
export function customerNoLabel(c){
  const n = Number(c?.customer_no);
  return Number.isSafeInteger(n) && n > 0 ? `#${n}` : '';
}
export function closeCustomerOptions(){
  S.customerOptionsOpen = false; S.customerActiveIndex = -1;
  const box = $('#inv-customer-options'), input = $('#inv-customer-search');
  box.classList.add('hidden'); input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
}
export function renderCustomerOptions(){
  const input = $('#inv-customer-search'), box = $('#inv-customer-options');
  if (!S.customerOptionsOpen){ box.classList.add('hidden'); input.setAttribute('aria-expanded', 'false'); return; }
  const query = normalizeCustomerSearch(input.value);
  const matching = query ? S.C.filter(c => customerMatchesSearch(c, query)) : S.C;
  const matches = [...matching].sort((a, b) => {
    const aNo = Number(a.customer_no), bNo = Number(b.customer_no);
    const aValid = Number.isSafeInteger(aNo) && aNo > 0;
    const bValid = Number.isSafeInteger(bNo) && bNo > 0;
    if (aValid && bValid && aNo !== bNo) return aNo - bNo;
    if (aValid !== bValid) return aValid ? -1 : 1;
    return coll.compare(a.name || '', b.name || '');
  });
  box.replaceChildren(); S.customerActiveIndex = -1; input.removeAttribute('aria-activedescendant');
  if (!matches.length){
    const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = 'لا يوجد عميل مطابق للبحث.'; box.appendChild(empty);
  } else matches.forEach((c, index) => {
    const option = document.createElement('div'); option.className = 'customer-option'; option.id = `inv-customer-option-${index}`;
    option.setAttribute('role', 'option'); option.setAttribute('aria-selected', 'false'); option.dataset.customerOption = String(c.id);
    const no = customerNoLabel(c), name = document.createElement('span'); name.className = 'customer-option-name'; name.textContent = `${c.name || 'عميل بلا اسم'}${no ? ` ${no}` : ''}`;
    const debt = Number(c.debt || 0), amount = document.createElement('span');
    amount.className = 'customer-option-debt' + (debt > 0 ? ' debt' : debt < 0 ? ' credit' : '');
    amount.textContent = fmt(debt);
    option.append(name, amount); box.appendChild(option);
  });
  box.classList.remove('hidden'); input.setAttribute('aria-expanded', 'true');
}
export function activateCustomerOption(index){
  const options = [...$('#inv-customer-options').querySelectorAll('[data-customer-option]')];
  if (!options.length) return;
  S.customerActiveIndex = (index + options.length) % options.length;
  options.forEach((option, i) => option.setAttribute('aria-selected', String(i === S.customerActiveIndex)));
  const input = $('#inv-customer-search'); input.setAttribute('aria-activedescendant', options[S.customerActiveIndex].id);
  options[S.customerActiveIndex].scrollIntoView({ block: 'nearest' });
}
export function chooseInvoiceCustomer(id){
  const c = S.C.find(x => String(x.id) === String(id)); if (!c) return;
  $('#inv-customer').value = String(c.id); $('#inv-customer-search').value = c.name || '';
  closeCustomerOptions(); hint();
}
export function renderNewInvoiceSelects(){
  const selected = $('#inv-customer'), input = $('#inv-customer-search');
  const c = S.C.find(x => String(x.id) === String(selected.value));
  if (c) input.value = c.name || '';
  else if (selected.value){ selected.value = ''; input.value = ''; }
  if (S.customerOptionsOpen) renderCustomerOptions();
  hint();
}
export function hint(){
  const c = S.C.find(x => String(x.id) === String($('#inv-customer').value)), h = $('#cust-hint');
  if (!c) return h.textContent = '';
  const lim = Number(c.credit_limit), debt = Number(c.debt);
  const balanceText = fmt(debt);
  h.textContent = `${balanceText} · حد الائتمان ${lim > 0 ? fmt(lim) : 'بلا حد'}` + (lim > 0 ? ` · المتاح ${fmt(lim - debt)}` : '') + (c.blocked ? ' · ⛔ موقوف: فاتورة السداد فقط' : '');
}
$('#inv-customer-search').addEventListener('focus', () => { S.customerOptionsOpen = true; renderCustomerOptions(); });
let invSearchTimer = null;
// إن كان تحديث البحث مؤجلاً (debounce) نفّذه فوراً قبل الاختيار حتى لا نختار من قائمة سابقة
const flushInvSearch = () => {
  if (!invSearchTimer) return;
  clearTimeout(invSearchTimer); invSearchTimer = null; renderCustomerOptions();
};
$('#inv-customer-search').addEventListener('input', () => {
  $('#inv-customer').value = ''; hint(); S.customerOptionsOpen = true;
  clearTimeout(invSearchTimer);
  invSearchTimer = setTimeout(() => { invSearchTimer = null; renderCustomerOptions(); }, 120);
});
$('#inv-customer-search').addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.customerOptionsOpen){ e.preventDefault(); closeCustomerOptions(); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp'){
    e.preventDefault(); flushInvSearch();
    if (!S.customerOptionsOpen){ S.customerOptionsOpen = true; renderCustomerOptions(); }
    const options = $('#inv-customer-options').querySelectorAll('[data-customer-option]');
    if (options.length) activateCustomerOption(S.customerActiveIndex < 0 ? (e.key === 'ArrowDown' ? 0 : options.length - 1) : S.customerActiveIndex + (e.key === 'ArrowDown' ? 1 : -1));
    return;
  }
  if (e.key === 'Enter' && S.customerOptionsOpen){
    flushInvSearch();
    const options = [...$('#inv-customer-options').querySelectorAll('[data-customer-option]')];
    const choice = S.customerActiveIndex >= 0 ? options[S.customerActiveIndex] : ($('#inv-customer-search').value.trim() ? options[0] : null);
    if (choice){ e.preventDefault(); chooseInvoiceCustomer(choice.dataset.customerOption); }
  }
});
$('#inv-customer-options').addEventListener('click', e => {
  const option = e.target.closest('[data-customer-option]'); if (option) chooseInvoiceCustomer(option.dataset.customerOption);
});
document.addEventListener('pointerdown', e => {
  if (!$('#invoice-customer-picker').contains(e.target)) closeCustomerOptions();
});
document.addEventListener('focusin', e => {
  if (!$('#invoice-customer-picker').contains(e.target)) closeCustomerOptions();
});


/* ---- قائمة العملاء ---- */
export function renderCustomersList(){
  // الرصيد السالب يعني فائضاً للعميل، لذلك يُحسب ضمن الإجمالي الصافي.
  $('#total-debt').textContent = fmt(S.C.reduce((s, c) => s + Number(c.debt || 0), 0));
  const query = normalizeCustomerSearch($('#customer-search')?.value || '');
  const sortMode = $('#customer-sort')?.dataset.mode || 'number';
  const matching = query ? S.C.filter(c => customerMatchesSearch(c, query)) : S.C;
  const visible = [...matching].sort((a, b) => {
    const numberDiff = Number(a.customer_no) - Number(b.customer_no);
    if (sortMode === 'debt-desc'){
      const debtDiff = Number(b.debt || 0) - Number(a.debt || 0);
      if (debtDiff) return debtDiff;
    }
    return numberDiff || coll.compare(a.name || '', b.name || '');
  });
  // عرض تدريجي: أول 10 عملاء ثم «عرض المزيد» بدفعات 10 لتخفيف الرسم
  const custShown = Math.min(visible.length, S.custShown || 10);
  $('#customers').innerHTML = visible.length ? visible.slice(0, custShown).map(c => {
    const debt = Number(c.debt), no = customerNoLabel(c);
    const balanceClass = debt > 0 ? 'debt' : debt < 0 ? 'credit' : 'ok';
    const balanceText = fmt(debt);
    return `<div class="cust-card" data-open-customer="${c.id}">
      <div class="top-row">
        <span class="cname">${esc(c.name)}${no ? ` <bdi dir="ltr">${no}</bdi>` : ''}${c.blocked ? ' <span style="color:var(--bad)">· موقوف</span>' : ''}</span>
        <span class="cdebt ${balanceClass}">${balanceText}</span>
      </div>
      <div class="meta">حد الائتمان: ${Number(c.credit_limit) > 0 ? fmt(c.credit_limit) : 'بلا حد'}</div>
      <div class="meta" style="display:flex;justify-content:space-between;align-items:center">
        <span></span><span class="arrow">‹</span>
      </div>
    </div>`;
  }).join('') + (visible.length > custShown ? `<button class="btn alt" id="customers-more" style="width:100%">عرض المزيد (${visible.length - custShown} متبقٍ)</button>` : '')
    : (query ? '<div class="empty">لا يوجد عميل مطابق للبحث.</div>' : '<div class="empty">لا يوجد عملاء. أضف أول عميل من شاشة «فاتورة جديدة».</div>');
  const custMore = $('#customers-more');
  if (custMore) custMore.onclick = () => { S.custShown = custShown + 10; renderCustomersList(); };
}

let custSearchTimer;
$('#customer-search').oninput = () => { S.custShown = 10; clearTimeout(custSearchTimer); custSearchTimer = setTimeout(renderCustomersList, 120); };
$('#customer-sort').addEventListener('click', () => {
  const button = $('#customer-sort');
  const debtFirst = button.dataset.mode !== 'debt-desc';
  button.dataset.mode = debtFirst ? 'debt-desc' : 'number';
  button.setAttribute('aria-pressed', String(debtFirst));
  button.setAttribute('aria-label', debtFirst
    ? 'الترتيب الحالي: أعلى رصيد دين. اضغط للتبديل إلى الرقم التسلسلي'
    : 'الترتيب الحالي: الرقم التسلسلي. اضغط للتبديل إلى أعلى رصيد دين');
  $('#customer-sort-label').textContent = debtFirst ? 'أعلى دين' : 'الرقم';
  S.custShown = 10;
  renderCustomersList();
});


/* ---- ملف العميل ---- */
export function renderCustomerDetail(id){
  const c = S.C.find(x => String(x.id) === String(id));
  if (!c) { leaveCustomer(); return; }
  const debt = Number(c.debt), no = customerNoLabel(c);
  const lim = Number(c.credit_limit);


  $('#profile-head').innerHTML = `
    <div class="pname">${esc(c.name)}${no ? ` <bdi dir="ltr">${no}</bdi>` : ''}</div>
    <div class="pbal">${fmt(debt)}</div>
    ${c.blocked ? '<div class="pmeta" style="color:#ffb4ab;font-weight:800">⛔ موقوف: لا يُضاف له دين</div>' : ''}
    <div class="pmeta">${lim > 0 ? `حد الائتمان: ${fmt(lim)} · المتاح: ${fmt(lim - debt)}` : 'بلا حد ائتمان'}</div>
    <div class="profile-actions">
      <button class="btn" data-print-statement="${c.id}">حفظ كشف الحساب كصورة</button>
      <button class="btn alt" data-print-full="${c.id}">حفظ الكشف الكامل</button>
      <button class="btn" data-pay="${c.id}" style="background:#66DBB9;color:#0F5C4D;font-size:17px;padding:14px">تسديد دفعة</button>
      ${S.admin ? `<button class="btn" data-rename="${c.id}">تعديل الاسم</button>` : ''}
      ${S.admin ? `<button class="btn" data-limit="${c.id}">تعديل الحد</button>` : ''}
      ${S.admin ? `<button class="btn${c.blocked ? '' : ' del'}" data-block="${c.id}">${c.blocked ? 'إلغاء الإيقاف' : 'إيقاف العميل'}</button>` : ''}
      ${S.admin ? `<button class="btn del" style="order:99;background:transparent;color:#ffb4ab;border-color:rgba(255,180,171,.5)" data-del="${c.id}">حذف العميل</button>` : ''}
    </div>`;
  renderCustLink(c);
  if (S.admin) $('#customer-tx').insertAdjacentHTML('beforebegin','');


  // الكشف يُقرأ من الجلب المنفصل؛ لا يُعرض إلا كاملاً حتى لا يخطئ الرصيد
  const src = TX[String(id)];
  if (!src) {
    $('#customer-tx').innerHTML = '<div class="skel" aria-label="جارٍ تحميل كشف الحساب"></div><div class="skel"></div><div class="skel"></div>';
    return;
  }

  const allRows = [...src.st.rows].reverse();
  const txShown = Math.min(allRows.length, S.txShown?.[id] || 60);
  $('#customer-tx').innerHTML = src.st.rows.length ? allRows.slice(0, txShown).map(r => {
    const amt = r.type === 'pay' || r.type === 'settlement'
      ? `<span style="color:var(--ok)">− ${fmt(r.credit)}</span>`
      : r.voided ? `<span class="hint"><s style="margin-inline-end:4px">${fmt(r.rawAmt)}</s>${r.src === 'pay' ? 'ملغى' : 'ملغاة'}</span>` : `<span style="color:var(--bad)">+ ${fmt(r.debit)}</span>`;
    return `<div class="tx ${r.type === 'pay' ? 'pay' : r.voided ? 'void' : r.type} ${r.edited ? 'edited' : ''}">
      <div class="t1"><span>${esc(r.title)}</span><span>${amt}</span></div>
      <div class="t2"><span>${esc(dt(r.d))}</span><span>${esc(r.by || '—')}</span></div>
      ${r.note ? `<div class="note">${esc(r.note)}</div>` : ''}
      <div class="run"><span>الرصيد بعد الحركة</span><b>${fmt(r.balance)}</b></div>
      ${(!r.voided || r.edited) ? `<div class="actions">
        ${!r.voided ? `<button class="btn alt sm" data-receipt="${r.src}:${r.id}">${r.type === 'inv' ? 'حفظ الفاتورة كصورة' : 'حفظ الإيصال كصورة'}</button>` : ''}
        ${r.src === 'inv' && !r.voided && S.admin ? `<button class="btn alt sm" data-edit-invoice="${r.id}">تعديل الفاتورة</button>` : ''}
        ${r.src === 'pay' && !r.voided && S.admin ? `<button class="btn alt sm" data-edit-payment="${r.id}">تعديل التسديد</button>` : ''}
        ${r.src === 'pay' && !r.voided ? `<button class="btn del sm" data-void-payment="${r.id}">إلغاء التسديد</button>` : ''}
        ${r.edited ? `<span class="tag">${r.src === 'pay' ? 'معدل' : 'معدلة'}</span>` : ''}
        ${r.src === 'inv' && !r.voided ? `<button class="btn del sm" data-void="${r.id}">إلغاء الفاتورة</button>` : ''}
      </div>` : ''}
    </div>`;
  }).join('') + (allRows.length > txShown ? `<button class="btn alt" id="tx-more" style="width:100%">عرض المزيد (${allRows.length - txShown} متبقية)</button>` : '')
    : '<div class="empty">لا توجد حركات لهذا العميل.</div>';
  const txMore = $('#tx-more');
  if (txMore) txMore.onclick = () => { (S.txShown ??= {})[id] = txShown + 60; renderCustomerDetail(id); };
}


/* بحث العملاء وتقويم النطاق */
const fcSearch = $('#feed-customer-search'), fcBox = $('#feed-customer-options');
if (fcSearch) {
  const showCustomers = () => {
    const q = fcSearch.value.trim();
    const list = [{id:'',name:'كل العملاء'}, ...(S.C||[])].filter(c => !q || c.name.includes(q));
    fcBox.innerHTML = list.map(c => `<button type="button" data-id="${c.id}" style="display:block;width:100%;text-align:right;padding:11px 14px;border:0;background:#fff">${esc(c.name)}</button>`).join('');
    fcBox.classList.remove('hidden');
    fcBox.querySelectorAll('button').forEach(b => b.onclick = () => {
      $('#feed-customer').value = b.dataset.id;
      fcSearch.value = b.dataset.id ? b.textContent : '';
      fcBox.classList.add('hidden'); resetFeedShown(); load();
    });
  };
  fcSearch.onfocus = showCustomers; fcSearch.oninput = showCustomers;
  document.addEventListener('click', e => { if (!e.target.closest('.customer-picker')) fcBox.classList.add('hidden'); });
}
const rangeBtn = $('#range-btn'), rangeCal = $('#range-cal');
if (rangeBtn) {
  let start = null, view = new Date(); view.setDate(1);
  const renderCal = () => {
    const now = view, y = now.getFullYear(), m = now.getMonth();
    const first = new Date(y, m, 1), days = new Date(y, m+1, 0).getDate();
    let html = `<div style="display:flex;justify-content:space-between;align-items:center"><button type="button" data-nav="1">›</button><h3>${now.toLocaleDateString('ar',{month:'long',year:'numeric'})}</h3><button type="button" data-nav="-1">‹</button></div><div class="grid">`;
    for (let i=0;i<first.getDay();i++) html += '<span></span>';
    for (let d=1; d<=days; d++) {
      const iso = `${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      const sel = iso === $('#feed-date').value || iso === $('#feed-date-to').value;
      const inR = $('#feed-date').value && $('#feed-date-to').value && iso > $('#feed-date').value && iso < $('#feed-date-to').value;
      html += `<button type="button" data-iso="${iso}" class="${sel?'sel':inR?'in':''}">${d}</button>`;
    }
    rangeCal.innerHTML = html + '</div>';
    rangeCal.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => { view.setMonth(view.getMonth() + Number(b.dataset.nav)); renderCal(); });
    rangeCal.querySelectorAll('[data-iso]').forEach(b => b.onclick = () => {
      $('#range-reset').classList.remove('hidden');
      if (!start) { start = b.dataset.iso; $('#feed-date').value = start; $('#feed-date-to').value = ''; renderCal(); }
      else {
        let [a,c] = [start, b.dataset.iso].sort();
        $('#feed-date').value = a; $('#feed-date-to').value = c; start = null;
        rangeBtn.textContent = `${a} إلى ${c}`; rangeCal.classList.add('hidden');
        $('#feed-days').value = '0'; resetFeedShown(); load();
      }
    });
  };
  rangeBtn.onclick = () => { rangeCal.classList.toggle('hidden'); renderCal(); };
  const rangeReset = $('#range-reset');
  const clearRange = () => {
    start = null; $('#feed-date').value = ''; $('#feed-date-to').value = '';
    rangeBtn.textContent = 'اختر نطاق التاريخ';
    rangeCal.classList.add('hidden'); rangeReset.classList.add('hidden');
  };
  const periodTabs = document.querySelectorAll('#screen-feed .leaf-tabs button');
  periodTabs.forEach(b => b.addEventListener('click', clearRange));
  rangeReset.onclick = () => periodTabs[0].click();
}


const typeBtn = $('#feed-type-btn'), typeBox = $('#feed-type-options');
if (typeBtn) {
  const types = [['','كل الحركات'],['invoice','فواتير فقط'],['disbursement','فواتير سداد فقط'],['payment','تسديدات فقط']];
  typeBtn.onclick = () => {
    typeBox.innerHTML = types.map(([v,t]) => `<button type="button" data-v="${v}" style="display:block;width:100%;text-align:right;padding:11px 14px;border:0;background:${$('#feed-type').value===v?'#dff5ee':'#fff'}">${t}</button>`).join('');
    typeBox.classList.toggle('hidden');
    typeBox.querySelectorAll('button').forEach(b => b.onclick = () => {
      $('#feed-type').value = b.dataset.v; typeBtn.textContent = b.textContent + ' ▾';
      typeBox.classList.add('hidden'); resetFeedShown(); renderFeed();
    });
  };
}


document.querySelectorAll('#inv-kind-tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('#inv-kind-tabs button').forEach(x => x.classList.toggle('on', x === b));
  $('#inv-kind').value = b.dataset.kind;
});
