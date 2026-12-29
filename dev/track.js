// Follows the book while the phone or the book moves a little.
// Finds the plane-to-plane mapping (homography) between the picture that was read and the current one.
(function (root) {
  'use strict';
  const LONG = 160;
  function gray(img) { const n = img.width * img.height, g = new Float32Array(n), d = img.data; for (let i = 0; i < n; i++) g[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11; return { g, w: img.width, h: img.height }; }
  function half(a) { const w = a.w >> 1, h = a.h >> 1, g = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 2 * y * a.w + 2 * x; g[y * w + x] = (a.g[i] + a.g[i + 1] + a.g[i + a.w] + a.g[i + a.w + 1]) / 4; } return { g, w, h }; }
  function pyramid(img) { const a = gray(img), b = half(a); return [half(b), b, a]; }
  const mul = (A, B) => { const r = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return r; };
  function inv(m) { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C; return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v / D); }
  const norm = m => m.map(v => v / m[8]);
  function solve(A, b) { const n = 8; for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r * n + i]) > Math.abs(A[p * n + i])) p = r; if (Math.abs(A[p * n + i]) < 1e-9) return null; if (p !== i) { for (let c = 0; c < n; c++) { const t = A[i * n + c]; A[i * n + c] = A[p * n + c]; A[p * n + c] = t; } const t = b[i]; b[i] = b[p]; b[p] = t; } for (let r = i + 1; r < n; r++) { const f = A[r * n + i] / A[i * n + i]; if (f) { for (let c = i; c < n; c++) A[r * n + c] -= f * A[i * n + c]; b[r] -= f * b[i]; } } } for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) b[i] -= A[i * n + c] * b[c]; b[i] /= A[i * n + i]; } return b; }
  // Coordinates are centred and divided by half the long side, the same on every level.
  function level(T, I, H, iters) {
    const { w, h } = T, s = Math.max(w, h) / 2, cx = (w - 1) / 2, cy = (h - 1) / 2, J = new Float64Array(8);
    let score = 0, seen = 0;
    if (!T.gx) { T.gx = new Float32Array(w * h); T.gy = new Float32Array(w * h); let m = 0; for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; T.gx[i] = (T.g[i + 1] - T.g[i - 1]) / 2 * s; T.gy[i] = (T.g[i + w] - T.g[i - w]) / 2 * s; m += Math.abs(T.gx[i]) + Math.abs(T.gy[i]); } T.gm = m / (w * h); }
    const val = new Float32Array(w * h), ok = new Uint8Array(w * h);
    for (let it = 0; it <= iters; it++) {
      let n = 0, mt = 0, mi = 0, tt = 0, ii = 0, ti = 0;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x, u = (x - cx) / s, v = (y - cy) / s, z = H[6] * u + H[7] * v + H[8], X = (H[0] * u + H[1] * v + H[2]) / z * s + cx, Y = (H[3] * u + H[4] * v + H[5]) / z * s + cy;
        if (!(X >= 0 && Y >= 0 && X < w - 1 && Y < h - 1)) { ok[i] = 0; continue; }
        const x0 = X | 0, y0 = Y | 0, fx = X - x0, fy = Y - y0, k = y0 * w + x0, q = (I.g[k] * (1 - fx) + I.g[k + 1] * fx) * (1 - fy) + (I.g[k + w] * (1 - fx) + I.g[k + w + 1] * fx) * fy;
        ok[i] = 1; val[i] = q; const t = T.g[i]; n++; mt += t; mi += q; tt += t * t; ii += q * q; ti += t * q;
      }
      seen = n / ((w - 2) * (h - 2)); if (n < w * h * .25) return { H, score: 0, seen };
      mt /= n; mi /= n; const st = Math.sqrt(Math.max(1, tt / n - mt * mt)), si = Math.sqrt(Math.max(1, ii / n - mi * mi)), a = st / si, C = st * .45;
      // share of the visible picture that agrees (a hand in front only lowers it a little)
      let good = 0, all = 0; const A = new Float64Array(64), b = new Float64Array(8);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x; if (!ok[i]) continue; const r = (val[i] - mi) * a + mt - T.g[i], q = r / C, wt = 1 / (1 + q * q) ** 2, gx = T.gx[i], gy = T.gy[i], gg = Math.abs(gx) + Math.abs(gy);
        if (gg > T.gm) { all++; if (Math.abs(q) < 1) good++; }
        if (it === iters || gg < T.gm * .3) continue; const u = (x - cx) / s, v = (y - cy) / s, d = gx * u + gy * v;
        J[0] = gx * u; J[1] = gx * v; J[2] = gx; J[3] = gy * u; J[4] = gy * v; J[5] = gy; J[6] = -d * u; J[7] = -d * v;
        for (let p = 0; p < 8; p++) { const f = wt * J[p]; b[p] += f * r; for (let c = p; c < 8; c++) A[p * 8 + c] += f * J[c]; }
      }
      score = all ? good / all : 0; if (it === iters) break;
      for (let p = 0; p < 8; p++) { for (let c = 0; c < p; c++) A[p * 8 + c] = A[c * 8 + p]; A[p * 8 + p] *= 1.001; A[p * 8 + p] += 1e-3; }
      const p = solve(A, b); if (!p) break;
      H = norm(mul(H, inv([1 + p[0], p[1], p[2], p[3], 1 + p[4], p[5], p[6], p[7], 1])));
      if (p.every(v => Math.abs(v) < 2e-4)) iters = it + 1;
    }
    return { H, score, seen };
  }
  // best plain sideways move on the smallest picture, for bigger jumps
  function slide(T, I, far = .22) {
    const { w, h } = T, R = Math.round(Math.max(w, h) * far); let best = -2, bx = 0, by = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0;
      for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) for (let x = Math.max(0, -dx); x < Math.min(w, w - dx); x++) { const p = T.g[y * w + x], q = I.g[(y + dy) * w + x + dx]; n++; a += p; b += q; aa += p * p; bb += q * q; ab += p * q; }
      const c = (ab - a * b / n) / Math.sqrt(Math.max(1, (aa - a * a / n) * (bb - b * b / n))); if (c > best) { best = c; bx = dx; by = dy; }
    }
    const s = Math.max(w, h) / 2; return [1, 0, bx / s, 0, 1, by / s, 0, 0, 1];
  }
  // Do the places that held text still look the same? 1 = same, 0 = unrelated. boxes: {cx,cy,w,h,ux,uy} in pixels of W x H
  // Each line is judged alone and the middle one counts, so a shadow, a bright patch or a hand on some lines does not matter.
  function same(ref, cur, H, boxes, W, HH) {
    const T = ref[2], I = cur[2], k = T.w / W, got = []; let all = 0;
    for (const g of boxes) {
      let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0; const nu = Math.max(4, Math.round(g.w * k)), nv = Math.max(3, Math.round(g.h * 1.5 * k));
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const u = ((i + .5) / nu - .5) * g.w, v = ((j + .5) / nv - .5) * g.h * 1.5, x = g.cx + u * g.ux - v * g.uy, y = g.cy + u * g.uy + v * g.ux, [X, Y] = map(H, x, y, W, HH), p = at(T, x * k, y * k), q = at(I, X * k, Y * k); if (p === null || q === null) continue; n++; a += p; b += q; aa += p * p; bb += q * q; ab += p * q; }
      if (n < 12) continue; const va = aa / n - (a / n) ** 2, vb = bb / n - (b / n) ** 2; got.push([(ab / n - a * b / n / n) / Math.sqrt(Math.max(1, va) * Math.max(1, vb)), n]); all += n;
    }
    if (!got.length) return 1; got.sort((p, q) => p[0] - q[0]); let m = 0; for (const [c, n] of got) if ((m += n) >= all / 2) return c;
  }
  function at(I, x, y) { x -= .5; y -= .5; if (!(x >= 0 && y >= 0 && x < I.w - 1 && y < I.h - 1)) return null; const a = x | 0, b = y | 0, f = x - a, g = y - b, i = b * I.w + a; return (I.g[i] * (1 - f) + I.g[i + 1] * f) * (1 - g) + (I.g[i + I.w] * (1 - f) + I.g[i + I.w + 1] * f) * g; }
  const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  // ref, cur: pyramids. guess: last mapping. Returns {H, score 0..1, seen 0..1}
  function align(ref, cur, guess) {
    const run = g => { let r = { H: g }; [10, 7, 4].forEach((n, i) => { r = level(ref[i], cur[i], r.H, n); }); return r; };
    let a = run(guess || I3); if (a.score < .72) { const b = run(slide(ref[0], cur[0])); if (b.score > a.score) a = b; } if (a.score < .6 && guess) { const b = run(I3); if (b.score > a.score) a = b; } if (!a.H.every(Number.isFinite)) a = { H: I3, score: 0, seen: 0 }; return a;
  }
  // Lost the page? The phone may have come closer or gone further away: try other sizes too.
  function seek(ref, cur) {
    const got = [.62, .75, .88, 1.15, 1.35, 1.6].map(z => { const g = slide(sized(ref[0], z), cur[0], .3); return level(ref[0], cur[0], [z, 0, g[2], 0, z, g[5], 0, 0, 1], 12); }).sort((a, b) => b.score - a.score); let best = null;
    for (const c of got.slice(0, 3)) { let r = level(ref[1], cur[1], c.H, 10); if (r.score > .4) r = level(ref[2], cur[2], r.H, 5); if (!best || r.score > best.score) best = r; if (best.score > .7) break; } return best;
  }
  function sized(T, z) { const { w, h } = T, g = new Float32Array(w * h), cx = (w - 1) / 2, cy = (h - 1) / 2; let m = 0; for (const v of T.g) m += v; m /= w * h; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = Math.round((x - cx) / z + cx), Y = Math.round((y - cy) / z + cy); g[y * w + x] = X >= 0 && Y >= 0 && X < w && Y < h ? T.g[Y * w + X] : m; } return { g, w, h }; }
  // Follow a page from look to look. f: { ref, M, key, K, on }, step: how the picture moved since the last look.
  // A hand, a shadow or a closer view can make the picture unlike the one that was read, though it changed little since the
  // last look. Then the page is followed from a later picture (key) that was itself matched, K = where the page lay in it.
  const start = ref => ({ ref, M: I3, key: ref, K: I3, on: true, tries: 0 });
  function follow(f, cur, step) {
    const guess = step && step.score > .5 ? norm(mul(step.H, f.M)) : f.M; let a = align(f.ref, cur, guess);
    if (a.score <= .5 && f.on && step && step.score > .5) {
      const g = norm(mul(guess, inv(f.K))), k = align(f.key, cur, g); if (k.score > .62) a = { H: norm(mul(k.H, f.K)), score: k.score, seen: k.seen, by: true };
      else if (step.score > .72) a = { H: guess, score: step.score, seen: step.seen, by: true };
    }
    if (a.score <= .5 && !f.on && f.tries++ % 3 === 0) { const w = seek(f.ref, cur); if (w && w.score > .55 && w.H.every(Number.isFinite)) a = w; }
    f.on = a.score > .5; if (f.on) { f.M = a.H; f.tries = 0; if (a.score > .55 && (!a.by || !f.key || shift(norm(mul(a.H, inv(f.K)))) > .03)) { f.key = cur; f.K = a.H; } }
    return a;
  }
  // map a point in pixels of a W x H picture
  function map(M, x, y, W, H) { const s = Math.max(W, H) / 2, u = (x - W / 2) / s, v = (y - H / 2) / s, z = M[6] * u + M[7] * v + M[8]; return [(M[0] * u + M[1] * v + M[2]) / z * s + W / 2, (M[3] * u + M[4] * v + M[5]) / z * s + H / 2]; }
  // largest corner movement as a share of the long side
  function shift(M) { let m = 0; for (const [x, y] of [[-.8, -.6], [.8, -.6], [.8, .6], [-.8, .6]]) { const z = M[6] * x + M[7] * y + M[8]; m = Math.max(m, Math.hypot((M[0] * x + M[1] * y + M[2]) / z - x, (M[3] * x + M[4] * y + M[5]) / z - y) / 2); } return m; }
  root.TRACK = { LONG, start, follow, seek, pyramid, align, map, inv, shift, same };
})(typeof self !== 'undefined' ? self : globalThis);
