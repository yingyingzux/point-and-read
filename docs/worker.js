// Runs the heavy work off the screen thread. One copy reads text, another speaks.
'use strict';
importScripts('lib/ort.wasm.min.js', 'lib/words.js', 'ocr.js', 'tts.js');
let base, manifest, threads = 1, opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
const engines = {}; let reader = null;

async function load(name) {
  const m = manifest[name]; const out = new Uint8Array(m.size); let at = 0, cache = null;
  try { cache = await caches.open('point-and-read-models-1'); } catch (e) { }
  for (const p of m.parts) {
    const url = base + p; let r = null, hit = false;
    try { r = cache && await cache.match(url); hit = !!r; } catch (e) { }
    if (!r) { r = await fetch(url); if (!r.ok) throw new Error('Could not download ' + p + ' (' + r.status + ')'); }
    const buf = new Uint8Array(await r.arrayBuffer());
    if (cache && !hit) try { await cache.put(url, new Response(buf)); } catch (e) { cache = null; }
    out.set(buf, at); at += buf.length;
    postMessage({ progress: name, done: at, size: m.size });
  }
  return out.buffer;
}
// Frees the space of files from older versions (only this app's own model files).
async function tidy() {
  try {
    const cache = await caches.open('point-and-read-models-1'), now = new Set(Object.values(manifest).flatMap(m => m.parts.map(p => new URL(base + p, location.href).href))), mine = new URL(base + 'models/', location.href).href;
    for (const q of await cache.keys()) if (q.url.startsWith(mine) && q.url.endsWith('.bin') && !now.has(q.url)) await cache.delete(q);
  } catch (e) { }
}
const env = { load, opts, phonemize: (...a) => { if (!self.phonemize) importScripts('lib/phonemizer.js'); return self.phonemize(...a); }, get PP() { if (!self.pinyinPro) importScripts('lib/pinyin-pro.js'); return self.pinyinPro; } };
const make = {
  duo: () => TTS.matcha(env, { tokens: 'duo.txt', model: 'duo.onnx', vocoder: 'voc16.onnx', rate: 16000, fix: 1, pace: 1.05, noise: 0 }),
  kit: () => TTS.kitten(env, { tokens: 'kit.txt', model: 'kit.onnx', style: 'kit.bin', speed: 0.85 })
};
const SLOW = 1.12; // slightly slower than normal speech

const jobs = {
  init(m) {
    base = m.base; manifest = m.manifest;
    threads = self.crossOriginIsolated ? Math.min(3, navigator.hardwareConcurrency || 1) : 1;
    ort.env.wasm.numThreads = threads; ort.env.wasm.wasmPaths = base + 'lib/'; ort.env.logLevel = 'error'; env.ort = ort;
    tidy();
    return { threads };
  },
  async reader() { const t = performance.now(); reader = reader || await OCR.create({ ort, load, opts }); return { ms: performance.now() - t }; },
  async read(m) {
    const img = { data: new Uint8ClampedArray(m.buf), width: m.width, height: m.height };
    const r = await reader.read(img, m.side || 960);
    return { sentences: OCR.sentences(r.lines, m.width, m.height), lines: r.lines.length, pinyin: r.skipped, ms: r.ms };
  },
  async voice(m) { const t = performance.now(); if (!engines[m.name]) engines[m.name] = await make[m.name](); return { ms: performance.now() - t }; },
  async speak(m) {
    const e = engines[m.name], t = performance.now(), pcm = await e.speak(m.text, m.lang, m.slow || SLOW);
    return { pcm, rate: e.rate, ms: performance.now() - t, sec: pcm.length / e.rate };
  }
};
let chain = Promise.resolve();
onmessage = ({ data: m }) => { chain = chain.then(async () => { try { const r = await jobs[m.job](m); postMessage({ id: m.id, ok: r }, r && r.pcm ? [r.pcm.buffer] : []); } catch (e) { postMessage({ id: m.id, error: String(e && e.message || e) }); } }); };
addEventListener('unhandledrejection', e => postMessage({ note: String(e.reason && e.reason.message || e.reason) }));
