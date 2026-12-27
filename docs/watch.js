// Looks at the live picture off the screen thread, so the camera view never stutters:
// where is the pointing finger, how has the page moved, is the picture sharp?
// Browsers that cannot draw pictures off the screen thread load this file into the page instead.
self.WATCH = (() => {
'use strict';
const inWorker = typeof document === 'undefined'; if (inWorker) importScripts('track.js');
const newCanvas = (w, h) => { if (inWorker) return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1], LONG = 640;
let base, hand = null, files, Landmarker, kind = '', trial = null, last = 0;
let ref = null, M = I3, next = null, prev = null, tip = null; const times = [];
const median = a => a.slice().sort((x, y) => x - y)[a.length >> 1];

const canvases = {};
function pixels(name, pic, w, h, flip) {
  const c = canvases[name] = canvases[name] || newCanvas(w, h); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = c.getContext('2d', { willReadFrequently: true }); x.setTransform(flip ? -1 : 1, 0, 0, flip ? -1 : 1, flip ? w : 0, flip ? h : 0); x.drawImage(pic, 0, 0, w, h); return x.getImageData(0, 0, w, h);
}
// a quarter of the size, averaged
function quarter(img) {
  const w = img.width >> 2, h = img.height >> 2, s = img.data, d = new Uint8ClampedArray(w * h * 4), W = img.width;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { let n = 0; for (let j = 0; j < 4; j++) { const i = ((y * 4 + j) * W + x * 4) * 4 + c; n += s[i] + s[i + 4] + s[i + 8] + s[i + 12]; } d[(y * w + x) * 4 + c] = n / 16; }
  return { data: d, width: w, height: h };
}
function crispness(img) {
  const { data: d, width: w, height: h } = img; let n = 0;
  for (let y = h >> 2; y < h * 3 >> 2; y += 2) for (let x = w >> 2; x < w * 3 >> 2; x += 2) { const i = (y * w + x) * 4 + 1, a = d[i] - d[i + 4], b = d[i] - d[i + w * 4]; n += a * a + b * b; } return n;
}

const mk = delegate => Landmarker.createFromOptions(files, { baseOptions: { modelAssetPath: base + 'models/hand_bin-0.bin', delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .3, minHandPresenceConfidence: .3, minTrackingConfidence: .3 });
async function startHand() {
  Landmarker = (await import(base + 'lib/mp/vision_bundle.mjs')).HandLandmarker;
  files = { wasmLoaderPath: base + 'lib/mp/vision_wasm_internal.js', wasmBinaryPath: base + 'lib/mp/vision_wasm_internal.wasm' };
  try { hand = await mk('GPU'); kind = 'GPU'; } catch (e) { hand = await mk('CPU'); kind = 'CPU'; }
}
// The graphics chip is not always the faster one. Slow here? Try the processor and keep the better.
async function compare() {
  const ms = median(times); if (kind !== 'GPU' || trial || ms < 45) return; trial = { ms, hand }; times.length = 0;
  try { hand = await mk('CPU'); kind = 'CPU'; } catch (e) { hand = trial.hand; kind = 'GPU only'; }
}
function settle() { if (trial && trial.hand && kind === 'CPU' && times.length >= 12) { if (median(times) > trial.ms) { hand.close(); hand = trial.hand; kind = 'GPU, tried CPU'; } else trial.hand.close(); trial.hand = null; } }

// Is this hand pointing? The index finger is out straight and reaches past the others. A hand that only holds the book does not count.
function pointing(L, asp) {
  const d = (a, b) => Math.hypot((L[a].x - L[b].x), (L[a].y - L[b].y) * asp), len = d(5, 6) + d(6, 7) + d(7, 8);
  if (L[8].x < .01 || L[8].x > .99 || L[8].y < .01 || L[8].y > .99) return false;
  const straight = d(5, 8) / len, reach = d(0, 8), other = Math.max(d(0, 12), d(0, 16), d(0, 20)), out = d(0, 8) / d(0, 5);
  return straight > .9 && out > 1.45 && reach > other * 1.25;
}
// A hand reaching over the page, not just a thumb at its edge
const over = L => L.filter(p => p.x > .15 && p.x < .85 && p.y > .1 && p.y < .85).length > 10;
function finger(img) {
  const t = Math.max(last + 1, performance.now()); last = t; const t0 = performance.now(), r = hand.detectForVideo(img, t); times.push(performance.now() - t0); if (times.length > 40) times.shift();
  const asp = img.height / img.width, L = (r.landmarks || []).find(l => pointing(l, asp)); if (!L) { tip = null; return { seen: (r.landmarks || []).some(over), tip: null }; }
  const p = { x: L[8].x + (L[8].x - L[7].x) * .3, y: L[8].y + (L[8].y - L[7].y) * .3 }; tip = tip ? { x: tip.x * .3 + p.x * .7, y: tip.y * .3 + p.y * .7 } : p; return { seen: true, tip };
}

const jobs = {
  // Following the page works before the finger finder has loaded. onFail is told when the finger finder cannot run here.
  init(m) { base = m.base; if (inWorker && typeof OffscreenCanvas === 'undefined') return { cannot: true }; startHand().catch(e => m.onFail ? m.onFail(e) : postMessage({ cannot: String(e && e.message || e) })); return {}; },
  // pic: the picture. full: also hand back every pixel and remember this moment, for reading. fresh: forget the old page.
  look(m) {
    const { pic, flip } = m, W = pic.width, H = pic.height, k = LONG / Math.max(W, H), w = Math.round(W * k / 16) * 16, h = Math.round(H * k / 16) * 16;
    const img = pixels('small', pic, w, h, flip), cur = TRACK.pyramid(quarter(img)), out = { W, H, hand: null, crisp: crispness(img), track: null }; let full = null;
    if (m.full) { full = pixels('full', pic, W, H, flip).data.buffer; if (m.fresh) { ref = cur; M = I3; next = null; } else next = { ref: cur, M: I3 }; }
    pic.close && pic.close();
    if (hand && !m.full) { out.hand = finger(img); settle(); }
    out.move = prev && prev[0].w === cur[0].w ? TRACK.shift(TRACK.align(prev, cur, I3).H) : 1; prev = cur;
    if (ref && !m.full) {
      const a = TRACK.align(ref, cur, M), same = a.score > .5 && m.boxes && m.boxes.length ? TRACK.same(ref, cur, a.H, m.boxes, W, H) : 1; if (a.score > .5) M = a.H; out.track = { H: a.H, score: a.score, seen: a.seen, same };
      if (next) { const b = TRACK.align(next.ref, cur, next.M); if (b.score > .5) next.M = b.H; }
    }
    out.full = full; return out;
  },
  adopt() { if (next) { ref = next.ref; M = next.M; next = null; } return { H: M }; },
  forget() { ref = next = prev = tip = null; M = I3; return {}; },
  async tune() { if (times.length >= 12) await compare(); return { kind, ms: times.length ? Math.round(median(times)) : null }; }
};
if (inWorker) {
  let chain = Promise.resolve();
  onmessage = ({ data: m }) => { chain = chain.then(async () => { try { const r = await jobs[m.job](m); postMessage({ id: m.id, ok: r }, r && r.full ? [r.full] : []); } catch (e) { postMessage({ id: m.id, error: String(e && e.message || e) }); } }); };
}
return jobs;
})();
