'use strict';
// Point and Read: iPad feasibility test. Nothing here sends or stores camera pictures or sound.
const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms));
const base = new URL('.', location.href).href;
const log = { device: {}, reads: [], voices: [], speed: {}, errors: [] };
const fail = (where, e) => { const s = where + ': ' + (e && e.message || e); log.errors.push(s); report(); return s; };
addEventListener('error', e => fail('page', e.message)); addEventListener('unhandledrejection', e => fail('page', e.reason));

// ---- workers ----
let manifestP;
function makeWorker(onProgress, file = 'worker.js') {
  const w = new Worker(file), wait = new Map(); let n = 0;
  w.onmessage = ({ data: m }) => { if (m.note) return fail('worker', m.note); if (m.cannot) return watchHere(m.cannot); if (m.progress) return onProgress && onProgress(m); const p = wait.get(m.id); wait.delete(m.id); m.error ? p.no(new Error(m.error)) : p.ok(m.ok); };
  w.onerror = e => { for (const p of wait.values()) p.no(new Error(e.message || 'worker stopped')); wait.clear(); };
  const call = (job, data = {}, tr = []) => new Promise((ok, no) => { const id = ++n; wait.set(id, { ok, no }); w.postMessage({ id, job, ...data }, tr); });
  manifestP = manifestP || fetch('models/manifest.json').then(r => r.json());
  const ready = manifestP.then(manifest => call('init', { base, manifest })).then(r => { if (r.threads) log.device.threads = r.threads; return r; });
  return { ready, call: async (...a) => { await ready; return call(...a); }, end: () => { w.terminate(); for (const p of wait.values()) p.no(new Error('stopped')); wait.clear(); } };
}
const loadBar = {};
function progress(m) {
  loadBar[m.progress] = [m.done, m.size]; let d = 0, s = 0; for (const [a, b] of Object.values(loadBar)) { d += a; s += b; }
  say(`Getting ready: ${(d / 1e6).toFixed(0)} MB loaded`);
  manifestP.then(f => { const all = ['det.ort', 'rec.onnx', 'dict.txt', 'duo.onnx', 'duo.txt', 'voc16.onnx', 'amy.onnx', 'amy.txt'].reduce((n, k) => n + f[k].size, 0); $('ring').setAttribute('stroke-dasharray', Math.max(4, Math.min(100, d / all * 100)) + ' 100'); });
}

// ---- sound ----
// Speech goes through one ordinary <audio> element, unlocked by the first tap. On iPhone and iPad this
// keeps working while the camera is on and when the silent switch is on, which Web Audio may not.
const player = new Audio(), out = new Audio(); out.setAttribute('playsinline', ''); let unlocked = false, unlocking = false, playing = null, urls = [];
function wavUrl(pcm, rate) {
  const b = new DataView(new ArrayBuffer(44 + pcm.length * 2)), str = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); b.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); str(36, 'data'); b.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  const u = URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' })); urls.push(u); if (urls.length > 6) URL.revokeObjectURL(urls.shift()); return u;
}
// Call from a tap. Plays a moment of silence so later sentences may start by themselves.
function audio() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { }
  if (unlocked || unlocking || playing) return; unlocking = true; out.src = wavUrl(bell, 24000); // she hears it, so everyone knows the sound works
  out.play().then(() => { unlocked = true; $('sound').hidden = true; }).catch(e => { log.device.unlock = e.name; }).then(() => { unlocking = false; });
}
function stopVoice() { turn++; if (playing) { playing = null; out.pause(); } }
function play(pcm, rate, onend) {
  if (playing) out.pause(); const me = playing = {}; out.src = wavUrl(pcm, rate); out.volume = 1;
  out.onended = () => { if (playing === me) { playing = null; onend && onend(); } };
  return out.play().then(() => { log.soundStarts = (log.soundStarts || 0) + 1; $('sound').hidden = true; return true; })
    .catch(e => { if (e.name === 'AbortError') return false; if (playing === me) playing = null; log.device.blocked = e.name; $('sound').hidden = false; report(); return false; });
}
const bell = (() => { const r = 24000, p = new Float32Array(r * .7); for (const [f, d] of [[660, 0], [880, .13]]) for (let i = d * r | 0; i < p.length; i++) { const t = i / r - d; p[i] += .09 * Math.min(1, t / .02) * Math.exp(-t * 7) * Math.sin(2 * Math.PI * f * t); } return p; })();
const ding = () => { if (!playing) play(bell, 24000); };
$('sound').onclick = () => { unlocked = unlocking = false; playing = null; if (active) speak(active, performance.now(), 'tap'); else play(bell, 24000); };

// ---- picture source and page state ----
const view = $('view'), vx = view.getContext('2d'), video = $('video');
let src = null, flip = false, page = null, active = null, tip = null, stream = null, readerW, voiceW, watchW, busy = false, gen = 0;
// M maps the picture that was read onto the live picture, so marks and pointing follow a moving phone or book.
const STILL = [1, 0, 0, 0, 1, 0, 0, 0, 1]; let M = STILL, lost = false, dirty = true;
const size = () => src === video ? [video.videoWidth, video.videoHeight] : src ? [src.naturalWidth, src.naturalHeight] : [0, 0];
function grab(ctx, w, h) { ctx.save(); if (flip) { ctx.translate(w, h); ctx.rotate(Math.PI); } ctx.drawImage(src, 0, 0, w, h); ctx.restore(); }
const ZH = /^zh/i.test(navigator.language || '');
const TR = [[/^Getting ready: (.*) MB loaded/, '正在准备：已下载 $1 MB'], [/^Reading the page…/, '正在认字…'], [/^Ready in ([\d.]+) s\..*/, '好了，用了 $1 秒。手指放在句子下面，或者点屏幕上的句子。'], [/^No text found.*/, '没有找到文字。请开亮一点的灯，或者把书拿近一些。'], [/^Hold the page still…/, '请把书放稳…'], [/^Preparing the voice…/, '正在准备声音…'], [/^Reading aloud: /, '正在读：'], [/^New page…/, '换页了…'], [/^No text yet.*/, '还没有认到字。请把书对准镜头，停一下。'], [/^Camera is off\./, '相机已关闭。'], [/^The camera did not open here(.*?)\. Tap.*/, '相机没有打开$1。请点“允许”再试一次。']];
const say = t => { if (ZH) for (const [a, b] of TR) if (a.test(t)) { t = t.replace(a, b); break; } $('status').textContent = t; };
if (ZH) { document.documentElement.lang = 'zh-CN'; for (const e of document.querySelectorAll('[data-zh]')) e.textContent = e.dataset.zh; }

// ---- what the child sees: one big icon and a word or two ----
const MOODS = { wait: ['wait', '等一等', 'Wait'], book: ['book', '放好书', 'Show the book'], look: ['book', '看一看', 'Looking'], near: ['near', '近一点', 'Closer'], point: ['point', '指一指', 'Point'], talk: ['talk', '听一听', 'Listen'] };
function mood(m) {
  const e = $('mood'); if (e.dataset.is === m) return; e.dataset.is = m; const [icon, zh, en] = MOODS[m];
  e.querySelector('use').setAttribute('href', '#i-' + icon); e.querySelector('.zh').textContent = zh; e.querySelector('.zh + span').textContent = en;
}
const restMood = () => mood(!readerOk ? 'wait' : lost || !page ? 'book' : page.sentences.length ? 'point' : 'near');
function show(play) { $('home').hidden = play; $('play').hidden = !play; $('parents').hidden = true; $('nocam').hidden = true; }
// Grown-ups' page: press and hold the gear for a second, so a small hand does not open it by accident.
{
  const g = $('gear'); let timer = 0;
  const open = () => { g.classList.remove('held'); $('hint').hidden = true; stopVoice(); restMood(); $('parents').hidden = false; $('parents').scrollTop = 0; $('back').focus({ preventScroll: true }); };
  const end = () => { clearTimeout(timer); g.classList.remove('held'); };
  g.onpointerdown = e => { e.preventDefault(); g.classList.add('held'); $('hint').hidden = false; clearTimeout(timer); timer = setTimeout(open, 900); setTimeout(() => { $('hint').hidden = true; }, 2200); };
  g.onpointerup = g.onpointercancel = g.onpointerleave = end; g.oncontextmenu = e => e.preventDefault();
  g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  $('back').onclick = () => { $('parents').hidden = true; player.pause(); };
}

function segPoly(g) {
  const a = (g.x0 - .5) * g.w - g.h * .1, b = (g.x1 - .5) * g.w + g.h * .1, t = g.h * .52, P = (u, v) => [g.cx + u * g.ux - v * g.uy, g.cy + u * g.uy + v * g.ux];
  return [P(a, -t), P(b, -t), P(b, t), P(a, t)];
}
// The camera picture is the video itself, so it stays smooth. Only the marks are drawn on top, when something changed.
function draw() {
  requestAnimationFrame(draw); if (!src || !dirty) return; const [W, H] = size(), f = $('frame'); if (!W || !f.clientWidth) return; dirty = false;
  const fit = Math.min(f.clientWidth / W, f.clientHeight / H), cw = Math.round(W * fit), ch = Math.round(H * fit), dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cw * dpr), h = Math.round(ch * dpr);
  $('pic').style.width = cw + 'px'; $('pic').style.height = ch + 'px'; if (view.width !== w || view.height !== h) { view.width = w; view.height = h; } else vx.clearRect(0, 0, w, h);
  video.style.visibility = src === video ? '' : 'hidden'; video.style.transform = flip ? 'rotate(180deg)' : ''; if (src !== video) grab(vx, w, h); const k = w / W;
  if (page && !lost) for (const s of page.sentences) {
    vx.fillStyle = s === active ? 'rgba(255,214,64,.42)' : 'rgba(255,255,255,.12)'; vx.strokeStyle = s === active ? '#ffb300' : 'rgba(0,120,140,.55)'; vx.lineWidth = s === active ? 6 : 2;
    for (const g of s.segs) { vx.beginPath(); segPoly(g).forEach(([a, b], i) => { const [x, y] = TRACK.map(M, a, b, W, H); vx[i ? 'lineTo' : 'moveTo'](x * k, y * k); }); vx.closePath(); vx.fill(); vx.stroke(); }
  }
  if (tip) { vx.beginPath(); vx.arc(tip.x * k, tip.y * k, 9 * dpr, 0, 7); vx.fillStyle = 'rgba(232,72,85,.75)'; vx.fill(); vx.lineWidth = 2 * dpr; vx.strokeStyle = '#fff'; vx.stroke(); }
}
addEventListener('resize', () => { dirty = true; });

// ---- reading a page ----
// Hands the live picture to the watcher and returns what it sees.
async function snap(more = {}) {
  const pic = await createImageBitmap(src), boxes = page ? page.sentences.flatMap(s => s.segs).slice(0, 14).map(({ cx, cy, w, h, ux, uy }) => ({ cx, cy, w, h, ux, uy })) : [];
  return watchW.call('look', { pic, flip, boxes, ...more }, [pic]);
}
const sounds = new Map(); // speech already made, by voice and text
async function readPage(since, quiet, handThere) {
  if (busy || !src || !readerW) return; busy = true; const my = ++gen;
  if (!quiet) { stopVoice(); active = null; page = null; list(); say('Reading the page…'); mood('look'); }
  try {
    const { full: buf, W, H } = await snap({ full: true, fresh: !quiet }); if (my !== gen) return; if (!quiet) { M = STILL; lost = false; }
    const r = await readerW.call('read', { buf, width: W, height: H }, [buf]), ready = performance.now() - since;
    if (my !== gen) return;
    const old = page; let found = r.sentences, fresh = !quiet;
    if (quiet) {
      const m = old && old.sentences.length ? OCR.merge(old.sentences, found) : null, sure = found.reduce((n, s) => n + s.conf * s.text.length, 0) / (found.reduce((n, s) => n + s.text.length, 0) || 1);
      if (!m && sure < .9 && old && old.sentences.length && (old.blurred = (old.blurred || 0) + 1) < 4) { old.at = performance.now() - 500; return; } // a blurred look: keep what we know
      if (m) found = m; else if (found.length || old.sentences.length) { fresh = true; stopVoice(); active = null; lastHit = null; }
      M = (await watchW.call('adopt')).H; if (my !== gen) return; lost = false; badAt = 0;
      if (m && active && !found.includes(active)) active = found.find(s => OCR.alike(s.text, active.text) > .55) || null;
      if (m && lastHit && !found.includes(lastHit)) lastHit = found.find(s => OCR.alike(s.text, lastHit.text) > .55) || lastHit;
    }
    found.forEach((s, i) => { s.id = i; });
    page = { sentences: found, handThere, at: performance.now(), looks: fresh ? 1 : old.looks + 1, unsure: found.some(s => s.conf < .93) };
    if (found.length && fresh) ding();
    if (fresh) log.reads.push({ readySec: +(ready / 1000).toFixed(2), findSec: +(r.ms.find / 1000).toFixed(2), readSec: +(r.ms.read / 1000).toFixed(2), size: W + 'x' + H, lines: r.lines, pinyin: r.pinyin, text: found.map(s => s.text) });
    else { log.lookedAgain = (log.lookedAgain || 0) + 1; if (log.reads.length) log.reads[log.reads.length - 1].text = found.map(s => s.text); }
    if (fresh || (!playing && found.length)) say(found.length ? `Ready in ${(ready / 1000).toFixed(1)} s. Point under a sentence, or tap one.` : 'No text found. Try more light, or move the book closer.');
    dirty = true; if (!playing || fresh) restMood(); if (tapped && performance.now() - tapped.at < 6000) tap(tapped.x, tapped.y); list(); report(); prepare(page);
  } catch (e) { if (e.message !== 'stopped') say(fail('reading', e)); } finally { busy = false; }
}
// Prepare the voice before the finger arrives: first the beginning of every sentence, then the rest.
let want = null, preparing = false;
const voiceFor = l => $(l === 'zh' ? 'vzh' : 'ven').value;
const loaded = {};
const soundOf = (s, i) => sounds.get(voiceFor(s.lang) + '|' + s.parts[i]);
function nextPart() {
  if (!page) return null; for (const s of page.sentences) if (!s.parts) s.parts = OCR.pieces(s.text, s.lang);
  const first = s => !s.bad && s.parts.findIndex((_, i) => !soundOf(s, i)), w = want && page.sentences.includes(want) && !want.bad ? first(want) : -1; if (w >= 0) return [want, w];
  for (const s of page.sentences) if (!s.bad && !soundOf(s, 0)) return [s, 0];
  for (const s of page.sentences) { const i = s.bad ? -1 : first(s); if (i >= 0) return [s, i]; } return null;
}
async function prepare(p) {
  if (preparing) return; preparing = true; const t0 = performance.now(); let made = 0;
  for (let n; (n = nextPart());) {
    const [s, i] = n; try { await synth(s.parts[i], s.lang); made++; } catch (e) { s.bad = true; fail('voice', e); }
    if (s.go) s.go(); list();
  }
  preparing = false; if (made && log.reads.length) { log.reads[log.reads.length - 1].allVoicesSec = +((performance.now() - t0) / 1000).toFixed(1); report(); }
}
async function synth(text, lang) {
  const name = voiceFor(lang); if (!loaded[name]) loaded[name] = voiceW.call('voice', { name }); await loaded[name];
  let t = text; if (lang === 'en') { t = t.replace(/[A-Za-z]{2,}/g, w => (w.match(/[A-Z]/g) || []).length > 1 ? w.toLowerCase() : w); if (!/[.!?,;:]["']?$/.test(t)) t += '.'; } // titles in capitals are words, not letters
  const a = await voiceW.call('speak', { name, text: t, lang }); sounds.set(name + '|' + text, a); if (sounds.size > 120) sounds.delete(sounds.keys().next().value); return a;
}
// restAt = when the finger stopped moving (or the tap)
let turn = 0;
async function speak(s, restAt, how, onend) {
  stopVoice(); const my = ++turn; active = s; want = s; dirty = true; if (!s.parts) s.parts = OCR.pieces(s.text, s.lang); list(); const asked = performance.now(), prepared = !!soundOf(s, 0), parts = s.parts;
  mood('talk'); if (!prepared) say('Preparing the voice…');
  for (let i = 0; i < parts.length; i++) {
    while (!soundOf(s, i)) { if (s.bad || my !== turn) return; const wait = new Promise(ok => { s.go = ok; }); prepare(page); await wait; }
    if (my !== turn) return; if (!i) say('Reading aloud: ' + s.text);
    const a = soundOf(s, i); let ended; const end = new Promise(ok => { ended = ok; }); if (!await play(a.pcm, a.rate, ended)) return;
    if (!i) { const now = performance.now(); log.voices.push({ how, prepared, afterRestSec: +((now - restAt) / 1000).toFixed(2), afterTriggerSec: +((now - asked) / 1000).toFixed(2) }); report(); }
    await end; if (my !== turn) return;
  }
  restMood();
  onend && onend();
}
function list() {
  const ol = $('found'); ol.textContent = ''; if (!page) return;
  for (const s of page.sentences) { const li = document.createElement('li'), b = document.createElement('button'); b.textContent = s.text; b.lang = s.lang; if (s === active) b.className = 'on'; b.onclick = () => speak(s, performance.now(), 'tap'); li.append(b); if (s.parts && !soundOf(s, 0) && !s.bad) { const i = document.createElement('small'); i.textContent = ZH ? '正在准备声音' : 'preparing voice'; li.append(i); } ol.append(li); }
}
// A tap on the picture. If the page is not read yet, the tap is remembered and answered as soon as it is.
let tapped = null;
function tap(x, y) {
  const [W, H] = size(), [a, b] = TRACK.map(TRACK.inv(M), x, y, W, H), s = OCR.hit(page.sentences, a, b, Math.max(W, H) * .05); tapped = null; if (s) { active = null; lastHit = s; speak(s, performance.now(), 'tap'); }
}
view.onclick = e => { const r = view.getBoundingClientRect(), [W, H] = size(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H; audio(); if (page && page.sentences.length) tap(x, y); else tapped = { x, y, at: performance.now() }; };

// ---- watching the live picture ----
// Fallback for browsers where the watcher cannot run on its own: the same code, inside the page.
let here = false;
function watchHere(why) {
  if (here) return; here = true; log.speed.watchInPage = why; watchW.end();
  const ready = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'watch.js'; s.onload = ok; s.onerror = no; document.head.append(s); }).then(() => WATCH.init({ base, onFail: e => fail('finger tracking', e) }));
  watchW = { ready, call: async (job, data = {}) => { await ready; return WATCH[job](data); }, end() { } }; gen++; page = null; lost = false; M = STILL; seekAt = 0; if (src && src !== video && readerOk) { const im = src; setTimeout(() => { if (src === im) readPage(performance.now()); }, 300); }
}
let rest = null, lastHit = null, awayAt = 0, handAt = 0, handSince = 0, seekAt = 0, calm = 0, crisp = [], badAt = 0, watched = [];
async function watch() {
  for (; ;) {
    await sleep(busy ? 90 : 25); if (!src || !size()[0] || document.hidden || !$('parents').hidden) { await sleep(150); continue; }
    try { const from = src, t = performance.now(), r = await snap(); if (src === from) digest(r); watched.push(performance.now() - t); if (watched.length === 40) { const k = await watchW.call('tune'); log.speed.fingerOn = k.kind; log.speed.fingerMs = k.ms; log.speed.looksPerSec = +(1000 / (watched.sort((a, b) => a - b)[20] + 25)).toFixed(1); watched = []; report(); } }
    catch (e) { if (e.message !== 'stopped') { fail('watching', e); await sleep(1000); } }
  }
}
function digest(r) {
  const { W, H } = r, now = performance.now(); let p = null; dirty = true;
  // 1. finger
  if (r.hand) { if (r.hand.seen) { if (now - handAt > 700) handSince = now; handAt = now; } tip = p = r.hand.tip ? { x: r.hand.tip.x * W, y: r.hand.tip.y * H } : null; }
  const noHand = now - handAt > 700;
  // 2. is the picture steady and sharp?
  calm = r.move < .012 ? calm + 1 : 0; crisp.push([now, r.crisp]); crisp = crisp.filter(x => now - x[0] < 1500);
  const clear = src !== video || (crisp.length > 3 && r.crisp >= .8 * Math.max(...crisp.map(x => x[1])));
  // 3. no page yet: read as soon as it is fairly steady, and after 1.2 s in any case
  if (!page && !busy && src === video && readerOk) {
    if (!seekAt) seekAt = now; if (clear && (calm >= 2 || now - seekAt > 450) || now - seekAt > 1200) { const t = seekAt; seekAt = 0; readPage(t, false, !noHand); } return;
  }
  if (!r.track || !page) return;
  // 4. follow the page
  const a = r.track, good = a.score > .5 && (!noHand || a.same >= .7);
  if (good) { M = a.H; badAt = 0; lost = false; } else { if (!badAt) badAt = now; if (now - badAt > 300) lost = true; }
  if (!playing && !busy) restMood();
  if (src === video && !busy) {
    // Lost it: read again without forgetting anything. If it is the same page, all goes on as before, even the voice.
    if (badAt && now - badAt > (noHand ? 350 : 900) && now - page.at > 700 && (clear || now - badAt > 1500)) return void readPage(now, true, !noHand);
    // 5. read again quietly when a hand was covering the page, or new parts came into view
    if (good && clear && !p && !playing && page.looks < 6 && now - page.at > (page.unsure && page.looks < 2 ? 300 : 1500) && ((page.handThere && noHand) || a.seen < .72 || !page.sentences.length || (page.unsure && page.looks < 3))) return void readPage(now, true, !noHand);
  }
  if (p && !lost) point(p, W, H, now); else if (!p) away(now);
}
function away(now) { if (!awayAt) awayAt = now; if (now - awayAt > 400) { lastHit = null; rest = null; } }
// The finger rests on a sentence, not on an exact spot, so a trembling finger or phone still counts.
function point(p, W, H, now) {
  const [x, y] = TRACK.map(TRACK.inv(M), p.x, p.y, W, H), s = OCR.hit(page.sentences, x, y, Math.max(W, H) * .05); // the finger's place on the page itself
  if (!s) return away(now); awayAt = 0; const far = rest && Math.hypot(x - rest.x, y - rest.y) > Math.max(W, H) * .06;
  if (!rest || rest.s !== s || far) { rest = { x, y, s, at: now }; return; }
  if (now - rest.at >= 420 && s !== lastHit) { lastHit = s; log.fingerReads = (log.fingerReads || 0) + 1; speak(s, rest.at, 'finger'); }
}

// ---- start buttons ----
let readerOk = false;
async function boot() {
  audio(); if (readerW) return; readerW = makeWorker(progress); voiceW = makeWorker(progress); watchW = makeWorker(null, 'watch.js'); const t = performance.now();
  watchW.ready.then(r => { if (r.cannot) watchHere('no off-screen drawing'); }).catch(e => fail('watching', e));
  for (const name of ['amy', 'duo']) loaded[name] = voiceW.call('voice', { name }); Promise.all([loaded.amy, loaded.duo]).then(() => { log.speed.voiceLoadSec = +((performance.now() - t) / 1000).toFixed(1); report(); });
  watch(); await readerW.call('reader'); readerOk = true; say('Hold the page still…'); restMood(); log.speed.readerLoadSec = +((performance.now() - t) / 1000).toFixed(1); await loaded.duo; report();
}
$('cam').onclick = async () => {
  $('cam').disabled = true; show(true); $('stop').hidden = false; audio();
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
    video.srcObject = stream; await video.play(); src = video; page = null; seekAt = 0; dirty = true; log.device.camera = video.videoWidth + 'x' + video.videoHeight; restMood(); report();
    try { await navigator.wakeLock.request('screen'); } catch (e) { }
  } catch (e) { fail('camera', (e.name || '') + ' ' + (e.message || '')); say('The camera did not open here (' + (e.name || e) + '). Tap “Allow” if asked, then try again. The sample pages still work.'); $('cam').disabled = false; show(false); $('nocam').hidden = false; report(); return; }
  $('cam').disabled = false; try { await boot(); } catch (e) { say(fail('loading', e)); }
};
$('stop').onclick = () => { stopVoice(); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; src = null; page = null; active = null; tip = null; tapped = null; M = STILL; gen++; if (watchW) watchW.call('forget').catch(() => { }); seekAt = 0; list(); show(false); vx.clearRect(0, 0, view.width, view.height); say('Camera is off.'); };
for (const b of document.querySelectorAll('[data-page]')) b.onclick = async () => {
  audio(); if (stream) $('stop').onclick(); show(true); mood('wait'); const im = new Image(); im.src = b.dataset.page; await im.decode(); gen++; M = STILL; lost = false; dirty = true; src = im; page = null; active = null; list();
  try { await boot(); while (busy) await sleep(50); if (src === im) await readPage(performance.now(), false, false); } catch (e) { say(fail('loading', e)); }
};
// Read every sentence in order, until something else is chosen.
$('whole').onclick = () => {
  audio(); $('parents').hidden = true; const p = page; if (!p || !p.sentences.length) return say(busy ? 'Reading the page…' : 'No text yet. Hold the book in the picture for a moment.'); let i = 0;
  const next = () => { while (i < p.sentences.length && p.sentences[i].bad) i++; if (page === p && i < p.sentences.length) speak(p.sentences[i++], performance.now(), 'page', next); };
  next();
};
$('again').onclick = () => { audio(); $('parents').hidden = true; if (src && !busy) { lastHit = null; readPage(performance.now()); } };
$('flip').onclick = () => { flip = !flip; M = STILL; seekAt = 0; dirty = true; if (src) $('again').onclick(); };
for (const id of ['ven', 'vzh']) $(id).onchange = () => { stopVoice(); if (page) { for (const s of page.sentences) s.bad = false; list(); prepare(page); } };

// ---- voice samples ----
for (const b of document.querySelectorAll('[data-sample]')) b.onclick = () => { stopVoice(); speechSynthesis && speechSynthesis.cancel(); document.querySelectorAll('.on').forEach(x => x.classList.remove('on')); if (!player.paused && player.dataset.s === b.dataset.sample) { player.pause(); return; } player.src = b.dataset.sample; player.dataset.s = b.dataset.sample; b.classList.add('on'); player.onended = () => b.classList.remove('on'); player.play().catch(e => fail('sample', e)); };
const LINE = { en: 'The little bear looked up at the moon. Good night, he whispered, and he closed his eyes.', zh: '小熊抬头看着月亮，轻轻地说：晚安。它慢慢长大了，还是觉得很快乐。' };
function builtIn() {
  if (!window.speechSynthesis) { $('built').textContent = 'This browser has no built-in voices.'; return; } const all = speechSynthesis.getVoices(), JOKE = /Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Kathy|Ralph|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley/;
  const pick = [['en', /^en[-_]US/i], ['zh', /^zh[-_](CN|Hans)/i]].flatMap(([l, re]) => all.filter(v => re.test(v.lang) && !JOKE.test(v.name)).slice(0, 6).map(v => [l, v])); if (!pick.length) return;
  log.device.builtIn = pick.map(([, v]) => v.name).join(', '); const box = $('built'); box.textContent = '';
  for (const [l, v] of pick) { const b = document.createElement('button'); b.textContent = `${v.name} · ${l === 'zh' ? '中文' : 'English'}`; b.onclick = () => { player.pause(); stopVoice(); speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(LINE[l]); u.voice = v; u.lang = v.lang; u.rate = .88; speechSynthesis.speak(u); }; box.append(b); } report();
}
builtIn(); if (window.speechSynthesis) speechSynthesis.onvoiceschanged = builtIn;

// ---- speed test ----
if ($('speed')) $('speed').onclick = async () => {
  $('speed').disabled = true; audio(); const T = $('times'), rows = [['duo', 'Voice 3 (both languages)', [['zh', LINE.zh.split('。')[0] + '。'], ['en', LINE.en.split('.')[0] + '.']]], ['baker', 'Voice 2, Chinese', [['zh', LINE.zh.split('。')[0] + '。']]], ['amy', 'Voice 2, English', [['en', LINE.en.split('.')[0] + '.']]]];
  T.textContent = ''; log.speed.voices = {};
  for (const [name, label, tests] of rows) {
    const li = document.createElement('li'); li.textContent = label + ': testing…'; T.append(li); const w = makeWorker(m => { li.textContent = `${label}: loading ${(m.done / 1e6).toFixed(0)} MB`; });
    try {
      const r = []; { await w.call('voice', { name }); li.textContent = label + ': testing…'; await w.call('speak', { name, text: tests[0][1], lang: tests[0][0] }); for (const [lang, text] of tests) r.push(await w.call('speak', { name, text, lang })); }
      const ms = r.reduce((a, b) => a + b.ms, 0) / r.length / 1000, sec = r.reduce((a, b) => a + b.sec, 0) / r.length; li.textContent = `${label}: ${ms.toFixed(1)} s to make ${sec.toFixed(1)} s of speech`; log.speed.voices[name] = { makeSec: +ms.toFixed(2), speechSec: +sec.toFixed(2) };
    } catch (e) { li.textContent = label + ': did not run. ' + fail('speed ' + name, e); } w.end(); report();
  }
  $('speed').disabled = false;
};

// ---- the self-hosted copy also works without internet ----
if (window.OFFLINE_FILES) (async () => {
  const box = $('offline'); box.hidden = false; const set = (en, zh) => { box.textContent = ZH ? zh : en; };
  set('Open the camera or a sample page once, with internet, to save everything.', '请先联网打开一次相机或样页，东西会存到这台设备里。');
  const small = await caches.open('point-and-read-v6'), big = await caches.open('point-and-read-models-1');
  const full = async () => { const have = new Set([...await small.keys(), ...await big.keys()].map(r => new URL(r.url).pathname)); return window.OFFLINE_FILES.every(f => have.has(new URL(f, base).pathname)); };
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  while (!await full()) await sleep(1500); log.device.offline = true; set('Saved. This works without internet now.', '已保存好。现在没有网也能用。');
})().catch(e => fail('offline', e));

// ---- results to send back ----
function report() {
  log.device.browser = (navigator.userAgent.match(/Version\/[\d.]+|Chrome\/[\d.]+/) || [''])[0]; log.device.screen = screen.width + 'x' + screen.height;
  const f = document.querySelector('[name=pe]:checked'), z = document.querySelector('[name=pz]:checked');
  $('results').value = JSON.stringify({ voiceChoice: { english: f ? f.value : 'not chosen', chinese: z ? z.value : 'not chosen' }, ...log, reads: log.reads.slice(-6), voices: log.voices.slice(-12), errors: log.errors.slice(-6) }, null, 1);
}
document.querySelectorAll('[name=pe],[name=pz]').forEach(i => i.onchange = report);
$('copy').onclick = async () => { report(); try { await navigator.clipboard.writeText($('results').value); $('copied').textContent = 'Copied. Paste it into the chat.'; } catch (e) { $('results').focus(); $('results').select(); $('copied').textContent = 'Press Copy above the selected text.'; } };
requestAnimationFrame(draw); report();
