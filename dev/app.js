'use strict';
// Point and Read. Nothing here sends or stores camera pictures or sound.
const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms));
const base = new URL('.', location.href).href;
const VERSION = 25, V = window.OFFLINE_FILES ? '?v=' + VERSION : '', log = { version: VERSION, device: {}, reads: [], voices: [], speed: {}, errors: [] };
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
let manifestP; const getManifest = () => manifestP = manifestP || fetch('models/manifest.json' + V).then(r => { if (!r.ok) throw new Error('models list ' + r.status); return r.json(); }).catch(e => { manifestP = null; throw e; });
function makeWorker(onProgress, file = 'worker.js') {
  const w = new Worker(file + V), wait = new Map(); let n = 0;
  w.onmessage = ({ data: m }) => { if (m.note) return fail('worker', m.note); if (m.cannot) return watchHere(m.cannot); if (m.progress) return onProgress && onProgress(m); if (m.line) { if (reading && reading.turn === m.turn) { m.line.at = performance.now(); reading.lines.push(m.line); } return; } if ('early' in m) return void early(m); const p = wait.get(m.id); wait.delete(m.id); m.error ? p.no(new Error(m.error)) : p.ok(m.ok); };
  w.onerror = e => { for (const p of wait.values()) p.no(new Error(e.message || 'worker stopped')); wait.clear(); };
  const call = (job, data = {}, tr = []) => new Promise((ok, no) => { const id = ++n; wait.set(id, { ok, no }); w.postMessage({ id, job, ...data }, tr); });
  const ready = getManifest().then(manifest => call('init', { base, manifest, spare: window.SPARE })).then(r => { if (r.threads) log.device.threads = r.threads; return r; });
  return { ready, call: async (...a) => { await ready; return call(...a); }, halt: turn => w.postMessage({ halt: turn }), hold: on => w.postMessage({ hold: on }), aim: a => w.postMessage({ aim: a }), end: () => { w.terminate(); for (const p of wait.values()) p.no(new Error('stopped')); wait.clear(); } };
}
const loadBar = {}; let percent = ''; // how much of the first download is there
function progress(m) {
  if (stuck) { stuck = ''; restMood(); } // the network is back
  loadBar[m.progress] = [m.done, m.size]; let d = 0, s = 0; for (const [a, b] of Object.values(loadBar)) { d += a; s += b; }
  say(`Getting ready: ${(d / 1e6).toFixed(0)} MB loaded`);
  manifestP.then(f => { const all = filesNeeded().reduce((n, k) => n + f[k].size, 0); const part = Math.min(100, d / all * 100), on = !log.speed.fromCache && part < 99.5; $('mood').classList.toggle('loading', on); $('ring').setAttribute('stroke-dasharray', (on ? Math.max(4, part) : 28) + ' 100'); percent = on ? Math.floor(part) + '%' : ''; $('percent').textContent = $('mood').dataset.is === 'wait' ? percent : ''; });
}

// ---- sound ----
// Speech goes through one sound line (Web Audio) that stays open while the camera is on. An ordinary <audio> element starts anew for every
// sentence, and on a warm iPhone that took one to four seconds, or no sound came at all. The element is still there for devices
// where the line would obey the silent switch, and for when the line gets stuck.
const out = new Audio(); out.setAttribute('playsinline', ''); let unlocked = false, unlocking = false, playing = null, urls = [];
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1, Line = window.AudioContext || window.webkitAudioContext;
let line = null, lineOk = !!Line && (!IOS || !!navigator.audioSession), node = null, stalls = 0; const mp3s = new Map(), starts = log.starts = []; // starts: way, milliseconds until the sound really ran
function openLine() {
  if (!lineOk) return; if (!line) try {
    // A phone call or Siri stops the line. Another speaker or headset may do so for a moment only: then the sentence simply goes on.
    line = new Line(); line.onstatechange = () => { const me = playing, l = line; if (me && me.on && me.line && l.state !== 'running') setTimeout(() => { if (playing === me && line === l && l.state !== 'running') { l.resume().catch(() => { }); setTimeout(() => { if (playing === me && l.state !== 'running') hush(); }, 400); } }, 250); };
  } catch (e) { lineOk = false; return void fail('sound', e); }
  if (line.state !== 'running') line.resume().catch(() => { });
}
// Given up on the line? A new one gets one more chance: when someone taps for sound, or the app comes back to the front.
function newLine() { if (lineOk || !Line || IOS && !navigator.audioSession) return; if (line) line.close().catch(() => { }); line = node = null; stalls = 2; lineOk = true; openLine(); }
const lineRests = () => { if (line && line.state === 'running') line.suspend().catch(() => { }); };
const ticks = async ms => { const t = line.currentTime; for (const end = performance.now() + ms; performance.now() < end;) { if (line.state === 'running' && line.currentTime > t) return true; await sleep(15); } return false; };
// Is the line really running? iOS sometimes says so while its clock stands still. Closing and opening it again helps then.
let asked = null; const lineRuns = () => asked = asked || askLine().finally(() => { asked = null; });
async function askLine() {
  if (!lineOk || !line) return false; openLine(); if (await ticks(150)) { stalls = 0; unlocked = true; $('sound').hidden = true; return true; }
  try { await Promise.race([line.suspend().then(() => line.resume()), sleep(250)]); } catch (e) { } if (await ticks(250)) { unlocked = true; return true; }
  log.lineStuck = (log.lineStuck || 0) + 1; if (++stalls > 2) lineOk = false; return false;
}
// The voices speak at 16 or 24 kHz, the line runs at 44 or 48. Browsers fill the steps between with straight lines, which sounds a little rough; this keeps the voice clean.
const curve = new Float32Array(33 * 256); for (let p = 0; p < 256; p++) for (let i = 0; i < 33; i++) { const x = i - 16 - p / 256, w = Math.abs(x) < 16 ? .5 + .5 * Math.cos(Math.PI * x / 16) : 0; curve[p * 33 + i] = w * (Math.abs(x) < 1e-6 ? .96 : Math.sin(Math.PI * .96 * x) / (Math.PI * x)); }
function smooth(pcm, from, to) {
  if (from === to) return pcm; const n = Math.floor(pcm.length * to / from), y = new Float32Array(n), N = pcm.length;
  for (let i = 0; i < n; i++) { const q = Math.round(i * from / to * 256), a = (q >> 8) - 16, o = (q & 255) * 33; let v = 0; for (let j = Math.max(0, -a), e = Math.min(33, N - a); j < e; j++) v += pcm[a + j] * curve[o + j]; y[i] = v; } return y;
}
async function soundFrom(pcm, rate) {
  if (typeof pcm !== 'string') { const x = smooth(pcm, rate, line.sampleRate), b = line.createBuffer(1, x.length, line.sampleRate); b.getChannelData(0).set(x); return b; }
  if (!mp3s.has(pcm)) mp3s.set(pcm, await line.decodeAudioData(Uint8Array.from(atob(pcm.slice(pcm.indexOf(',') + 1)), c => c.charCodeAt(0)).buffer)); return mp3s.get(pcm);
}
function quiet() { // stops whatever sounds, without a click
  if (node) { const { src, gain } = node; node = null; src.onended = null; try { gain.gain.setTargetAtTime(0, line.currentTime, .008); src.stop(line.currentTime + .05); } catch (e) { } }
  out.onended = out.onerror = out.onpause = null; if (!out.paused && !unlocking) out.pause();
}
function onLine(buf, onend) {
  quiet(); const src = line.createBufferSource(), gain = line.createGain(), me = node = { src, gain, at: line.currentTime + .005 }; src.buffer = buf; src.connect(gain).connect(line.destination); src.onended = () => { if (node === me) { node = null; onend && onend(); } }; src.start(me.at); return me;
}
// How far is the sentence that is being heard? In seconds, or -1 when nothing is heard yet.
const heardFor = () => !playing || !playing.on ? -1 : playing.line ? line.currentTime - playing.at - (line.outputLatency || line.baseLatency || 0) : out.currentTime;
function wavUrl(pcm, rate) {
  const b = new DataView(new ArrayBuffer(44 + pcm.length * 2)), str = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); b.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); str(36, 'data'); b.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  const u = URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' })); urls.push(u); if (urls.length > 6) URL.revokeObjectURL(urls.shift()); return u;
}
// Call from a tap: only then a phone lets the page make sounds, and later sentences may start by themselves.
function audio() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { }
  openLine(); if (unlocked || unlocking || playing) return; unlocking = true; out.src = wavUrl(lineOk ? new Float32Array(600) : bell, 24000); if (lineOk) small(bell); // she hears it, so everyone knows the sound works
  out.play().then(() => { unlocked = true; $('sound').hidden = true; }).catch(e => { log.device.unlock = e.name; }).then(() => { unlocking = false; });
}
function stopVoice() { turn++; making = false; speaking = null; if (playing) { playing = null; quiet(); } rein(); }
function hush() { stopVoice(); active = null; dirty = true; list(); if (page && page.sentences.length) say(READY); restMood(); }
const READY = 'Point under a sentence, or tap one.';
// Answers true once the sound is really running. Until then the screen does not say so.
async function play(pcm, rate, onend) {
  quiet(); hinting = 0; const me = playing = { on: false }, t0 = performance.now(), begun = how => { me.on = true; log.soundStarts = (log.soundStarts || 0) + 1; starts.push([how, Math.round(performance.now() - t0)]); if (starts.length > 12) starts.shift(); $('sound').hidden = true; return true; };
  const over = () => { if (playing === me) { playing = null; onend && onend(); } };
  if (lineOk && line) try {
    const runs = await lineRuns(); if (playing !== me) return false; const buf = runs && await soundFrom(pcm, rate); if (playing !== me) return false;
    if (buf) { me.line = true; me.at = onLine(buf, over).at; if (await ticks(300)) { if (playing !== me) return false; setTimeout(() => { if (playing === me) { quiet(); over(); } }, buf.duration * 1000 + 1500); return begun('line'); } if (playing !== me) return false; quiet(); me.line = false; }
  } catch (e) { me.line = false; fail('sound', e); if (playing !== me) return false; }
  out.src = typeof pcm === 'string' ? pcm : wavUrl(pcm, rate); out.volume = 1; out.onended = over;
  // A phone call, Siri or a pulled-out headset stops the sound from outside. Then nothing is being read any more.
  const cut = () => { if (playing === me && !out.ended) hush(); }; out.onerror = cut; out.onpause = () => { if (out.paused) cut(); }; if (typeof pcm !== 'string') setTimeout(() => { if (playing === me && out.paused) cut(); }, pcm.length / rate * 1000 + 6000);
  try {
    // Said to play, but its clock stands still? Once more from the start; then ask for a tap instead of showing "Listen" in silence.
    for (const patience of [1200, 3000]) {
      let refused = null; const pause = out.onpause; out.onpause = null; out.play().then(() => { if (playing === me) out.onpause = pause; }, e => { refused = e; });
      for (const t = performance.now(); playing === me && !refused && !(out.currentTime > 0) && !out.ended && performance.now() - t < patience;) await sleep(20);
      if (playing !== me) return false; if (refused && refused.name !== 'AbortError') throw refused; if (out.currentTime > 0 || out.ended) return begun('tag');
      log.startedAgain = (log.startedAgain || 0) + 1; out.onpause = null; out.load();
    }
    throw Object.assign(new Error('no sound'), { name: 'Silent' });
  } catch (e) { if (playing !== me) return false; quiet(); playing = null; making = false; log.device.blocked = e.name; $('sound').hidden = false; report(); return false; }
}
// Small sounds and hints: nothing waits for them, and any sentence cuts them short.
function small(pcm, rate = 24000) {
  if (lineOk && line) return void (async () => { if (!await lineRuns()) return; const b = await soundFrom(pcm, rate); if (!playing) onLine(b); })().catch(() => { hinting = 0; });
  out.onended = out.onerror = out.onpause = null; out.src = typeof pcm === 'string' ? pcm : wavUrl(pcm, rate); out.play().catch(() => { hinting = 0; });
}
// Three small sounds of one family, soft like a music box: the page is ready, your finger is seen, try once more.
const chime = (notes, len, loud) => { const r = 24000, p = new Float32Array(r * len); for (const [f, d, v = 1] of notes) for (let i = d * r | 0; i < p.length; i++) { const t = i / r - d; p[i] += loud * v * Math.min(1, t / .006) * (Math.exp(-t * 8) * Math.sin(2 * Math.PI * f * t) + .28 * Math.exp(-t * 15) * Math.sin(2 * Math.PI * f * 3 * t)); } for (let i = 0; i < 480; i++) p[p.length - 1 - i] *= i / 480; return p; };
const bell = chime([[587.33, 0], [880, .12]], .7, .19), tick = chime([[880, 0]], .14, .12), hmm = chime([[659.26, 0], [523.25, .16]], .6, .16);
// ---- spoken hints, for those who do not read the words ----
let hinting = 0, waitAt = 0, waitTold = false, hintedAt = {};
const spoken = (k, lang) => { const s = window.SPOKEN && window.SPOKEN[k + '_' + (lang || (prefs.read === 'both' ? ZH ? 'zh' : 'en' : prefs.read))]; return s && { url: 'data:audio/mpeg;base64,' + s[0], sec: s[1] }; };
function hint(k, rest = 2e4) {
  const now = performance.now(), s = spoken(k); if (!s || playing || !unlocked || now < hinting || now - (hintedAt[k] || -1e9) < rest) return false;
  hintedAt[k] = now; hinting = now + s.sec * 1000 + 300; small(s.url); log.hints = (log.hints || 0) + 1; return true;
}
// Once in a wait that lasts, never again in the same one. The other hints are said when their picture has stood there for a while.
setInterval(() => {
  const m = $('mood').dataset.is, now = performance.now(); if ($('play').hidden || !$('parents').hidden || document.hidden || !src) { waitAt = 0; return; }
  if (/^(look|wait)$/.test(m)) { if (!waitAt) { waitAt = now; waitTold = false; } if (!waitTold && now - waitAt > 3000 && hint(!readerOk || !voiceOk ? 'load' : m, 1e4)) waitTold = true; return; }
  if (now - moodAt > 700) waitAt = 0; if (/^(book|near|dark)$/.test(m) && now - moodAt > (m === 'book' ? 3500 : 2500)) hint(m, 3e4);
}, 250);
const note = pcm => { if (playing || making || !unlocked || performance.now() < hinting) return; small(pcm); }; // only a small sign: nothing waits for it
const ding = () => { if (!playing && unlocked) { hinting = 0; small(bell); } };
$('sound').onclick = () => { unlocked = unlocking = false; playing = null; newLine(); audio(); if (active) speak(active, performance.now(), 'tap'); };

// ---- picture source and page state ----
const view = $('view'), vx = view.getContext('2d'); let video = $('video');
let src = null, flip = false, page = null, active = null, tip = null, stream = null, readerW, voiceW, watchW, busy = false, gen = 0;
// M maps the picture that was read onto the live picture, so marks and pointing follow a moving phone or book.
const STILL = [1, 0, 0, 0, 1, 0, 0, 0, 1]; let M = STILL, lost = false, dirty = true;
const size = () => src === video ? [video.videoWidth, video.videoHeight] : src ? [src.naturalWidth, src.naturalHeight] : [0, 0];
function grab(ctx, w, h) { ctx.save(); if (flip) { ctx.translate(w, h); ctx.rotate(Math.PI); } ctx.drawImage(src, 0, 0, w, h); ctx.restore(); }
const ZH = /^zh/i.test(navigator.language || '');
const TR = [[/^Getting ready: (.*) MB loaded/, '正在准备：已下载 $1 MB'], [/^Reading the page…/, '正在认字…'], [/^Ready in ([\d.]+) s\..*/, '好了，用了 $1 秒。手指放在句子下面，或者点屏幕上的句子。'], [/^Point under.*/, '把手指放在句子下面，或者点屏幕上的句子。'], [/^No text found.*/, '没有找到文字。请开亮一点的灯，或者把书拿近一些。'], [/^Hold the page still…/, '请把书放稳…'], [/^Preparing the voice…/, '正在准备声音…'], [/^Reading aloud: /, '正在读：'], [/^New page…/, '换页了…'], [/^No text yet.*/, '还没有认到字。请把书对准镜头，停一下。'], [/^Camera is off\./, '相机已关闭。'], [/^Let’s try again\./, '没看清楚，再试一次。'], [/^The camera did not open here(.*?)\. Tap.*/, '相机没有打开$1。请点“允许”再试一次。']];
const say = t => { if (ZH) for (const [a, b] of TR) if (a.test(t)) { t = t.replace(a, b); break; } $('status').textContent = t; };
if (ZH) { document.documentElement.lang = 'zh-CN'; for (const e of document.querySelectorAll('[data-zh]')) e.textContent = e.dataset.zh; }

// ---- what the child sees: one big icon and a word or two ----
const MOODS = { wait: ['wait', '等一等', 'Wait'], book: ['book', '放好书', 'Show the book'], look: ['look', '看一看', 'Looking'], near: ['near', '近一点', 'Closer'], dark: ['dark', '开开灯', 'More light'], point: ['point', '指一指', 'Point'], talk: ['talk', '听一听', 'Listen'], again: ['again', '再试一次', 'Try again'], net: ['net', '连一下网', 'Need internet'] };
// Words that change every moment help nobody: each stays for a while, unless the voice starts, someone has to wait, or something went wrong.
let moodAt = 0, moodNext = 0;
function mood(m) {
  const e = $('mood'), now = performance.now(); clearTimeout(moodNext); if (e.dataset.is === m) return; const left = 1200 - (now - moodAt);
  if (left > 0 && !(e.dataset.is === 'point' && lost) && !/^(talk|wait|again|net)$/.test(m) && !/^(talk|wait)$/.test(e.dataset.is)) { moodNext = setTimeout(() => mood(m), left); return; }
  moodAt = now; e.dataset.is = m; $('play').dataset.mood = m; let [icon, zh, en] = MOODS[m]; if (m === 'again' && !stuck) icon = 'book'; // the picture shows what to do: lay the book flat 
  e.querySelector('use').setAttribute('href', '#i-' + icon); e.querySelector('.zh').textContent = zh; e.querySelector('.en').textContent = en; e.disabled = m !== 'net' && !(m === 'again' && stuck); $('percent').textContent = m === 'wait' ? percent : ''; if (m !== 'talk') $('live').textContent = ZH ? zh : en;
}
let readerOk = false, voiceOk = false, booting = null, stuck = ''; // stuck: 'net' or 'again' when something needed could not be loaded
let light = 128, movedAt = 0, jumped = false;
// Two looks found nothing like print, and nothing has moved since: there is no book. As soon as something comes into the picture it is looked at.
const noBook = () => voids > 1 && readCalm && sameView && lastLines < 3 && turnedAt < readAt;
const restMood = () => {
  if (stuck) return mood(stuck);
  const now = performance.now(), dark = light < 34, turned = jumped || turnedAt > badAt - 400, short = badAt && now - badAt < 2500 && !turned; // nothing moved, only the light: it is the same page and soon known again
  const none = noBook();
  if (active && playing && playing.on) return mood('talk');
  mood(active || !readerOk || page && page.sentences.length && !voiceOk ? 'wait' : !page ? dark ? 'dark' : none ? 'book' : 'look' : lost || badAt && turned ? short && page.sentences.length ? 'point' : dark ? 'dark' : none ? 'book' : 'look' : page.sentences.length ? 'point' : dark ? 'dark' : voids < 2 && busy ? 'look' : lastLines > 2 ? 'near' : none ? 'book' : 'look');
};
function show(play) { $('home').hidden = play; $('play').hidden = !play; grown(false); $('nocam').hidden = true; if (play) $('play').removeAttribute('data-room'); dirty = true; }
const grown = open => { $('parents').hidden = !open; for (const id of ['home', 'play', 'gear', 'stop']) $(id).inert = open; };
// Grown-ups' page: press and hold the gear for a second, so a small hand does not open it by accident.
{
  const g = $('gear'); let timer = 0;
  const open = () => { g.classList.remove('held'); $('hint').hidden = true; lastHit = null; hush(); grown(true); $('parents').scrollTop = 0; $('back').focus({ preventScroll: true }); };
  const end = () => { clearTimeout(timer); g.classList.remove('held'); };
  g.onpointerdown = e => { e.preventDefault(); g.classList.add('held'); $('hint').hidden = false; clearTimeout(timer); timer = setTimeout(open, 900); setTimeout(() => { $('hint').hidden = true; }, 2200); };
  g.onpointerup = g.onpointercancel = g.onpointerleave = end; g.oncontextmenu = e => e.preventDefault();
  g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  $('back').onclick = () => { grown(false); g.focus({ preventScroll: true }); used(); }; $('parents').onkeydown = e => { if (e.key === 'Escape') $('back').onclick(); };
  for (const e of ['pointerdown', 'scroll', 'keydown']) $('parents').addEventListener(e, () => used(), { passive: true });
}

// ---- the marks on the page ----
// Two layers lie on the live video. The lower one holds the colour. It is thin enough to read through, on light and on dark paper.
// The upper one holds the line under the word that is being spoken, and the ring at the fingertip.
const top2 = $('top2'), tx = top2.getContext('2d');
const ease = (now, to, dt, up, down) => { const d = to - now, k = 1 - Math.exp(-dt / (d > 0 ? up : down)); return Math.abs(d) < .01 ? to : now + d * k; };
// Looks at the page arrive a few times a second and a moment late. Between them the marks glide on at the speed the page had.
let wasFast = false; const seenAt = []; let shownM = STILL, marksUp = 0, drawAt = 0, ring = null, ringUp = 0, painted = '';
function sawPage(H, t) { seenAt.push([H, t]); if (seenAt.length > 2) seenAt.shift(); if (seenAt.length < 2 || !page || !page.sentences.length) return;
  const [p, q] = seenAt, [W] = size(), hs = page.sentences.flatMap(s => s.segs.map(g => g.h)).sort((a, b) => a - b), line = hs[hs.length >> 1] / W * 2, late = farApart(p[0], q[0]) / Math.max(30, q[1] - p[1]) * 130; if (late > line * .3) slidAt = t; if (late > line * (wasFast ? .3 : .5)) { wasFast = true; fastAt = t; } else wasFast = false;
}
// How far may the marks lag behind the page now? In heights of a line. Fast: the thin lines step back until the page rests again.
const corners = [[-.6, -.6], [.6, -.6], [.6, .6], [-.6, .6]], farApart = (A, B) => Math.max(...corners.map(([x, y]) => { const f = A => { const z = A[6] * x + A[7] * y + A[8]; return [(A[0] * x + A[1] * y + A[2]) / z, (A[3] * x + A[4] * y + A[5]) / z]; }, [a, b] = f(A), [c, d] = f(B); return Math.hypot(a - c, b - d); }));
let slidAt = -1e4, calmUp = 1, fastAt = -1e4, bandUp = 1;
function settle(dt, now, W) {
  let P = M; const [p, q] = seenAt.length > 1 ? seenAt : []; if (q && q[0] === M && q[1] > p[1] && q[1] - p[1] < 300 && now - q[1] < 250) { const f = Math.min(1, (now - q[1]) / (q[1] - p[1])) * .8; P = M.map((v, i) => v + (v - p[0][i]) * f); }
  const far = farApart(shownM, P);
  if (far > .25 || marksUp < .05) shownM = P; else if (far > .0012) { const k = 1 - Math.exp(-dt / (far > .02 ? 22 : 60)); shownM = shownM.map((v, i) => v + (P[i] - v) * k); }
}
// A soft-cornered shape over part of a line, from x0 to x1 (0..1), top to bottom in heights of the line
function shape(c, g, x0, x1, t, b, pad, round, W, H, k) {
  const l = (x0 - .5) * g.w - pad, r = (x1 - .5) * g.w + pad, P = (u, v) => { const [x, y] = TRACK.map(shownM, g.cx + u * g.ux - v * g.uy, g.cy + u * g.uy + v * g.ux, W, H); return [x * k, y * k]; };
  const q = [P(l, t * g.h), P(r, t * g.h), P(r, b * g.h), P(l, b * g.h)], R = Math.min(round * Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]), Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) / 2); c.beginPath(); c.moveTo((q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2); for (let i = 1; i <= 4; i++) c.arcTo(...q[i % 4], ...q[(i + 1) % 4], R); c.closePath(); c.fill();
}
// The thin line under a sentence: as thick on a big title as on small print, and left out where it would run through other words.
function lineUnder(all) {
  const gs = all.flatMap(s => s.segs), hs = gs.map(g => g.h).sort((a, b) => a - b), thick = (hs[hs.length >> 1] || 0) * .1;
  // Is the paper around the words dark? Then a pale band is laid over it; on light paper the colour goes under the print like a marker pen.
  const [W, H] = size(), k = 320 / Math.max(W, H), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = Math.round(W * k); c.height = Math.round(H * k); grab(x, c.width, c.height); const d = x.getImageData(0, 0, c.width, c.height).data;
  for (const g of gs) {
    const L = []; for (const f of [.05, .25, .5, .75, .95]) for (const v of [-.52, .52]) { const u = (f - .5) * g.w, [a, b] = TRACK.map(shownM, g.cx + u * g.ux - v * g.h * g.uy, g.cy + u * g.uy + v * g.h * g.ux, W, H), i = (Math.round(b * k) * c.width + Math.round(a * k)) * 4; if (a > 0 && b > 0 && a * k < c.width - 1 && b * k < c.height - 1) L.push(d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11); }
    L.sort((a, b) => a - b); g.dark = L.length > 3 && L[L.length >> 1] < 88;
    const free = f => { const u = (f - .5) * g.w, v = g.h * .5, x = g.cx + u * g.ux - v * g.uy, y = g.cy + u * g.uy + v * g.ux; return !gs.some(o => o !== g && Math.abs((x - o.cx) * o.ux + (y - o.cy) * o.uy) < o.w / 2 && Math.abs((y - o.cy) * o.ux - (x - o.cx) * o.uy) < o.h * .42); };
    g.line = [.1, .3, .5, .7, .9].every(k => free(g.x0 + (g.x1 - g.x0) * k)) ? thick / g.h : 0;
  }
}
// Which word is heard now? The voice told when each one begins.
let speaking = null; // { s, from, times }
function wordNow() {
  if (!speaking || !playing || !speaking.times) return null; const t = heardFor() + .04; if (t < .04) return null; let at = -1; for (const [i, sec] of speaking.times) if (sec <= t) at = i; else break; if (at < 0) return null;
  at += speaking.from; return OCR.wordsOf(speaking.s).find(w => at >= w.from && at < w.to) || null;
}
let word = null, tipAt = -1e4, ripple = null; // ripple: where the glass was just ripple
// A small hand taps under a sentence on the book itself: under the first one, and it stays there, until somebody has pointed for the first time on this device.
// After that it only comes back under a sentence that was not clear.
let knows = false; try { knows = !!localStorage.getItem('point-and-read-knows'); } catch (e) { }
// Which sentence has the most free paper under it (up to three lines, the first such one)? There the hand hides no words.
function roomUnder(all) {
  const gs = all.flatMap(s => s.segs); let best = 0, most = -99; all.forEach((s, i) => { const g = s.segs[s.segs.length - 1], room = Math.min(3, ...gs.filter(o => o !== g).map(o => { const u = (o.cx - g.cx) * g.ux + (o.cy - g.cy) * g.uy, v = (o.cy - g.cy) * g.ux - (o.cx - g.cx) * g.uy; return v > g.h * .3 && Math.abs(u) < o.w / 2 + g.h * 2 ? (v - o.h / 2 - g.h / 2) / g.h : 9; })) + (s.text.length > 12 ? .3 : 0) - (g.cy > size()[1] * .8 ? 9 : 0); if (room > most + .2) { most = room; best = i; } }); return best;
}
let poked = '';
function poke(now, W, H, k) {
  const e = $('poke'), known = page && !lost && marksUp > .9 && page.sentences.length, on = known && bandUp > .5 && (puzzled || !knows && !playing && !active && !rest && now - page.shown > 700);
  if (known && !page.shown) page.shown = now; if (!knows && playing && playing.on && active) { knows = true; try { localStorage.setItem('point-and-read-knows', '1'); } catch (e) { } }
  if (!on) { if (poked) { e.classList.remove('on'); poked = ''; } return; }
  const s = puzzled && page.sentences.includes(puzzled) ? puzzled : page.sentences[page.free = page.free ?? roomUnder(page.sentences)], g = s.segs[s.segs.length - 1], u = ((g.x0 + g.x1) / 2 - .5) * g.w, [x, y] = TRACK.map(shownM, g.cx + u * g.ux - g.h * .55 * g.uy, g.cy + u * g.uy + g.h * .55 * g.ux, W, H), at = `translate(${Math.round(x * k)}px,${Math.round(y * k)}px)`;
  if (at !== poked) { e.style.transform = at; if (!poked) e.classList.add('on'); poked = at; }
}
function draw(now = performance.now()) {
  requestAnimationFrame(draw); if (now - drawAt < 30) return; // thirty times a second is smooth enough, and half the work
  const dt = Math.min(100, now - drawAt || 16); drawAt = now; if (!src) return; const [W, H] = size(), f = $('frame'); if (!W || !f.clientWidth) return;
  if (dirty) fitPicture(W, H, f); const k = view.width / W, dpr = Math.min(2, devicePixelRatio || 1);
  // Not sure where the page is? Then no mark at all is better than one in the wrong place.
  marksUp = ease(marksUp, page && !lost && !jumped && !(badAt && now - badAt > 150) ? 1 : 0, dt, 60, 25); settle(dt, now, W);
  calmUp = ease(calmUp, tip && (rest || active) || now - slidAt < 350 ? 0 : 1, dt, 160, 60);
  // So fast that the colour would lie beside its words? Then it goes until the page rests, and comes back in the right place.
  bandUp = ease(bandUp, now - fastAt < 500 ? 0 : 1, dt, 110, 70);
  const want = page ? page.sentences : [], next = rest && rest.s !== lastHit && !speaking ? rest.s : null; let busyNow = 0;
  for (const s of want) { const g = s.glow || 0; s.glow = ease(g, s === active ? 1 : s === next ? .55 : 0, dt, 50, 160); if (s.glow !== g) busyNow = 1; }
  const w = wordNow(); if (w !== word) { word = w; busyNow = 1; }
  if (tip) tipAt = now; if (tip) { ring = ring && Math.hypot(ring.x - tip.x, ring.y - tip.y) < W * .12 ? { x: ring.x + (tip.x - ring.x) * (1 - Math.exp(-dt / 45)), y: ring.y + (tip.y - ring.y) * (1 - Math.exp(-dt / 45)) } : { ...tip }; } const r0 = ringUp; ringUp = ease(ringUp, (tip || now - tipAt < 450) && (rest || active) ? 1 : 0, dt, 50, 90); if (!ringUp) ring = null;
  // Chosen, but not heard yet: the sentence glows and fades until the voice starts. Lines that were just found show at once, before the page is ready.
  const waits = active && !(playing && playing.on), beat = waits || puzzled || tapped ? .5 + .5 * Math.cos(now / 190) : 1, early = reading && reading.on && (!page || lost || page.early) ? reading.lines : [];
  // While the voice is made the glow is a plain fade of the whole layer, which costs the phone nothing. Painting it anew thirty times a second made the voice later.
  const fades = waits && active && !active.segs.some(g => g.dark); view.classList.toggle('beat', !!fades);
  const state = [waits && !fades || puzzled || tapped || ripple || early.some(g => now - g.at < 300) ? Math.floor(now / 33) : 0, early.length ? early.length + reading.H.map(v => v.toFixed(3)).join() : '', marksUp.toFixed(2), calmUp.toFixed(2), bandUp.toFixed(2), ringUp.toFixed(2), ring && ring.x.toFixed(1), ring && ring.y.toFixed(1), making && ringUp > .02 && Math.floor(now / 66), page && page.at, ...(marksUp > .02 && (calmUp > .02 || want.some(s => s.glow > .02)) ? shownM.map(v => v.toFixed(4)) : [])].join(); // nothing to see: nothing to paint
  poke(now, W, H, k / dpr);
  if (!dirty && !busyNow && state === painted) return; painted = state; dirty = false;
  vx.clearRect(0, 0, view.width, view.height); tx.clearRect(0, 0, view.width, view.height); if (src !== video) paintPicture();
    // An empty layer is taken away: mixing it with the live picture costs power even when nothing is on it.
  const lit = marksUp > .02 && want.some(s => s.glow > .02); view.style.visibility = lit ? '' : 'hidden'; top2.style.visibility = lit || early.length || ripple || puzzled || ring && ringUp > .02 || marksUp > .02 && calmUp > .02 && want.length ? '' : 'hidden';
  if (early.length) { const keep = shownM; shownM = reading.H; for (const g of early) { tx.fillStyle = `rgba(0,150,170,${.4 * Math.min(1, (now - g.at) / 260)})`; shape(tx, g, 0, 1, -.42, .42, 0, .3, W, H, k); } shownM = keep; }
  // Touched before the page was ready: as soon as the line there is found, it glows yellow, just like a chosen sentence.
  if (tapped && now - tapped.at > PATIENT) tapped = null;
  if (tapped && early.length) { const g = lineAt(early, tapped, W, H); if (g) { const keep = shownM; shownM = reading.H; tx.fillStyle = `rgba(255,208,40,${.25 + .35 * beat})`; shape(tx, g, 0, 1, -.46, .46, 0, .3, W, H, k); shownM = keep; } }
  if (ripple) { const f = (now - ripple.at) / 420; if (f >= 1) ripple = null; else { tx.lineWidth = 4 * dpr; tx.strokeStyle = `rgba(255,255,255,${.9 * (1 - f)})`; tx.beginPath(); tx.arc(ripple.x * k, ripple.y * k, (10 + 22 * f) * dpr, 0, 7); tx.stroke(); } }
  if (marksUp > .02 && want.some(s => s.segs.some(g => g.line === undefined))) lineUnder(want);
  // Rows so close that a line would cross the next one: then the sentences get a pale wash, so that every row shows that it was read.
  const tight = s => s.segs.some(o => !o.line), wash = want.filter(tight).length > want.length * .3;
  if (marksUp > .02) for (const s of want) {
    const glow = (s.glow || 0) * bandUp * (s === active && waits && !fades ? .45 + .55 * beat : 1), plain = wash || tight(s), night = s.segs.filter(o => o.dark).length * 2 > s.segs.length; for (const g of s.segs) {
      const m = Math.min(g.h * .1, g.w * .02);
      if (glow > .02) { const c = g.dark ? tx : vx; c.fillStyle = `rgba(255,208,40,${(g.dark ? .42 : .68) * glow * marksUp})`; shape(c, g, g.x0, g.x1, -.46, .46, g.x0 > 0 || g.x1 < 1 ? 0 : m, .3, W, H, k); }
      if (glow < .98 && plain) { tx.fillStyle = night ? `rgba(120,220,230,${.2 * (1 - glow) * marksUp * calmUp})` : `rgba(0,150,170,${.17 * (1 - glow) * marksUp * calmUp})`; shape(tx, g, g.x0, g.x1, -.4, .4, g.x0 > 0 || g.x1 < 1 ? -g.h * .08 : 0, .3, W, H, k); }
      else if (glow < .98 && g.line) { tx.fillStyle = `rgba(255,255,255,${.55 * (1 - glow) * marksUp * calmUp})`; shape(tx, g, g.x0, g.x1, .5 - g.line * .95, .5 + g.line * .95, g.x0 > 0 || g.x1 < 1 ? -g.h * .08 : 0, .5, W, H, k); tx.fillStyle = `rgba(8,120,136,${.85 * (1 - glow) * marksUp * calmUp})`; shape(tx, g, g.x0, g.x1, .5 - g.line / 2, .5 + g.line / 2, g.x0 > 0 || g.x1 < 1 ? -g.h * .1 : 0, .5, W, H, k); }
    }
    if (s === puzzled) for (const g of s.segs) { tx.fillStyle = `rgba(232,72,85,${(.22 + .4 * beat) * marksUp})`; shape(tx, g, g.x0, g.x1, -.46, .46, 0, .3, W, H, k); }
    if (s === active && word && bandUp > .9 && speaking && speaking.s === s) for (const { g, x0, x1 } of word.spots) { const c = g.dark ? tx : vx; c.fillStyle = `rgba(255,140,0,${(g.dark ? .45 : .75) * marksUp})`; shape(c, g, x0, x1, -.5, .5, g.h * .03, .28, W, H, k); tx.fillStyle = `rgba(232,72,85,${marksUp})`; shape(tx, g, x0, x1, .47, .58, 0, .5, W, H, k); }
  }
  if (ring && ringUp > .02) { const x = ring.x * k, y = ring.y * k, r = 13 * dpr; tx.lineWidth = 7 * dpr; tx.strokeStyle = `rgba(255,255,255,${.85 * ringUp})`; tx.beginPath(); tx.arc(x, y, r, 0, 7); tx.stroke(); tx.lineWidth = 4 * dpr; tx.strokeStyle = `rgba(232,72,85,${ringUp})`; tx.beginPath(); if (making) { const a = now / 160; tx.arc(x, y, r, a, a + 4.4); } else tx.arc(x, y, r, 0, 7); tx.stroke(); }
}
// The found line under a touch, if there is one
function lineAt(lines, p, W, H) {
  const [x, y] = TRACK.map(TRACK.inv(reading.H), p.x, p.y, W, H); let best = null, d = 1.3; for (const g of lines) { const u = (x - g.cx) * g.ux + (y - g.cy) * g.uy, v = Math.abs((y - g.cy) * g.ux - (x - g.cx) * g.uy) / g.h; if (Math.abs(u) < g.w / 2 + g.h && v < d) { d = v; best = g; } } return best;
}
function paintPicture() { const c = $('still'), x = c.getContext('2d'); if (c.width !== view.width || c.height !== view.height || c.of !== src || c.flip !== flip) { c.width = view.width; c.height = view.height; c.of = src; c.flip = flip; grab(x, c.width, c.height); } }
// Edge to edge. Where the picture leaves enough room beside or below it the words stand there, otherwise the picture gives up a strip at the bottom, so nothing ever lies on the book.
function fitPicture(W, H, f) {
  const fw = f.clientWidth, fh = f.clientHeight, full = Math.min(fw / W, fh / H), snug = (fh - 200) / H, slim = fw < 600 && fh > fw && snug < full && snug > full * .84, strip = !slim && fh - H * full < 150 && fw - W * full < 240, fit = strip ? Math.min(full, (fh - 92) / H) : slim ? snug : full, cw = Math.round(W * fit), ch = Math.round(H * fit), dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cw * dpr), h = Math.round(ch * dpr), room = strip ? 'strip' : fh - ch >= 150 ? 'below' : 'side';
  const play = $('play'); if (play.dataset.room !== room) play.dataset.room = room; play.classList.toggle('tall', room === 'below' && fh - ch >= 198); play.classList.toggle('snug', room === 'below' && fh - ch < 300); play.style.setProperty('--w', cw + 'px'); play.style.setProperty('--h', ch + 'px');
  if (view.width !== w || view.height !== h) for (const c of [view, top2]) { c.width = w; c.height = h; }
  $('still').hidden = src === video; video.style.visibility = src === video ? '' : 'hidden'; video.style.transform = flip ? 'rotate(180deg)' : '';
}
addEventListener('resize', () => { dirty = true; });

// ---- reading a page ----
// Hands the live picture to the watcher and returns what it sees.
async function snap(more = {}) {
  const t0 = performance.now(), took = t0, [W, H] = size(), k = 640 / Math.max(W, H);
  // Only reading needs the whole picture. Following the page needs a small one, and copying the big one is what made phones slow.
  const pic = more.full || k >= 1 ? await createImageBitmap(src) : await createImageBitmap(src, { resizeWidth: Math.round(W * k / 16) * 16, resizeHeight: Math.round(H * k / 16) * 16, resizeQuality: 'medium' }), t1 = performance.now(), boxes = page ? page.sentences.flatMap(s => s.segs).slice(0, 14).map(({ cx, cy, w, h, ux, uy }) => ({ cx, cy, w, h, ux, uy })) : [];
  const r = await watchW.call('look', { pic, W, H, flip, boxes, handThere: !page || page.handThere, ...more }, [pic]); r.at = took; spent.push([t1 - t0, r.ms[0], r.ms[1], r.ms[2], performance.now() - t0]); work.look += r.ms[0] + r.ms[1] + r.ms[2] + t1 - t0; work.looks++; if (spent.length > 40) spent.shift(); return r;
}
const work = { look: 0, read: 0, voice: 0, looks: 0, since: 0 }; // milliseconds of work since the camera opened: what makes a phone warm
const spent = []; // milliseconds per look: copy the picture, shrink it, follow the page, find the finger, all together
const sounds = new Map(); // speech already made, by voice and text
// Several looks in a row without a word, though pages were read before: is it the page, or did the reading itself break? Then start it anew.
let reading = null, readTurn = 0, haltsInRow = 0, turnedAt = 0, lastLines = -1, readAt = 0, readCalm = true, sameView = true; // sameView: what was read last is still before the camera
// reading: what is being read now, and the lines found so far
let voids = 0, checkedAt = -1e9;
async function checkReader() {
  if (performance.now() - checkedAt < 6e4) return; checkedAt = performance.now(); const w = readerW;
  const ok = await Promise.race([w.call('check').then(r => r.well, () => false), sleep(15e3).then(() => false)]); if (w !== readerW || ok) return;
  log.revived = (log.revived || 0) + 1; w.end(); busy = false; gen++; const n = readerW = makeWorker(progress); try { await n.call('reader'); } catch (e) { if (readerW === n) broke(e, 'reading'); }
}
async function readPage(since, quiet, handThere, uncovered) {
  if (busy || !src || !readerW) return; busy = true; const my = ++gen;
  if (!quiet) { stopVoice(); active = null; page = null; list(); say('Reading the page…'); mood('look'); } else if (lost && !playing && !making && !noBook()) mood('look');
  try {
    const { full: buf, W, H, blank } = await snap({ full: true, fresh: !quiet }); if (my !== gen) return; if (!quiet) { M = STILL; seenAt.length = 0; lost = jumped = false; steady = true; } dirty = true;
    reading = { turn: ++readTurn, gen: my, fresh: !quiet, found: lost, hand: !!handThere, lines: [], H: STILL, on: true, lostAt: 0, at: performance.now() }; readAt = reading.at; rein(); seek(); readCalm = calm >= 2;
    const r = await readerW.call('read', { buf, width: W, height: H, turn: readTurn, hand: !!handThere }, [buf]), ready = performance.now() - since; work.read += r.ms.total;
    if (my !== gen) return;
    if (r.stopped) { log.halted = (log.halted || 0) + 1; if (reading.later) { if (page) page.at = performance.now(); return; } haltsInRow++; if (page) page.at = -1e9; seekAt = 0; return; } haltsInRow = 0; lastLines = r.lines;
    const soon = page && page.early ? page : null, old = soon ? soon.was : page, was = old && old.sentences.map(s => s.text).join(); let found = r.sentences.filter(s => wanted(s.lang)), fresh = !quiet;
    if (r.sentences.length) voids = 0; else { voids++; log.empty = [...(log.empty || []).slice(-7), [blank || 0, r.lines, Math.round(light), lost ? 1 : 0]]; if (voids === 3 && log.reads.length) checkReader(); }
    // A look that finds no words at all does not take a known page away. The camera moved, the light changed, or the phone gave an empty picture.
    // Only when the page has been out of sight for several looks, and nothing is being read aloud, is it really gone.
    if (quiet && old && old.sentences.length && !r.sentences.length) { old.none = (old.none || 0) + 1; old.at = performance.now(); if (!lost) old.looks++; if (!lost || active || old.none < 5) return; }
    if (quiet) {
      const m = old && old.sentences.length ? OCR.merge(old.sentences, found) : null, sure = found.reduce((n, s) => n + s.conf * s.text.length, 0) / (found.reduce((n, s) => n + s.text.length, 0) || 1), other = !m && found.some(s => s.conf > .92 && s.text.replace(/[^A-Za-z\u3400-\u9fff]/g, '').length > (s.lang === 'zh' ? 5 : 12)); // one long sentence read clearly, and not from the old page: it is a new page
      if (!soon && !m && !other && sure < (sharp ? .8 : .9) && old && old.sentences.length && (old.blurred = (old.blurred || 0) + 1) < (lost ? 2 : 4)) { old.at = performance.now() - 600; return; } // a blurred look: keep what we know
      const letters = l => l.reduce((n, s) => n + s.text.replace(/[^A-Za-z0-9\u3400-\u9fff]/g, '').length, 0);
      // Something lay on the page the first time and is gone now: if there is as much text as before, trust the new look.
      if (m) found = (old.handThere || uncovered) && !handThere && sure > .9 && letters(found) >= letters(old.sentences) ? found.map(s => old.sentences.find(o => o.text === s.text && !!(o.segs = s.segs)) || s) : m; else if (found.length || old.sentences.length) { fresh = true; if (!soon) { stopVoice(); active = null; lastHit = null; } }
      const now = await watchW.call('adopt'); if (my !== gen) return; M = now.H; seenAt.length = 0; steady = true; jumped = false; lost = !now.on; badAt = lost ? performance.now() : 0;
      if (m && active && !found.includes(active)) { const was = active; active = found.find(s => OCR.alike(s.text, was.text) > .55) || null; if (speaking && speaking.s === was) speaking = active && active.text === was.text ? { ...speaking, s: active } : null; }
      if (m && lastHit && !found.includes(lastHit)) lastHit = found.find(s => OCR.alike(s.text, lastHit.text) > .55) || lastHit;
    }
    if (soon && soon.turn !== readTurn && active && !found.some(s => OCR.alike(s.text, active.text) > .55)) { stopVoice(); active = null; } // what was read early belongs to another page
    if (soon) for (const e of soon.sentences) { let k = -1, best = .55; found.forEach((s, i) => { const v = OCR.alike(s.text, e.text); if (v > best) { best = v; k = i; } }); if (k < 0) continue; if (best > .9) { const x = found[k]; if (active === x) active = e; if (lastHit === x) lastHit = e; if (speaking && speaking.s === x) speaking = { ...speaking, s: e }; e.segs = found[k].segs; e.conf = Math.max(e.conf, found[k].conf); found[k] = e; } else { if (active === e) { active = found[k]; speaking = null; } if (lastHit === e) lastHit = found[k]; } } // its voice is there already
    found.forEach((s, i) => { s.id = i; });
    const same = quiet && !fresh && !uncovered && !lost && found.map(s => s.text).join() === was; // read twice, the same both times: enough
    page = { shown: quiet && !fresh && old ? old.shown : 0, book: quiet && !fresh && old ? old.book : {}, sentences: found, handThere, at: performance.now(), looks: fresh ? 1 : same && !handThere ? Math.max(5, old.looks + 1) : old.looks + 1, unsure: found.some(s => s.conf < .93) }; page.enough = page.unsure ? 3 : 2;
    { const n = found.reduce((n, s) => n + s.text.length, 0); if (r.lines > 14 && !handThere && found.reduce((v, s) => v + s.conf * s.text.length, 0) > n * .95) page.enough = 1; } // much text, and read well: reading it all again would only keep the phone busy
    if (found.length && fresh && !soon) ding();
    if (fresh) log.reads.push({ readySec: +(ready / 1000).toFixed(2), findSec: +(r.ms.find / 1000).toFixed(2), readSec: +(r.ms.read / 1000).toFixed(2), size: W + 'x' + H, lines: r.lines, pinyin: r.pinyin, text: found.map(s => s.text) });
    else { log.lookedAgain = (log.lookedAgain || 0) + 1; if (log.reads.length) log.reads[log.reads.length - 1].text = found.map(s => s.text); }
    if (fresh || (!playing && found.length)) say(found.length ? `Ready in ${(ready / 1000).toFixed(1)} s. Point under a sentence, or tap one.` : 'No text found. Try more light, or move the book closer.');
    dirty = true; if (!playing || fresh) restMood(); answer(); list(); report(); prepare(page);
  } catch (e) { if (e.message !== 'stopped') say(fail('reading', e)); } finally { busy = false; reading = null; dirty = true; rein(); }
}
// Prepare the voice before the finger arrives: first the beginning of every sentence, then the rest.
let want = null, wantTurn = -1, preparing = false, making = false; // making: someone is waiting for this voice
const loaded = {}, needVoice = name => loaded[name] = loaded[name] || voiceW.call('voice', { name }).then(v => { voiceOk = true; if (!playing && src) restMood(); return v; }).catch(e => { loaded[name] = null; throw e; });
const key = (lang, text) => voiceFor(lang) + '|' + prefs.pace + '|' + text, soundOf = (s, i) => sounds.get(key(s.lang, s.parts[i]));
const AHEAD = 2, effort = lang => { const m = log.make.filter(x => x[3] === lang).slice(-6), sec = m.reduce((n, x) => n + x[1], 0); return sec ? m.reduce((n, x) => n + x[2], 0) / sec : before[lang] || .8; }; // seconds of work for a second of speech
// How long this took last time, so a slow device knows from the first page on.
const before = {}; try { Object.assign(before, JSON.parse(localStorage.getItem('point-and-read-effort') || '{}')); } catch (e) { }
const slowOne = lang => (before[lang] || log.make.some(m => m[3] === lang)) && effort(lang) > .6;
// Into which pieces is a sentence made? On a slow device all are short: the first is heard sooner, and none keeps the next wish waiting for long.
function cut(s, soon) {
  const slow = slowOne(s.lang); let parts = OCR.pieces(s.text, s.lang, soon || slow); s.short = soon || slow;
  if (slow && s.lang === 'en') for (let i = 0; i < parts.length;) { const two = OCR.pieces(parts[i], 'en', true); if (two.length > 1) parts.splice(i, 1, ...two); else i++; }
  return parts;
}
// Can the next part be made while this one is heard? If not, it has to be ready before.
const keepsUp = (s, i) => effort(s.lang) * s.parts[i].length < s.parts[i - 1].length * .6;
function nextPart() {
  if (want && wantTurn === turn && !want.bad && want.parts) { const i = want.parts.findIndex((_, i) => !soundOf(want, i)); if (i >= 0) return [want, i]; } // someone waits for this
  if (!page) return null; for (const s of page.sentences) if (!s.parts || !s.short && slowOne(s.lang) && !s.parts.some((_, i) => soundOf(s, i))) s.parts = cut(s);
  if (making && lost && active !== want) return null;
  const first = s => !s.bad && s.parts.findIndex((_, i) => !soundOf(s, i)), w = want && (page.sentences.includes(want) || want === active || wantTurn === turn) && !want.bad ? first(want) : -1; if (w >= 0) return [want, w];
  // The whole page is being read: have the next two sentences ready, or every full stop becomes a long silence. Nothing else is made meanwhile.
  if (onward && want === active) {
    const k = page.sentences.findIndex(s => s === want || OCR.alike(s.text, want.text) > .55), next = k < 0 ? [] : page.sentences.slice(k + 1).filter(s => !s.bad).slice(0, 2);
    for (const s of next) { if (effort(s.lang) > .8 && !soundOf(s, 0) && !s.short) s.parts = cut(s, true); const i = first(s); if (i >= 0) return [s, i]; } return null;
  }
  if (lost || page.early) return null; // the page is being turned, or still being read: do not spend time on the old one
  if (rest && page.sentences.includes(rest.s) && !rest.s.bad && !soundOf(rest.s, 0)) return [rest.s, 0]; // the finger is there already
  // Making voices is the hottest work, so only beginnings are made ahead; the rest of a sentence is made while its beginning is heard.
  // A slow device gets more of them ready, a quick one makes them when the finger comes.
  const at = page.sentences.indexOf(lastHit), n = s => effort(s.lang) > .8 ? 8 : AHEAD, next = i => at >= 0 && (i === at + 1 || i === at + 2 && slowOne(page.sentences[i].lang)), ahead = page.sentences.filter((s, i) => !s.bad && next(i)).concat(page.sentences.filter((s, i) => !s.bad && !next(i) && i < n(s))); // the sentences after the one just heard come first
  for (const s of ahead) if (!soundOf(s, 0)) return [s, 0];
  for (const s of ahead) { const i = s.bad ? -1 : first(s); if (i > 0 && !keepsUp(s, i)) return [s, i]; } return null;
}
async function prepare(p) {
  if (preparing || !voiceW) return; preparing = true; const t0 = performance.now(); let made = 0;
  for (let n; voiceW && (n = nextPart());) {
    const [s, i] = n; try { await synth(s.parts[i], s.lang); made++; } catch (e) { if (!voiceW) break; s.bad = true; fail('voice', e); }
    if (s.go) s.go(); rein(); list();
  }
  preparing = false; if (made && log.reads.length) { log.reads[log.reads.length - 1].allVoicesSec = +((performance.now() - t0) / 1000).toFixed(1); report(); }
}
let nowMaking = null; log.make = []; // letters, seconds of speech, seconds of work
async function synth(text, lang) {
  const name = voiceFor(lang), id = key(lang, text), slow = PACE[prefs.pace]; if (sounds.has(id)) return sounds.get(id); await needVoice(name);
  nowMaking = id; let late; const a = await Promise.race([voiceW.call('speak', { name, text, lang, slow }), new Promise((_, no) => { late = setTimeout(() => { const e = new Error('the voice stopped answering'); broke(e, 'voice'); no(e); }, 30e3); })]).finally(() => { nowMaking = null; clearTimeout(late); }); work.voice += a.ms; log.make.push([text.length, +a.sec.toFixed(1), +(a.ms / 1000).toFixed(2), lang]); if (log.make.length > 12) log.make.shift(); before[lang] = +effort(lang).toFixed(2); try { localStorage.setItem('point-and-read-effort', JSON.stringify(before)); } catch (e) { } sounds.set(id, a); if (sounds.size > 120) sounds.delete(sounds.keys().next().value); return a;
}
// Reading rests while someone waits for a voice: two heavy jobs at once make it late, most of all on a warm phone. The lines read so far are kept, and it goes on right after.
let held = false, heldBy = null;
function rein() {
  const rest = !!reading && voiceOk && (making || !!want && wantTurn === turn && !want.bad && !!want.parts && want.parts.some((_, i) => !soundOf(want, i))); if (!readerW || rest === held && heldBy === readerW) return;
  if (rest) log.rested = (log.rested || 0) + 1; held = rest; heldBy = readerW; readerW.hold(rest);
}
// restAt = when the finger stopped moving (or the tap)
let turn = 0, onward = false;
async function speak(s, restAt, how, onend) {
  if (stuck) return mood(stuck);
  stopVoice(); const my = ++turn; active = s; want = s; wantTurn = my; onward = how === 'page'; dirty = true; if (!s.parts) s.parts = cut(s); list(); const asked = performance.now(), prepared = !!soundOf(s, 0);
  if (!prepared && nowMaking !== key(s.lang, s.parts[0])) s.parts = cut(s, true); const parts = s.parts;
  making = !prepared; if (!prepared) { mood('wait'); say('Preparing the voice…'); }
  rein();
  prepare(page); // the parts still missing are made while the first is heard
  let read = 0; for (let i = 0; i < parts.length; i++) {
    while (!soundOf(s, i)) { if (my !== turn) return; if (s.bad) { s.bad = false; return sorry(s.lang, s); } const wait = new Promise(ok => { s.go = ok; }); prepare(page); await wait; }
    if (my !== turn) return;
    const a = soundOf(s, i); let ended; const end = new Promise(ok => { ended = ok; }); const from = Math.max(0, s.text.indexOf(parts[i], read)); read = from + parts[i].length; speaking = { s, from, times: a.times }; const went = await play(a.pcm, a.rate, ended); if (my !== turn) return; making = false; rein(); if (!went) return void restMood(); mood('talk'); if (!i) say('Reading aloud: ' + s.text);
    if (!i) { const now = performance.now(); log.voices.push({ how, prepared, afterRestSec: +((now - restAt) / 1000).toFixed(2), afterTriggerSec: +((now - asked) / 1000).toFixed(2) }); report(); }
    await end; if (my !== turn) return;
  }
  // The colour means "being read now", so it goes when the voice stops.
  speaking = null; if (onend) return onend(); active = null; list(); say(READY); restMood();
}
// Not sure what a sentence says? Look once more; still not sure, say so kindly instead of reading nonsense.
const SURE = .8;
let sayUntil = 0, sharp = false, changedAt = 0;
async function choose(s, restAt, how) {
  used(); if (stuck) return mood(stuck); // its beginning may have been hidden: look again before reading it
  const hole = s.hole && !s.tried; if (s.conf >= SURE && !hole) return speak(s, restAt, how);
  stopVoice(); active = s; dirty = true; mood('look'); sayUntil = performance.now() + 1500; const my = turn;
  if (src === video && !busy) await readPage(performance.now(), true, true); if (my !== turn || !page) return;
  const again = page.sentences.find(o => o === s || OCR.alike(o.text, s.text) > .5); if (again) again.tried = true; if (again && again.conf >= SURE) { lastHit = again; return speak(again, restAt, how); }
  log.unsure = (log.unsure || 0) + 1; if (again) lastHit = again; await sorry(s.lang, again || s);
}
let puzzled = null; // the sentence that could not be read: it blinks red while the voice says what to do
async function sorry(lang, s) {
  stopVoice(); const my = turn; active = null; puzzled = s; dirty = true; mood('again'); sayUntil = performance.now() + 1500; say('Let’s try again.');
  try { let heard; const first = new Promise(ok => { heard = ok; }); if (await play(hmm, 24000, heard)) await first; if (my !== turn) return; let ended; const end = new Promise(ok => { ended = ok; }), v = spoken('again', lang); if (v && await play(v.url, 0, ended)) await end; } catch (e) { fail('voice', e); }
  if (my === turn) { puzzled = null; restMood(); }
}
// The sentences as buttons: on the grown-ups' page, and unseen beside the camera picture for VoiceOver.
function list() {
  const some = page && !page.early && page.sentences.length; for (const b of ['whole', 'again', 'flip']) $(b).disabled = !src || b === 'whole' && !some;
  const all = page ? page.sentences : [];
  for (const ol of [$('found'), $('sentences')]) {
    while (ol.children.length > all.length) ol.lastChild.remove(); while (ol.children.length < all.length) { const li = document.createElement('li'); li.append(document.createElement('button')); ol.append(li); }
    // The same buttons are kept, so a screen reader does not lose its place.
    all.forEach((s, i) => { const b = ol.children[i].firstChild; if (b.textContent !== s.text) b.textContent = s.text; b.lang = s.lang; b.className = s === active ? 'on' : ''; s === active ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'); b.onclick = () => { audio(); lastHit = s; speak(s, performance.now(), 'tap'); }; });
  }
}
// A tap on the picture. If the page is not read yet, or out of sight for a moment, the tap is remembered. The lines there are then read first, and the sentence is heard before the rest of the page is known.
let tapped = null, aims = 0;
function hear(x, y, at, how) { // x, y: the place on the page itself
  const [W, H] = size(), s = OCR.hit(page.sentences, x, y, Math.max(W, H) * .05); if (!s) return false; tapped = null; active = null; lastHit = s; choose(s, at, how); return true;
}
const onPage = (x, y, h) => { const [W, H] = size(); return TRACK.map(TRACK.inv(h), x, y, W, H); };
// Tells the reader where to go on.
function seek() {
  if (!tapped || !reading || reading.gen !== gen || reading.halted || !readerW || tapped.turn === reading.turn) return; const [x, y] = onPage(tapped.x, tapped.y, reading.H);
  Object.assign(tapped, { turn: reading.turn, id: ++aims, on: [x, y] }); readerW.aim({ x, y, turn: reading.turn, id: tapped.id });
}
// The camera was closed or opened anew: what is being read now is of no use any more.
function drop() { gen++; tapped = null; stopVoice(); active = null; if (reading && !reading.halted && readerW) { reading.halted = true; readerW.halt(reading.turn); } }
// The page is known now: read what was tapped meanwhile.
function answer() {
  const t = tapped; if (!t) return; tapped = null; if (t.how === 'finger' || performance.now() - t.at > PATIENT) return; // a finger still there is found by itself
  const [x, y] = t.turn === readTurn && t.on ? t.on : onPage(t.x, t.y, M); hear(x, y, t.at, t.how);
}
const PATIENT = 20e3;
// One sentence is ready while the rest of the page is still being read.
async function early({ early: s, aim, turn: n }) {
  const mine = () => reading && reading.turn === n && reading.gen === gen && !reading.halted && tapped && tapped.id === aim; if (!mine() || page && !page.early && page.sentences.length && !lost) return;
  if (!s || s.conf < SURE || s.hole || !wanted(s.lang)) { log.notEarly = (log.notEarly || 0) + 1; return; } // not sure yet: the whole page will tell
  if (!reading.fresh && !reading.adopted) { reading.adopted = true; const now = await watchW.call('adopt'); if (!reading || reading.turn !== n) return; M = now.H; } else M = reading.H; const still = mine();
  seenAt.length = 0; steady = true; jumped = false; lost = !reading.on; badAt = lost ? performance.now() : 0;
  const was = page && page.early ? page.was : page || { sentences: [], looks: 0, book: {} }, before = page && page.early ? page.sentences.filter(o => OCR.alike(o.text, s.text) < .55) : [];
  page = { early: true, turn: n, was, shown: 0, book: {}, sentences: still ? [...before, s] : before, handThere: reading.hand, at: performance.now(), looks: 0, unsure: false, enough: 2 }; page.sentences.forEach((o, i) => { o.id = i; });
  dirty = true; if (!still) return; // tapped somewhere else meanwhile: that sentence comes next
  const t = tapped; tapped = null; lastHit = s; log.early = (log.early || 0) + 1; dirty = true; speak(s, t.at, t.how);
}
$('pic').onclick = e => {
  const r = view.getBoundingClientRect(), [W, H] = size(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H, now = performance.now(), known = page && page.sentences.length && !lost && !jumped && !(reading && reading.found && !reading.adopted && !reading.halted && now - backAt < 1000); audio(); used(); ripple = { x, y, at: now };
  if (known && hear(...onPage(x, y, M), now, 'tap') || known && !page.early) return;
  if (making || active) { stopVoice(); active = null; dirty = true; restMood(); } tapped = { x, y, at: now, how: 'tap' }; seek();
};

// ---- watching the live picture ----
// Fallback for browsers where the watcher cannot run on its own: the same code, inside the page.
let here = false;
function watchHere(why) {
  if (here) return; here = true; log.speed.watchInPage = why; watchW.end();
  const ready = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'watch.js' + V; s.onload = ok; s.onerror = no; document.head.append(s); }).then(() => WATCH.init({ base, onFail: e => fail('finger tracking', e) }));
  watchW = { ready, call: async (job, data = {}) => { await ready; return WATCH[job](data); }, end() { } }; drop(); page = null; lost = false; M = STILL; seekAt = 0; if (src && src !== video && readerOk) { const im = src; setTimeout(() => { if (src === im) readPage(performance.now()); }, 300); }
}
let ticked = null, rest = null, lastHit = null, awayAt = 0, handAt = 0, handSince = 0, seekAt = 0, calm = 0, calmAt = 0, lookAt = 0, crisp = [], badAt = 0, backAt = 0, aimed = null, steady = true, watched = [];
// Saves battery: looks less often when nothing has moved for a while, and closes the camera when nobody has used it for five minutes.
let lookedAt = 0, fingerAt = 0, usedAt = 0; const used = () => { usedAt = performance.now(); }, IDLE = 20e3, OFF = 300e3;
let watchedAt = performance.now();
async function watch() {
  for (; ;) {
    const idle = performance.now() - usedAt; if (src === video && idle > OFF) { log.autoOff = (log.autoOff || 0) + 1; const open = !$('parents').hidden; $('stop').onclick(); if (open) grown(true); }
    // Look only as often as needed, to keep the phone cool: often while a hand is there or the page moves, seldom when all is quiet.
    // The page itself is followed more often than the finger is searched for: that is cheap, and keeps the marks on the words while the book or phone moves.
    const hand = performance.now() - handAt < 900, settled = hand && rest && rest.s === lastHit, slow = making ? 900 : busy ? 200 : idle > IDLE ? 600 : playing ? 250 : settled ? 180 : hand ? 90 : page && !lost ? (calm > 6 ? 250 : 150) : 100;
    const moving = !making && page && !lost && marksUp > 0 && performance.now() - movedAt < 700, quick = making ? 450 : moving && playing ? 90 : slow, // only a sentence that is being read needs marks that keep up; the thin lines step back while things move
      due = fingerAt + slow - performance.now(), brief = quick < slow && due > quick * .5, gap = brief ? quick : Math.max(0, Math.min(slow, due + performance.now() - lookedAt));
    await sleep(Math.max(15, gap - (performance.now() - lookedAt))); lookedAt = performance.now(); if (!src || !size()[0] || document.hidden || !$('parents').hidden) { await sleep(150); continue; }
    try { rein(); const from = src, t = performance.now(), r = await snap({ brief }); r.brief = brief; if (!brief) fingerAt = lookedAt; if (src === from) digest(r); watched.push(performance.now() - t); if (watched.length === 40) { const k = await watchW.call('tune'); log.speed.fingerOn = k.kind; log.speed.fingerMs = k.ms; log.speed.lookMs = spent.length ? spent[0].map((_, i) => Math.round(spent.map(x => x[i]).sort((a, b) => a - b)[spent.length >> 1])) : null; log.speed.looksPerSec = +(40e3 / (performance.now() - watchedAt)).toFixed(1); watchedAt = performance.now(); watched = []; report(); } }
    catch (e) { if (e.message !== 'stopped') { fail('watching', e); await sleep(1000); } }
  }
}
function digest(r) {
  const { W, H } = r, now = performance.now(); let p = null; if (r.brief) p = tip; light = r.light; if (r.move > .004) movedAt = now;
  // 1. finger
  if (r.hand) { if (r.hand.seen) { if (now - handAt > 700) handSince = now; handAt = now; } tip = p = r.hand.tip ? { x: r.hand.tip.x * W, y: r.hand.tip.y * H } : null; }
  if (p || r.move > .02 || playing) used();
  const noHand = now - handAt > 700;
  // 2. is the picture steady and sharp?
  const gone = Math.min(400, r.at - lookAt) || 100; lookAt = r.at; if (r.move * 120 / gone > .012) calmAt = now; calm = Math.floor((now - calmAt) / 110); crisp.push([now, r.crisp]); crisp = crisp.filter(x => now - x[0] < 1500);
  const clear = sharp = src !== video || (crisp.length > 2 && r.crisp >= .8 * Math.max(...crisp.map(x => x[1])));
  sameView = r.next ? r.next.score > .5 : !r.track || r.track.score > .5;
  if (r.move > .02 || r.track && r.track.step < .77) turnedAt = now;
  // Is the picture that is being read still the one before the camera? A page was turned and another one lies still: stop, and read that one.
  if (reading && src === video) {
    const f = reading.fresh || reading.adopted ? r.track : r.next; if (f && f.score > .5) { reading.H = f.H; reading.on = true; reading.lostAt = 0; } else if (f) { reading.on = false; reading.lostAt = reading.lostAt || now; }
    if (reading.lostAt && now - reading.lostAt > 250 && turnedAt > reading.at && clear && calm >= 2 && haltsInRow < 2 && !reading.halted) { reading.halted = true; readerW.halt(reading.turn); }
  }
  // A finger that rests on a line while the page is still being read: that sentence first.
  if (reading && reading.gen === gen && !r.brief && (!page || lost || page.early) && !active) {
    if (!p) { if (now - handAt > 400) aimed = null; } else if (!aimed || now - aimed.seen > 1200 || Math.hypot(p.x - aimed.x, p.y - aimed.y) > Math.max(W, H) * .06) { aimed = { ...p, at: now, seen: now }; if (tapped && tapped.how === 'finger') tapped = null; } else if (aimed.seen = now, now - aimed.at >= 420 && !tapped && aimed.turn !== reading.turn) { aimed.turn = reading.turn; tapped = { x: p.x, y: p.y, at: aimed.at, how: 'finger' }; seek(); }
    if (!aimed && tapped && tapped.how === 'finger') tapped = null;
  }
  // 3. no page yet: read as soon as it is fairly steady, and after 1.2 s in any case
  if (!page && !busy && src === video && readerOk) {
    if (!seekAt) seekAt = now; if (clear && (calm >= 2 || now - seekAt > 450) || now - seekAt > 1200) { const t = seekAt; seekAt = 0; readPage(t, false, !noHand); } return;
  }
  if (!r.track || !page) return;
  // 4. follow the page
  const a = r.track; if (a.step < .77) { steady = false; jumped = true; } // a jump: this may be another page. Its marks go at once
  // A hand or a shadow hides some text. That is fine while nothing jumped; after a jump, or once the page is lost, it must really look the same again.
  const alike = a.score > .5 && a.same >= .8, good = alike || a.score > .5 && !lost && a.same > .45 && (steady || !noHand); if (alike) steady = true; if (alike || good && steady) jumped = false;
  if (good) { if (!noHand && now - handAt < 60) jumped = false; M = a.H; sawPage(M, r.at); badAt = 0; if (lost) { lost = false; backAt = now; prepare(page); } } else { if (!badAt) badAt = now; if (now - badAt > 300) lost = true; }
  // It was out of sight only for a moment, and is well known: no need to read it all once more.
  if (reading && reading.found && !reading.adopted && !reading.halted && !page.early && !lost && alike && now - backAt > 400 && page.sentences.length && page.looks >= page.enough && !page.handThere && a.seen > .8 && (page.spared || 0) < 3) { page.spared = (page.spared || 0) + 1; log.spared = (log.spared || 0) + 1; reading.halted = reading.later = true; readerW.halt(reading.turn); }
  if (tapped && tapped.how === 'tap' && !lost && !jumped && !page.early && page.sentences.length && now - backAt > 150 && (!busy || reading && reading.halted || now - backAt > 1000)) { const t = tapped; if (now - t.at > PATIENT || !hear(...onPage(...(reading && t.turn === reading.turn ? TRACK.map(reading.H, ...t.on, W, H) : [t.x, t.y]), M), t.at, 'tap')) tapped = null; } // while it is being read, the reader knows the place better: a page just found again may stand a line off
  if (!playing && now > sayUntil) restMood();
  if (src === video && !busy) {
    // Lost it: read again without forgetting anything. If it is the same page, all goes on as before, even the voice.
    if (badAt && now - badAt > (noHand ? 350 : 900) && now - page.at > (page.none || !page.sentences.length ? turnedAt > page.at && clear ? 250 : Math.min(5000, 1200 * (page.none || 1)) : turnedAt > page.at && clear ? 250 : 700) && (!making || now - badAt > 2500) && (clear && calm >= 2 || now - Math.max(badAt, page.at) > (clear ? 1500 : 2500))) return void readPage(now, true, !noHand);
    // A hand that was there when the page was read has left: what it hid can be read now.
    // Was no hand there then? Then the new thing on the page is most likely a hand that is not recognised yet. Reading now would make it part of the page.
    if (!r.covered || !noHand || !calm) changedAt = now; else if (good && clear && !playing && !active && page.looks < 6 && now - changedAt > (page.handThere ? 700 : 3000)) return void readPage(now, true, false, true);
    // 5. read again quietly when a hand was covering the page, or new parts came into view
    if (good && clear && !p && !playing && !active && (page.looks < 6 || !page.sentences.length) && now - page.at > (page.looks < 2 ? 250 : page.looks < 4 ? 1500 : page.sentences.length ? 1500 : 4000) && ((page.handThere && noHand) || a.seen < .72 || !page.sentences.length || (!r.covered && page.looks < page.enough))) return void readPage(now, true, !noHand);
  }
  if (r.brief) return; if (p && !lost && !jumped) point(p, W, H, now); else if (!p) away(now);
}
function away(now) { if (!awayAt) awayAt = now; if (now - awayAt > 400) { rest = null; ticked = null; } if (now - awayAt > 700 && !active) lastHit = null; } // a finger that slips away while its sentence is read does not start it again
// The finger rests on a sentence, not on an exact spot, so a trembling finger or phone still counts.
function point(p, W, H, now) {
  const [x, y] = TRACK.map(TRACK.inv(M), p.x, p.y, W, H), s = OCR.hit(page.sentences, x, y, Math.max(W, H) * .05); // the finger's place on the page itself
  if (!s) return away(now); awayAt = 0; const far = rest && Math.hypot(x - rest.x, y - rest.y) > Math.max(W, H) * .06;
  if (!rest || rest.s !== s || far) { rest = { x, y, s, at: now }; if (s.conf >= SURE) prepare(page); if (s !== lastHit && s !== ticked) note(tick); ticked = s; return; }
  if (now - rest.at >= 420 && s !== lastHit && s !== active) { lastHit = s; log.fingerReads = (log.fingerReads || 0) + 1; choose(s, rest.at, 'finger'); }
}

// ---- starting ----
// Something needed is missing or died. Say so, stay on that message, and try again: by a tap, or by itself when it was the network.
function broke(e, where) {
  booting = null; for (const w of [readerW, voiceW]) if (w) w.end(); readerW = voiceW = null; readerOk = voiceOk = false; for (const k in loaded) delete loaded[k];
  stopVoice(); active = null; dirty = true; say(fail(where, e)); stuck = navigator.onLine === false || /download|fetch|network|load failed|models list/i.test(e && e.message) ? 'net' : 'again'; mood(stuck);
  if (stuck === 'net') setTimeout(() => { if (stuck === 'net' && src) boot().then(restMood).catch(() => { }); }, 12e3);
}
function boot() {
  return booting = booting || (async () => {
    const t = performance.now(); readerOk = voiceOk = false; await getManifest(); log.speed.fromCache = await saved();
    readerW = makeWorker(progress); voiceW = makeWorker(progress); if (!watchW) { watchW = makeWorker(null, 'watch.js'); watchW.ready.then(r => { if (r.cannot) watchHere('no off-screen drawing'); }).catch(e => fail('watching', e)); watch(); }
    const voices = Promise.all(voicesNeeded().map(needVoice)); voices.catch(() => { });
    await readerW.call('reader'); readerOk = true; stuck = ''; if (src) { say('Hold the page still…'); restMood(); } log.speed.readerLoadSec = +((performance.now() - t) / 1000).toFixed(1);
    log.device.memory = (await Promise.all([readerW, voiceW].map(w => w.call('memory')))).map(m => [m.mb, m.room, m.threads]); await voices; if (page) { for (const s of page.sentences) s.bad = false; prepare(page); } log.speed.voiceLoadSec = +((performance.now() - t) / 1000).toFixed(1); report();
  })().catch(e => { broke(e, 'loading'); throw e; });
}
// Are all needed files already on this device?
async function saved() {
  try { const m = await getManifest(), have = new Set((await (await caches.open('point-and-read-models-1')).keys()).map(r => new URL(r.url).pathname)); return filesNeeded().every(f => m[f].parts.every(p => have.has(new URL(p, base).pathname))); } catch (e) { return false; }
}
let lock = null;
let camTurn = 0;
async function openCamera() {
  const my = ++camTurn, got = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 }, frameRate: { ideal: 24, max: 30 } } });
  if (my !== camTurn) { got.getTracks().forEach(t => t.stop()); return false; } // closed while the question was on the screen
  // Safari 27 paints a second camera picture in the same frame stretched, with bars above and below, while the pixels it hands out are right (WebKit bug 330932). So every opening gets a new frame.
  if (video.srcObject || video.used) { const old = video, v = old.cloneNode(false); if (src === old) { src = null; page = null; drop(); } old.srcObject = null; old.replaceWith(v); v.muted = true; video = v; log.device.newFrames = (log.device.newFrames || 0) + 1; }
  video.used = true; video.onresize = () => { dirty = true; }; stream = got; video.srcObject = stream; for (const t of stream.getVideoTracks()) t.onended = () => { if (stream && stream.getTracks().includes(t) && !document.hidden) openCamera().catch(e => { fail('camera again', e); $('stop').onclick(); noCamera(e); }); };
  try { await video.play(); } catch (e) { if (my !== camTurn) return false; throw e; } if (my !== camTurn) return false; work.since = work.since || performance.now(); src = video; page = null; seekAt = 0; dirty = true; used(); log.device.camera = video.videoWidth + 'x' + video.videoHeight; if (readerOk) restMood(); report();
  try { const l = await navigator.wakeLock.request('screen'); if (my === camTurn) lock = l; else l.release(); } catch (e) { }
  return true;
}
// The camera did not open: say what to do, for this browser, in this person's language.
function noCamera(e) {
  const ios = /iPhone|iPad|Macintosh.*Mobile/.test(navigator.userAgent), safari = /Version\/.*Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|MicroMessenger/.test(navigator.userAgent), none = !navigator.mediaDevices || e && e.name === 'NotFoundError', busyCam = e && e.name === 'NotReadableError';
  const t = busyCam ? ['别的 App 正在用相机。关掉它，再点“开始”。', 'Another app is using the camera. Close it, then tap Start again.'] : ios && !safari ? ['请用 Safari 打开这个网页。', 'Please open this page in Safari.'] : none ? ['这台设备没有能用的相机。', 'No camera was found on this device.'] : ios ? ['请允许使用相机：点地址栏左边的按钮，选“网站设置”，把“相机”改成“允许”，再点“开始”。', 'Allow the camera: tap the button left of the address, choose Website Settings, set Camera to Allow, then tap Start again.'] : ['请允许使用相机，再点“开始”。', 'Allow the camera, then tap Start again.'];
  $('nocam').querySelector('p').textContent = $('status').textContent = t[ZH ? 0 : 1]; $('nocam').hidden = false;
}
$('cam').onclick = async () => {
  $('cam').disabled = true; show(true); $('stop').hidden = false; audio(); mood(readerOk ? 'book' : 'wait');
  stuck = ''; try { if (!await openCamera()) return; } catch (e) { fail('camera', (e.name || '') + ' ' + (e.message || '')); say('The camera did not open here (' + (e.name || e) + '). Tap “Allow” if asked, then try again. The sample pages still work.'); $('cam').disabled = false; show(false); noCamera(e); report(); return; }
  $('cam').disabled = false; boot().catch(() => { });
};
const retry = () => { if (stuck) { stuck = ''; mood('wait'); boot().then(() => restMood()).catch(() => { }); } };
$('mood').onclick = retry; addEventListener('online', retry); // the network is back: go on by itself
// Coming back to the page after another app: iPhone and iPad may have stopped the camera.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { lastHit = null; hush(); return lineRests(); } if (!stream || src && src !== video) return; used(); newLine(); if (unlocked) openLine();
  try { if (!src || stream.getTracks().some(t => t.readyState === 'ended')) await openCamera(); else { await video.play(); lock = await navigator.wakeLock.request('screen'); } } catch (e) { fail('camera again', e); }
});
$('stop').onclick = () => { camTurn++; lineRests(); $('cam').disabled = false; stopVoice(); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; if (lock) { lock.release().catch(() => { }); lock = null; } src = null; page = null; tip = null; M = STILL; drop(); if (watchW) watchW.call('forget').catch(() => { }); seekAt = 0; list(); show(false); for (const c of [vx, tx]) c.clearRect(0, 0, view.width, view.height); say('Camera is off.'); };
for (const b of document.querySelectorAll('[data-page]')) b.onclick = async () => {
  audio(); $('stop').onclick(); show(true); mood('wait'); const im = new Image(); im.src = b.dataset.page; await im.decode(); drop(); M = STILL; lost = false; dirty = true; src = im; page = null; active = null; list();
  try { boot().catch(() => { }); while (!readerOk) { if (src !== im || !booting) return; await sleep(50); } while (busy) await sleep(50); if (src === im) await readPage(performance.now(), false, false); } catch (e) { say(fail('loading', e)); }
};
// Read every sentence in order, until something else is chosen.
$('whole').onclick = () => {
  audio(); grown(false); const p = page; if (!p || p.early || !p.sentences.length) return say(busy ? 'Reading the page…' : 'No text yet. Hold the book in the picture for a moment.'); let last = null; const heard = [];
  // The same page may be read again meanwhile, with new objects for the same sentences: go on after the one just heard.
  const next = () => { const all = page && page.book === p.book ? page.sentences : []; let i = -1; if (last) { i = all.findIndex(o => o === last || OCR.alike(o.text, last.text) > .55); if (i < 0) all.forEach((o, n) => { if (heard.some(t => OCR.alike(o.text, t) > .55)) i = n; }); } i++; while (all[i] && all[i].bad) i++; if (all[i]) { last = all[i]; heard.push(last.text); speak(last, performance.now(), 'page', next); } else hush(); };
  next();
};
$('again').onclick = () => { audio(); grown(false); if (src && !busy) { lastHit = null; readPage(performance.now()); } };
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
    let all = await saved(); if (all && window.OFFLINE_FILES) { const have = new Set((await (await caches.open('point-and-read-files')).keys()).map(r => r.url)); all = window.OFFLINE_FILES.every(f => have.has(base + '.saved/' + f)); }
    if (all) { log.device.saved = true; $('size').hidden = true; if (window.OFFLINE_FILES) setSaved('Saved. This works without internet now. (Version ' + VERSION + ')', '已保存好。现在没有网也能用。（第 ' + VERSION + ' 版）'); else setSaved('Voices and reading are saved on this device, so opening again is quick. This test page still needs internet.', '声音和认字已存在这台设备里，再打开会很快。这个测试页仍需要联网。'); report(); return; }
    if ($('home').hidden === false) { $('size').hidden = false; $('size').textContent = ZH ? '第一次要下载 ' + await megabytes() + ' MB，请连 Wi-Fi' : 'First time: ' + await megabytes() + ' MB, please use Wi-Fi'; }
    setSaved('Tap Start once on Wi-Fi to save everything on this device (about ' + await megabytes() + ' MB).', '请先连 Wi-Fi 点一次“开始”，把需要的东西存到这台设备里（约 ' + await megabytes() + ' MB）。');
  }
}
const megabytes = async () => { const m = await getManifest(); return Math.round(filesNeeded().reduce((n, f) => n + m[f].size, window.OFFLINE_BYTES || 0) / 1e6); };
sync().catch(e => fail('saving', e)); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
// A newer version is fetched in the background and used from the next opening. A page that stays open for days changes over by itself, but only on the start screen while nobody looks.
if (window.OFFLINE_FILES && navigator.serviceWorker) {
  let newer = false, asked = Date.now(); const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { newer = had; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (newer && !$('home').hidden && $('parents').hidden) location.reload(); }
    else if (Date.now() - asked > 6 * 3600e3) { asked = Date.now(); navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => { }); }
  });
}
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
const facts = more => JSON.stringify({ work: worked(), version: VERSION, device: log.device, speed: log.speed, make: log.make, starts, lineStuck: log.lineStuck, startedAgain: log.startedAgain, errors: log.errors.slice(-6), empty: log.empty, revived: log.revived, prefs, ready: log.reads.slice(-6).map(r => [r.readySec, r.findSec, r.readSec, r.lines]), voices: log.voices.slice(-8).map(v => [v.how, v.prepared, v.afterRestSec]), ...more });
// An email to the maker, whoever passed the app on. A plain link, so it works on every phone and computer.
// The filled-in link never goes into the page, so visit counting cannot see the record or the book's words.
const leave = (e, url, tab) => { e.preventDefault(); tab ? open(url, '_blank', 'noopener') : location.href = url; };
$('send').onclick = e => { const text = log.reads.slice(-3).map(r => r.text.join(' / ').slice(0, 120)); leave(e, 'mailto:hi@yingyingz.com?subject=' + encodeURIComponent(ZH ? '点读的问题' : 'A problem with Point and Read') + '&body=' + encodeURIComponent((ZH ? '发生了什么？\n\n\n（下面是记录，请一起发出）\n' : 'What happened?\n\n\n(Please keep the record below)\n') + facts({ text }))); };
// GitHub is public, so the sentences that were read are left out there.
$('github').onclick = e => { leave(e, 'https://github.com/yingyingzux/point-and-read/issues/new?title=' + encodeURIComponent(ZH ? '点读的问题：' : 'Problem: ') + '&body=' + encodeURIComponent((ZH ? '发生了什么？\n\n\n（下面是速度和出错信息）\n' : 'What happened?\n\n\n(Speeds and errors)\n') + '```\n' + facts() + '\n```'), true); };
list(); requestAnimationFrame(draw); report();
