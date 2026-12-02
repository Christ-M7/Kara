/*
  Service Worker کارا (دلتا ۳.۰-۵) — تجربه PWA آفلاین
  استراتژی‌ها:
  - ناوبری صفحات (documents): شبکه‌محور؛ در قطعی شبکه → صفحه آفلاین فارسی
  - استاتیک‌های same-origin (_next/static، فونت‌ها، آیکون‌ها): کش‌محور با اضافه‌شدن تدریجی
  - مسیرهای API: هرگز کش نمی‌شوند (داده مالی باید تازه باشد)
  نسخه کش با هر انتشار باید bump شود.
*/
const VERSION = 'kara-v3.0.0'
const CORE_CACHE = `${VERSION}-core`
const RUNTIME_CACHE = `${VERSION}-runtime`
const OFFLINE_URL = '/offline.html'

const CORE_ASSETS = [OFFLINE_URL, '/icon.svg', '/logo.svg', '/manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CORE_CACHE).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // API هرگز کش نمی‌شود — داده مالی و نشست باید همیشه تازه باشد
  if (url.pathname.startsWith('/api/')) return

  // ناوبری صفحات — شبکه‌محور با فالبک آفلاین
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone()
          caches.open(RUNTIME_CACHE).then((c) => c.put(request, copy)).catch(() => {})
          return res
        })
        .catch(() =>
          caches.match(request).then((hit) => hit ?? caches.match(OFFLINE_URL)).then((r) => r ?? new Response('آفلاین', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } })),
        ),
    )
    return
  }

  // استاتیک same-origin — کش‌محور با fallback شبکه
  const isStatic = url.pathname.startsWith('/_next/static') || /\.(svg|png|jpg|jpeg|webp|woff2?|css|js|webmanifest)$/.test(url.pathname)
  if (isStatic) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone()
              caches.open(RUNTIME_CACHE).then((c) => c.put(request, copy)).catch(() => {})
            }
            return res
          }),
      ),
    )
  }
})
