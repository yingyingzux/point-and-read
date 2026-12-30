// Looks at the live picture off the screen thread, so the camera view never stutters:
// where is the pointing finger, how has the page moved, is the picture sharp?
// Browsers that cannot draw pictures off the screen thread load this file into the page instead.
self.WATCH = (() => {
'use strict';
const inWorker = typeof document === 'undefined'; if (inWorker) importScripts('track.js' + location.search);
const newCanvas = (w, h) => { if (inWorker) return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1], LONG = 640;
let base, hand = null, files, Landmarker, kind = '', trial = null, last = 0;
let now = null, next = null, prev = null, tip = null; const times = []; // now: the page being followed, next: the one being read
const median = a => a.slice().sort((x, y) => x - y)[a.length >> 1];

const canvases = {};
function pixels(name, pic, w, h, flip) {
  const c = canvases[name] = canvases[name] || newCanvas(w, h); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = c.getContext('2d', { willReadFrequently: true }); x.setTransform(flip ? -1 : 1, 0, 0, flip ? -1 : 1, flip ? w : 0, flip ? h : 0); x.drawImage(pic, 0, 0, w, h); return x.getImageData(0, 0, w, h);
}
// A phone short of memory can hand back an empty picture without any error. Reading that would find a page without words.
function blank(d) { let lo = 255, hi = 0; for (let i = 1, n = Math.max(4, (d.length / 4e4 | 0) * 4); i < d.length; i += n) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo < 8; }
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

// What lies on the page that was not there when it was read? Usually the hand. Everything else becomes plain, the hand is
// made larger and brighter, so the finger finder sees it on a busy or dim page, far away, or cut off by the edge of the picture.
const SIDE = 320; let frame = null;
function alone(img, old, cur, H) {
  const { width: w, height: h, data: C } = cur, R = old.data, B = TRACK.inv(H), n = w * h, at = new Int32Array(n).fill(-1), diff = new Uint16Array(n), gain = [1, 1, 1];
  if (old.width !== w || old.height !== h) return null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [X, Y] = TRACK.map(B, x + .5, y + .5, w, h), a = X | 0, b = Y | 0; if (X >= 1 && Y >= 1 && a < w - 1 && b < h - 1) at[y * w + x] = b * w + a; }
  for (let c = 0; c < 3; c++) { const q = []; for (let i = 0; i < n; i += 7) if (at[i] >= 0) q.push((C[i * 4 + c] + 4) / (R[at[i] * 4 + c] + 4)); if (q.length < n / 40) return null; gain[c] = median(q); }
  const some = []; let light = 0;
  for (let i = 0; i < n; i++) {
    light += C[i * 4 + 1]; if (at[i] < 0) continue; let best = 999;
    for (const d of [0, 1, -1, w, -w]) { const k = (at[i] + d) * 4, j = i * 4, v = Math.abs(C[j] - R[k] * gain[0]) + Math.abs(C[j + 1] - R[k + 1] * gain[1]) + Math.abs(C[j + 2] - R[k + 2] * gain[2]); if (v < best) best = v; }
    diff[i] = best; if (i % 5 === 0) some.push(best);
  }
  light /= n; const least = Math.max(10 + light * .16, median(some) * 4), mark = new Uint8Array(n), keep = new Uint8Array(n); let x0 = w, x1 = 0, y0 = h, y1 = 0, sum = 0, many = 0;
  const bits = [], take = all => { for (const j of all) { const x = j % w, y = j / w | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); sum += C[j * 4] * .3 + C[j * 4 + 1] * .59 + C[j * 4 + 2] * .11; many++; for (let b = Math.max(0, y - 2); b <= Math.min(h - 1, y + 2); b++) for (let a = Math.max(0, x - 2); a <= Math.min(w - 1, x + 2); a++) keep[b * w + a] = 1; } };
  for (let i = 0; i < n; i++) if (diff[i] > least && !mark[i]) {
    const st = [i], all = []; mark[i] = 1; while (st.length) { const j = st.pop(); all.push(j); const x = j % w; for (const k of [x ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w]) if (k >= 0 && k < n && !mark[k] && diff[k] > least) { mark[k] = 1; st.push(k); } }
    if (all.length < n * .005) { if (all.length > 4) bits.push(all); continue; } take(all);
  }
  // Dark letters under a finger look like the finger, and cut its tip off from the hand. Small pieces right beside the hand belong to it.
  for (let again = many > 0 && way !== 1, r = 0; again && r < 3; r++) { again = false; for (let q = bits.length; q--;) if (bits[q].some(j => { const x = j % w, y = j / w | 0; for (let b = Math.max(0, y - 3); b <= Math.min(h - 1, y + 3); b++) for (let a = Math.max(0, x - 3); a <= Math.min(w - 1, x + 3); a++) if (keep[b * w + a]) return true; return false; })) { take(bits[q]); bits.splice(q, 1); again = true; } }
  if (!many) return frame = null;
  // a square around it, kept from look to look while the hand still fits well
  const k = img.width / w, need = Math.max(x1 - x0, y1 - y0) + 5, f = frame;
  if (!f || need * 1.15 > f.side || need * 2.6 < f.side || x0 - 2 < f.x || y0 - 2 < f.y || x1 + 3 > f.x + f.side || y1 + 3 > f.y + f.side) { const side = Math.max(need * 1.6, 24); frame = { side, x: (x0 + x1 + 1 - side) / 2, y: (y0 + y1 + 1 - side) / 2 }; }
  const out = new Uint8ClampedArray(SIDE * SIDE * 4).fill(225), up = Math.min(6, Math.max(1, 125 / Math.max(8, sum / many))), S = img.data, W = img.width, t = frame.side / SIDE, taps = up > 1.6 ? [-1.6, 0, 1.6].flatMap(a => [-1.6, 0, 1.6].map(b => [a, b])) : [[0, 0]];
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const a = frame.x + (x + .5) * t, b = frame.y + (y + .5) * t; if (a < 0 || b < 0 || a >= w || b >= h || !keep[(b | 0) * w + (a | 0)]) continue;
    const o = (y * SIDE + x) * 4; let r0 = 0, r1 = 0, r2 = 0;
    for (const [dx, dy] of taps) { // brightened pictures are grainy, so average more of them
      const u = Math.max(0, Math.min(W - 1.01, a * k - .5 + dx)), v = Math.max(0, Math.min(img.height - 1.01, b * k - .5 + dy)), p = u | 0, q = v | 0, g = u - p, e = v - q, i = (q * W + p) * 4, j = i + W * 4, A = (1 - g) * (1 - e), B = g * (1 - e), D = (1 - g) * e, E = g * e;
      r0 += S[i] * A + S[i + 4] * B + S[j] * D + S[j + 4] * E; r1 += S[i + 1] * A + S[i + 5] * B + S[j + 1] * D + S[j + 5] * E; r2 += S[i + 2] * A + S[i + 6] * B + S[j + 2] * D + S[j + 6] * E;
    }
    out[o] = r0 * up / taps.length; out[o + 1] = r1 * up / taps.length; out[o + 2] = r2 * up / taps.length;
  }
  for (let i = 3; i < out.length; i += 4) out[i] = 255; return { img: new ImageData(out, SIDE, SIDE), x: frame.x / w, y: frame.y / h, sx: frame.side / w, sy: frame.side / h };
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
let quiet = 0, way = 0; // 0: only the hand, with the small pieces beside it. 1: without them. 2: the whole picture. Nothing found? Then the next look tries the next way.
function finger(img, only) {
  const zoom = way < 2 && only, whole = img; if (zoom) img = zoom.img;
  const t = Math.max(last + 1, performance.now()); last = t; const t0 = performance.now(), r = hand.detectForVideo(img, t); times.push(performance.now() - t0); if (times.length > 40) times.shift();
  for (const l of r.landmarks || []) if (zoom) for (const p of l) { p.x = zoom.x + p.x * zoom.sx; p.y = zoom.y + p.y * zoom.sy; } if (only && !(r.landmarks || []).length) way = (way + 1) % 3;
  const asp = whole.height / whole.width, L = (r.landmarks || []).find(l => pointing(l, asp)); if (!L) { tip = null; return { seen: (r.landmarks || []).some(over), tip: null }; }
  const p = { x: L[8].x + (L[8].x - L[7].x) * .3, y: L[8].y + (L[8].y - L[7].y) * .3 }; tip = tip ? { x: tip.x * .3 + p.x * .7, y: tip.y * .3 + p.y * .7 } : p; return { seen: true, tip };
}

const jobs = {
  // Following the page works before the finger finder has loaded. onFail is told when the finger finder cannot run here.
  init(m) { base = m.base; if (inWorker && typeof OffscreenCanvas === 'undefined') return { cannot: true }; startHand().catch(e => m.onFail ? m.onFail(e) : postMessage({ cannot: String(e && e.message || e) })); return {}; },
  // brief: only follow the page, do not search for the finger.
  // pic: the picture. full: also hand back every pixel and remember this moment, for reading. fresh: forget the old page.
  look(m) {
    const t0 = performance.now(), { pic, flip } = m, W = m.W || pic.width, H = m.H || pic.height, k = LONG / Math.max(W, H), w = Math.round(W * k / 16) * 16, h = Math.round(H * k / 16) * 16;
    const img = pixels('small', pic, w, h, flip), t1 = performance.now(), small = quarter(img), cur = TRACK.pyramid(small), out = { W, H, hand: null, crisp: crispness(img), light: cur[0].g.reduce((s, v) => s + v, 0) / cur[0].g.length, track: null }; let full = null; cur.img = small;
    if (m.full) { let d = pixels('full', pic, W, H, flip).data; if (blank(d) && !blank(img.data)) { delete canvases.full; d = pixels('full', pic, W, H, flip).data; out.blank = blank(d) ? 2 : 1; } full = d.buffer; } // 1: the second try helped
    pic.close && pic.close();
    const step = prev && prev[0].w === cur[0].w ? TRACK.align(prev, cur, I3) : null; out.move = step ? TRACK.shift(step.H) : 1; prev = cur;
    const ref = now && now.ref;
    if (now) {
      const a = TRACK.follow(now, cur, step), same = a.score > .5 && m.boxes && m.boxes.length ? TRACK.same(ref, cur, a.H, m.boxes, W, H) : 1; out.track = { H: a.H, score: a.score, seen: a.seen, same, step: step ? step.score : 0 };
      
    }
    if (next && !m.full) { const n = TRACK.follow(next, cur, step); out.next = { H: n.H, score: n.score }; } // the picture that is being read right now
    if (m.full) { if (m.fresh) { now = TRACK.start(cur); next = null; } else next = TRACK.start(cur); out.track = null; }
    const t2 = performance.now(); if (hand && !m.full && !m.brief) { const t = out.track, there = t && t.score > .5 ? alone(img, ref.img, small, t.H) : null; out.covered = !!there;
      // Nothing lies on the page: no need to search for a hand every time.
      if (t && t.score > .7 && !there && !m.handThere && quiet++ % 6) { tip = null; out.hand = { seen: false, tip: null }; } else { if (there) quiet = 0; else way = 0; out.hand = finger(img, there); settle(); } }
    out.ms = [t1 - t0, t2 - t1, performance.now() - t2]; out.full = full; return out;
  },
  adopt() { if (next) { now = next; next = null; } return { H: now ? now.M : I3, on: !!now && now.on }; },
  forget() { now = next = prev = tip = null; return {}; },
  async tune() { if (times.length >= 12) await compare(); return { kind, ms: times.length ? Math.round(median(times)) : null }; }
};
if (inWorker) {
  let chain = Promise.resolve();
  onmessage = ({ data: m }) => { chain = chain.then(async () => { try { const r = await jobs[m.job](m); postMessage({ id: m.id, ok: r }, r && r.full ? [r.full] : []); } catch (e) { postMessage({ id: m.id, error: String(e && e.message || e) }); } }); };
}
return jobs;
})();
