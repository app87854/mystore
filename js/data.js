import { S } from './state.js';
import { sb } from './db.js';
import { refreshPushSettings } from './push.js';
import { feedQueries, render, renderCustomerDetail } from './render.js';
import { TX, TX_INV, TX_PAY } from './state.js';
import { goTo, toast } from './ui.js';
import { $, coll, timeoutSignal } from './util.js';

/* ============ التحميل والمزامنة ============ */
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function load(){
  if (S.loading) { S.dirty = true; return; }
  S.loading = true;
  let lastError = null;
  try {
    // أخطاء fetch العابرة شائعة على الهاتف عند تبدّل الشبكة؛ أعد المحاولة قبل التنبيه.
    for (let attempt = 0; attempt < 3; attempt++){
      try {
        await loadNow();
        lastError = null;
        break;
      } catch (e){
        lastError = e;
        if (attempt < 2) await wait(500 * (attempt + 1));
      }
    }
    if (lastError){
      toast('تعذّر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة', false);
      // أوقف هياكل التحميل حتى لا تنبض بلا نهاية عند فشل التحميل الأول
      for (const sel of ['#kpi', '#recent-tx', '#customers']){
        const el = $(sel);
        if (el?.querySelector('.skel')) el.innerHTML = '<div class="empty">تعذّر التحميل. تحقق من الإنترنت ثم أعد المحاولة.</div>';
      }
    }
  } finally {
    S.loading = false;
    if (S.dirty) { S.dirty = false; load(); }
  }
}
export async function loadNow(){
  const { data:{ session } } = await sb.auth.getSession();
  if (!session) return;
  const [c, i, y, me, s] = await Promise.all([
    sb.from('customer_balances').select('id,name,customer_no,debt,credit_limit,phone,blocked').order('name').abortSignal(timeoutSignal(15000)),
    ...feedQueries(),
    sb.from('profiles').select('name,role').eq('id', session.user.id).maybeSingle().abortSignal(timeoutSignal(15000)),
    sb.from('store_stats').select('total_debt,customers_count,total_paid,today_debt,today_paid,total_invoiced,total_disbursed').single().abortSignal(timeoutSignal(15000))
  ]);
  const err = c.error || i.error || y.error || me.error || s.error;
  if (err) throw err;
  S.C = [...(c.data || [])].sort((a, b) => coll.compare(a.name || '', b.name || ''));
  S.I = i.data || []; S.Y = y.data || []; S.state = s.data || {};
  S.admin = me.data?.role === 'admin';
  $('#nav-users').classList.toggle('hidden', !S.admin);
  $('#credit-limit-field').classList.toggle('hidden', !S.admin);
  $('#push-settings').classList.toggle('hidden', !S.admin);
  if (S.admin && !S.pushInit) { S.pushInit = true; refreshPushSettings(); }
  $('#me').textContent = (me.data?.name || '') + (S.admin ? ' (مدير)' : ' (بائع)');
  render();
  // إن كان ملف عميل مفتوحاً: حدّث كشفه من جديد (دون إفراغ الشاشة)
  if (S.detailCustomerId) loadTx(S.detailCustomerId);
}
export function subscribe(){
  if (S.channel) return;
  let t; const again = () => { clearTimeout(t); t = setTimeout(load, 300); };
  S.channel = sb.channel('live');
  ['invoices','customers','payments'].forEach(tb =>
    S.channel.on('postgres_changes', { event:'*', schema:'public', table:tb }, again));
  S.channel.subscribe();
}


/* ============ كشف حساب العميل (يُجلب كاملاً) ============ */
// PostgREST قد يحدّ-rows لكل استجابة، فنقسم على صفحات ونقارن بعدد الصفوف الكلي
export const PAGE = 1000;
export async function fetchAll(table, cols, customerId){
  const out = []; let from = 0, count = null;
  for (let guard = 0; guard < 1000; guard++){
    const { data, error, count: c } = await sb.from(table)
      .select(cols, { count: 'exact' })
      .eq('customer_id', customerId)
      .order('created_at',{ascending:true}).order('id',{ascending:true})
      .range(from, from + PAGE - 1)
      .abortSignal(timeoutSignal(20000));
    if (error) throw error;
    if (c != null) count = c;
    out.push(...(data || []));
    from += (data || []).length;
    if (!data || !data.length) break;
    if (count != null ? from >= count : data.length < PAGE) break;
  }
  return { rows: out, complete: count == null || out.length >= count };
}

// ترتيب حتمي: الزمن، ثم الفاتورة قبل التسديد، ثم المعرّف.
// (المعرّفات من جدولين مختلفين فلا يصحّ خلطها في مقارنة واحدة)
export function cmpStatement(a, b){
  const t = new Date(a.d) - new Date(b.d);
  if (t) return t;
  if (a.src !== b.src) return a.src === 'inv' ? -1 : 1;
  return (a.id || 0) - (b.id || 0);
}

/* مصدر واحد للحقيقة: يبني حركات العميل مرتّبة، مع الرصيد بعد كل حركة
   والإجماليات والرصيد النهائي. تستخدمه الشاشة والطباعة معاً، فلا تختلفان أبداً. */
export function buildStatement(invRows, payRows){
  const rows = [
    ...(invRows || []).map(r => {
      const voided = Boolean(r.voided_at);
      return {
        src: 'inv', id: r.id, d: r.created_at, voided, edited: Boolean(r.edited_at),
        type: voided ? 'void' : (r.kind === 'disbursement' ? 'settlement' : 'inv'),
        title: (r.kind === 'disbursement' ? 'فاتورة سداد' : 'فاتورة دين') + ' #' + r.id + (voided ? ' (ملغاة)' : ''),
        note: voided && r.void_reason
          ? (r.note ? r.note + ' — سبب الإلغاء: ' + r.void_reason : 'سبب الإلغاء: ' + r.void_reason)
          : r.note,
        by: r.profiles?.name,
        rawAmt: Number(r.total) || 0,
        debit: voided || r.kind === 'disbursement' ? 0 : Number(r.total) || 0,
        credit: voided || r.kind !== 'disbursement' ? 0 : Number(r.total) || 0
      };
    }),
    ...(payRows || []).map(r => ({
      src: 'pay', id: r.id, d: r.created_at, voided: Boolean(r.voided_at), edited: Boolean(r.edited_at),
      type: r.voided_at ? 'void' : 'pay',
      title: 'إيصال قبض #' + r.id + (r.voided_at ? ' (ملغى)' : ''),
      note: r.voided_at && r.void_reason ? (r.note ? r.note + ' — سبب الإلغاء: ' + r.void_reason : 'سبب الإلغاء: ' + r.void_reason) : r.note,
      by: r.profiles?.name, rawAmt: Number(r.amount) || 0, debit: 0, credit: r.voided_at ? 0 : (Number(r.amount) || 0)
    }))
  ].sort(cmpStatement);

  let running = 0, totalDebit = 0, totalCredit = 0;
  for (const r of rows){
    r.balance = Math.round((running + r.debit - r.credit) * 100) / 100;
    running = r.balance;
    if (!r.voided){ totalDebit += r.debit; totalCredit += r.credit; }
  }
  return { rows, totalDebit: Math.round(totalDebit*100)/100, totalCredit: Math.round(totalCredit*100)/100, finalBalance: running };
}

export const txSeq = {};   // رقم أحدث طلب لكل عميل: الرد الأقدم لا يستبدل كشفاً أحدث
// لا منع تكرار هنا عمداً: تحديث يصل أثناء تحميل الكشف يجب أن يُجلب من جديد،
// وtxSeq وحده يكفي لتجاهل الرد الأقدم إن وصل بعد الأحدث.
export async function loadTx(id){
  const key = String(id);
  const seq = txSeq[key] = (txSeq[key] || 0) + 1;
  try {
    const [i, y] = await Promise.all([
      fetchAll('invoices', TX_INV, id),
      fetchAll('payments', TX_PAY, id)
    ]);
    if (txSeq[key] !== seq) return;
    if (!i.complete || !y.complete) toast('كشف الحساب أطول من الحد المسموح — قد ينقص جزء من الحركات', false);
    TX[String(id)] = { st: buildStatement(i.rows, y.rows), inv: i.rows, pay: y.rows };
  } catch (e){
    if (txSeq[key] !== seq) return;
    toast('تعذّر تحميل كشف الحساب: ' + (e.message || e), false);
    // أوقف هيكل التحميل إن لم يكن عندنا كشف سابق نعرضه
    if (!TX[key] && String(S.detailCustomerId) === key)
      $('#customer-tx').innerHTML = '<div class="empty">تعذّر تحميل كشف الحساب. تحقق من الإنترنت ثم أعد المحاولة.</div>';
    return;
  }
  if (String(S.detailCustomerId) === String(id)) renderCustomerDetail(id);
}
export function openCustomer(id){
  if (S.txShown) delete S.txShown[id];   // حد العرض يعود إلى 60 عند فتح ملف العميل
  history.pushState({ screen: 'customer' }, '');
  S.detailCustomerId = id;
  renderCustomerDetail(id);
  goTo('customer');
  loadTx(id);
}
