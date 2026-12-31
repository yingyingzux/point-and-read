// Runs the heavy work off the screen thread. One copy reads text, another speaks.
'use strict';
// The library asks for up to 4 GB of shared memory at once. Safari sets all of that aside, and an iPad with 4 GB refuses.
// So ask here for what the work needs, then for less. If even that is refused, work with one core and ordinary memory.
let heap = null, room = 0;
const Memory = WebAssembly.Memory;
WebAssembly.Memory = function (d) { return d.shared && heap ? heap : heap = new Memory(d); };
WebAssembly.Memory.prototype = Memory.prototype;
async function makeRoom(sizes) {
  if (heap || threads < 2) return;
  for (const mb of sizes) try { heap = new Memory({ initial: 256, maximum: mb * 16, shared: true }); room = mb; return; } catch (e) { }
  threads = ort.env.wasm.numThreads = 1;
  // This core file is not part of the normal download, so keep it for use without internet.
  if (spare) try { const url = base + 'lib/ort-wasm-simd.wasm', c = await caches.open('point-and-read-files'), k = base + '.saved/' + spare; if (!await c.match(k)) { const r = await fetch(url), buf = await r.arrayBuffer(); if (r.ok && await right(buf, spare)) await c.put(k, new Response(buf, { headers: { 'Content-Type': 'application/wasm' } })); } } catch (e) { }
}
const V = location.search; // this page's version, see sw.js
importScripts('lib/ort.wasm.min.js' + V, 'lib/words.js' + V, 'ocr.js' + V, 'tts.js' + V);
let spare, base, manifest, threads = 1, opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
const engines = {}; let reader = null;

const right = async (bytes, sha) => !sha || !self.crypto || !crypto.subtle || [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('').startsWith(sha);
// A file is saved only when its contents are right, and a damaged saved one is fetched again.
async function load(name) {
  const m = manifest[name]; const out = new Uint8Array(m.size); let at = 0, cache = null;
  try { cache = await caches.open('point-and-read-models-1'); } catch (e) { }
  for (let i = 0; i < m.parts.length; i++) {
    const p = m.parts[i], sha = m.sha && m.sha[i], url = base + p, start = at; let done = false;
    try {
      const r = cache && await cache.match(url);
      if (r) {
        const buf = new Uint8Array(await r.arrayBuffer()), known = r.headers.get('X-Right') === sha;
        if (start + buf.length <= m.size && (known || await right(buf, sha))) { out.set(buf, start); at = start + buf.length; done = true; if (!known && sha) await cache.put(url, new Response(buf, { headers: { 'X-Right': sha } })); }
        else await cache.delete(url);
      }
    } catch (e) { }
    for (let go = 0; !done; go++) {
      const r = await fetch(url, go ? { cache: 'reload' } : {}); if (!r.ok) throw new Error('Could not download ' + p + ' (' + r.status + ')');
      at = start; let told = performance.now(), fits = true;
      if (!r.body) { const buf = new Uint8Array(await r.arrayBuffer()); fits = at + buf.length <= m.size; if (fits) { out.set(buf, at); at += buf.length; } }
      else for (const rd = r.body.getReader(); ;) { // piece by piece, so the number on the screen keeps moving
        const { done: end, value } = await rd.read(); if (end) break; if (at + value.length > m.size) { fits = false; rd.cancel(); break; } out.set(value, at); at += value.length;
        if (performance.now() - told > 250) { told = performance.now(); postMessage({ progress: name, done: at, size: m.size }); }
      }
      done = fits && await right(out.subarray(start, at), sha); if (!done && go) throw new Error('Could not download ' + p + ' (not the expected file)');
      if (done && cache) try { await cache.put(url, new Response(out.subarray(start, at), { headers: { 'X-Right': sha || '' } })); } catch (e) { cache = null; }
    }
    postMessage({ progress: name, done: at, size: m.size });
  }
  if (at !== m.size) throw new Error('Could not download ' + name + ' (cut short)');
  return out.buffer;
}
// Frees the space of files from older versions (only this app's own model files).
async function tidy() {
  try {
    const cache = await caches.open('point-and-read-models-1'), now = new Set(Object.values(manifest).flatMap(m => m.parts.map(p => new URL(base + p, location.href).href))), mine = new URL(base + 'models/', location.href).href;
    for (const q of await cache.keys()) if (q.url.startsWith(mine) && q.url.endsWith('.bin') && !now.has(q.url)) await cache.delete(q);
  } catch (e) { }
}
// Voices keep one copy of their numbers instead of two: half the memory, same speed and sound.
const env = { load, opts: { ...opts, extra: { session: { disable_prepacking: '1' } } }, phonemize: (...a) => { if (!self.phonemize) importScripts('lib/phonemizer.js' + V); return self.phonemize(...a); }, get PP() { if (!self.pinyinPro) importScripts('lib/pinyin-pro.js' + V); return self.pinyinPro; } };
const make = {
  duo: () => TTS.matcha(env, { tokens: 'duo.txt', model: 'duo.onnx', vocoder: 'voc16.onnx', rate: 16000, fix: 1, pace: 1.05, noise: 0, groups: 1 }),
  kit: () => TTS.kitten(env, { tokens: 'kit.txt', model: 'kit.onnx', style: 'kit.bin', speed: 0.85 })
};
const SLOW = 1.12; // slightly slower than normal speech

const memory = () => ({ mb: heap ? Math.round(heap.buffer.byteLength / 1048576) : 0, room, threads });
const jobs = {
  init(m) {
    base = m.base; manifest = m.manifest; spare = m.spare;
    threads = self.crossOriginIsolated ? Math.min(2, navigator.hardwareConcurrency || 1) : 1; // a third core makes nothing faster here, only warmer
    ort.env.wasm.numThreads = threads; ort.env.wasm.wasmPaths = base + 'lib/'; ort.env.logLevel = 'error'; env.ort = ort;
    if (!spare) tidy(); // on a website sw.js does this
    return { threads };
  },
  memory,
  async reader() { const t = performance.now(); await makeRoom([384, 256]); reader = reader || await OCR.create({ ort, load, opts }); return { ms: performance.now() - t, ...memory() }; },
  async read(m) {
    const img = { data: new Uint8ClampedArray(m.buf), width: m.width, height: m.height };
    const tell = l => { if (l.conf > .75 && (/[\u3400-\u9fff]/.test(l.text) || /[A-Za-z]{2}/.test(l.text) && !/[à-ǿ]/i.test(l.text))) postMessage({ line: { cx: l.cx, cy: l.cy, w: l.w, h: l.h, ux: l.ux, uy: l.uy }, turn: m.turn }); };
    const r = await reader.read(img, m.side || 960, tell, async () => { await breath(); while (held && halted !== m.turn) await new Promise(ok => { go = ok; }); return halted === m.turn; },
      { hand: m.hand, aim: () => aim && aim.turn === m.turn ? aim : null, found: (s, p) => postMessage({ early: s, aim: p.id, turn: m.turn }) });
    if (r.stopped) return { stopped: true, ms: r.ms };
    return { sentences: OCR.sentences(r.lines, m.width, m.height, m.hand), lines: r.lines.length, pinyin: r.skipped, ms: r.ms, ...memory() };
  },
  // Does reading still work? Read one word drawn here. No drawing in this browser: nothing to say against it.
  async check() {
    let img; try { const c = new OffscreenCanvas(320, 128), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 320, 128); x.fillStyle = '#111'; x.font = '56px sans-serif'; x.fillText('HELLO', 60, 84); img = x.getImageData(0, 0, 320, 128); } catch (e) { return { well: true }; }
    const r = await reader.read(img, 320); return { well: r.lines.some(l => /[A-Z]{3}/i.test(l.text)) };
  },
  async voice(m) { const t = performance.now(); await makeRoom([768, 512]); if (!engines[m.name]) engines[m.name] = await make[m.name](); return { ms: performance.now() - t, ...memory() }; },
  async speak(m) {
    const e = engines[m.name], t = performance.now(), say = m.lang === 'en' ? TTS.aloud(m.text) : null, pcm = await e.speak(say ? say.t : m.text, m.lang, m.slow || SLOW);
    if (say && pcm.times) pcm.times = pcm.times.map(([w, s]) => [say.at[w] ?? w, s]); // back to the printed words
    return { pcm, times: pcm.times || null, rate: e.rate, ms: performance.now() - t, sec: pcm.length / e.rate, ...memory() };
  }
};
// A read can be called off: the page has been turned meanwhile. Between two lines the worker takes a breath, so that it can hear that.
// It can also be told to rest while a voice is made (the lines already read are kept), and where someone points.
let halted = null, held = false, go = null, aim = null; const pipe = new MessageChannel(), waiting = []; pipe.port1.onmessage = () => waiting.shift()(); const breath = () => new Promise(ok => { waiting.push(ok); pipe.port2.postMessage(0); });
let chain = Promise.resolve();
onmessage = ({ data: m }) => { if (m.halt) { halted = m.halt; if (go) go(); return; } if ('hold' in m) { held = m.hold; if (!held && go) go(); return; } if (m.aim) { aim = m.aim; return; } chain = chain.then(async () => { try { const r = await jobs[m.job](m); postMessage({ id: m.id, ok: r }, r && r.pcm ? [r.pcm.buffer] : []); } catch (e) { postMessage({ id: m.id, error: String(e && e.message || e) }); } }); };
addEventListener('unhandledrejection', e => postMessage({ note: String(e.reason && e.reason.message || e.reason) }));
