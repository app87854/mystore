// عامل خدمة نسخة React. اسم الكاش مشتق من مسار الأساس (VITE_BASE) حتى لا
// تتشارك نسخة المعاينة (`/mystore-react/`) والنسخة المنشورة (`/mystore/`)
// أو عامل الخدمة القديم (`mystore-shell-*`) أي ملفات مخزّنة.
// رقم الإصدار يولّد وقت البناء ويحقن في هذا الملف من إعداد Vite، فيتغير
// ملف عامل الخدمة مع كل نشر ويعمل التحديث التلقائي دون رفع يدوي يُنسى.
const CACHE_VERSION = 'ff0756d2-myac33kc'.startsWith('__') ? 'dev' : 'ff0756d2-myac33kc';
const BASE_URL = new URL('./', self.location.href);
const BASE_PATH = BASE_URL.pathname.endsWith('/') ? BASE_URL.pathname : `${BASE_URL.pathname}/`;
const CACHE_PREFIX = `mystore-react-${BASE_PATH.replace(/[^a-zA-Z0-9]+/g, '_')}-`;
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

const INDEX_URL = new URL('index.html', BASE_URL).href;
const SHELL_URLS = [
  new URL('./', BASE_URL).href,
  INDEX_URL,
  new URL('manifest.webmanifest', BASE_URL).href,
  new URL('assets/icon-192.png', BASE_URL).href,
  new URL('assets/icon-512.png', BASE_URL).href,
  new URL('assets/icon-maskable-192.png', BASE_URL).href,
  new URL('assets/icon-maskable-512.png', BASE_URL).href,
];

const isInScope = (url) => url.origin === BASE_URL.origin && url.pathname.startsWith(BASE_PATH);

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.allSettled(
    SHELL_URLS.map((url) => cache.add(new Request(url, { cache: 'reload' }))),
  );
  // أول زيارة قد تسبق سيطرة العامل؛ نخزّن أيضًا الملفات المجزّأة (hashed) التي
  // يشير إليها index.html حتى يعمل التطبيق دون اتصال من أول تحميل ناجح.
  try {
    const res = await fetch(INDEX_URL, { cache: 'reload' });
    if (!res.ok) return;
    const html = await res.text();
    await cache.put(
      INDEX_URL,
      new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    );
    const assets = new Set();
    const attrRe = /(?:src|href)=["']([^"']+)["']/g;
    let match = attrRe.exec(html);
    while (match) {
      const raw = match[1];
      if (raw && !raw.startsWith('data:')) {
        try {
          const assetUrl = new URL(raw, BASE_URL);
          if (isInScope(assetUrl) && assetUrl.pathname.startsWith(`${BASE_PATH}assets/`)) {
            assets.add(assetUrl.href);
          }
        } catch {
          // رابط غير صالح في HTML؛ نتجاهله
        }
      }
      match = attrRe.exec(html);
    }
    await Promise.allSettled(
      [...assets].map((url) => cache.add(new Request(url, { cache: 'reload' }))),
    );
  } catch {
    // فشل تحضير القائمة لا يمنع التثبيت؛ التخزين المؤقت أثناء الطلب يكمله
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => {
              if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) return true;
              // عند الاستلام النهائي مكان النسخة الحالية (/mystore/) نحذف
              // كاشات عاملها القديم حتى لا تبقى ملفاتها أصلًا. في المعاينة
              // بمسار مختلف لا نمسها لأن النسخة الحية ما زالت تعمل بها.
              return BASE_PATH === '/mystore/' && key.startsWith('mystore-shell-');
            })
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// القراءة مقيدة بكاش هذا العامل وحده، لا caches.match العالمية التي تبحث
// في كل كاشات الأصل بترتيب إنشائها وقد ترجع ملفات النسخة القديمة.
const matchOwn = async (request) => {
  const cache = await caches.open(CACHE_NAME);
  return cache.match(request);
};

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }
  if (!payload || typeof payload !== 'object') payload = {};
  event.waitUntil(
    self.registration.showNotification(String(payload.title || 'سجل الديون').slice(0, 80), {
      body: String(payload.body || 'لديك تحديث جديد في المتجر.').slice(0, 180),
      icon: new URL('assets/icon-192.png', BASE_URL).href,
      dir: 'rtl',
      lang: 'ar',
      tag: String(payload.tag || 'mystore-update').slice(0, 64),
      renotify: false,
      data: { url: typeof payload.url === 'string' ? payload.url : './' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let target = BASE_URL;
  try {
    const rawUrl = event.notification.data && event.notification.data.url;
    const requested = new URL(typeof rawUrl === 'string' ? rawUrl : './', BASE_URL);
    if (isInScope(requested)) target = requested;
  } catch {
    // الصفحة الرئيسية
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = windows.find((client) => {
        try {
          return isInScope(new URL(client.url));
        } catch {
          return false;
        }
      });
      if (!existing) return self.clients.openWindow(target.href);
      try {
        await existing.focus();
      } catch {
        // تجاهل
      }
      if (target.href !== BASE_URL.href && existing.url !== target.href) {
        try {
          await existing.navigate(target.href);
        } catch {
          // تجاهل
        }
      }
      return undefined;
    })(),
  );
});

// المتصفح بدّل اشتراك الدفع: نُنبّه الصفحة لتعيد المزامنة
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => clients.forEach((client) => client.postMessage({ type: 'push-resync' }))),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // لا نخزن طلبات Supabase أو أي بيانات مالية، ولا نتدخل خارج نطاق هذه النسخة
  if (request.method !== 'GET' || !isInScope(url)) return;
  if (url.pathname === `${BASE_PATH}sw.js`) return;
  // صفحة كشف العميل بالرابط السري لا تُخزَّن أبدًا
  if (url.pathname.endsWith('/statement.html')) return;

  const store = (response) => {
    if (response.ok && response.status === 200 && response.type === 'basic') {
      const copy = response.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
    }
    return response;
  };

  // ملفات Vite المجزّأة تحت /assets/ ثابتة المحتوى: الكاش أولاً
  if (url.pathname.startsWith(`${BASE_PATH}assets/`)) {
    event.respondWith(
      matchOwn(request).then(
        (cached) =>
          cached ||
          fetch(request)
            .then(store)
            .catch(() => Response.error()),
      ),
    );
    return;
  }

  // الصفحات وبقية الملفات: الشبكة أولاً (تصل التحديثات فورًا) والكاش احتياطًا دون اتصال
  const fallback = () => matchOwn(request).then((cached) => cached || matchOwn(INDEX_URL));
  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response.ok) return store(response);
        return matchOwn(request).then((cached) => cached || response);
      })
      .catch(() =>
        fallback().then((cached) => {
          return cached || Response.error();
        }),
      ),
  );
});
