// 앱 파일을 모두 캐시해 오프라인에서도 열리게 한다. 파일을 고치면 VERSION을 올릴 것.
const VERSION = 'gak2-v41';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'src/app.js', 'src/calc.js', 'src/model.js', 'src/capture.js', 'src/photos.js', 'src/zip.js', 'src/store.js',
  'src/xlsx.js', 'src/style.css', 'icons/icon-192.png', 'icons/kakaotalk.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('gak2-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
