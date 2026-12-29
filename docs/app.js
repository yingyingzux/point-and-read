'use strict';
// Point and Read. Nothing here sends or stores camera pictures or sound.
const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms));
const base = new URL('.', location.href).href;
const VERSION = 15, log = { version: VERSION, device: {}, reads: [], voices: [], speed: {}, errors: [] };
const fail = (where, e) => { const s = where + ': ' + (e && e.message || e); log.errors.push(s); report(); return s; };
addEventListener('error', e => fail('page', e.message)); addEventListener('unhandledrejection', e => fail('page', e.reason));

// ---- grown-ups' choices, remembered on this device ----
const prefs = { read: 'both', pace: 'normal' }, PACE = { slow: 1.32, normal: 1.12, quick: 1 };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('point-and-read') || '{}')); } catch (e) { }
if (!PACE[prefs.pace]) prefs.pace = 'normal'; if (!/^(both|zh|en)$/.test(prefs.read)) prefs.read = 'both';
const voiceFor = lang => lang === 'zh' ? 'duo' : 'kit', wanted = lang => prefs.read === 'both' || prefs.read === lang, voicesNeeded = () => ['en', 'zh'].filter(wanted).map(voiceFor);
// Model files needed for these choices, as named in models/manifest.json
const filesNeeded = () => ['det.ort', 'rec.onnx', 'dict.txt', ...(wanted('zh') ? ['duo.onnx', 'duo.txt', 'voc16.onnx'] : []), ...(wanted('en') ? ['kit.onnx', 'kit.txt', 'kit.bin'] : [])];

// ---- workers ----
let manifestP; const getManifest = () => manifestP = manifestP || fetch('models/manifest.json').then(r => { if (!r.ok) throw new Error('models list ' + r.status); return r.json(); }).catch(e => { manifestP = null; throw e; });
function makeWorker(onProgress, file = 'worker.js') {
  const w = new Worker(file), wait = new Map(); let n = 0;
  w.onmessage = ({ data: m }) => { if (m.note) return fail('worker', m.note); if (m.cannot) return watchHere(m.cannot); if (m.progress) return onProgress && onProgress(m); const p = wait.get(m.id); wait.delete(m.id); m.error ? p.no(new Error(m.error)) : p.ok(m.ok); };
  w.onerror = e => { for (const p of wait.values()) p.no(new Error(e.message || 'worker stopped')); wait.clear(); };
  const call = (job, data = {}, tr = []) => new Promise((ok, no) => { const id = ++n; wait.set(id, { ok, no }); w.postMessage({ id, job, ...data }, tr); });
  const ready = getManifest().then(manifest => call('init', { base, manifest })).then(r => { if (r.threads) log.device.threads = r.threads; return r; });
  return { ready, call: async (...a) => { await ready; return call(...a); }, end: () => { w.terminate(); for (const p of wait.values()) p.no(new Error('stopped')); wait.clear(); } };
}
const loadBar = {};
function progress(m) {
  loadBar[m.progress] = [m.done, m.size]; let d = 0, s = 0; for (const [a, b] of Object.values(loadBar)) { d += a; s += b; }
  say(`Getting ready: ${(d / 1e6).toFixed(0)} MB loaded`);
  manifestP.then(f => { const all = filesNeeded().reduce((n, k) => n + f[k].size, 0); $('ring').setAttribute('stroke-dasharray', Math.max(4, Math.min(100, d / all * 100)) + ' 100'); });
}

// ---- sound ----
// Speech goes through one ordinary <audio> element, unlocked by the first tap. On iPhone and iPad this
// keeps working while the camera is on and when the silent switch is on, which Web Audio may not.
const out = new Audio(); out.setAttribute('playsinline', ''); let unlocked = false, unlocking = false, playing = null, urls = [];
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
function stopVoice() { turn++; making = false; if (playing) { playing = null; out.pause(); } }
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
const TR = [[/^Getting ready: (.*) MB loaded/, '正在准备：已下载 $1 MB'], [/^Reading the page…/, '正在认字…'], [/^Ready in ([\d.]+) s\..*/, '好了，用了 $1 秒。手指放在句子下面，或者点屏幕上的句子。'], [/^No text found.*/, '没有找到文字。请开亮一点的灯，或者把书拿近一些。'], [/^Hold the page still…/, '请把书放稳…'], [/^Preparing the voice…/, '正在准备声音…'], [/^Reading aloud: /, '正在读：'], [/^New page…/, '换页了…'], [/^No text yet.*/, '还没有认到字。请把书对准镜头，停一下。'], [/^Camera is off\./, '相机已关闭。'], [/^Let’s try again\./, '没看清楚，再试一次。'], [/^The camera did not open here(.*?)\. Tap.*/, '相机没有打开$1。请点“允许”再试一次。']];
const say = t => { if (ZH) for (const [a, b] of TR) if (a.test(t)) { t = t.replace(a, b); break; } $('status').textContent = t; };
if (ZH) { document.documentElement.lang = 'zh-CN'; for (const e of document.querySelectorAll('[data-zh]')) e.textContent = e.dataset.zh; }

// ---- what the child sees: one big icon and a word or two ----
const MOODS = { wait: ['wait', '等一等', 'Wait'], book: ['book', '放好书', 'Show the book'], look: ['book', '看一看', 'Looking'], near: ['near', '近一点', 'Closer'], point: ['point', '指一指', 'Point'], talk: ['talk', '听一听', 'Listen'], again: ['near', '再试一次', 'Try again'], net: ['net', '连一下网', 'Need internet'] };
function mood(m) {
  const e = $('mood'); if (e.dataset.is === m) return; e.dataset.is = m; const [icon, zh, en] = MOODS[m];
  e.querySelector('use').setAttribute('href', '#i-' + icon); e.querySelector('.zh').textContent = zh; e.querySelector('.zh + span').textContent = en;
}
const restMood = () => mood(active && making ? 'wait' : !readerOk ? 'wait' : !page ? 'book' : lost ? (badAt && performance.now() - badAt < 3000 ? 'look' : 'book') : page.sentences.length ? 'point' : 'near');
function show(play) { $('home').hidden = play; $('play').hidden = !play; $('parents').hidden = true; $('nocam').hidden = true; }
// Grown-ups' page: press and hold the gear for a second, so a small hand does not open it by accident.
{
  const g = $('gear'); let timer = 0;
  const open = () => { g.classList.remove('held'); $('hint').hidden = true; stopVoice(); restMood(); $('parents').hidden = false; $('parents').scrollTop = 0; $('back').focus({ preventScroll: true }); };
  const end = () => { clearTimeout(timer); g.classList.remove('held'); };
  g.onpointerdown = e => { e.preventDefault(); g.classList.add('held'); $('hint').hidden = false; clearTimeout(timer); timer = setTimeout(open, 900); setTimeout(() => { $('hint').hidden = true; }, 2200); };
  g.onpointerup = g.onpointercancel = g.onpointerleave = end; g.oncontextmenu = e => e.preventDefault();
  g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  $('back').onclick = () => { $('parents').hidden = true; };
}

function segPoly(g) {
  const a = (g.x0 - .5) * g.w - g.h * .1, b = (g.x1 - .5) * g.w + g.h * .1, t = g.h * .52, P = (u, v) => [g.cx + u * g.ux - v * g.uy, g.cy + u * g.uy + v * g.ux];
  return [P(a, -t), P(b, -t), P(b, t), P(a, t)];
}
// The camera picture is the video itself, so it stays smooth. Only the marks are drawn on top, when something changed.
let drawn = { M: STILL, tip: null };
function draw() {
  requestAnimationFrame(draw); if (!src || !dirty) return; const [W, H] = size(), f = $('frame'); if (!W || !f.clientWidth) return; dirty = false; drawn = { M, tip };
  const fit = Math.min(f.clientWidth / W, f.clientHeight / H), cw = Math.round(W * fit), ch = Math.round(H * fit), dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cw * dpr), h = Math.round(ch * dpr);
  $('pic').style.width = cw + 'px'; $('pic').style.height = ch + 'px'; if (view.width !== w || view.height !== h) { view.width = w; view.height = h; } else vx.clearRect(0, 0, w, h);
  video.style.visibility = src === video ? '' : 'hidden'; video.style.transform = flip ? 'rotate(180deg)' : ''; if (src !== video) grab(vx, w, h); const k = w / W;
  if (page && !lost && !(badAt && performance.now() - badAt > 150)) for (const s of page.sentences) {
    vx.fillStyle = s === active ? 'rgba(255,214,64,.42)' : 'rgba(255,255,255,.12)'; vx.strokeStyle = s === active ? '#ffb300' : 'rgba(0,120,140,.55)'; vx.lineWidth = s === active ? 6 : 2;
    for (const g of s.segs) { vx.beginPath(); segPoly(g).forEach(([a, b], i) => { const [x, y] = TRACK.map(M, a, b, W, H); vx[i ? 'lineTo' : 'moveTo'](x * k, y * k); }); vx.closePath(); vx.fill(); vx.stroke(); }
  }
  if (tip) { vx.beginPath(); vx.arc(tip.x * k, tip.y * k, 9 * dpr, 0, 7); vx.fillStyle = 'rgba(232,72,85,.75)'; vx.fill(); vx.lineWidth = 2 * dpr; vx.strokeStyle = '#fff'; vx.stroke(); }
}
addEventListener('resize', () => { dirty = true; });

// ---- reading a page ----
// Hands the live picture to the watcher and returns what it sees.
async function snap(more = {}) {
  const t0 = performance.now(), [W, H] = size(), k = 640 / Math.max(W, H);
  // Only reading needs the whole picture. Following the page needs a small one, and copying the big one is what made phones slow.
  const pic = more.full || k >= 1 ? await createImageBitmap(src) : await createImageBitmap(src, { resizeWidth: Math.round(W * k / 16) * 16, resizeHeight: Math.round(H * k / 16) * 16, resizeQuality: 'medium' }), t1 = performance.now(), boxes = page ? page.sentences.flatMap(s => s.segs).slice(0, 14).map(({ cx, cy, w, h, ux, uy }) => ({ cx, cy, w, h, ux, uy })) : [];
  const r = await watchW.call('look', { pic, W, H, flip, boxes, handThere: !page || page.handThere, ...more }, [pic]); spent.push([t1 - t0, r.ms[0], r.ms[1], r.ms[2], performance.now() - t0]); work.look += r.ms[0] + r.ms[1] + r.ms[2] + t1 - t0; work.looks++; if (spent.length > 40) spent.shift(); return r;
}
const work = { look: 0, read: 0, voice: 0, looks: 0, since: 0 }; // milliseconds of work since the camera opened: what makes a phone warm
const spent = []; // milliseconds per look: copy the picture, shrink it, follow the page, find the finger, all together
const sounds = new Map(); // speech already made, by voice and text
async function readPage(since, quiet, handThere, uncovered) {
  if (busy || !src || !readerW) return; busy = true; const my = ++gen;
  if (!quiet) { stopVoice(); active = null; page = null; list(); say('Reading the page…'); mood('look'); } else if (lost && !playing && !making) mood('look');
  try {
    const { full: buf, W, H } = await snap({ full: true, fresh: !quiet }); if (my !== gen) return; if (!quiet) { M = STILL; lost = false; } dirty = true;
    const r = await readerW.call('read', { buf, width: W, height: H }, [buf]), ready = performance.now() - since; work.read += r.ms.total;
    if (my !== gen) return;
    const old = page, was = old && old.sentences.map(s => s.text).join(); let found = r.sentences.filter(s => wanted(s.lang)), fresh = !quiet;
    if (quiet) {
      const m = old && old.sentences.length ? OCR.merge(old.sentences, found) : null, sure = found.reduce((n, s) => n + s.conf * s.text.length, 0) / (found.reduce((n, s) => n + s.text.length, 0) || 1), other = !m && found.some(s => s.conf > .92 && s.text.replace(/[^A-Za-z\u3400-\u9fff]/g, '').length > (s.lang === 'zh' ? 5 : 12)); // one long sentence read clearly, and not from the old page: it is a new page
      if (!m && !other && sure < (sharp ? .8 : .9) && old && old.sentences.length && (old.blurred = (old.blurred || 0) + 1) < (lost ? 2 : 4)) { old.at = performance.now() - 600; return; } // a blurred look: keep what we know
      const letters = l => l.reduce((n, s) => n + s.text.replace(/[^A-Za-z0-9\u3400-\u9fff]/g, '').length, 0);
      // Something lay on the page the first time and is gone now: if there is as much text as before, trust the new look.
      if (m) found = (old.handThere || uncovered) && !handThere && sure > .9 && letters(found) >= letters(old.sentences) ? found.map(s => old.sentences.find(o => o.text === s.text && !!(o.segs = s.segs)) || s) : m; else if (found.length || old.sentences.length) { fresh = true; stopVoice(); active = null; lastHit = null; }
      const now = await watchW.call('adopt'); if (my !== gen) return; M = now.H; steady = true; lost = !now.on; badAt = lost ? performance.now() : 0;
      if (m && active && !found.includes(active)) active = found.find(s => OCR.alike(s.text, active.text) > .55) || null;
      if (m && lastHit && !found.includes(lastHit)) lastHit = found.find(s => OCR.alike(s.text, lastHit.text) > .55) || lastHit;
    }
    found.forEach((s, i) => { s.id = i; });
    const same = quiet && !fresh && !uncovered && !lost && found.map(s => s.text).join() === was; // read twice, the same both times: enough
    page = { sentences: found, handThere, at: performance.now(), looks: fresh ? 1 : same && !handThere ? Math.max(5, old.looks + 1) : old.looks + 1, unsure: found.some(s => s.conf < .93) };
    if (found.length && fresh) ding();
    if (fresh) log.reads.push({ readySec: +(ready / 1000).toFixed(2), findSec: +(r.ms.find / 1000).toFixed(2), readSec: +(r.ms.read / 1000).toFixed(2), size: W + 'x' + H, lines: r.lines, pinyin: r.pinyin, text: found.map(s => s.text) });
    else { log.lookedAgain = (log.lookedAgain || 0) + 1; if (log.reads.length) log.reads[log.reads.length - 1].text = found.map(s => s.text); }
    if (fresh || (!playing && found.length)) say(found.length ? `Ready in ${(ready / 1000).toFixed(1)} s. Point under a sentence, or tap one.` : 'No text found. Try more light, or move the book closer.');
    dirty = true; if (!playing || fresh) restMood(); if (tapped && performance.now() - tapped.at < 6000) tap(tapped.x, tapped.y); list(); report(); prepare(page);
  } catch (e) { if (e.message !== 'stopped') say(fail('reading', e)); } finally { busy = false; }
}
// Prepare the voice before the finger arrives: first the beginning of every sentence, then the rest.
let want = null, preparing = false, making = false; // making: someone is waiting for this voice
const loaded = {}, needVoice = name => loaded[name] = loaded[name] || voiceW.call('voice', { name }).catch(e => { loaded[name] = null; throw e; });
const key = (lang, text) => voiceFor(lang) + '|' + prefs.pace + '|' + text, soundOf = (s, i) => sounds.get(key(s.lang, s.parts[i]));
const AHEAD = 2, effort = lang => { const m = log.make.filter(x => x[3] === lang).slice(-6), sec = m.reduce((n, x) => n + x[1], 0); return sec ? m.reduce((n, x) => n + x[2], 0) / sec : .8; }; // seconds of work for a second of speech
// Can the next part be made while this one is heard? If not, it has to be ready before.
const keepsUp = (s, i) => effort(s.lang) * s.parts[i].length < s.parts[i - 1].length * .6;
function nextPart() {
  if (!page) return null; for (const s of page.sentences) if (!s.parts) s.parts = OCR.pieces(s.text, s.lang);
  if (making && lost && active !== want) return null;
  const first = s => !s.bad && s.parts.findIndex((_, i) => !soundOf(s, i)), w = want && (page.sentences.includes(want) || want === active) && !want.bad ? first(want) : -1; if (w >= 0) return [want, w];
  if (lost) return null; // the page is being turned: do not spend time on the old one
  if (rest && page.sentences.includes(rest.s) && !rest.s.bad && !soundOf(rest.s, 0)) return [rest.s, 0]; // the finger is there already
  // Making voices is the hottest work, so only beginnings are made ahead; the rest of a sentence is made while its beginning is heard.
  // A slow device gets more of them ready, a quick one makes them when the finger comes.
  const at = page.sentences.indexOf(lastHit), n = s => effort(s.lang) > .8 ? 8 : AHEAD, ahead = page.sentences.filter((s, i) => !s.bad && (i < n(s) || i === at + 1));
  for (const s of ahead) if (!soundOf(s, 0)) return [s, 0];
  for (const s of ahead) { const i = s.bad ? -1 : first(s); if (i > 0 && !keepsUp(s, i)) return [s, i]; } return null;
}
async function prepare(p) {
  if (preparing) return; preparing = true; const t0 = performance.now(); let made = 0;
  for (let n; (n = nextPart());) {
    const [s, i] = n; try { await synth(s.parts[i], s.lang); made++; } catch (e) { s.bad = true; fail('voice', e); }
    if (s.go) s.go(); list();
  }
  preparing = false; if (made && log.reads.length) { log.reads[log.reads.length - 1].allVoicesSec = +((performance.now() - t0) / 1000).toFixed(1); report(); }
}
const SIGNS = { blvd: 'Boulevard', rd: 'Road', ave: 'Avenue', ln: 'Lane', hwy: 'Highway', pkwy: 'Parkway', xing: 'crossing', ped: 'pedestrian' }; // short words on street signs
let nowMaking = null; log.make = []; // letters, seconds of speech, seconds of work
async function synth(text, lang) {
  const name = voiceFor(lang), id = key(lang, text), slow = PACE[prefs.pace]; if (sounds.has(id)) return sounds.get(id); await needVoice(name);
  let t = text; if (lang === 'en') { t = t.replace(/[A-Za-z]{2,}/g, w => (w.match(/[A-Z]/g) || []).length > 1 ? w.toLowerCase() : w); t = t.replace(/\b(blvd|rd|ave|ln|hwy|pkwy|xing|ped)\b\.?/gi, w => SIGNS[w.toLowerCase().replace('.', '')]).replace(/([a-z]) dr\b\.?$/i, '$1 Drive'); if (!/[.!?,;:]["']?$/.test(t)) t += '.'; } // titles in capitals are words, not letters
  nowMaking = id; const a = await voiceW.call('speak', { name, text: t, lang, slow }).finally(() => { nowMaking = null; }); work.voice += a.ms; log.make.push([t.length, +a.sec.toFixed(1), +(a.ms / 1000).toFixed(2), lang]); if (log.make.length > 12) log.make.shift(); sounds.set(id, a); if (sounds.size > 120) sounds.delete(sounds.keys().next().value); return a;
}
// restAt = when the finger stopped moving (or the tap)
let turn = 0;
async function speak(s, restAt, how, onend) {
  stopVoice(); const my = ++turn; active = s; want = s; dirty = true; if (!s.parts) s.parts = OCR.pieces(s.text, s.lang); list(); const asked = performance.now(), prepared = !!soundOf(s, 0);
  if (!prepared && nowMaking !== key(s.lang, s.parts[0])) s.parts = OCR.pieces(s.text, s.lang, true); const parts = s.parts;
  making = !prepared; mood(prepared ? 'talk' : 'wait'); if (!prepared) say('Preparing the voice…');
  prepare(page); // the parts still missing are made while the first is heard
  for (let i = 0; i < parts.length; i++) {
    while (!soundOf(s, i)) { if (s.bad || my !== turn) return; const wait = new Promise(ok => { s.go = ok; }); prepare(page); await wait; }
    if (my !== turn) return; if (!i) { making = false; mood('talk'); say('Reading aloud: ' + s.text); }
    const a = soundOf(s, i); let ended; const end = new Promise(ok => { ended = ok; }); if (!await play(a.pcm, a.rate, ended)) return;
    if (!i) { const now = performance.now(); log.voices.push({ how, prepared, afterRestSec: +((now - restAt) / 1000).toFixed(2), afterTriggerSec: +((now - asked) / 1000).toFixed(2) }); report(); }
    await end; if (my !== turn) return;
  }
  restMood();
  onend && onend();
}
// Not sure what a sentence says? Look once more; still not sure, say so kindly instead of reading nonsense.
const SURE = .8, SORRY = { zh: '我们再试一次。', en: "Let's try again." };
let sayUntil = 0, sharp = false, changedAt = 0;
async function choose(s, restAt, how) {
  used(); if (s.conf >= SURE) return speak(s, restAt, how);
  stopVoice(); active = s; dirty = true; mood('look'); sayUntil = performance.now() + 1500; const my = turn;
  if (src === video && !busy) await readPage(performance.now(), true, true); if (my !== turn || !page) return;
  const again = page.sentences.find(o => o === s || OCR.alike(o.text, s.text) > .5); if (again && again.conf >= SURE) { lastHit = again; return speak(again, restAt, how); }
  log.unsure = (log.unsure || 0) + 1; if (again) lastHit = again; await sorry(s.lang);
}
async function sorry(lang) {
  stopVoice(); const my = turn; active = null; dirty = true; mood('again'); sayUntil = performance.now() + 1500; say('Let’s try again.');
  try { const a = await synth(SORRY[lang], lang); if (my !== turn) return; let ended; const end = new Promise(ok => { ended = ok; }); if (await play(a.pcm, a.rate, ended)) await end; } catch (e) { fail('voice', e); }
  if (my === turn) restMood();
}
function list() {
  const ol = $('found'); ol.textContent = ''; if (!page) return;
  for (const s of page.sentences) { const li = document.createElement('li'), b = document.createElement('button'); b.textContent = s.text; b.lang = s.lang; if (s === active) b.className = 'on'; b.onclick = () => speak(s, performance.now(), 'tap'); li.append(b); if (s.parts && !soundOf(s, 0) && !s.bad) { const i = document.createElement('small'); i.textContent = ZH ? '正在准备声音' : 'preparing voice'; li.append(i); } ol.append(li); }
}
// A tap on the picture. If the page is not read yet, the tap is remembered and answered as soon as it is.
let tapped = null;
function tap(x, y) {
  const [W, H] = size(), [a, b] = TRACK.map(TRACK.inv(M), x, y, W, H), s = OCR.hit(page.sentences, a, b, Math.max(W, H) * .05); tapped = null; if (s) { active = null; lastHit = s; choose(s, performance.now(), 'tap'); }
}
view.onclick = e => { const r = view.getBoundingClientRect(), [W, H] = size(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H; audio(); used(); if (page && page.sentences.length) tap(x, y); else tapped = { x, y, at: performance.now() }; };

// ---- watching the live picture ----
// Fallback for browsers where the watcher cannot run on its own: the same code, inside the page.
let here = false;
function watchHere(why) {
  if (here) return; here = true; log.speed.watchInPage = why; watchW.end();
  const ready = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'watch.js'; s.onload = ok; s.onerror = no; document.head.append(s); }).then(() => WATCH.init({ base, onFail: e => fail('finger tracking', e) }));
  watchW = { ready, call: async (job, data = {}) => { await ready; return WATCH[job](data); }, end() { } }; gen++; page = null; lost = false; M = STILL; seekAt = 0; if (src && src !== video && readerOk) { const im = src; setTimeout(() => { if (src === im) readPage(performance.now()); }, 300); }
}
let rest = null, lastHit = null, awayAt = 0, handAt = 0, handSince = 0, seekAt = 0, calm = 0, crisp = [], badAt = 0, steady = true, watched = [];
// Saves battery: looks less often when nothing has moved for a while, and closes the camera when nobody has used it for five minutes.
let lookedAt = 0, usedAt = 0; const used = () => { usedAt = performance.now(); }, IDLE = 20e3, OFF = 300e3;
let watchedAt = performance.now();
async function watch() {
  for (; ;) {
    const idle = performance.now() - usedAt; if (src === video && idle > OFF && $('parents').hidden) { log.autoOff = (log.autoOff || 0) + 1; $('stop').onclick(); }
    // Look only as often as needed, to keep the phone cool: often while a hand is there or the page moves, seldom when all is quiet.
    const hand = performance.now() - handAt < 900, settled = hand && rest && rest.s === lastHit, gap = busy ? 200 : making ? 200 : idle > IDLE ? 600 : playing ? 250 : settled ? 180 : hand ? 90 : page && !lost ? (calm > 6 ? 250 : 150) : 100;
    await sleep(Math.max(15, gap - (performance.now() - lookedAt))); lookedAt = performance.now(); if (!src || !size()[0] || document.hidden || !$('parents').hidden) { await sleep(150); continue; }
    try { const from = src, t = performance.now(), r = await snap(); if (src === from) digest(r); watched.push(performance.now() - t); if (watched.length === 40) { const k = await watchW.call('tune'); log.speed.fingerOn = k.kind; log.speed.fingerMs = k.ms; log.speed.lookMs = spent.length ? spent[0].map((_, i) => Math.round(spent.map(x => x[i]).sort((a, b) => a - b)[spent.length >> 1])) : null; log.speed.looksPerSec = +(40e3 / (performance.now() - watchedAt)).toFixed(1); watchedAt = performance.now(); watched = []; report(); } }
    catch (e) { if (e.message !== 'stopped') { fail('watching', e); await sleep(1000); } }
  }
}
function digest(r) {
  const { W, H } = r, now = performance.now(); let p = null;
  // 1. finger
  if (r.hand) { if (r.hand.seen) { if (now - handAt > 700) handSince = now; handAt = now; } tip = p = r.hand.tip ? { x: r.hand.tip.x * W, y: r.hand.tip.y * H } : null; }
  if (p || r.move > .02 || playing) used();
  if (!drawn.tip !== !tip || tip && Math.hypot(tip.x - drawn.tip.x, tip.y - drawn.tip.y) > W * .003) dirty = true;
  const noHand = now - handAt > 700;
  // 2. is the picture steady and sharp?
  calm = r.move < .012 ? calm + 1 : 0; crisp.push([now, r.crisp]); crisp = crisp.filter(x => now - x[0] < 1500);
  const clear = sharp = src !== video || (crisp.length > 2 && r.crisp >= .8 * Math.max(...crisp.map(x => x[1])));
  // 3. no page yet: read as soon as it is fairly steady, and after 1.2 s in any case
  if (!page && !busy && src === video && readerOk) {
    if (!seekAt) seekAt = now; if (clear && (calm >= 2 || now - seekAt > 450) || now - seekAt > 1200) { const t = seekAt; seekAt = 0; readPage(t, false, !noHand); } return;
  }
  if (!r.track || !page) return;
  // 4. follow the page
  const a = r.track; if (a.step < .77) steady = false; // a jump: this may be another page
  // A hand or a shadow hides some text. That is fine while nothing jumped; after a jump, or once the page is lost, it must really look the same again.
  const alike = a.score > .5 && a.same >= .8, good = alike || a.score > .5 && !lost && a.same > .45 && (steady || !noHand); if (alike) steady = true;
  if (good) { M = a.H; if (badAt) dirty = true; badAt = 0; if (lost) { lost = false; prepare(page); } } else { if (!badAt) badAt = now; dirty = true; if (now - badAt > 300) lost = true; }
  if (moved(drawn.M, M, W, H)) dirty = true;
  if (!playing && !busy && now > sayUntil) restMood();
  if (src === video && !busy) {
    // Lost it: read again without forgetting anything. If it is the same page, all goes on as before, even the voice.
    if (badAt && now - badAt > (noHand ? 350 : 900) && now - page.at > 700 && (clear || now - badAt > 900)) return void readPage(now, true, !noHand);
    // A hand that was there when the page was read has left: what it hid can be read now.
    if (!r.covered || !noHand || !calm) changedAt = now; else if (good && clear && !playing && page.looks < 6 && now - changedAt > 700) return void readPage(now, true, false, true);
    // 5. read again quietly when a hand was covering the page, or new parts came into view
    if (good && clear && !p && !playing && page.looks < 6 && now - page.at > (page.looks < 2 ? 250 : 1500) && ((page.handThere && noHand) || a.seen < .72 || !page.sentences.length || (!r.covered && page.looks < (page.unsure ? 3 : 2)))) return void readPage(now, true, !noHand);
  }
  if (p && !lost) point(p, W, H, now); else if (!p) away(now);
}
const moved = (A, B, W, H) => A !== B && [[0, 0], [W, H]].some(([x, y]) => { const p = TRACK.map(A, x, y, W, H), q = TRACK.map(B, x, y, W, H); return Math.hypot(p[0] - q[0], p[1] - q[1]) > W * .002; });
function away(now) { if (!awayAt) awayAt = now; if (now - awayAt > 400) { lastHit = null; rest = null; } }
// The finger rests on a sentence, not on an exact spot, so a trembling finger or phone still counts.
function point(p, W, H, now) {
  const [x, y] = TRACK.map(TRACK.inv(M), p.x, p.y, W, H), s = OCR.hit(page.sentences, x, y, Math.max(W, H) * .05); // the finger's place on the page itself
  if (!s) return away(now); awayAt = 0; const far = rest && Math.hypot(x - rest.x, y - rest.y) > Math.max(W, H) * .06;
  if (!rest || rest.s !== s || far) { rest = { x, y, s, at: now }; if (s.conf >= SURE) prepare(page); return; }
  if (now - rest.at >= 420 && s !== lastHit) { lastHit = s; log.fingerReads = (log.fingerReads || 0) + 1; choose(s, rest.at, 'finger'); }
}

// ---- starting ----
let readerOk = false, booting = null, stuck = false;
function boot() {
  return booting = booting || (async () => {
    const t = performance.now(); readerOk = stuck = false; await getManifest(); log.speed.fromCache = await saved();
    readerW = makeWorker(progress); voiceW = makeWorker(progress); if (!watchW) { watchW = makeWorker(null, 'watch.js'); watchW.ready.then(r => { if (r.cannot) watchHere('no off-screen drawing'); }).catch(e => fail('watching', e)); watch(); }
    const voices = Promise.all(voicesNeeded().map(needVoice)); voices.catch(() => { });
    await readerW.call('reader'); readerOk = true; if (src) { say('Hold the page still…'); restMood(); } log.speed.readerLoadSec = +((performance.now() - t) / 1000).toFixed(1);
    log.device.memory = (await Promise.all([readerW, voiceW].map(w => w.call('memory')))).map(m => [m.mb, m.room, m.threads]); await voices; log.speed.voiceLoadSec = +((performance.now() - t) / 1000).toFixed(1); report(); for (const l of ['zh', 'en']) if (wanted(l)) await synth(SORRY[l], l);
  })().catch(e => { booting = null; for (const w of [readerW, voiceW]) if (w) w.end(); readerW = voiceW = null; readerOk = false; for (const k in loaded) delete loaded[k]; say(fail('loading', e)); stuck = true; mood(navigator.onLine === false || /download|fetch|network|load failed|models list/i.test(e && e.message) ? 'net' : 'again'); throw e; });
}
// Are all needed files already on this device?
async function saved() {
  try { const m = await getManifest(), have = new Set((await (await caches.open('point-and-read-models-1')).keys()).map(r => new URL(r.url).pathname)); return filesNeeded().every(f => m[f].parts.every(p => have.has(new URL(p, base).pathname))); } catch (e) { return false; }
}
let lock = null;
async function openCamera() {
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 }, frameRate: { ideal: 24, max: 30 } } });
  video.srcObject = stream; await video.play(); work.since = work.since || performance.now(); src = video; page = null; seekAt = 0; dirty = true; used(); log.device.camera = video.videoWidth + 'x' + video.videoHeight; if (readerOk) restMood(); report();
  try { lock = await navigator.wakeLock.request('screen'); } catch (e) { }
}
$('cam').onclick = async () => {
  $('cam').disabled = true; show(true); $('stop').hidden = false; audio(); mood(readerOk ? 'book' : 'wait');
  try { await openCamera(); } catch (e) { fail('camera', (e.name || '') + ' ' + (e.message || '')); say('The camera did not open here (' + (e.name || e) + '). Tap “Allow” if asked, then try again. The sample pages still work.'); $('cam').disabled = false; show(false); $('nocam').hidden = false; report(); return; }
  $('cam').disabled = false; boot().catch(() => { });
};
$('mood').onclick = () => { if (stuck) { mood('wait'); boot().then(() => restMood()).catch(() => { }); } };
// Coming back to the page after another app: iPhone and iPad may have stopped the camera.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return stopVoice(); if (!stream || src !== video) return; used();
  try { if (stream.getTracks().some(t => t.readyState === 'ended')) await openCamera(); else { await video.play(); lock = await navigator.wakeLock.request('screen'); } } catch (e) { fail('camera again', e); }
});
$('stop').onclick = () => { stopVoice(); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; if (lock) { lock.release().catch(() => { }); lock = null; } src = null; page = null; active = null; tip = null; tapped = null; M = STILL; gen++; if (watchW) watchW.call('forget').catch(() => { }); seekAt = 0; list(); show(false); vx.clearRect(0, 0, view.width, view.height); say('Camera is off.'); };
for (const b of document.querySelectorAll('[data-page]')) b.onclick = async () => {
  audio(); if (stream) $('stop').onclick(); show(true); mood('wait'); const im = new Image(); im.src = b.dataset.page; await im.decode(); gen++; M = STILL; lost = false; dirty = true; src = im; page = null; active = null; list();
  try { boot().catch(() => { }); while (!readerOk) { if (src !== im || !booting) return; await sleep(50); } while (busy) await sleep(50); if (src === im) await readPage(performance.now(), false, false); } catch (e) { say(fail('loading', e)); }
};
// Read every sentence in order, until something else is chosen.
$('whole').onclick = () => {
  audio(); $('parents').hidden = true; const p = page; if (!p || !p.sentences.length) return say(busy ? 'Reading the page…' : 'No text yet. Hold the book in the picture for a moment.'); let i = 0;
  const next = () => { while (i < p.sentences.length && p.sentences[i].bad) i++; if (page === p && i < p.sentences.length) speak(p.sentences[i++], performance.now(), 'page', next); };
  next();
};
$('again').onclick = () => { audio(); $('parents').hidden = true; if (src && !busy) { lastHit = null; readPage(performance.now()); } };
$('flip').onclick = () => { flip = !flip; M = STILL; seekAt = 0; dirty = true; if (src) $('again').onclick(); };
// The choices on the grown-ups' page
for (const b of document.querySelectorAll('[data-pref]')) b.onclick = () => {
  const [k, v] = b.dataset.pref.split(':'); if (prefs[k] === v) return; prefs[k] = v; try { localStorage.setItem('point-and-read', JSON.stringify(prefs)); } catch (e) { } showPrefs();
  stopVoice(); active = null; if (k === 'read') { sync(); if (voiceW) for (const n of voicesNeeded()) needVoice(n).catch(e => fail('voice', e)); if (src && !busy) readPage(performance.now()); } else if (page) { for (const s of page.sentences) s.bad = false; list(); prepare(page); }
};
function showPrefs() { for (const b of document.querySelectorAll('[data-pref]')) { const [k, v] = b.dataset.pref.split(':'), on = prefs[k] === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } }
showPrefs();

// ---- what is saved on this device ----
const setSaved = (en, zh) => { $('offline').textContent = ZH ? zh : en; };
let syncing = 0;
async function sync() {
  const my = ++syncing;
  for (; my === syncing; await sleep(2000)) {
    let all = await saved(); if (all && window.OFFLINE_FILES) { const have = new Set((await (await caches.open('point-and-read-v16')).keys()).map(r => new URL(r.url).pathname)); all = window.OFFLINE_FILES.every(f => f.endsWith('.bin') && f !== 'models/hand_bin-0.bin' || have.has(new URL(f, base).pathname)); }
    if (all) { log.device.saved = true; if (window.OFFLINE_FILES) setSaved('Saved. This works without internet now.', '已保存好。现在没有网也能用。'); else setSaved('Voices and reading are saved on this device, so opening again is quick. This test page still needs internet.', '声音和认字已存在这台设备里，再打开会很快。这个测试页仍需要联网。'); report(); return; }
    setSaved('Tap Start once on Wi-Fi to save everything on this device (about ' + await megabytes() + ' MB).', '请先连 Wi-Fi 点一次“开始”，把需要的东西存到这台设备里（约 ' + await megabytes() + ' MB）。');
  }
}
const megabytes = async () => { const m = await getManifest(); return Math.round(filesNeeded().reduce((n, f) => n + m[f].size, 0) / 1e6); };
sync().catch(e => fail('saving', e)); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
// Opened before? Then get everything ready now, so Start answers at once.
saved().then(yes => { if (yes) boot().catch(() => { }); });

// ---- results to send back ----
const worked = () => work.since ? { minutes: +((performance.now() - work.since) / 6e4).toFixed(1), looks: work.looks, lookSec: Math.round(work.look / 1e3), readSec: Math.round(work.read / 1e3), voiceSec: Math.round(work.voice / 1e3) } : null;
function report() {
  log.work = worked();
  log.device.browser = (navigator.userAgent.match(/Version\/[\d.]+|Chrome\/[\d.]+/) || [''])[0]; log.device.screen = screen.width + 'x' + screen.height;
  $('results').value = JSON.stringify({ ...log, prefs, reads: log.reads.slice(-6), voices: log.voices.slice(-12), errors: log.errors.slice(-6) }, null, 1);
}
// Where a problem goes: a message to whoever shared the app, or a public note on GitHub.
$('copy').onclick = async () => { report(); try { await navigator.clipboard.writeText($('results').value); $('copied').textContent = ZH ? '已复制。' : 'Copied.'; } catch (e) { $('results').focus(); $('results').select(); $('copied').textContent = ZH ? '按住上面的字，选“拷贝”。' : 'Press the text and choose Copy.'; } };
// The facts that help to find a fault, short enough for an email link or a web address.
const facts = more => JSON.stringify({ work: worked(), version: VERSION, device: log.device, speed: log.speed, make: log.make, errors: log.errors.slice(-6), prefs, ready: log.reads.slice(-6).map(r => [r.readySec, r.findSec, r.readSec, r.lines]), voices: log.voices.slice(-8).map(v => [v.how, v.prepared, v.afterRestSec]), ...more });
// An email to the maker, whoever passed the app on. A plain link, so it works on every phone and computer.
// The filled-in link never goes into the page, so visit counting cannot see the record or the book's words.
const leave = (e, url, tab) => { e.preventDefault(); tab ? open(url, '_blank', 'noopener') : location.href = url; };
$('send').onclick = e => { const text = log.reads.slice(-3).map(r => r.text.join(' / ').slice(0, 120)); leave(e, 'mailto:hi@yingyingz.com?subject=' + encodeURIComponent(ZH ? '点读的问题' : 'A problem with Point and Read') + '&body=' + encodeURIComponent((ZH ? '发生了什么？\n\n\n（下面是记录，请一起发出）\n' : 'What happened?\n\n\n(Please keep the record below)\n') + facts({ text }))); };
// GitHub is public, so the sentences that were read are left out there.
$('github').onclick = e => { leave(e, 'https://github.com/yingyingzux/point-and-read/issues/new?title=' + encodeURIComponent(ZH ? '点读的问题：' : 'Problem: ') + '&body=' + encodeURIComponent((ZH ? '发生了什么？\n\n\n（下面是速度和出错信息）\n' : 'What happened?\n\n\n(Speeds and errors)\n') + '```\n' + facts() + '\n```'), true); };
requestAnimationFrame(draw); report();
