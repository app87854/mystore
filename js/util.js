export const SUPABASE_URL = 'https://xnadkvsvdcksbusvobnk.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_bIQuyBrBDrE8SdX-W8iP4g_PvPuz_us';
export const STORE_NAME   = 'سجل الديون';
export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
// دالة لغوية لكلمة «دينار» بعد كل مبلغ معروض (دالة مركزية واحدة لكل الشاشات والصور والرسائل).
// القاعدة بحسب الجزء الصحيح وآخر رقمين منه: 0 و1 دينار، و2 وحدها ديناران، و3-10 دنانير،
// و11-99 دينارًا، و100 فأكثر بحسب آخر رقمين (100 دينار، 101 دينار، 102 دينار، 105 دنانير، 111 دينارًا).
// بعد «بمبلغ/بقيمة» يكون المثنى مجرورًا: «دينارين» (وسيط oblique).
// الكسور لا تغيّر الصيغة إلا مع 2 فتصبح «دينار» (2.5 دينار لا ديناران)، و0.5 دينار.
// يُقرَّب المبلغ لخانتين عشريتين قبل الحكم حتى تطابق الصيغة الرقم المعروض.
export const dinarWord = (n, oblique = false) => {
  const v = Math.round(Math.abs(Number(n) || 0) * 100) / 100;
  const int = Math.floor(v);
  const r = int % 100;
  const hasFrac = v % 1 !== 0;
  if (hasFrac) return 'دينار';
  if (v === 2) return oblique ? 'دينارين' : 'ديناران';
  if (r === 2) return 'دينار';
  if (r >= 3 && r <= 10) return 'دنانير';
  if (r >= 11 && r <= 99) return 'دينارًا';
  return 'دينار';
};
export const fmt = (n, { oblique = false } = {}) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ' + dinarWord(n, oblique);
export const num = s => Number(String(s ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/٫/g, '.').replace(/[٬,\s]/g, ''));
export const dt = d => new Date(d).toLocaleString('ar', { dateStyle:'short', timeStyle:'short', hourCycle:'h23' });
export const coll = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });
// مهلة طلب آمنة: AbortSignal.timeout غير موجود في المتصفحات القديمة (iOS قبل 16)،
// فنرجع إلى AbortController مع مؤقّت حتى لا يتعطل التحميل كله.
export const timeoutSignal = ms => {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
};
