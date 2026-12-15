import { S } from './state.js';
import { sb } from './db.js';
import { toast } from './ui.js';
import { $ } from './util.js';

export function isIOSHomeScreenRequired(){
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  return ios && !standalone;
}
export function pushSupported(){
  return window.isSecureContext && 'serviceWorker' in navigator &&
    'PushManager' in window && 'Notification' in window;
}
export async function refreshPushSettings(){
  if (S.pushBusy) return;
  const card = $('#push-settings'), button = $('#btn-push-toggle'), status = $('#push-status');
  if (!card || !button || !status) return;
  card.classList.toggle('hidden', !S.admin);
  if (!S.admin) return;
  button.disabled = false;
  if (isIOSHomeScreenRequired()){
    status.textContent = 'على iPhone أو iPad، أضف التطبيق إلى الشاشة الرئيسية أولًا.';
    button.disabled = true;
    return;
  }
  if (!pushSupported()){
    status.textContent = 'هذا المتصفح أو الاتصال لا يدعم Web Push؛ يلزم HTTPS ومتصفح يدعم الإشعارات.';
    button.disabled = true;
    return;
  }
  if (Notification.permission === 'denied'){
    status.textContent = 'إذن الإشعارات مرفوض. غيّر الإذن من إعدادات المتصفح لهذا الموقع.';
    button.disabled = true;
    return;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription){
      const { error: rpcError } = await sb.rpc('has_push_subscription', { p_endpoint: '' });
      if (rpcError) throw rpcError;
      const { data, error } = await sb.functions.invoke('push-notify', { body: { action: 'public_key' } });
      if (error || !data?.publicKey) throw new Error('خدمة الإشعارات غير مهيأة على الخادم');
      S.pushVapidPublicKey = data.publicKey;
      status.textContent = 'يمكنك تفعيل إشعارات المتجر على هذا الجهاز.';
      button.textContent = 'تفعيل الإشعارات';
      return;
    }
    S.pushVapidPublicKey = null;
    const { data: active, error } = await sb.rpc('has_push_subscription', { p_endpoint: subscription.endpoint });
    if (error) throw error;
    status.textContent = active ? 'هذا الجهاز مسجّل لاستقبال إشعارات المدير.' : 'يوجد اشتراك محلي غير مربوط بهذا الحساب.';
    button.textContent = active ? 'إيقاف الإشعارات على هذا الجهاز' : 'تفعيل الإشعارات لهذا الحساب';
  } catch {
    S.pushVapidPublicKey = null;
    status.textContent = 'خدمة الإشعارات غير مهيأة أو تعذر الوصول إليها؛ لن يُطلب إذن المتصفح قبل جاهزية الخادم.';
    button.textContent = 'غير متاح قبل الإعداد';
    button.disabled = true;
  }
}
export function vapidKeyBytes(base64Url){
  const padding = '='.repeat((4 - base64Url.length % 4) % 4);
  const binary = atob((base64Url + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
$('#btn-push-toggle').addEventListener('click', async () => {
  const button = $('#btn-push-toggle');
  if (!S.admin || !pushSupported()) return;
  if (isIOSHomeScreenRequired()) return toast('أضف التطبيق إلى الشاشة الرئيسية أولًا على iPhone أو iPad', false);
  S.pushBusy = true; button.disabled = true;
  const oldLabel = button.textContent;
  button.textContent = 'جارٍ تحديث الإعداد…';
  try {
    // اطلب الإذن مباشرة من ضغطة المستخدم، قبل أي انتظار شبكي، خصوصًا على iOS.
    if (Notification.permission === 'default'){
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('لم يُمنح إذن الإشعارات');
    }
    if (Notification.permission !== 'granted') throw new Error('إذن الإشعارات غير متاح');
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (subscription){
      const { data: active, error: statusError } = await sb.rpc('has_push_subscription', { p_endpoint: subscription.endpoint });
      if (statusError) throw statusError;
      if (active){
        const { error: deleteError } = await sb.rpc('delete_push_subscription', { p_endpoint: subscription.endpoint });
        if (deleteError) throw deleteError;
        await subscription.unsubscribe();
        toast('تم إيقاف إشعارات هذا الجهاز');
        return;
      }
    }
    if (!subscription){
      if (!S.pushVapidPublicKey) throw new Error('خدمة الإشعارات غير مهيأة على الخادم بعد');
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidKeyBytes(S.pushVapidPublicKey)
      });
    }
    const details = subscription.toJSON();
    if (!details.endpoint || !details.keys?.p256dh || !details.keys?.auth) throw new Error('بيانات اشتراك المتصفح غير مكتملة');
    const { error: saveError } = await sb.rpc('save_push_subscription', {
      p_endpoint: details.endpoint,
      p_p256dh: details.keys.p256dh,
      p_auth: details.keys.auth
    });
    if (saveError){
      await subscription.unsubscribe();
      throw saveError;
    }
    toast('تم تفعيل إشعارات المدير على هذا الجهاز');
  } catch (error){
    const message = error instanceof Error ? error.message : 'خطأ غير معروف';
    toast('تعذر تحديث الإشعارات: ' + message, false);
  } finally {
    S.pushBusy = false;
    button.textContent = oldLabel;
    await refreshPushSettings();
  }
});
export async function pushUnlink(){
  try {
    if (!S.admin || !pushSupported()) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await sb.rpc('delete_push_subscription', { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  } catch { /* لا نمنع الخروج */ }
}
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'push-resync' && S.admin) { S.pushInit = false; refreshPushSettings(); } });
