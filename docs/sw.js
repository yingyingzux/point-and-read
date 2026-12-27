// Saves the app on the device so it opens without internet, and lets it use several processor cores.
const NAME = 'point-and-read-v6', SMALL = ["./", "ocr.js", "app.js", "watch.js", "worker.js", "tts.js", "track.js", "models/hand_bin-0.bin", "models/manifest.json", "lib/pinyin-pro.js", "lib/phonemizer.js", "lib/ort.wasm.min.js", "lib/ort-wasm-simd-threaded.wasm", "lib/mp/vision_bundle.mjs", "lib/mp/vision_wasm_internal.wasm", "lib/mp/vision_wasm_internal.js", "samples/page-en.jpg", "samples/zh2.mp3", "samples/zh0.mp3", "samples/en3.mp3", "samples/en2.mp3", "samples/en1.mp3", "samples/zh3.mp3", "samples/zh1.mp3", "samples/page-zh.jpg", "samples/en0.mp3", "icon.png", "app.webmanifest"];
const key = u => new URL(u, self.registration.scope).pathname;
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(NAME).then(async c => { for (const f of SMALL) { const r = await fetch(f, { cache: 'no-cache' }); if (r.ok) await c.put(key(f), r); } })); });
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (/^point-and-read-v/.test(k) && k !== NAME) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(NAME), old = await c.match(u.pathname);
    const r = old || await fetch(e.request);
    const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
  })());
});
