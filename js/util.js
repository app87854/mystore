export const SUPABASE_URL = 'https://xnadkvsvdcksbusvobnk.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_bIQuyBrBDrE8SdX-W8iP4g_PvPuz_us';
export const STORE_NAME   = 'سجل الديون';
export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
export const fmt = n => new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(n) || 0);
export const num = s => Number(String(s ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/٫/g, '.').replace(/[٬,\s]/g, ''));
export const dt = d => new Date(d).toLocaleString('ar', { dateStyle:'short', timeStyle:'short' });
export const coll = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });
// مهلة طلب آمنة: AbortSignal.timeout غير موجود في المتصفحات القديمة (iOS قبل 16)،
// فنرجع إلى AbortController مع مؤقّت حتى لا يتعطل التحميل كله.
export const timeoutSignal = ms => {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
};
