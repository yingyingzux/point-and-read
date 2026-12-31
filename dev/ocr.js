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
      if (cnt < 6 || sum / cnt < (cnt < 40 ? .45 : .55)) continue;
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

  // The finder sometimes cuts one line into words. Put neighbours of the same size and slant back together before reading.
  function join(bs) {
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < bs.length && !again; i++) for (let j = 0; j < bs.length; j++) {
        const a = bs[i], b = bs[j]; if (i !== j && a.w > b.w * 1.5) { // a word that lies inside a longer line was found twice
          const x = b.cx - a.cx, y = b.cy - a.cy; if (Math.abs(x * a.ux + y * a.uy) < (a.w - b.w) / 2 + b.h * .2 && Math.abs(-x * a.uy + y * a.ux) < a.h * .3 && b.h > a.h * .4) { bs.splice(j, 1); again = true; break; }
        }
        if (i === j || Math.min(a.h, b.h) < Math.max(a.h, b.h) * .62 || a.w < a.h * .3 || b.w < b.h * .3) continue;
        const big = a.w > b.w ? a : b, dx = b.cx - a.cx, dy = b.cy - a.cy, u = dx * big.ux + dy * big.uy, v = -dx * big.uy + dy * big.ux, H = Math.max(a.h, b.h);
        if (u < 0 || Math.abs(v) > H * .3 + u * .03 || u - (a.w + b.w) / 2 > H * .45) continue; // j is right after i on the same line
        if (a.w > a.h * 2.5 && b.w > b.h * 2.5 && Math.abs(a.ux * b.uy - a.uy * b.ux) > .12) continue;
        const D = Math.hypot(dx, dy) || 1, ux = dx / D, uy = dy / D, l = -a.w / 2, r = Math.max(a.w / 2, D + b.w / 2), m = (l + r) / 2;
        bs.splice(Math.max(i, j), 1); bs.splice(Math.min(i, j), 1, { cx: a.cx + ux * m, cy: a.cy + uy * m, w: r - l, h: H * (1 + Math.min(.15, Math.abs(v) / H * .5)), ux, uy, score: Math.min(a.score, b.score) }); again = true; break;
      }
    }
    return bs;
  }

  // Pages curve near the fold, and long lines curve with them. Follow the line's middle in the finder's map and straighten it.
  function unbend(prob, d, b) {
    if (b.w < b.h * 5) return b; const { w, h, sx, sy } = d, N = 28, pts = [], step = Math.min(sx, sy) * .5; let last = 0;
    const order = [...Array(N).keys()].sort((a, c) => Math.abs(a - N / 2) - Math.abs(c - N / 2)), mids = {};
    for (const i of order) {
      const u = ((i + .5) / N - .5) * b.w * .96, near = i < N / 2 ? mids[i + 1] : mids[i - 1], want = near === undefined ? last : near; let best = null, from = null;
      for (let v = -b.h / 2; v <= b.h / 2 + step; v += step) {
        const x = (b.cx + u * b.ux - v * b.uy) / sx | 0, y = (b.cy + u * b.uy + v * b.ux) / sy | 0, on = v <= b.h / 2 && x >= 0 && y >= 0 && x < w && y < h && prob[y * w + x] >= .3;
        if (on && from === null) from = v; else if (!on && from !== null) { const m = (from + v) / 2; if (!best || Math.abs(m - want) < Math.abs(best.v - want)) best = { u: u / b.w, v: m, t: v - from }; from = null; }
      }
      if (best) { pts.push(best); mids[i] = best.v; } else if (near !== undefined) mids[i] = near;
    }
    if (pts.length < N * .5) return b;
    let use = pts, f = [0, 0, 0];
    for (let k = 0; k < 2; k++) {
      const S = [0, 0, 0, 0, 0], T = [0, 0, 0]; for (const p of use) for (let i = 0; i < 5; i++) { S[i] += p.u ** i; if (i < 3) T[i] += p.v * p.u ** i; }
      const A = [[S[0], S[1], S[2], T[0]], [S[1], S[2], S[3], T[1]], [S[2], S[3], S[4], T[2]]];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (i !== j) { const q = A[j][i] / A[i][i]; for (let c = i; c < 4; c++) A[j][c] -= q * A[i][c]; }
      f = A.map((r, i) => r[3] / r[i]); const off = p => Math.abs(p.v - f[0] - f[1] * p.u - f[2] * p.u * p.u); use = pts.filter(p => off(p) < b.h * .12); if (use.length < N * .4) return b;
    }
    const thick = use.map(p => p.t).sort((a, c) => a - c)[use.length * .6 | 0], tall = thick + 1.6 * b.w * thick / (b.w + thick); if (!f.every(Number.isFinite) || Math.abs(f[2]) / 4 < tall * .1) return b;
    return { ...b, h: Math.min(b.h, tall * 1.06), bend: f };
  }
  function recInput(img, b) {
    const H = 48, W = Math.min(1600, Math.max(48, Math.ceil(b.w / b.h * H / 16) * 16)), n = H * W, t = new Float32Array(3 * n), px = [0, 0, 0];
    const cw = Math.min(W, b.w / b.h * H), vx = -b.uy, vy = b.ux;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (x >= cw) continue; // padding stays 0
      const u = ((x + .5) / cw - .5) * b.w, U = u / b.w, v = ((y + .5) / H - .5) * b.h + (b.bend ? b.bend[0] + b.bend[1] * U + b.bend[2] * U * U : 0);
      sample(img, b.cx + u * b.ux + v * vx, b.cy + u * b.uy + v * vy, px, 0);
      const k = y * W + x; for (let c = 0; c < 3; c++) t[c * n + k] = px[2 - c] / 127.5 - 1;
    }
    return { t, W, cw };
  }

  // The finder skips a single small letter beside big ones ("a DINOSAUR"). Look for one lone spot of ink just left of a line.
  function loneLetter(img, l) {
    const S = 64, k = l.h / S, N = Math.round(S * 1.25), G = new Float32Array(N * S), px = [0, 0, 0];
    for (let y = 0; y < S; y++) for (let x = 0; x < N; x++) {
      const u = -l.w / 2 + l.h * .12 - (N - x - .5) * k, v = (y + .5) * k - l.h / 2, X = l.cx + u * l.ux - v * l.uy, Y = l.cy + u * l.uy + v * l.ux;
      if (X < 1 || Y < 1 || X > img.width - 2 || Y > img.height - 2) { G[y * N + x] = -1; continue; } sample(img, X, Y, px, 0); G[y * N + x] = px[0] * .3 + px[1] * .59 + px[2] * .11;
    }
    const paper = [...G].filter(v => v >= 0).sort((a, b) => a - b); if (paper.length < N * S * .3) return null; const bg = paper[paper.length * .6 | 0], ink = i => G[i] >= 0 && Math.abs(G[i] - bg) > 45;
    const seen = new Uint8Array(N * S), found = [];
    for (let i = 0; i < N * S; i++) {
      if (seen[i] || !ink(i)) continue; const st = [i]; seen[i] = 1; let x0 = N, x1 = 0, y0 = S, y1 = 0, n = 0;
      while (st.length) { const j = st.pop(), x = j % N, y = j / N | 0; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a, Y = y + b, q = Y * N + X; if (X >= 0 && Y >= 0 && X < N && Y < S && !seen[q] && ink(q)) { seen[q] = 1; st.push(q); } } }
      const w = x1 - x0 + 1, h = y1 - y0 + 1; if (x0 > 0 && y0 > 0 && x1 < N - 1 && y1 < S - 1 && h > S * .1 && h < S * .6 && w > h * .35 && w < h * 1.9 && n > w * h * .2) found.push({ x0, x1, y0, y1, w, h, n });
    }
    const b = found.sort((a, b) => b.n - a.n)[0]; if (!b) return null;
    const u = -l.w / 2 + l.h * .12 - (N - (b.x0 + b.x1 + 1) / 2) * k, v = ((b.y0 + b.y1 + 1) / 2) * k - l.h / 2, h = b.h * k * 1.6;
    return { cx: l.cx + u * l.ux - v * l.uy, cy: l.cy + u * l.uy + v * l.ux, w: b.w * k + h * .5, h, ux: l.ux, uy: l.uy, score: 1 };
  }

  function decode(p, T, C, dict) { return stops(plainDecode(p, T, C, dict), p, C, dict); }
  // A small, pale full stop is easily missed. A wide gap between two characters where the reader half saw one? Then it is there.
  function stops(ch, p, C, dict) {
    const han = c => c && /[\u3400-\u9fff]/.test(c.c), gaps = []; for (let i = 1; i < ch.length; i++) if (han(ch[i - 1]) && han(ch[i])) gaps.push(ch[i].t - ch[i - 1].t); if (gaps.length < 4) return ch;
    const usual = gaps.sort((a, b) => a - b)[gaps.length >> 1], marks = '。，！？'.split('').map(c => [c, dict.indexOf(c)]).filter(m => m[1] > 0), out = [];
    ch.forEach((c, i) => {
      const a = ch[i - 1]; if (han(a) && han(c) && c.t - a.t > usual * 1.5) { let best = null, bp = .01, at = 0; for (let t = a.t + 1; t < c.t; t++) for (const [m, k] of marks) if (p[t * C + k] > bp) { bp = p[t * C + k]; best = m; at = t; } if (best) out.push({ c: best, p: .8, t: at, alt: [] }); }
      out.push(c);
    }); return out;
  }
  function plainDecode(p, T, C, dict) {
    const chars = []; let last = 0;
    for (let t = 0; t < T; t++) {
      let m = 0, mi = 0; const o = t * C; for (let c = 0; c < C; c++) if (p[o + c] > m) { m = p[o + c]; mi = c; }
      if (mi && mi !== last) chars.push({ c: mi < dict.length ? dict[mi].replace(/[Ａ-Ｚａ-ｚ０-９]/, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) : ' ', p: m, t, alt: [] }); last = mi;
      if (mi && m >= .9 && m < .998 && TWINS[dict[mi]]) { const k = dict.indexOf(TWINS[dict[mi]]); if (k > 0 && p[o + k] > .0003) chars[chars.length - 1].alt.push([dict[k], p[o + k]]); }
      if (mi && (m < .9 || (chars.length === 1 && m < .998))) { const a = chars[chars.length - 1].alt; for (let c = 1; c < Math.min(C, dict.length); c++) if (c !== mi && p[o + c] > (dict[c] === TWINS[dict[mi]] ? .0003 : .003)) a.push([dict[c], p[o + c]]); }
    }
    return chars;
  }
  // Second thoughts about doubtful letters, with help from common words (words.js, may be missing)
  let pairs = null; const hasPair = (a, b) => { if (!pairs) { pairs = new Map(); if (root.WORDS) for (const w of root.WORDS.zh.split(' ')) pairs.set(w[0], w); } const w = pairs.get(a); return !!w && w.indexOf(b, 1) > 0; };
  const HAN = /[\u3400-\u9fff]/;
  // Characters that look alike on a small or blurred page. Only the one that makes a word with its neighbour can be right: 石臼, not 石白.
  const TWINS = {}; for (const g of '白臼,自臼,百臼,米来,末未,免兔,贝见,乌鸟,晴睛,喝渴,蓝篮,狼狠,幕慕,休体,九丸,折拆,坑抗,杨扬,侯候,土士'.split(',')) { TWINS[g[0]] = g[1]; if (!/[白自百米乌]/.test(g[0])) TWINS[g[1]] = g[0]; }
  const ALONE = /[的来了是在有他她我你它不就都也很大小人说看到去上下里个这那着过会熬]/; // often a word by itself
  function mend(ch) {
    ch.forEach((c, i) => {
      const next = d => { let j = i + d; while (ch[j] && !ch[j].c.trim()) j += d; return ch[j] ? ch[j].c : ''; }, a = next(-1), b = next(1);
      if (c.c === '■' && (HAN.test(a) || HAN.test(b))) c.c = '回'; // decorative letters draw it as a full box
      if (/[.．·]/.test(c.c) && (HAN.test(a) || /[”」』）]/.test(a)) && !/[0-9A-Za-z.．]/.test(b)) c.c = '。';
      else if (/[，,]/.test(c.c) && HAN.test(a) && c.alt.reduce((n, [d, p]) => n + (/[.．。]/.test(d) ? p : 0), 0) > .06) c.c = '。';
      if (HAN.test(c.c) && c.alt.length && !hasPair(a, c.c) && !hasPair(c.c, b)) { const d = c.alt.filter(([d]) => HAN.test(d) && (hasPair(a, d) || hasPair(d, b))).sort((x, y) => y[1] - x[1])[0]; if (d) c.c = d[0];
        else { const lone = !ALONE.test(c.c) && c.p < .75 && c.alt.find(([d, p]) => p > .25 && ALONE.test(d)); if (lone) c.c = lone[0]; } }
      const twin = TWINS[c.c]; if (twin && c.p < .998 && c.alt.some(([d]) => d === twin) && !hasPair(a, c.c) && !hasPair(c.c, b) && (hasPair(a, twin) || hasPair(twin, b))) c.c = twin;
      if (c.c === '敖' && !hasPair(a, c.c) && !hasPair(c.c, b)) c.c = '熬';
    });
    // Weights: "70 lbs" is easily read as "7o Ibs"
    for (let i = 0, j; i < ch.length; i = j + 1) {
      for (j = i; j < ch.length && /^[A-Za-z0-9|]$/.test(ch[j].c); j++); const m = /^(\d*)([oO]?)[Il|]bs?$/.exec(ch.slice(i, j).map(c => c.c).join('')); if (!m) continue; const n = m[1].length, o = m[2].length;
      if (n) { if (o) ch[i + n].c = '0'; ch[i + n + o].c = 'l'; } else if (!o && /\d[+]?\s*$/.test(ch.slice(0, i).map(c => c.c).join(''))) ch[i].c = 'l';
    }
    // "stirch" -> "stitch": not a word? Then take the reader's second guess for one letter, if that makes a common one.
    if (known('the')) for (let i = 0, j; i < ch.length; i = j + 1) {
      for (j = i; j < ch.length && /^[A-Za-z]$/.test(ch[j].c); j++); const n = j - i; if (n < 3 || /['’]/.test((ch[j] || {}).c || '') || /['’]/.test((ch[i - 1] || {}).c || '')) continue;
      const w = ch.slice(i, j).map(c => c.c).join(''); if (w !== w.toLowerCase() || known(w) || Object.prototype.hasOwnProperty.call(root.WORDS.en, w)) continue; let best = null, bp = .01;
      for (let k = 0; k < n; k++) for (const [d, p] of ch[i + k].alt || []) if (p > bp && /^[a-z]$/.test(d) && real.has(w.slice(0, k) + d + w.slice(k + 1))) { bp = p; best = [i + k, d]; }
      if (best) ch[best[0]].c = best[1];
    }
    return ch;
  }
  // "litle" -> "little": two equal letters side by side are easily read as one
  const respell = t => root.WORDS ? t.replace(/[A-Za-z]+(?![A-Za-z]|['’])/g, (w, i) => { const k = w.toLowerCase(), g = Object.prototype.hasOwnProperty.call(root.WORDS.en, k) && root.WORDS.en[k]; if (!g || /['’]/.test(t[i - 1] || '') || (w !== k && k.length < 4)) return w; // "Ben" is a name, not "been"
    return w === w.toUpperCase() && w.length > 1 ? g.toUpperCase() : w[0] !== k[0] ? g[0].toUpperCase() + g.slice(1) : g; }) : t;

  // "ofrags" -> "of rags", "Igo" -> "I go": a narrow space is easily missed. Only words that do not exist are split,
  // and only when a small everyday word is stuck to a common one.
  let real = null, rare = null; const SMALL = /^(a|i|of|to|the|and|in|on|is|it|at|my|he|she|we|me|her|his|was|for|with|that|you|so|up|as|by|but|had|all|out)$/;
  const NAMES = /^(ivan|ian|ida|ike|ira|isa|igor|imani|inez|ingrid|isaac|isabel|isabella|toby|shea|asha|anda)$/;
  const unpack = s => { const o = new Set(); let p = ''; for (const m of s.matchAll(/([A-Z])([a-z]*)/g)) o.add(p = p.slice(0, m[1].charCodeAt(0) - 65) + m[2]); return o; };
  function unglue(w, deep = 0) {
    const k = w.toLowerCase(); if (real.has(k) || rare.has(k) || NAMES.test(k)) return w; if (w[0] === 'I' && k.length > 3 && real.has(k.slice(1)) && !SMALL.test(k.slice(1))) return 'I ' + w.slice(1); let best = null, bs = 0;
    for (let i = 1; i < w.length; i++) {
      const a = k.slice(0, i), b = k.slice(i), okA = SMALL.test(a) && (a !== 'i' || w[0] === 'I'), okB = SMALL.test(b) && b !== 'i'; if (!okA && !okB) continue;
      if ((a.length === 1 && !okA) || (b.length === 1 && !okB)) continue; let l = w.slice(0, i), r = w.slice(i);
      if (!real.has(a) && !okA || !real.has(b) && !okB) { if (deep || w.length < 7) continue; if (okA && !real.has(b)) { const t = unglue(r, 1); if (t === r) continue; r = t; } else { const t = unglue(l, 1); if (t === l) continue; l = t; } }
      const v = Math.max(okA ? a.length : 0, okB ? b.length : 0) + (l.includes(' ') || r.includes(' ') ? 0 : 5); if (v > bs) { bs = v; best = l + ' ' + r; }
    }
    return best || w;
  }
  // Small, tight print loses several spaces at once: "funandenjoy", "storywithyour". Cut into the fewest and longest known words.
  function cutUp(w) {
    const k = w.toLowerCase(), n = k.length; if (n < 8 || known(k) || NAMES.test(k)) return w; const best = Array(n + 1).fill(null); best[0] = [0, []];
    for (let j = 1; j <= n; j++) for (let i = Math.max(0, j - 14); i < j; i++) if (best[i]) {
      const p = k.slice(i, j), small = SMALL.test(p) && p !== 'i'; if (!small && !(p.length > 2 && real.has(p))) continue;
      const cost = best[i][0] + (small ? 1.6 : p.length === 3 ? 2.2 : 1.7) - p.length * .02; if (!best[j] || cost < best[j][0]) best[j] = [cost, [...best[i][1], w.slice(i, j)]];
    }
    const b = best[n] && best[n][1]; return b && b.length < 6 && b.some(p => p.length > 3) && b.every((p, i) => p.length > 1 || i) ? b.join(' ') : w;
  }
  function known(w) { if (!root.WORDS || !root.WORDS.real) return false; if (!real) { real = unpack(root.WORDS.real); rare = unpack(root.WORDS.rare); } return real.has(w) || rare.has(w); }
  // "turle" -> "turtle": one letter was not seen. Only when exactly one common word fits.
  const regrow = t => !known('the') ? t : t.replace(/[a-z]{5,}/g, (w, i) => {
    if (/[A-Za-z'’]/.test(t[i - 1] || '') || /[A-Za-z'’]/.test(t[i + w.length] || '') || known(w)) return w; const fit = new Set();
    for (let k = 0; k <= w.length; k++) for (const c of 'abcdefghijklmnopqrstuvwxyz') { const v = w.slice(0, k) + c + w.slice(k); if (real.has(v)) fit.add(v); } return fit.size === 1 ? [...fit][0] : w;
  });
  // How much of an English text is not words at all? Blurred print gives "coar ol many coiors", often with full confidence.
  const SHORT = /^(lbs?|yds?|hrs?|mins?|secs?|tsp|tbsp|gal|kgs?|cms?|mph|approx|etc|blvd|ave|hwy|pkwy|ped|xing)$/i; // not words, but print all the same
  function odd(t) { if (!known('the')) return 0; const w = (t.match(/[A-Za-z'’]+/g) || []).filter(x => x.length > 2 && !SHORT.test(x)), bad = w.filter(x => !/['’]/.test(x) && !/^[A-Z]/.test(x) && !known(x.toLowerCase())).length; return bad > 1 ? bad / w.length : 0; }
  const spaced = t => { if (!known('the')) return t; return t.replace(/([a-z]in['’])(?=[a-z]{2})/g, '$1 ').replace(/[A-Za-z]{3,}(?!['’A-Za-z])/g, (w, i) => /['’]/.test(t[i - 1] || '') || /[A-Z]/.test(w.slice(1)) || (/^[A-Z]/.test(w) && w[0] !== 'I' && !/^(To|In|On|At|And|But|For|With|As|So|Of)(the|my|his|her|a|in|on|it|he|she|you|we)$/.test(w)) ? /^A[A-Z]{3,}$/.test(w) && !known(w.toLowerCase()) && real.has(w.slice(1).toLowerCase()) ? 'A ' + w.slice(1) : /^[A-Z]{8,}$/.test(w) ? cutUp(w) : w : (u => u === w ? cutUp(w) : u)(unglue(w))); };

  // Someone points at a place before the whole page is read: which line should be read next, so that the sentence there is complete soonest?
  // Gives { read: a frame }, or { s: the sentence, or null when there is none }.
  function toward(p, left, lines, W, H, hand, near) {
    // Pinyin above the characters keeps the lines of one text further apart. Small frames right above a Chinese line tell it, read or not.
    if (lines.some(l => l.ruby || isCJK(l.text) && [...lines, ...left].some(b => { const dx = b.cx - l.cx, dy = b.cy - l.cy, v = -dx * l.uy + dy * l.ux; return b.h < l.h * .8 && v < -l.h * .4 && v > -l.h * 1.8 && Math.abs(dx * l.ux + dy * l.uy) < (b.w + l.w) / 2; }))) for (const l of lines) l.ruby = true;
    const off = b => { const dx = p.x - b.cx, dy = p.y - b.cy, u = Math.max(0, Math.abs(dx * b.ux + dy * b.uy) - b.w / 2), v = -dx * b.uy + dy * b.ux; return u > Math.max(b.h * .6, near * .6) || v < -b.h * .6 || v > b.h * .6 + near ? 1e9 : Math.max(0, Math.abs(v) - b.h * .5) + Math.abs(v - b.h * .35) * .3 + u * 1.5; };
    const copy = () => lines.map(l => ({ ...l, chars: l.chars.map(c => ({ ...c })) })), s = lines.length ? hit(sentences(copy(), W, H, hand), p.x, p.y, near) : null;
    const d = l => l.reduce((m, b) => Math.min(m, off(b)), 1e9), open = left.filter(b => off(b) < 1e9).sort((a, b) => off(a) - off(b))[0];
    // Another line lies nearer to the place than all that were read. Small print close to larger print may be pinyin: the larger comes first.
    if (open && (!s || off(open) <= d(lines))) { const big = left.filter(b => b.h > open.h * 1.25 && Math.abs((b.cy - open.cy) * open.ux - (b.cx - open.cx) * open.uy) < b.h * 1.6 && Math.abs((b.cx - open.cx) * open.ux + (b.cy - open.cy) * open.uy) < (b.w + open.w) / 2)[0]; return { read: big || open }; }
    if (!s) return { s: null };
    // What stands beside, above and below can still change it: a sentence goes on there, or the text has columns, or a finger parts the lines.
    const all = [...lines, ...left].filter(b => !b.lone), rel = (g, b) => { const dx = b.cx - g.cx, dy = b.cy - g.cy, big = Math.max(g.h, b.h); return { u: Math.abs(dx * g.ux + dy * g.uy) - (b.w + g.w) / 2, v: (-dx * g.uy + dy * g.ux), big, like: Math.min(g.h, b.h) > big * .45 }; };
    const beside = (g, b) => { const r = rel(g, b); return r.like && Math.abs(r.v) < r.big * .6 && r.u < r.big * 8; }, stacked = (g, b) => { const r = rel(g, b); return r.like && Math.abs(r.v) >= r.big * .6 && Math.abs(r.v) < r.big * 2.8 && r.u < 0; };
    const seen = new Set(), todo = s.segs.map(g => ({ g, n: 0 })); let split = false; const zone = [];
    // The zone: the sentence, the lines right above and below it, and whatever stands beside those. With nothing side by side that is enough. Otherwise all of that text is read.
    for (let q; q = todo.shift();) for (const b of all) if (!seen.has(b)) {
      const row = beside(q.g, b), on = Math.abs(b.cx - q.g.cx) < b.h * .3 && Math.abs(b.cy - q.g.cy) < b.h * .3; if (!on && !row && !(stacked(q.g, b) && q.n < 1)) continue;
      seen.add(b); zone.push(b); if (row && !on) split = true; todo.push({ g: b, n: on || row ? q.n : q.n + 1 });
    }
    if (split) for (let k = 0, from = zone.slice(); k < 1 && from.length; k++) { const more = []; for (const g of from) for (const b of all) if (!seen.has(b) && (beside(g, b) || stacked(g, b))) { seen.add(b); more.push(b); } zone.push(...more); from = more; }
    const rest = zone.filter(b => left.includes(b)); if (rest.length) { const y = s.segs[0], far = b => Math.hypot(b.cx - y.cx, b.cy - y.cy); return { read: rest.sort((a, b) => far(a) - far(b))[0] }; }
    return { s };
  }

  async function create({ ort, load, opts }) {
    const dict = new TextDecoder().decode(await load('dict.txt')).replace(/\r/g, '').split('\n'); if (dict[dict.length - 1] === '') dict.pop();
    const det = await ort.InferenceSession.create(new Uint8Array(await load('det.ort')), opts);
    const rec = await ort.InferenceSession.create(new Uint8Array(await load('rec.onnx')), opts);
    async function readBox(img, b) {
      const r = recInput(img, b), out = (await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', r.t, [1, 3, 48, r.W]) }))[rec.outputNames[0]], [, T, C] = out.dims; return { r, T, ch: mend(decode(out.data, T, C, dict)) };
    }
    const mean = ch => ch.reduce((s, c) => s + c.p, 0) / (ch.length || 1), worth = ch => ch.reduce((s, c) => s + (HAN.test(c.c) ? c.p - .5 : c.p < .5 || /[a-z]/i.test(c.c) ? -.2 : 0), 0); // sure characters count, unsure ones count against
    return {
      // onLine hears of every line as it is read. quit, if given, is asked between the lines: true stops the work.
      // guide: { aim() gives the place someone points at while the reading goes on, or null; found(sentence) is told what stands there }
      async read(img, side = 960, onLine, quit, guide) {
        const t0 = performance.now(), d = detInput(img, side), t1 = performance.now();
        const pm = (await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', d.t, [1, 3, d.h, d.w]) }))[det.outputNames[0]].data;
        const bs = join(boxes(pm, d)), t2 = performance.now(), lines = [];
        // Largest letters first. Once two lines have proved to be pinyin, small print above other Chinese lines is skipped unread.
        bs.sort((a, b) => b.h - a.h); let skipped = 0, vain = 0, tries = 0, fits = 0, print = null; const chinese = []; // fits: the height of a frame that held characters only. print: how small and how far above its line the pinyin is
        const left = bs.slice(); let aim = null, told = false;
        while (left.length) {
          let b = left[0]; if (guide) { const p = guide.aim(); if (p !== aim) { aim = p; told = false; } if (aim && !told) { if (print || fits) for (const l of lines) l.ruby = true; const t = toward(aim, left, lines, img.width, img.height, guide.hand, Math.max(img.width, img.height) * .05); if (t.read) b = t.read; else { told = true; guide.found(t.s, aim); continue; } } }
          left.splice(left.indexOf(b), 1);
          if (quit && await quit()) return { stopped: true, lines: [], skipped: 0, tries, ms: { prep: t1 - t0, find: t2 - t1, read: performance.now() - t2, total: performance.now() - t0 } };
          if (b.h > b.w * 1.6) continue; // vertical text is not supported yet
          if (b.lone && lines.some(l => Math.abs(l.cx - b.cx) < (l.w + b.w) / 2 && Math.abs(l.cy - b.cy) < (l.h + b.h) * .4)) continue; // already read
          if (print && b.h < print.h * 1.3 && chinese.some(c => { const x = b.cx - c.cx, y = b.cy - c.cy, v = x * c.uy - y * c.ux; return v > 0 && v < print.v * 1.25 && Math.abs(x * c.ux + y * c.uy) < (b.w + c.w) / 2; })) { skipped++; continue; }
          // A gap and then more text on the same line: a full stop may stand in the gap, outside both frames. Take it in.
          if (!b.lone) for (const o of bs) if (o !== b && !o.lone && Math.min(o.h, b.h) > Math.max(o.h, b.h) * .6) {
            const dx = o.cx - b.cx, dy = o.cy - b.cy, u = dx * b.ux + dy * b.uy, gap = u - (o.w + b.w) / 2; if (u < 0 || Math.abs(-dx * b.uy + dy * b.ux) > b.h * .4 || gap < b.h * .3 || gap > b.h * 2) continue;
            const e = Math.min(gap, b.h * .9); b = { ...b, w: b.w + e, cx: b.cx + b.ux * e / 2, cy: b.cy + b.uy * e / 2 }; break;
          }
          const raw = b; if (!b.lone) b = unbend(pm, d, b);
          // Pinyin printed close above the characters is easily caught in the same box, and then the whole line reads badly.
          // So try the lower part alone, where the characters are, and keep what reads best. Once that has helped, the height
          // of the characters is known: taller frames start with the lower part, and the others need no second try.
          const long = !b.lone && raw.w > raw.h * 2.5, low = (k, turn = 0) => { const h = raw.h * k, v = (raw.h - h) / 2, a = Math.cos(turn), e = Math.sin(turn); return { ...raw, h, cx: raw.cx - v * raw.uy, cy: raw.cy + v * raw.ux, ux: raw.ux * a - raw.uy * e, uy: raw.uy * a + raw.ux * e }; };
          const pitch = (o, c) => { const x = o.ch.filter(c => HAN.test(c.c)).map(q => (q.t + .5) / o.T * o.r.W / o.r.cw * c.w), g = x.slice(1).map((v, i) => v - x[i]).sort((p, q) => p - q); return g.length > 1 ? g[g.length >> 1] : 0; }; // how far apart the characters stand
          let k0 = 0, r, T, ch; tries++;
          const tall = fits && raw.h > fits * 1.3;
          if (long && tall) { const c = low(fits / raw.h), o = await readBox(img, c); if (o.ch.filter(c => HAN.test(c.c)).length > 2 && mean(o.ch) > .85) { ({ r, T, ch } = o); b = c; k0 = 1; } }
          if (!k0) ({ r, T, ch } = await readBox(img, b)); if (!ch.length) continue;
          if (long && (k0 || ch.filter(c => HAN.test(c.c)).length > 3 && mean(ch) < .95 && vain < 2 && (!fits || tall))) {
            if (!k0) {
              let best = { b, r, T, ch, v: worth(ch) }; const sure = () => k0 && mean(best.ch) > .94, go = async c => { tries++; const o = await readBox(img, c), v = worth(o.ch); if (v > best.v + .15 && mean(o.ch) > mean(best.ch) + .015) { best = { b: c, ...o, v }; return true; } return false; };
              if (await go(low(.62))) { k0 = .62; if (!sure() && await go(low(.5))) k0 = .5; } else if (await go(low(.78))) k0 = .78;
              if (k0) { fits = best.b.h; vain = 0; } else vain++;
              if (k0 && mean(best.ch) < .88) for (const t of [.02, -.02]) if (await go(low(k0, t))) break;
              ({ b, r, T, ch } = best);
            }
            if (k0) { // still taller than its characters are wide apart? Then some pinyin is left on top; the frame should fit the characters.
              const h = pitch({ r, T, ch }, b) * 1.25;
              if (h && h < b.h) { const v = (b.h - h) / 2; b = { ...b, h, cx: b.cx - v * b.uy, cy: b.cy + v * b.ux }; }
            }
          }
          if (b.lone && !/^[aAI]$/.test(ch.map(c => c.c).join('').trim())) continue;
          const conf = mean(ch);
          // position of each character along the line, 0..1
          for (const c of ch) c.x = Math.min(1, (c.t + .5) / T * r.W / r.cw);
          const line = { ...b, chars: ch, text: ch.map(c => c.c).join(''), conf }; if (isCJK(line.text)) chinese.push(line); else if (isPinyin(line, chinese)) { const v = Math.min(...chinese.filter(c => above(line, { ...c, h: Math.max(c.h, raw.h * 1.2) })).map(c => (line.cx - c.cx) * c.uy - (line.cy - c.cy) * c.ux)); if (toned(line.text) && Number.isFinite(v)) print = { h: Math.max(print ? print.h : 0, raw.h), v: Math.max(print ? print.v : 0, v) }; }
          lines.push(line); if (!b.lone && b.h > 50 && /^[A-Z]{2}/i.test(line.text)) { const one = loneLetter(img, b); if (one) { const l = { ...one, lone: true }; bs.push(l); left.push(l); } }
          onLine && onLine(line);
        }
        if (print || fits) for (const l of lines) l.ruby = true;
        return { lines, skipped, tries, ms: { prep: t1 - t0, find: t2 - t1, read: performance.now() - t2, total: performance.now() - t0 } };
      }
    };
  }

  // --- lines -> sentences ---
  const plainText = l => l.chars.map(c => c.c).join('');
  // Where a line holds an empty stretch wider than k times its height: [[from, to], ...], 0..1 along the line
  function wideGaps(l, k) {
    const cs = l.chars.filter(c => c.c.trim()), out = []; if (cs.length < 4) return out; const step = cs.slice(1).map((c, i) => (c.x - cs[i].x) * l.w).sort((a, b) => a - b)[cs.length - 1 >> 1];
    // A Chinese comma or full stop fills half its square, and a full stop is followed by a wider space: neither is a hole.
    const own = c => /[，。！？、；：”」』）]/.test(c) ? .6 : /[.!?]/.test(c) ? .2 : 0;
    for (let i = 1; i < cs.length; i++) if ((cs[i].x - cs[i - 1].x) * l.w - step > l.h * (k + own(cs[i - 1].c))) out.push([cs[i - 1].x + step / l.w / 2, cs[i].x - step / l.w / 2]); return out;
  }
  function splitAt(l, gaps) {
    if (!gaps.length) return [l]; const out = []; let a = 0;
    for (const [from, to] of [...gaps, [1, 1]]) {
      const e = from, cs = l.chars.filter(c => c.x >= a && c.x <= e && !(c.x === a && a > 0)), w = (e - a) * l.w, mid = ((a + e) / 2 - .5) * l.w;
      if (cs.some(c => c.c.trim())) out.push({ ...l, w, cx: l.cx + mid * l.ux, cy: l.cy + mid * l.uy, chars: cs.map(c => ({ ...c, x: (c.x - a) / (e - a) })), text: cs.map(c => c.c).join('') }); a = to;
    }
    return out;
  }
  // Where the letters themselves begin and end in the frame, which is always a bit wider
  function inked(l) {
    if (l.ink && l.inkOf === l.chars) return l.ink; const cs = l.chars.filter(c => c.c.trim()); l.inkOf = l.chars; if (cs.length < 2) return l.ink = [0, l.w];
    const step = Math.min(l.h, (cs[cs.length - 1].x - cs[0].x) * l.w / (cs.length - 1)); return l.ink = [Math.max(0, cs[0].x * l.w - step / 2), Math.min(l.w, cs[cs.length - 1].x * l.w + step / 2)];
  }
  const inLane = (l, g) => g.of.has(l.key), sideOf = (l, g) => { const x = g.at(l.ry); const [a, b] = inked(l), o = l.rx - l.w / 2; return o + b < x + g.h * .3 ? -1 : o + a > x - g.h * .3 ? 1 : 0; };
  // The empty lane between two columns of text: at least two rows, one above the other, that break off and go on at the same place.
  // A finger over the text leaves such holes too. But the text above it runs across, and the lines beyond it do not start in one line.
  function gutters(lines, lay, hand) {
    const size = l => (l.text.match(/[\u3400-\u9fff]/g) || []).length * 2.4 + (l.text.match(/[A-Za-z]/g) || []).length, starts = l => /^["“'‘(]?([A-Z0-9]|[\u3400-\u9fff])/.test(plainText(l).trim());
    // The finder often takes both columns as one line. Then the lane is a wide space inside it. So every line is taken apart at its wide spaces first, just for this search.
    lines.forEach((l, i) => { l.key = i + 1; }); const L = lines.flatMap(l => { const t = splitAt(l, wideGaps(l, .45)); return t.map((x, i) => ({ ...lay(x), left: t.slice(0, i + 1).reduce((n, o) => n + size(o), 0), right: t.slice(i).reduce((n, o) => n + size(o), 0) })); });
    const l0 = l => l.rx - l.w / 2 + inked(l)[0], l1 = l => l.rx - l.w / 2 + inked(l)[1];
    const across = (m, a, b) => l0(m) < a && l1(m) > b && !wideGaps(m, .3).some(([f, t]) => { const o = m.rx - m.w / 2; return Math.min(o + t * m.w, b) - Math.max(o + f * m.w, a) > m.h * .1; });
    const pairs = []; for (const p of L) { let q = null; for (const m of L) if (m !== p && Math.abs(m.ry - p.ry) < Math.max(m.h, p.h) * .5 && Math.min(m.h, p.h) > Math.max(m.h, p.h) * .6 && m.rx > p.rx && (!q || l0(m) < l0(q) - q.h * .6 || l0(m) < l0(q) + q.h * .6 && Math.abs(m.ry - p.ry) < Math.abs(q.ry - p.ry))) q = m; if (q && l0(q) - l1(p) > -p.h * .1) pairs.push([p, q]); }
    pairs.sort((a, b) => a[0].ry - b[0].ry); const lanes = [], used = new Set(), end = l => /[.!?。！？]["'”’]?\s*$/.test(plainText(l));
    for (const s of pairs) {
      if (used.has(s) || !starts(s[1])) continue; const run = [s];
      for (let more = true; more;) { more = false; const [p, q] = run[run.length - 1]; for (const t of pairs) { const dy = t[0].ry - p.ry, h = p.h, a = Math.max(l1(t[0]), l1(p)), b = Math.min(l0(t[1]), l0(q)); if (used.has(t) || dy < h * .5 || dy > h * 3 || Math.abs(l0(t[1]) - l0(q)) > h * .6 || b - a < h * .15 || L.some(m => m.ry > p.ry + h * .4 && m.ry < t[0].ry - h * .4 && across(m, a, b))) continue; run.push(t); more = true; break; } }
      const [p, q] = s, mean = (k, side) => run.reduce((n, r) => n + r[k][side], 0) / run.length, h = run.reduce((n, r) => n + r[0].h, 0) / run.length;
      if (run.length < 2) { const t = plainText(q).trim(); if (!(l0(q) - l1(p) > p.h * .45 && p.left > (!hand && l0(q) - l1(p) > p.h * 1.2 ? 7 : 14) && q.right > 9 && /^["“'‘(]?[A-Z]/.test(t) && end(q) && t.split(/\s+/).length > 2 && !/[.!?。！？,，]["'”’]?\s*$/.test(plainText(p)))) continue; }
      else {
        if (mean(0, 'left') < 12 || mean(1, 'right') < 12) continue;
        if (run.length < 3 && run.every(([p, q]) => p.key === q.key) && run.some(([p, q]) => l0(q) - l1(p) < h * .7)) continue; // two wide spaces above each other in an even-edged text
        // a line of the same size close above that runs across: the hole below it is a finger, not a lane
        if (L.some(m => m.ry < p.ry - h * .5 && m.ry > p.ry - h * 3 && m.h > h * .75 && m.h < h * 1.3 && across(m, l1(p), l0(q)))) continue;
        // A hand is in the picture: a hole as wide as a finger is the finger.
        if (hand && run.reduce((n, [p, q]) => n + l0(q) - l1(p), 0) / run.length > h) continue;
        // Further up it may still be the same text, with a short line between. Then the edge must be as straight as only print is.
        const edge = run.map(([, q]) => [q.ry, l0(q)]), e0 = edge[0], e1 = edge[edge.length - 1], bend = Math.max(...edge.map(([y, x]) => Math.abs(x - e0[1] - (e1[1] - e0[1]) * (y - e0[0]) / (e1[0] - e0[0] || 1))));
        if ((run.length < 4 || bend > h * .25) && L.some(m => m.ry < p.ry - h * .5 && m.ry > p.ry - h * 7 && m.h > h * .75 && m.h < h * 1.3 && across(m, l1(p), l0(q)))) continue;
        // The two halves of a Chinese verse stand in one line and belong together: as many characters on both sides, a comma after the first or no marks at all.
        const han = l => plainText(l).replace(/[^\u3400-\u9fff]/g, '').length, verse = run.filter(([p, q]) => han(p) > 2 && han(p) < 9 && Math.abs(han(p) - han(q)) < 2 && !/[A-Za-z]/.test(p.text + q.text));
        if (verse.length > run.length * .7 && (verse.filter(([p, q]) => /[，,；;]\s*$/.test(plainText(p)) || /[。！？]\s*$/.test(plainText(q)) && !/[。！？]\s*$/.test(plainText(p))).length > verse.length * .4 || run.length < 5 && !verse.some(([p, q]) => /[，。！？；,]/.test(p.text + q.text)))) continue;
      }
      for (const t of run) used.add(t);
      const xs = run.map(([p, q]) => [p.ry, (Math.max(l1(p), l0(q) - h) + l0(q)) / 2]), y0 = xs[0], y1 = xs[xs.length - 1], slope = y1[0] - y0[0] > h ? (y1[1] - y0[1]) / (y1[0] - y0[0]) : 0;
      const g = { h, rows: run.length, y0: y0[0], y1: y1[0], at: y => y0[1] + (y - y0[0]) * Math.max(-.2, Math.min(.2, slope)), of: new Set(run.flat().map(l => l.key)) }; lanes.push(g);
      // The columns go on above and below, where the rows do not stand level or one side has ended.
      if (run.length > 1) for (let more = true; more;) {
        more = false; for (const l of L) if (!g.of.has(l.key) && sideOf(l, g) && L.some(m => g.of.has(m.key) && sideOf(m, g) === sideOf(l, g) && Math.abs(m.ry - l.ry) < Math.max(m.h, l.h) * 2.6 && Math.min(m.h, l.h) > Math.max(m.h, l.h) * .6 && l0(m) < l1(l) && l1(m) > l0(l) && !L.some(o => (o.ry - l.ry) * (o.ry - m.ry) < 0 && !sideOf(o, g) && l0(o) < l1(l) && l1(o) > l0(l)))) { if (L.some(o => o.key === l.key && o !== l && sideOf(o, g) !== sideOf(l, g))) continue; g.of.add(l.key); g.y0 = Math.min(g.y0, l.ry); g.y1 = Math.max(g.y1, l.ry); more = true; }
      }
    }
    // Cut the lines that run over a lane; all others stay whole.
    if (!lanes.length) return { lines, lanes };
    return { lanes, lines: lines.flatMap(l => {
      const at = []; for (const g of lanes) { const mine = g.of.has(l.key); if (!mine && (g.rows < 2 || l.ry < g.y0 - g.h * 2 || l.ry > g.y1 + g.h * 2 || l.h > g.h * 1.4 || l.h < g.h * .7)) continue;
        const x = (g.at(l.ry) - (l.rx - l.w / 2)) / l.w; for (const w of wideGaps(l, .3)) if (x > w[0] - g.h * .35 / l.w && x < w[1] + g.h * .35 / l.w && !at.includes(w)) { at.push(w); g.of.add(l.key); break; } }
      return splitAt(l, at.sort((a, b) => a[0] - b[0])).map(lay); }) };
  }
  const END = /[.!?。！？…．]/, SAID = /^[^“”。！？!?.]{0,12}(说|问|喊|叫|道|答|想|笑)[^“”]{0,6}([。！？!?.，,]|$)/, CLOSE = /["'”’」』）)]/;
  function sentences(lines, W, H, hand) {
    let L = lines.filter(l => l.conf > (l.text.length < 3 && !/^[AaI]$|^[\u3400-\u9fff][。！？]$/.test(l.text) ? .8 : .6) && /[A-Za-z0-9\u3400-\u9fff]/.test(l.text));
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
    // page numbers: digits alone on the highest or lowest line. But "SPEED LIMIT 25" is a sign.
    if (L.length > 1) { const lo = Math.min(...L.map(l => l.cy)), hi = Math.max(...L.map(l => l.cy)); L = L.filter(l => !(/^[\s\-–—·.]*\d{1,3}[\s\-–—·.]*$/.test(l.text) && (l.cy > hi - l.h * 1.5 || l.cy < lo + l.h * 1.5) && !L.some(o => o !== l && l.h > o.h * .85 && Math.hypot(o.cx - l.cx, o.cy - l.cy) < l.h * 2.2 && /[A-Z]{3}/.test(o.text)))); }
    if (!L.length) return [];
    // A frame that holds a wide empty stretch between two letters is really two frames.
    L = L.flatMap(l => splitAt(l, wideGaps(l, 1.3)));
    // Two words of a row of single words may share a frame: "yellow  lemon"
    const oneWord = l => /^[\u3400-\u9fff]{2,4}$/.test(l.text.replace(/[\s_、。·.\-]/g, ''));
    L = L.flatMap(l => { if (!isCJK(l.text) || oneWord(l) && l.text.length < 4) return [l]; const w = wideGaps(l, .4); return w.length && (L.filter(m => m !== l && oneWord(m) && Math.abs((m.cy - l.cy) * l.ux - (m.cx - l.cx) * l.uy) < l.h * .7).length > 1 || w.length > 2) && splitAt(l, w).every(oneWord) ? splitAt(l, w) : [l]; });
    const verse = l => (/^[\u3400-\u9fff]{5,7}[，。！？]?$/.exec(l.text.trim()) || [''])[0].replace(/[，。！？]/, '').length; // half a line of verse
    const alone = l => oneWord(l) || /^[A-Za-z][A-Za-z'’-]+$/.test(l.text.trim()); // a word by itself
    // straighten with the common tilt. Long lines tell it well; short words tell it by how their neighbours stand.
    const tilts = L.map(l => [Math.atan2(l.uy, l.ux), l.w > l.h * 4 ? l.w : l.w * .1]);
    for (const l of L) { let o = null, d = l.h * 6; for (const m of L) if (m !== l) { const u = (m.cx - l.cx) * l.ux + (m.cy - l.cy) * l.uy - (l.w + m.w) / 2, v = (m.cy - l.cy) * l.ux - (m.cx - l.cx) * l.uy; if (u > -l.h * .3 && u < d && Math.abs(v) < l.h * .6 && Math.min(l.h, m.h) > Math.max(l.h, m.h) * .6) { d = u; o = m; } } if (o) tilts.push([Math.atan2(o.cy - l.cy, o.cx - l.cx), Math.hypot(o.cx - l.cx, o.cy - l.cy)]); }
    tilts.sort((a, b) => a[0] - b[0]); let half = tilts.reduce((n, t) => n + t[1], 0) / 2; const ang = (tilts.find(t => (half -= t[1]) <= 0) || tilts[0])[0], ca = Math.cos(-ang), sa = Math.sin(-ang);
    const lay = l => ({ ...l, rx: l.cx * ca - l.cy * sa, ry: l.cx * sa + l.cy * ca }); L = L.map(lay); const numbers = lines.filter(l => /^\s*\d{1,3}\s*$/.test(l.text)).map(lay);
    // Two texts side by side are read one after the other, not line by line across both.
    const found = gutters(L, lay, hand); L = found.lines; const lanes = found.lanes;
    const apart = (l, m) => lanes.some(g => (inLane(l, g) || inLane(m, g)) && sideOf(l, g) !== sideOf(m, g));
    // group into blocks: same size, stacked closely, overlapping sideways
    const blocks = [];
    for (const l of L.sort((a, b) => a.ry - b.ry || a.rx - b.rx)) {
      let best = null, bd = 1e9, mix = false; const near = new Set(); // blocks this line ties together
      for (const b of blocks) for (const m of b) {
        if (lanes.length && apart(l, m)) continue;
        const hh = Math.max(m.h, l.h), hl = Math.min(m.h, l.h), ratio = hl / hh, dy = l.ry - m.ry, gapx = Math.abs(l.rx - m.rx) - (l.w + m.w) / 2;
        const [a, z] = l.rx < m.rx ? [l, m] : [m, l], ink = z.rx - z.w / 2 + inked(z)[0] - (a.rx - a.w / 2 + inked(a)[1]), same = Math.abs(dy) < hh * .5 && (alone(l) && alone(m) || verse(l) && verse(l) === verse(m) ? gapx < hh * 4 : gapx < hh * 1.2 && ink < hh * (isCJK(l.text) ? 3 : 2)), below = dy >= hh * .5 && dy < hh * (l.ruby && m.ruby ? 2.6 : 1.9) && gapx < 0; // pinyin between the lines keeps them further apart
        // Titles mix sizes: "a DINOSAUR, and a SHARK". Small words beside a big one, or carrying on below it, belong to it.
        const beside = ratio > .09 && Math.abs(dy) < hh * .5 && gapx < hh * .6 && gapx > -hl * 1.5, on = b.mixed || /[,，]\s*$/.test(m.text) || /^[a-z]/.test(l.text);
        const under = ratio > .3 && dy > 0 && dy < (m.h + l.h) * .5 + hl * .7 && gapx < 0 && on && !/[。！？!?]\s*$/.test(m.text);
        if (ratio > .6 ? same || below : beside || under) { const D = Math.abs(dy) + Math.max(0, gapx); if (D < bd) { bd = D; best = b; mix = ratio <= .6; } if (on || Math.abs(dy) < hh * .5) near.add(b); }
      }
      if (best) { best.push(l); if (mix) best.mixed = true; for (const b of near) if (b !== best && !(lanes.length && b.some(m => best.some(o => apart(m, o))))) { best.push(...b); if (b.mixed) best.mixed = true; blocks.splice(blocks.indexOf(b), 1); } } else blocks.push([l]);
    }
    // One or two characters of the next page look in at the side of the picture, cut off. Beside a real text they are not worth reading aloud.
    // Alone in the picture ("停" on a sign) they are the text itself.
    const len = b => b.reduce((n, l) => n + l.text.replace(/[^A-Za-z0-9\u3400-\u9fff]/g, '').length, 0), most = Math.max(...blocks.map(len));
    const main = (blocks.find(b => len(b) === most) || []).reduce((h, l) => Math.max(h, l.h), 0); // a big title is never a scrap
    const scrap = b => b.every(l => { const m = isCJK(l.text) ? 4 : 5, reach = Math.abs(l.ux) * l.w / 2 + Math.min(l.h * .9, W * .035); return len([l]) <= m && l.h < main * 1.3 && (l.cx - reach < 0 || l.cx + reach > W); }) && most >= 8 && len(b) * 1.5 < most;
    for (let i = blocks.length; i--;) if (scrap(blocks[i])) blocks.splice(i, 1);
    const top = b => Math.min(...b.map(l => l.ry)), left = b => Math.min(...b.map(l => l.rx - l.w / 2));
    const mid = W * .5, spread = blocks.length > 1 && blocks.every(b => { const l = left(b), r = Math.max(...b.map(x => x.rx + x.w / 2)); return r < mid * 1.08 || l > mid * .92; });
    blocks.sort((a, b) => spread && (left(a) > mid * .92) !== (left(b) > mid * .92) ? left(a) - left(b) : Math.abs(top(a) - top(b)) < Math.min(a[0].h, b[0].h) * .6 ? left(a) - left(b) : top(a) - top(b));
    const out = [];
    for (const b of blocks) {
      const rows = []; for (const l of b.sort((p, q) => p.ry - q.ry)) { const r = rows.find(r => r.every(m => Math.abs(m.rx - l.rx) > (m.w + l.w) / 2 - Math.min(m.h, l.h)) && (m => Math.abs(m.ry - l.ry) < Math.max(m.h, l.h) * .5)(r.reduce((n, m) => Math.abs(m.rx - l.rx) < Math.abs(n.rx - l.rx) ? m : n))); r ? r.push(l) : rows.push([l]); }
      let cur = null, hole = false; const flush = () => { if (cur && /[A-Za-z0-9\u3400-\u9fff]/.test(cur.text)) out.push(cur); cur = null; };
      // two boxes of one line may overlap a little: give each letter there to one box only
      for (const r of rows) {
        r.sort((p, q) => p.rx - q.rx);
        for (let i = 1; i < r.length; i++) {
          const p = r[i - 1], q = r[i], end = p.rx + p.w / 2, start = q.rx - q.w / 2; if (end <= start) continue; const cut = (end + start) / 2;
          p.chars = p.chars.filter(c => p.rx + (c.x - .5) * p.w <= cut); q.chars = q.chars.filter(c => q.rx + (c.x - .5) * q.w > cut);
        }
      }
      for (const r of rows) for (let i = r.length; i--;) if (!r[i].chars.length) r.splice(i, 1);
      // Single words side by side ("red  orange  yellow") are a list: they are read together, with a breath between them.
      const trim = (l, many) => plainText(l).replace(/^[\s_、,，·.\-]+|[\s_、,，·.\-]+$/g, '').replace(many ? /。$/ : /$^/, ''), single = (l, i, r) => { const t = trim(l, r && r.length > 3); return !/[.!?。！？…,，、:：;；"“”]/.test(t) && (isCJK(t) ? /^[\u3400-\u9fff]{2,4}$/.test(t) : /^[A-Za-z][A-Za-z'’-]+( [A-Za-z'’-]+)?$/.test(t)); };
      const gap = (p, q) => q.rx - q.w / 2 + inked(q)[0] - (p.rx - p.w / 2 + inked(p)[1]), listed = new Set(rows.filter(r => r.length > (r.every(l => isCJK(l.text)) ? 1 : 2) && r.every(single) && r.every((l, i) => !i || gap(r[i - 1], l) > l.h * .25)));
      const words = !b.mixed && listed.size && rows.every(r => r.every(single)), ends = new Set(), breath = new Set();
      if (words) for (const r of rows) if (r.length > 1) { const from = r[0], to = r[r.length - 1]; ends.add(from); ends.add(to); ends.start = ends.start || new Set(); ends.start.add(from); for (const l of r) { const t = l.chars, bare = c => /^[\s_、,，。·.\-]$/.test(c.c); while (t.length && bare(t[t.length - 1])) t.pop(); while (t.length && bare(t[0])) t.shift(); if (l !== to) breath.add(l); } }
      // Two or three names in one line above a text, far apart ("Salmonidae      Oncorhynchus keta"), are names of their own.
      const names = new Set(); rows.forEach((r, i) => {
        const nx = rows[i + 1], big = l => /^["“'‘(]?([A-Z]|[\u3400-\u9fff])/.test(plainText(l).trim()), few = l => { const t = plainText(l); return !/[.!?。！？,，:：;；]\s*$/.test(t) && (isCJK(t) ? t.length < 9 : t.trim().split(/\s+/).length < 5); };
        if (words || b.mixed || !nx || !r.every(l => big(l) && few(l)) || !big(nx[0]) || i && !/[.!?。！？…]["'”’]?\s*$/.test(plainText(rows[i - 1][rows[i - 1].length - 1]))) return;
        const w = l => l.rx + l.w / 2, wide = nx.reduce((n, l) => n + l.w, 0), many = nx.reduce((n, l) => n + (isCJK(l.text) ? l.text.length : l.text.trim().split(/\s+/).length), 0);
        const mate = r.length === 1 && L.find(m => !b.includes(m) && Math.abs(m.ry - r[0].ry) < r[0].h * .5 && m.h > r[0].h * .7 && m.h < r[0].h * 1.4 && big(m) && few(m) && Math.max(gap(m, r[0]), gap(r[0], m)) > r[0].h * 1.5);
        if (mate || r.length > 1 ? r.every((l, k) => !k || gap(r[k - 1], l) > l.h * 1.5) : many > 4 && r[0].w < wide * .45 && (isCJK(r[0].text) ? r[0].text.length < 6 : plainText(r[0]).trim().split(/\s+/).length < 2) && w(r[0]) < w(nx[nx.length - 1]) - r[0].h * 4) for (const l of r) names.add(l);
      });
      // Word cards in two languages: the word and its translation stand under each other and stay together.
      if (words) for (let i = 1; i < rows.length; i++) {
        const u = rows[i - 1], d = rows[i], zh = r => r.every(l => isCJK(l.text)), en = r => !r.some(l => isCJK(l.text)); if (u.done || u.length !== d.length || !(zh(u) && en(d) || en(u) && zh(d)) || !u.every((l, k) => Math.abs(l.rx - d[k].rx) < l.h * 1.2) || d[0].ry - u[0].ry > u[0].h * 2) continue;
        const both = u.flatMap((l, k) => [l, d[k]]); u.forEach((l, k) => { breath.delete(l); breath.delete(d[k]); ends.start = ends.start || new Set(); ends.start.add(l); ends.start.delete(d[k]); ends.delete(l); ends.add(d[k]); }); rows[i - 1] = Object.assign([], { done: true }); rows[i] = Object.assign(both, { done: true });
      }
      // A list of contents: every row ends with its page number.
      const paged = rows.filter(r => r.length && r.some(l => /[A-Za-z\u3400-\u9fff]{2}/.test(l.text)) && (/[^\d.,]\s*\d{1,3}\s*$/.test(plainText(r[r.length - 1])) || numbers.some(m => m.rx > r[0].rx && Math.abs(m.ry - r[0].ry) < r[0].h * .5))), titled = rows.length > 3 && /^\s*((table of )?contents|目\s*[录錄])\s*$/i.test(rows[0].map(plainText).join(' ')) && rows.slice(1).every(r => !/[.!?。！？,，;；]\s*$/.test(plainText(r[r.length - 1]))), contents = titled || paged.length > 2 && paged.length > rows.length * .6; // on a slanted page the numbers may be too small to find: then the heading tells
      const flat = rows.flat().filter(l => l.chars.length);
      flat.forEach((l, i) => { if (i && !b.mixed) { const p = flat[i - 1].chars, two = [...p.slice(-2), ...l.chars.slice(0, 2)]; if (two.every(c => c.alt)) mend(two); } }); // a word split over two lines
      for (const [k, l] of flat.entries()) {
        // A dot in front of a line starts a point of a list, and a line in capitals above a text is its heading: neither runs on from the line before.
        const said = l.chars.map(c => c.c).join(''), dot = /^\s*[•·●▪■◦‣]\s*(?=\S)/.exec(said), up = k && !b.mixed && flat.length > 3 && flat[k - 1].chars.map(c => c.c).join('').trim();
        if (dot && k || contents && k && !rows.some(r => r.includes(l) && r.includes(flat[k - 1])) || names.has(l) || k && names.has(flat[k - 1]) || k && words && (ends.start && ends.start.has(l) || ends.has(flat[k - 1]) && !breath.has(flat[k - 1]))) flush(); if (dot && dot[0].length < l.chars.length) l.chars = l.chars.slice(dot[0].length);
        else if (up && /^[^a-z\u3400-\u9fff]*$/.test(up) && (up.match(/[A-Z]{2,}/g) || []).length > 1 && /^["“]?([A-Z][a-z]*)( [A-Za-z'’,]+){3}/.test(said.trim()) && /[a-z]{2}/.test(said)) flush();
        const cs = l.chars, more = flat[k + 1] && /^[a-z]/.test(flat[k + 1].chars[0].c); let from = 0;
        if (b.mixed && flat[k + 1] && cs.length > 1 && cs[cs.length - 1].c === '.' && (l.text.match(/[A-Z]/g) || []).length > l.text.length * .5) cs[cs.length - 1].c = ','; // a title goes on over its lines
        cs.forEach((c, i) => { if (/[!:|]/.test(c.c) && cs[i - 1] && cs[i + 1] && /[A-Z]/.test(cs[i - 1].c) && /[A-Z]/.test(cs[i + 1].c)) c.c = 'I'; }); // D!NOSAUR
        const add = (a, z) => {
          if (z <= a) return; let s = cs.slice(a, z).map(c => c.c).join('').trim(); if (!s) return;
          if (!cur) { cur = { text: '', segs: [], p: [], hole }; hole = false; }
          const pc = cur.text.slice(-1); if (cur.text) { if (/[A-Za-z]-$/.test(cur.text) && /^[a-z]/.test(s)) cur.text = cur.text.slice(0, -1); else if (!(isCJK(pc) || /[，。！？：；、“”]/.test(pc)) || /^[A-Za-z]/.test(s)) cur.text += ' '; }
          cur.text += s; cur.p.push(...cs.slice(a, z).map(c => c.p));
          const x0 = a === 0 ? 0 : (cs[a - 1].x + cs[a].x) / 2, x1 = z === cs.length ? 1 : (cs[z - 1].x + cs[z].x) / 2;
          const letters = []; for (let i = a; i < z; i++) if (LETTER.test(cs[i].c)) letters.push([cs[i].c, i === a ? x0 : (cs[i - 1].x + cs[i].x) / 2, i === z - 1 ? x1 : (cs[i].x + cs[i + 1].x) / 2]);
          cur.segs.push({ x0, x1, cx: l.cx, cy: l.cy, w: l.w, h: l.h, ux: l.ux, uy: l.uy, letters });
        };
        for (let i = 0; i < cs.length; i++) if (END.test(cs[i].c)) {
          // "Mr." and "3.5" do not end a sentence
          const word = cs.slice(from, i).map(c => c.c).join(''); if (cs[i].c === '.' && (/(^|\s)(Mr|Mrs|Ms|Dr|St|Mt|vs)$/.test(word) || (cs[i + 1] && /[0-9a-z]/.test(cs[i + 1].c)))) continue;
          let j = i + 1; while (j < cs.length && (END.test(cs[j].c) || CLOSE.test(cs[j].c))) j++;
          const rest = cs.slice(j).map(c => c.c).join('').trim(); add(from, j); from = j; i = j - 1;
          // "Was" and "was" differ only in size. No quotes before it? Then it starts a new sentence.
          if (/^[wcovsxz]/.test(rest) && /[!?]/.test(cs[j - 1].c) && !/["“”]/.test(cur ? cur.text : '') && !/^(said|cried|called|whispered|shouted|sang|sighed|squeaked)\b/.test(rest)) { const c = cs.slice(j).find(c => c.c.trim()); c.c = c.c.toUpperCase(); }
          // "moon. was round": a wide gap means that a hand lies on "It". Never join such pieces. No gap: the full stop was a comma.
          else if (cs[j - 1].c === '.' && /[a-z]{3}$/.test(word) && (/^[a-z]/.test(rest) || !rest && more)) { const nx = cs.slice(j).find(c => c.c.trim()); if (nx && (nx.x - cs[j - 1].x) * l.w > l.h * 1.15) { flush(); hole = true; } else if (cur) cur.text = cur.text.replace(/\.(\s*)$/, ',$1'); continue; }
          else if (/^[a-z]/.test(rest) || (!rest && more)) continue; // “Boo!” said the owl.
          if (/[”」』]/.test(cs[j - 1].c) && !/[:：][“「『]/.test((cur ? cur.text : '')) && SAID.test(rest || (flat[k + 1] ? flat[k + 1].text : ''))) continue; // “快来！”它大喊。
          flush();
        }
        add(from, cs.length); if (cur && breath.has(l)) cur.text = cur.text.trimEnd() + (isCJK(l.text) ? '、' : ', ');
      }
      flush();
    }
    return out.map((s, i) => {
      const zh = (s.text.match(/[\u3400-\u9fff]/g) || []).length, en = (s.text.match(/[A-Za-z]+/g) || []).length;
      return { id: i, hole: s.hole, text: tidy(s.text, zh >= en), lang: zh >= en && zh ? 'zh' : 'en', conf: s.p.reduce((a, b) => a + b, 0) / s.p.length - (zh >= en && zh ? 0 : odd(tidy(s.text, false)) * .6), segs: s.segs, cut: s.segs.some(g => [g.x0, g.x1].some(k => { const x = g.cx + (k - .5) * g.w * g.ux, y = g.cy + (k - .5) * g.w * g.uy; return x < W * .012 || x > W * .988 || y < H * .012 || y > H * .988; })) };
    });
  }
  function tidy(t, zh) {
    t = t.replace(/\s+/g, ' ').trim();
    if (zh) return t.replace(/免子/g, '兔子').replace(/([，。])\1+/g, '$1').replace(/ (?=[\u3400-\u9fff，。！？])/g, '').replace(/,/g, '，').replace(/\?/g, '？').replace(/!/g, '！');
    t = t.replace(/(^|[\s"“‘'(])[1l](?=(?: (?:am|was|have|had|will|can|can't|want|see|like|love|think|know|do|did)\b)|['’](?:m|ll|ve|d)\b)/g, '$1I'); // "1 am"
    return regrow(spaced(respell(t))).replace(/[，、]/g, ',').replace(/。/g, '.').replace(/！/g, '!').replace(/？/g, '?').replace(/([,.!?;:])(?=[A-Za-z])/g, '$1 ');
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
  // The words of a sentence and where each one stands on the page: [{from, to, spots: [{g, x0, x1}]}]. The text may have been
  // corrected after reading, so its letters are first matched with the letters that were seen.
  const LETTER = /[A-Za-z0-9\u3400-\u9fff]/; let cutter = null;
  function wordsOf(s) {
    if (s.words && s.wordsFor === s.segs) return s.words; const seen = s.segs.flatMap(g => (g.letters || []).map(([c, x0, x1]) => ({ c: c.toLowerCase(), g, x0, x1 }))), A = []; [...s.text].reduce((at, c) => { if (LETTER.test(c)) A.push([c.toLowerCase(), at]); return at + c.length; }, 0);
    const n = A.length, m = seen.length, T = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1)), at = new Map();
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = A[i][0] === seen[j].c ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) if (A[i][0] === seen[j].c) at.set(A[i++][1], seen[j++]); else if (n - i === m - j && T[i + 1][j + 1] === T[i][j]) at.set(A[i++][1], seen[j++]); else T[i + 1][j] >= T[i][j + 1] ? i++ : j++;
    let list = [];
    if (s.lang === 'zh') { if (cutter === null) cutter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('zh', { granularity: 'word' }) : 0; list = cutter ? [...cutter.segment(s.text)].map(w => [w.index, w.index + w.segment.length]) : [...s.text].map((_, i) => [i, i + 1]); }
    else list = [...s.text.matchAll(/\S+/g)].map(w => [w.index, w.index + w[0].length]);
    s.wordsFor = s.segs; return s.words = list.filter(([a, b]) => LETTER.test(s.text.slice(a, b))).map(([from, to]) => {
      const spots = []; for (let i = from; i < to; i++) { const p = at.get(i); if (!p) continue; const o = spots.find(o => o.g === p.g); if (o) { o.x0 = Math.min(o.x0, p.x0); o.x1 = Math.max(o.x1, p.x1); } else spots.push({ g: p.g, x0: p.x0, x1: p.x1 }); } return { from, to, spots };
    });
  }
  // How alike are two texts, 0..1 (shared letter pairs, so one misread letter matters little)
  function alike(a, b) {
    const pairs = t => { t = t.toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g, ''); const m = new Map(); for (let i = 0; i < Math.max(1, t.length - 1); i++) { const k = t.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
    const A = pairs(a), B = pairs(b); let n = 0, all = 0; for (const [k, v] of A) { n += Math.min(v, B.get(k) || 0); all += v; } for (const v of B.values()) all += v; return 2 * n / all;
  }
  // A second reading of what may be the same page. Returns null for another page; otherwise the new places with, for each
  // sentence, the better of the two texts. Known sentences stay the same objects, so their finished speech is kept.
  // Does the long text have every word of the short one, in order, plus a few more? Then the short one missed some.
  function fuller(long, short) {
    const words = t => t.toLowerCase().match(/[a-z0-9']+|[\u3400-\u9fff]/g) || [], L = words(long), S = words(short); let i = 0; for (const w of L) if (w === S[i]) i++;
    return S.length > 1 && i === S.length && L.length > S.length && L.length - S.length <= 3;
  }
  // Two looks at the same sentence each miss different small words ("a", "the"). Take the first text and add the small words only the other one saw.
  function blend(text, other) {
    const A = text.split(' '), B = other.split(' '), k = t => t.toLowerCase().replace(/[^a-z0-9']/g, ''), n = A.length, m = B.length, T = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = k(A[i]) === k(B[j]) ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
    if (T[0][0] < Math.min(n, m) * .6) return text; const out = []; let i = 0, j = 0, onlyA = [], onlyB = [];
    const flush = () => { out.push(...onlyA); if (!onlyA.length && onlyB.length <= 2 && onlyB.every(w => /^(a|an|and|the|i|of|to|in|is|it|on|at|my)$/i.test(w))) out.push(...onlyB); onlyA = []; onlyB = []; };
    while (i < n || j < m) if (i < n && j < m && k(A[i]) === k(B[j])) { flush(); out.push(A[i]); i++; j++; } else if (j >= m || (i < n && T[i + 1][j] >= T[i][j + 1])) onlyA.push(A[i++]); else onlyB.push(B[j++]);
    flush(); return out.join(' ');
  }
  // Words that do not exist: a sentence with "turle" is the poorer look at one with "turtle"
  const strange = t => known('the') ? (t.match(/[A-Za-z'’]+/g) || []).filter(x => x.length > 1 && !/['’]/.test(x) && !/^[A-Z]/.test(x) && !known(x.toLowerCase())).length : 0;
  function merge(old, now) {
    if (!now.length) return null; // a look that found nothing says nothing about the page
    const free = new Set(old); let same = 0, all = 0;
    const out = now.map(s => {
      let best = null, bs = .55; for (const o of free) { const v = alike(o.text, s.text); if (v > bs) { bs = v; best = o; } }
      all += s.text.length; if (!best) return s; same += s.text.length; free.delete(best);
      const grew = s.text.length / best.text.length, worse = strange(s.text) - strange(best.text), better = worse > 0 && grew < 1.2 ? false : worse < 0 && grew > .87 ? true : s.cut !== best.cut ? best.cut : fuller(s.text, best.text) && s.conf > .8 || !fuller(best.text, s.text) && (grew > 1.04 || (grew > .87 && best.conf < .95 && s.conf > best.conf + (grew < 1 ? .05 : .01))); // cut: part of it is outside the picture
      const bare = t => t.replace(/[^A-Za-z0-9\u3400-\u9fff]/g, ''), whole = bare(best.text); // the old text had run two sentences together
      if (!better && grew < .87 && whole.includes(bare(s.text)) && now.some(o => o !== s && bare(o.text).length > 1 && whole.includes(bare(o.text)))) return s;
      if (s.lang === 'en' && best.lang === 'en' && !s.cut && !best.cut && s.conf > .8 && best.conf > .8) { const t = better ? blend(s.text, best.text) : blend(best.text, s.text); if (t !== (better ? s : best).text) return { ...s, text: t, conf: Math.max(s.conf, best.conf) }; }
      if (!better || s.text === best.text) { best.segs = s.segs; best.conf = Math.max(best.conf, grew > .87 ? s.conf : 0); return best; } return s;
    });
    return same >= all * .4 ? out : null;
  }
  // Long sentences are spoken in pieces, so the voice can start before the whole sentence is ready.
  // soon: the voice is wanted now, so a long English sentence is also cut where a reader could take a breath.
  function pieces(text, lang, soon) {
    if (soon && lang === 'zh') { // "有一天，" is enough to begin with
      const all = pieces(text, lang), m = /^(.*?[，,；;：:]["”’]?)(.+)$/.exec(all[0]), n = t => (t.match(/[\u3400-\u9fff]/g) || []).length; return m && n(m[1]) > 1 && n(m[2]) > 2 ? [m[1].trim(), m[2].trim(), ...all.slice(1)] : all;
    }
    if (soon && lang === 'en') {
      const all = pieces(text, lang), w = all[0].split(' '), JOIN = /^(and|but|that|when|while|who|because|so|if|as|until|where|then)$/i, PREP = /^(of|to|in|on|at|with|for|from|into|under|over)$/i; let at = 0, best = 9; if (w.length < 8) return all;
      for (let i = 3; i <= w.length - 3; i++) { const v = Math.abs(i - 5) - (JOIN.test(w[i]) ? 4 : PREP.test(w[i]) && !PREP.test(w[i - 1]) && !/^(a|an|and|the|was|is|are|were)$/i.test(w[i - 1]) ? 2 : -9); if (v < best) { best = v; at = i; } }
      return at ? [w.slice(0, at).join(' '), w.slice(at).join(' '), ...all.slice(1)] : all;
    }
    const size = t => lang === 'zh' ? (t.match(/[\u3400-\u9fff]/g) || []).length : (t.match(/[A-Za-z']+/g) || []).length, min = lang === 'zh' ? 5 : 4;
    const out = []; let cur = ''; if ((text.match(/、/g) || []).length > 2) text = text.replace(/[、，,；;：:]/g, '$&\u0001'); for (const p of (text.includes('\u0001') ? text.split('\u0001') : text.match(/[^，,；;：:]+[，,；;：:]*["”’]?\s*|[，,；;：:]+/g)) || [text]) { if (cur && size(cur) >= min) { out.push(cur.trim()); cur = p; } else cur += p; }
    if (cur) { if (out.length && size(cur) < min) out[out.length - 1] += (lang === 'zh' ? '' : ' ') + cur.trim(); else out.push(cur.trim()); } return out;
  }
  root.OCR = { spaced, wordsOf, alike, blend, merge, pieces, isPinyin, create, sentences, hit, toward };
})(typeof self !== 'undefined' ? self : globalThis);
