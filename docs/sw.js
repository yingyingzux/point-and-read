// Saves the app on the device, so that it opens without internet and may use several processor cores.
// An update fetches only files whose contents changed, checks each one, and is used only once all of them are there.
// A page that is already open keeps the version it was opened with; the next opening gets the new one.
// The build fills in: V, the version; FILES, a fingerprint of every file; LATER, files fetched only on devices that need them; MODELS, the big files.
const V = '23', FILES = {"./": "344b03b6796a42cae561", "app.js": "28ea7feb7ebc142236f7", "app.webmanifest": "01a6bb38dd657eb4e7a4", "icon.png": "64b0ab37c58d66e09b43", "lib/mp/vision_bundle.mjs": "e77f281f9619150d9370", "lib/mp/vision_wasm_internal.js": "9440cf0cc0cea21800e3", "lib/mp/vision_wasm_internal.wasm": "f82a8e6c05e08a44cc9f", "lib/ort-wasm-simd-threaded.wasm": "86e907409c5a79b7475b", "lib/ort-wasm-simd.wasm": "f533b5f21790563d7556", "lib/ort.wasm.min.js": "90533a3fd7006df7f897", "lib/phonemizer.js": "3b0051a2e217af710313", "lib/pinyin-pro.js": "a488173470768ace074c", "lib/say.js": "79c26598f3dd9a86e996", "lib/words.js": "c1ace3515d8245adf6d1", "models/hand_bin-0.bin": "fbc2a30080c3c557093b", "models/manifest.json": "5b267a0d6e67830fc372", "ocr.js": "e5773630f7e74a1c64e9", "samples/page-en.jpg": "44f411e6209cd25b2096", "samples/page-zh.jpg": "a1d9a3d9e22755e170a2", "track.js": "d3d0d02c84f76a7deefb", "tts.js": "18bb9df04ad074817b5c", "watch.js": "4477f8bd2d6e7769ac14", "worker.js": "9a00aedf6398581f863b"}, LATER = ["lib/ort-wasm-simd.wasm"], MODELS = {"det.ort": {"models/det_ort-0.bin": "30acfc4e21f2a23669d0"}, "dict.txt": {"models/dict_txt-0.bin": "9dfc80c50b6cb07399a4"}, "duo.onnx": {"models/duo_onnx-0.bin": "aa7d3d99eabff69a1dad", "models/duo_onnx-1.bin": "c2824059f4b41194ac7b"}, "duo.txt": {"models/duo_txt-0.bin": "77fee8e5e5dd96b35471"}, "kit.bin": {"models/kit_bin-0.bin": "ae9a2bc901bfd2ca906e"}, "kit.onnx": {"models/kit_onnx-0.bin": "f3c90bb235897eb4856b", "models/kit_onnx-1.bin": "dc65b02448ea177bc1a0"}, "kit.txt": {"models/kit_txt-0.bin": "934a4188addc7665dd34"}, "rec.onnx": {"models/rec_onnx-0.bin": "d253c3cbee6e507828a5"}, "voc16.onnx": {"models/voc16_onnx-0.bin": "cc862afec49f81994725", "models/voc16_onnx-1.bin": "a05fc8a7aee85d318f12"}};
const STORE = 'point-and-read-files', BIG = 'point-and-read-models-1', OLD = /^point-and-read-v\d/; // OLD: how versions up to 21 saved their files
const at = p => new URL(p, self.registration.scope).href, kept = sha => at('.saved/' + sha), note = n => at('.saved/version-' + n);
const print = async buf => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 20);
const CORES = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' }; // several processor cores need these
const pack = (buf, r) => new Response(buf, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream', ...CORES } });
const recall = async (store, name) => { const r = await store.match(note(name)); return r ? r.json() : null; };
const keep = (store, name, what) => store.put(note(name), new Response(JSON.stringify(what)));

// Fetches one file and accepts only the right contents: the website may be halfway through its own update.
async function fetchRight(p, sha) {
  for (const cache of ['no-cache', 'reload']) {
    const r = await fetch(at(p), { cache }); if (!r.ok) throw new Error(p + ' ' + r.status);
    const buf = await r.arrayBuffer(); if (await print(buf) === sha) return pack(buf, r);
  }
  throw new Error(p + ' is not the expected file');
}
// Versions up to 21: take over what they saved, so that nothing is fetched twice, and so that a page still open keeps its own files.
async function takeOver(store) {
  const files = {};
  for (const name of await caches.keys()) if (OLD.test(name)) {
    const c = await caches.open(name);
    for (const q of await c.keys()) if (q.url.startsWith(at('./'))) {
      const r = await c.match(q); if (!r) continue; const buf = await r.arrayBuffer(), sha = await print(buf); files[q.url.slice(at('./').length) || './'] = sha;
      if (!await store.match(kept(sha))) await store.put(kept(sha), pack(buf, r));
    }
  }
  if (!Object.keys(files).length) return false;
  const models = {}, list = files['models/manifest.json'] && await store.match(kept(files['models/manifest.json'])); // which big files that version used
  try { if (list) for (const [name, m] of Object.entries(await list.json())) models[name] = Object.fromEntries(m.parts.map(p => [p, ''])); } catch (e) { }
  await keep(store, 'old', { files, models }); return true;
}
async function fill(store) { for (const [p, sha] of Object.entries(FILES)) if (!LATER.includes(p) && !await store.match(kept(sha))) await store.put(kept(sha), await fetchRight(p, sha)); }
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const store = await caches.open(STORE), now = await recall(store, 'now');
    const old = await takeOver(store);
    await fill(store);
    // A big file that was replaced: fetch the new one now, but only on a device that has the one before.
    const before = await recall(store, old ? 'old' : now ? now.is : 'old');
    if (before && before.models) {
      const big = await caches.open(BIG), has = async name => { for (const p of Object.keys(before.models[name])) if (await big.match(at(p))) return true; return false; };
      let all = true; for (const name of Object.keys(before.models)) all = all && (name === 'hand.bin' || await has(name));
      for (const [name, parts] of Object.entries(MODELS)) {
        if (before.models[name] ? await has(name) : all) for // a new kind of file: only for a device that has everything else
          (const [p, sha] of Object.entries(parts)) if (!await big.match(at(p))) { const r = await fetchRight(p, sha), h = new Headers(r.headers); h.set('X-Right', sha); await big.put(at(p), new Response(r.body, { headers: h })); }
      }
    }
    await keep(store, V, { files: FILES, models: MODELS });
  })());
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  const store = await caches.open(STORE), now = await recall(store, 'now');
  const legacy = []; for (const name of await caches.keys()) if (OLD.test(name)) { const c = await caches.open(name); if ((await c.keys()).every(q => q.url.startsWith(at('./')))) legacy.push([name, (await c.keys()).length]); }
  const before = [...new Set([legacy.some(l => l[1]) && 'old', now && now.is, ...(now ? now.before : [])])].filter(n => n && n !== V).slice(0, 2); // versions that a page may still have open
  await keep(store, 'now', { is: V, before }); known.clear();
  if (self.registration.installing || self.registration.waiting) return self.clients.claim(); // the next version is arriving: it tidies up
  // Keep this version and the two before, nothing older.
  const stay = new Set([note('now'), note(V), ...before.map(note)]), parts = new Set();
  for (const n of [V, ...before]) { const t = await recall(store, n); if (!t) continue; for (const sha of Object.values(t.files)) stay.add(kept(sha)); for (const m of Object.values(t.models || {})) for (const p of Object.keys(m)) parts.add(at(p)); }
  for (const q of await store.keys()) if (q.url.startsWith(at('.saved/')) && !stay.has(q.url)) await store.delete(q);
  const big = await caches.open(BIG); for (const q of await big.keys()) if (q.url.startsWith(at('models/')) && !parts.has(q.url)) await big.delete(q);
  for (const [name] of legacy) await caches.delete(name);
  await self.clients.claim();
})()));

const ONE = /^(lib\/(ort.*\.wasm$|mp\/)|models\/.*\.bin$)/; // the same in every version (the build makes sure)
let filled = false; const known = new Map(); // the file lists of other versions, read once
async function listOf(store, name) { if (name === V) return FILES; if (!known.has(name)) { const t = name && await recall(store, name); known.set(name, t && t.files); } return known.get(name); }
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || !u.href.startsWith(at('./'))) return;
  const own = u.href.split(/[?#]/)[0].slice(at('./').length), p = own === '' || own === 'index.html' ? './' : own;
  // Now and then: is everything still there? A file that got lost is fetched again.
  if (e.request.mode === 'navigate' && !filled) { filled = true; e.waitUntil(caches.open(STORE).then(async s => { if (await recall(s, V)) await fill(s); }).catch(() => { filled = false; })); }
  e.respondWith((async () => {
    let r = null, store = null;
    try {
      store = await caches.open(STORE); let files = FILES;
      if (e.request.mode !== 'navigate') { // a page asks for its own version by ?v=; pages up to version 21 do not say
        const v = u.searchParams.get('v'); if (v) files = v !== V && await listOf(store, v) || FILES;
        else { const now = await recall(store, 'now'), old = !ONE.test(p) && now && now.before.includes('old') && await listOf(store, 'old'); if (old && old[p]) files = old; }
      }
      if (files[p]) r = await store.match(kept(files[p]));
      if (!r && FILES[p] && files === FILES) { r = await fetchRight(p, FILES[p]); await store.put(kept(FILES[p]), r.clone()); }
    } catch (err) { }
    r = r || await fetch(e.request);
    if (r.headers.get('Cross-Origin-Embedder-Policy') === 'require-corp' && r.headers.get('Cross-Origin-Resource-Policy')) return r; // a saved file goes out as it is
    const h = new Headers(r.headers); for (const k in CORES) h.set(k, CORES[k]);
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
  })());
});
