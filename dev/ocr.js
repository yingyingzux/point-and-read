// Finds and reads printed text (English + simplified Chinese) on the device.
// PP-OCRv5 mobile models through onnxruntime-web. Works in a Worker and in Node.
(function (root) {
  'use strict';
  const isCJK = c => /[\u3400-\u9fff]/.test(c);

  // --- pinyin: many Chinese picture books print it above the characters. It is never read aloud. ---
  const TONES = /[āáǎàōóǒòēéěèīíǐìūúǔùǖǘǚǜ]/g;
  const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase();
  const SYL = '(?:(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|iong|uang|ueng|ang|eng|ing|ong|iao|ian|uai|uan|ai|ei|ao|ou|an|en|in|un|ia|ie|iu|ua|uo|ui|ue|ve|er|a|o|e|i|u|v)|ng|n|m|r)';
  const PINYIN = new RegExp(`^${SYL}+$`);
  // How much of a line's Latin text could be pinyin syllables, 0..1
  function pinyinShare(t) { const w = plain(t).match(/[a-z]+/g) || [], n = w.join('').length; return n ? w.filter(x => PINYIN.test(x)).join('').length / n : 0; }
  const toned = t => (t.match(TONES) || []).length;
  // Does line a sit directly above the Chinese line b, as pinyin does?
  function above(a, b) {
    const dx = a.cx - b.cx, dy = a.cy - b.cy, u = dx * b.ux + dy * b.uy, v = -dx * b.uy + dy * b.ux;
    return v < 0 && -v < (a.h + b.h) * .5 + b.h * .5 && Math.abs(u) < (a.w + b.w) / 2 && a.h < b.h * .85;
  }
  function isPinyin(l, chinese) {
    if (isCJK(l.text) || !/[a-zɑ-ɿà-ǿ]/i.test(l.text)) return false;
    const n = toned(l.text), letters = (plain(l.text).match(/[a-z]/g) || []).length, over = chinese.some(c => above(l, c));
    return over ? n > 0 || pinyinShare(l.text) > .8 : n >= 2 && n / letters > .1 && pinyinShare(l.text) > .5;
  }

  // --- image helpers. img = {data:RGBA, width, height} ---
  function sample(img, x, y, out, o) {
    const { data, width: w, height: h } = img;
    x = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x; y = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = (y0 * w + x0) * 4, j = i + w * 4;
    for (let c = 0; c < 3; c++) out[o + c] = (data[i + c] * (1 - fx) + data[i + 4 + c] * fx) * (1 - fy) + (data[j + c] * (1 - fx) + data[j + 4 + c] * fx) * fy;
  }

  function detInput(img, side) {
    const s = Math.min(1, side / Math.max(img.width, img.height));
    const w = Math.max(32, Math.round(img.width * s / 32) * 32), h = Math.max(32, Math.round(img.height * s / 32) * 32);
    const t = new Float32Array(3 * w * h), px = [0, 0, 0], sx = img.width / w, sy = img.height / h, n = w * h;
    const mean = [0.406, 0.456, 0.485], std = [0.225, 0.224, 0.229]; // BGR order
    const two = sx > 1.5; // average 4 taps when shrinking a lot
    const p2 = [0, 0, 0];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const cx = (x + 0.5) * sx - 0.5, cy = (y + 0.5) * sy - 0.5;
      if (two) { px[0] = px[1] = px[2] = 0; for (const [dx, dy] of [[-.25, -.25], [.25, -.25], [-.25, .25], [.25, .25]]) { sample(img, cx + dx * sx, cy + dy * sy, p2, 0); px[0] += p2[0] / 4; px[1] += p2[1] / 4; px[2] += p2[2] / 4; } }
      else sample(img, cx, cy, px, 0);
      const k = y * w + x;
      for (let c = 0; c < 3; c++) t[c * n + k] = (px[2 - c] / 255 - mean[c]) / std[c];
    }
    return { t, w, h, sx, sy };
  }

  function hull(p) {
    p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = q => { const r = []; for (const v of q) { while (r.length > 1 && cr(r[r.length - 2], r[r.length - 1], v) <= 0) r.pop(); r.push(v); } r.pop(); return r; };
    return p.length < 3 ? p : half(p).concat(half(p.reverse()));
  }
  function minRect(h) {
    let best = null;
    for (let i = 0; i < h.length; i++) {
      const a = h[i], b = h[(i + 1) % h.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!L) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (const p of h) { const u = p[0] * ux + p[1] * uy, v = -p[0] * uy + p[1] * ux; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
      const A = (u1 - u0) * (v1 - v0); if (!best || A < best.A) best = { A, ux, uy, u0, u1, v0, v1 };
    }
    return best;
  }

  // Probability map -> rotated line boxes {cx,cy,w,h,ux,uy} in image pixels. (ux,uy) = reading direction.
  function boxes(prob, d) {
    const { w, h, sx, sy } = d, seen = new Uint8Array(w * h), out = [], st = new Int32Array(w * h);
    for (let s = 0; s < w * h; s++) {
      if (seen[s] || prob[s] < 0.3) continue;
      let n = 0, sum = 0, cnt = 0; st[n++] = s; seen[s] = 1; const lo = {}, hi = {};
      while (n) {
        const i = st[--n], x = i % w, y = i / w | 0; sum += prob[i]; cnt++;
        if (!(y in lo) || x < lo[y]) lo[y] = x; if (!(y in hi) || x > hi[y]) hi[y] = x;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const j = Y * w + X; if (!seen[j] && prob[j] >= 0.3) { seen[j] = 1; st[n++] = j; }
        }
      }
      if (cnt < 12 || sum / cnt < 0.55) continue;
      const pts = []; for (const y in lo) { pts.push([lo[y] * sx, +y * sy], [(hi[y] + 1) * sx, +y * sy], [lo[y] * sx, (+y + 1) * sy], [(hi[y] + 1) * sx, (+y + 1) * sy]); }
      const r = minRect(hull(pts)); if (!r) continue;
      let bw = r.u1 - r.u0, bh = r.v1 - r.v0, { ux, uy } = r; const um = (r.u0 + r.u1) / 2, vm = (r.v0 + r.v1) / 2;
      const cx = um * ux - vm * uy, cy = um * uy + vm * ux;
      if (Math.abs(ux) < Math.SQRT1_2) { [bw, bh] = [bh, bw];[ux, uy] = [uy, -ux]; }
      if (ux < 0) { ux = -ux; uy = -uy; }
      if (Math.min(bw, bh) < 4) continue;
      const g = bw * bh * 1.6 / (2 * (bw + bh)); // grow: the model marks a shrunken area
      out.push({ cx, cy, w: bw + 2 * g + bh * .15, h: bh + 2 * g, ux, uy, score: sum / cnt });
    }
    return out;
  }

  function recInput(img, b) {
    const H = 48, W = Math.min(1600, Math.max(48, Math.ceil(b.w / b.h * H / 16) * 16)), n = H * W, t = new Float32Array(3 * n), px = [0, 0, 0];
    const cw = Math.min(W, b.w / b.h * H), vx = -b.uy, vy = b.ux;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (x >= cw) continue; // padding stays 0
      const u = ((x + .5) / cw - .5) * b.w, v = ((y + .5) / H - .5) * b.h;
      sample(img, b.cx + u * b.ux + v * vx, b.cy + u * b.uy + v * vy, px, 0);
      const k = y * W + x; for (let c = 0; c < 3; c++) t[c * n + k] = px[2 - c] / 127.5 - 1;
    }
    return { t, W, cw };
  }

  function decode(p, T, C, dict) {
    const chars = []; let last = 0;
    for (let t = 0; t < T; t++) {
      let m = 0, mi = 0; const o = t * C; for (let c = 0; c < C; c++) if (p[o + c] > m) { m = p[o + c]; mi = c; }
      if (mi && mi !== last) chars.push({ c: mi < dict.length ? dict[mi].replace(/[Ａ-Ｚａ-ｚ０-９]/, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) : ' ', p: m, t }); last = mi;
    }
    return chars;
  }

  async function create({ ort, load, opts }) {
    const dict = new TextDecoder().decode(await load('dict.txt')).replace(/\r/g, '').split('\n'); if (dict[dict.length - 1] === '') dict.pop();
    const det = await ort.InferenceSession.create(new Uint8Array(await load('det.ort')), opts);
    const rec = await ort.InferenceSession.create(new Uint8Array(await load('rec.onnx')), opts);
    return {
      async read(img, side = 960, onLine) {
        const t0 = performance.now(), d = detInput(img, side), t1 = performance.now();
        const pm = (await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', d.t, [1, 3, d.h, d.w]) }))[det.outputNames[0]].data;
        const bs = boxes(pm, d), t2 = performance.now(), lines = [];
        // Largest letters first. Once two lines have proved to be pinyin, small print above other Chinese lines is skipped unread.
        bs.sort((a, b) => b.h - a.h); let pinyin = 0, skipped = 0; const chinese = [];
        for (const b of bs) {
          if (b.h > b.w * 1.6) continue; // vertical text is not supported yet
          if (pinyin >= 2 && chinese.some(c => above(b, c) && b.h < c.h * .7)) { skipped++; continue; }
          const r = recInput(img, b), out = (await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', r.t, [1, 3, 48, r.W]) }))[rec.outputNames[0]];
          const [, T, C] = out.dims, ch = decode(out.data, T, C, dict); if (!ch.length) continue;
          const conf = ch.reduce((s, c) => s + c.p, 0) / ch.length;
          // position of each character along the line, 0..1
          for (const c of ch) c.x = Math.min(1, (c.t + .5) / T * r.W / r.cw);
          const line = { ...b, chars: ch, text: ch.map(c => c.c).join(''), conf }; if (isCJK(line.text)) chinese.push(line); else if (isPinyin(line, chinese)) pinyin++;
          lines.push(line); onLine && onLine(lines.length, bs.length);
        }
        return { lines, skipped, ms: { prep: t1 - t0, find: t2 - t1, read: performance.now() - t2, total: performance.now() - t0 } };
      }
    };
  }

  // --- lines -> sentences ---
  const END = /[.!?。！？…]/, CLOSE = /["'”’」』）)]/;
  function sentences(lines, W, H) {
    let L = lines.filter(l => l.conf > (l.text.length < 3 ? .8 : .6) && /[A-Za-z0-9\u3400-\u9fff]/.test(l.text));
    const chinese = L.filter(l => isCJK(l.text)), before = L.length; L = L.filter(l => !isPinyin(l, chinese));
    // this page prints pinyin: also drop badly read bits of it
    if (L.length < before) L = L.filter(l => isCJK(l.text) || !(chinese.some(c => above(l, c) && l.h < c.h * .7) || (toned(l.text) && pinyinShare(l.text) > .8)));
    // pinyin caught in the same line as the characters, or in brackets after them
    for (const l of L) if (isCJK(l.text) && toned(l.text)) {
      const keep = l.chars.map(() => true), re = /[（(]?[a-zɑ-ɿà-ǿ]+(?:\s+[a-zɑ-ɿà-ǿ]+)*[)）]?/gi; const t = l.chars.map(c => c.c[0]).join('');
      for (let m; (m = re.exec(t));) if (toned(m[0])) keep.fill(false, m.index, m.index + m[0].length);
      l.chars = l.chars.filter((c, i) => keep[i]); l.text = l.chars.map(c => c.c).join('');
    }
    L = L.filter(l => l.chars.length);
    // page numbers: digits alone on the highest or lowest line
    if (L.length > 1) { const lo = Math.min(...L.map(l => l.cy)), hi = Math.max(...L.map(l => l.cy)); L = L.filter(l => !(/^[\s\-–—·.]*\d{1,3}[\s\-–—·.]*$/.test(l.text) && (l.cy > hi - l.h * 1.5 || l.cy < lo + l.h * 1.5))); }
    if (!L.length) return [];
    // straighten with the common tilt, then sort into rows
    const ang = L.map(l => Math.atan2(l.uy, l.ux)).sort((a, b) => a - b)[L.length >> 1], ca = Math.cos(-ang), sa = Math.sin(-ang);
    L = L.map(l => ({ ...l, rx: l.cx * ca - l.cy * sa, ry: l.cx * sa + l.cy * ca }));
    // group into blocks: same size, stacked closely, overlapping sideways
    const blocks = [];
    for (const l of L.sort((a, b) => a.ry - b.ry || a.rx - b.rx)) {
      let best = null, bd = 1e9;
      for (const b of blocks) for (const m of b) {
        const hh = Math.max(m.h, l.h), ratio = Math.min(m.h, l.h) / hh, dy = l.ry - m.ry, gapx = Math.abs(l.rx - m.rx) - (l.w + m.w) / 2;
        const same = Math.abs(dy) < hh * .5 && gapx < hh * 1.2, below = dy >= hh * .5 && dy < hh * 1.9 && gapx < 0;
        if (ratio > .6 && (same || below)) { const D = Math.abs(dy) + Math.max(0, gapx); if (D < bd) { bd = D; best = b; } }
      }
      best ? best.push(l) : blocks.push([l]);
    }
    const top = b => Math.min(...b.map(l => l.ry)), left = b => Math.min(...b.map(l => l.rx - l.w / 2));
    const mid = W * .5, spread = blocks.length > 1 && blocks.every(b => { const l = left(b), r = Math.max(...b.map(x => x.rx + x.w / 2)); return r < mid * 1.08 || l > mid * .92; });
    blocks.sort((a, b) => spread && (left(a) > mid * .92) !== (left(b) > mid * .92) ? left(a) - left(b) : top(a) - top(b));
    const out = [];
    for (const b of blocks) {
      const rows = []; for (const l of b.sort((p, q) => p.ry - q.ry)) { const r = rows.find(r => Math.abs(r[0].ry - l.ry) < Math.max(r[0].h, l.h) * .5); r ? r.push(l) : rows.push([l]); }
      let cur = null; const flush = () => { if (cur && /[A-Za-z0-9\u3400-\u9fff]/.test(cur.text)) out.push(cur); cur = null; };
      // two boxes of one line may overlap a little: give each letter there to one box only
      for (const r of rows) {
        r.sort((p, q) => p.rx - q.rx);
        for (let i = 1; i < r.length; i++) {
          const p = r[i - 1], q = r[i], end = p.rx + p.w / 2, start = q.rx - q.w / 2; if (end <= start) continue; const cut = (end + start) / 2;
          p.chars = p.chars.filter(c => p.rx + (c.x - .5) * p.w <= cut); q.chars = q.chars.filter(c => q.rx + (c.x - .5) * q.w > cut);
        }
      }
      for (const l of rows.flat().filter(l => l.chars.length)) {
        const cs = l.chars; let from = 0;
        const add = (a, z) => {
          if (z <= a) return; let s = cs.slice(a, z).map(c => c.c).join('').trim(); if (!s) return;
          if (!cur) cur = { text: '', segs: [], p: [] };
          const pc = cur.text.slice(-1); if (cur.text) { if (/[A-Za-z]-$/.test(cur.text) && /^[a-z]/.test(s)) cur.text = cur.text.slice(0, -1); else if (!(isCJK(pc) || /[，。！？：；、“”]/.test(pc)) || /^[A-Za-z]/.test(s)) cur.text += ' '; }
          cur.text += s; cur.p.push(...cs.slice(a, z).map(c => c.p));
          const x0 = a === 0 ? 0 : (cs[a - 1].x + cs[a].x) / 2, x1 = z === cs.length ? 1 : (cs[z - 1].x + cs[z].x) / 2;
          cur.segs.push({ x0, x1, cx: l.cx, cy: l.cy, w: l.w, h: l.h, ux: l.ux, uy: l.uy });
        };
        for (let i = 0; i < cs.length; i++) if (END.test(cs[i].c)) {
          // "Mr." and "3.5" do not end a sentence
          const word = cs.slice(from, i).map(c => c.c).join(''); if (cs[i].c === '.' && (/(^|\s)(Mr|Mrs|Ms|Dr|St)$/.test(word) || (cs[i + 1] && /[0-9a-z]/.test(cs[i + 1].c)))) continue;
          let j = i + 1; while (j < cs.length && (END.test(cs[j].c) || CLOSE.test(cs[j].c))) j++;
          const rest = cs.slice(j).map(c => c.c).join('').trim(); add(from, j); from = j; i = j - 1;
          if (/^[a-z]/.test(rest)) continue; // “Boo!” said the owl.
          flush();
        }
        add(from, cs.length);
      }
      flush();
    }
    return out.map((s, i) => {
      const zh = (s.text.match(/[\u3400-\u9fff]/g) || []).length, en = (s.text.match(/[A-Za-z]+/g) || []).length;
      return { id: i, text: tidy(s.text, zh >= en), lang: zh >= en && zh ? 'zh' : 'en', conf: s.p.reduce((a, b) => a + b, 0) / s.p.length, segs: s.segs };
    });
  }
  function tidy(t, zh) {
    t = t.replace(/\s+/g, ' ').trim();
    if (zh) return t.replace(/免子/g, '兔子').replace(/([，。])\1+/g, '$1').replace(/ (?=[\u3400-\u9fff，。！？])/g, '').replace(/,/g, '，').replace(/\?/g, '？').replace(/!/g, '！');
    return t.replace(/[，、]/g, ',').replace(/。/g, '.').replace(/！/g, '!').replace(/？/g, '?').replace(/([,.!?;:])(?=[A-Za-z])/g, '$1 ');
  }

  // Which sentence is a point under (or on)? x,y in image pixels.
  function hit(sents, x, y, near = 0) {
    let best = null, bd = 1e9;
    for (const s of sents) for (const g of s.segs) {
      const dx = x - g.cx, dy = y - g.cy, u = dx * g.ux + dy * g.uy, v = -dx * g.uy + dy * g.ux;
      const l = (g.x0 - .5) * g.w, r = (g.x1 - .5) * g.w, out = Math.max(0, l - u, u - r);
      const reach = near ? g.h * .5 + near : g.h * 1.5; // small letters: the fingertip often rests a little lower
      if (out > Math.max(g.h * .6, near * .6) || v < -g.h * .55 || v > reach) continue;
      const D = Math.max(0, Math.abs(v) - g.h * .5) + Math.abs(v - g.h * .35) * .3 + out * 1.5; if (D < bd) { bd = D; best = s; }
    }
    return best;
  }
  // How alike are two texts, 0..1 (shared letter pairs, so one misread letter matters little)
  function alike(a, b) {
    const pairs = t => { t = t.toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g, ''); const m = new Map(); for (let i = 0; i < Math.max(1, t.length - 1); i++) { const k = t.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
    const A = pairs(a), B = pairs(b); let n = 0, all = 0; for (const [k, v] of A) { n += Math.min(v, B.get(k) || 0); all += v; } for (const v of B.values()) all += v; return 2 * n / all;
  }
  // A second reading of what may be the same page. Returns null for another page; otherwise the new places with, for each
  // sentence, the better of the two texts. Known sentences stay the same objects, so their finished speech is kept.
  function merge(old, now) {
    const free = new Set(old); let same = 0, all = 0;
    const out = now.map(s => {
      let best = null, bs = .55; for (const o of free) { const v = alike(o.text, s.text); if (v > bs) { bs = v; best = o; } }
      all += s.text.length; if (!best) return s; same += s.text.length; free.delete(best);
      const grew = s.text.length / best.text.length, better = grew > 1.15 || (grew > .87 && best.conf < .95 && s.conf > best.conf + (grew < 1 ? .04 : .01));
      if (!better || s.text === best.text) { best.segs = s.segs; best.conf = Math.max(best.conf, grew > .87 ? s.conf : 0); return best; } return s;
    });
    return same >= all * .4 ? out : null;
  }
  // Long sentences are spoken in pieces, so the voice can start before the whole sentence is ready.
  function pieces(text, lang) {
    const size = t => lang === 'zh' ? (t.match(/[\u3400-\u9fff]/g) || []).length : (t.match(/[A-Za-z']+/g) || []).length, min = lang === 'zh' ? 5 : 4;
    const out = []; let cur = ''; for (const p of text.match(/[^，,；;：:]+[，,；;：:]*["”’]?\s*|[，,；;：:]+/g) || [text]) { if (cur && size(cur) >= min) { out.push(cur.trim()); cur = p; } else cur += p; }
    if (cur) { if (out.length && size(cur) < min) out[out.length - 1] += (lang === 'zh' ? '' : ' ') + cur.trim(); else out.push(cur.trim()); } return out;
  }
  root.OCR = { alike, merge, pieces, isPinyin, create, sentences, hit };
})(typeof self !== 'undefined' ? self : globalThis);
