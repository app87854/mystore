// نقطة الدخول: تستورد الوحدات (ترتيبها يحدد ترتيب تنفيذ ربط الأحداث) وتبدأ التطبيق
import { STORE_NAME } from './js/util.js';
import './js/state.js';
import './js/db.js';
import './js/ui.js';
import './js/push.js';
import './js/auth.js';
import './js/data.js';
import './js/render.js';
import './js/images.js';
import './js/custlink.js';
import './js/actions.js';
import './js/users.js';

if ('serviceWorker' in navigator) {
  /* تحديث تلقائي: عند تفعيل نسخة جديدة يعاد التحميل مرة واحدة لتصل الواجهة الجديدة فورًا */
  let reloaded = false;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || !hadController) return; reloaded = true; location.reload();
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .then(reg => {
      reg.update();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => {}));
}

document.title = STORE_NAME;
