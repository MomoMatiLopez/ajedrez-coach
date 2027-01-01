// Guarda la app completa para usarla sin conexión.
// Al cambiar cualquier archivo, sube este número para que los celulares se actualicen.
const CACHE = 'ajedrez-coach-v11';
const FILES = [
  './', 'index.html', 'style.css', 'app.js', 'coach.js', 'review.js', 'practice.js', 'stats.js', 'training.js', 'import.js', 'endings.js', 'plan.js', 'openings.js', 'repertoire.js', 'data/openings.txt', 'data/puzzles.txt', 'data/counter.txt', 'engine.js', 'manifest.webmanifest',
  'vendor/chess.js', 'vendor/stockfish-19-lite-single.js', 'vendor/stockfish-19-lite-single.wasm',
  'icons/icon-192.png', 'icons/icon-512.png',
  ...['w', 'b'].flatMap(c => [...'KQRBNP'].map(p => `pieces/${c}${p}.svg`)),
];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('ajedrez-coach-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r ?? fetch(e.request)));
});
