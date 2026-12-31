// Text to speech that runs entirely on the device.
// Plain script: works in a Web Worker and in Node (for tests).
(function (root) {
  'use strict';

  // ---------- English: letters -> sounds (espeak-ng, compiled to WebAssembly) ----------
  let phonemizeFn = null;
  async function ipaChunks(text, phonemize) {
    // espeak drops punctuation, so split on it and put it back.
    const parts = text.split(/([,.!?;:…]+)/);
    const out = [];
    for (let i = 0; i < parts.length; i += 2) {
      const words = parts[i].trim(), punct = (parts[i + 1] || '')[0] || '';
      if (/[a-z0-9]/i.test(words)) {
        const ipa = (await phonemize(words, 'en-us')).join(' ').trim();
        out.push({ ipa, punct: punct === '…' ? '.' : punct });
      } else if (out.length && punct) out[out.length - 1].punct = punct;
    }
    return out;
  }

  // ---------- English: short forms -> the words people say ----------
  const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
  const SURE_STATE = /^(WA|CA|NY|NJ|TX|FL|AZ|NV|NM|UT|WY|MN|WI|TN|KY|NC|SC|ND|WV|NH)$/, ZIP_ONLY = /^(HI|OH|OK|ME|MA|PA)$/; // SURE: never another word. ZIP_ONLY: "Oh, HI!"
  const UNITS = { lb: 'pound', lbs: 'pound', oz: 'ounce', ft: ['foot', 'feet'], yd: 'yard', yds: 'yard', mi: 'mile', kg: 'kilogram', g: 'gram', cm: 'centimeter', mm: 'millimeter', km: 'kilometer', m: 'meter', hr: 'hour', hrs: 'hour', min: 'minute', mins: 'minute', sec: 'second', secs: 'second', tsp: 'teaspoon', tbsp: 'tablespoon', gal: 'gallon', qt: 'quart', ml: 'milliliter', mph: ['mile per hour', 'miles per hour'] };
  const MONTHS = { Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', Jun: 'June', Jul: 'July', Aug: 'August', Sep: 'September', Sept: 'September', Oct: 'October', Nov: 'November', Dec: 'December' };
  const SIGNS = { blvd: 'Boulevard', rd: 'Road', ave: 'Avenue', ln: 'Lane', hwy: 'Highway', pkwy: 'Parkway', xing: 'crossing', ped: 'pedestrian' }; // on street signs
  // Gives the text to say, and for each of its letters the place in the printed text, so that the right word lights up.
  function aloud(text) {
    let t = text, at = Array.from({ length: text.length }, (_, i) => i);
    const swap = (re, f) => { let o = '', p = [], last = 0; t.replace(re, (...a) => { const m = a[0], i = a.find((x, k) => k && typeof x === 'number'), n = f(a, t.slice(0, i), t.slice(i + m.length)); if (n === undefined || n === m) return m; o += t.slice(last, i) + n; p = p.concat(at.slice(last, i), Array(n.length).fill(at[i])); last = i + m.length; return m; }); if (last) { at = p.concat(at.slice(last)); t = o + t.slice(last); } };
    const mixed = /[a-z]{3}/.test(text), stop = (dot, after) => dot && (!after.trim() || /^\s+["'“]?[A-Z]/.test(after)) ? '.' : ''; // the point of a short form also ends a sentence when nothing, or a capital, follows
    swap(/\b([A-Z]{2})\b/g, ([, s], a, b) => { const w = STATES[s]; if (!w || a.trimEnd().endsWith(s) || b.trimStart().startsWith(s) || /^['’-]|^\.[A-Z]/.test(b) || /[-.&]$/.test(a)) return; const zip = /^\s+\d{5}\b/.test(b), city = /[A-Z][a-z]{2,},\s*$/.test(a); if (zip || city && !ZIP_ONLY.test(s) && /^\s*([.,;)]|$)/.test(b) || mixed && SURE_STATE.test(s)) return w; });
    swap(/\bU\.\s?S\.\s?A\b\.?/g, () => 'USA'); swap(/\bU\.\s?S\.(?!\w)/g, () => 'you ess'); swap(/\b([Tt]he )US\b/g, ([, x]) => x + 'you ess');
    swap(/(\d\s*)([ap])\.?\s?m\b(\.?)/gi, ([, d, x, dot], a, b) => d.trimEnd() + (x.toLowerCase() === 'a' ? ' eh em' : ' pee em') + stop(dot, b));
    swap(/\$(\d[\d,.]*)\s(thousand|million|billion|trillion)\b/g, ([, d, x]) => d + ' ' + x + ' dollars');
    swap(/\$(\d[\d,]*)(?:\.(\d\d))?(?!\d)/g, ([, d, c]) => d + (d === '1' ? ' dollar' : ' dollars') + (+c ? ' and ' + +c + (+c === 1 ? ' cent' : ' cents') : ''));
    swap(/(\d{1,3})(\s?[-–—]\s?)(\d{1,3})(?=\s?[a-z])/g, ([, x, , y], a) => /[\d.,\/–-]$/.test(a) || +x >= +y ? undefined : x + ' to ' + y);
    swap(/(\d)\s?°\s?([FC])\b/g, ([, d, x]) => d + ' degrees ' + (x === 'F' ? 'Fahrenheit' : 'Celsius'));
    swap(/([\d.,\/]*\d)(\+?)\s?(lbs?|oz|ft|yds?|mi|kg|g|cm|mm|km|m|hrs?|mins?|secs?|tsp|tbsp|gal|qt|ml|mph)\b(?![\/&])(\.?)/g, ([, n, plus, u, dot], a, b) => { const w = UNITS[u], one = n === '1' && !plus && !/ to $/.test(a) || /\b[Aa]n?\s$/.test(a) && /^\s?[a-z]/.test(b); return n + (plus ? ' plus ' : ' ') + (Array.isArray(w) ? w[one ? 0 : 1] : w + (one ? '' : 's')) + stop(dot, b); });
    swap(/(\d)\s?in(?:\.(?=\s(?:tall|long|wide|high|deep|thick|across)\b)|(?=\s(?:tall|long|wide|high|deep|thick|across)\s*(?:[.,;!?)]|and\b|$)))/g, ([, d]) => d + ' inches');
    // A comma or a point inside a number is no pause: 14,410 and 3.5 and 8:05
    swap(/\d{1,3}(?:,\d{3})+(?!\d)/g, ([m], a) => /[\d,.]$/.test(a) ? undefined : m.replace(/,/g, ''));
    swap(/(\d)\.(\d+)(?![\d.])/g, ([, x, y], a) => /\.\d*$/.test(a) ? undefined : x + ' point ' + [...y].join(' '));
    swap(/\b(\d{1,2}):([0-5]\d)(?![\d:])/g, ([, h, m], a, b) => h + (m === '00' ? /^ (eh|pee) em/.test(b) ? '' : " o'clock" : m[0] === '0' ? ' oh ' + m[1] : ' ' + m));
    swap(/\bM(t|s)\.?(?=\s+[A-Z])/g, ([, x]) => x === 't' ? 'Mount' : 'Mizz'); swap(/\b(J|S)r\b\.?/g, ([, x], a, b) => (x === 'J' ? 'Junior' : 'Senior') + stop(true, b));
    swap(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b\.?(?=\s*\d)/g, ([, x]) => MONTHS[x] + ' '); swap(/\bNo\.\s?(?=\d)/g, (m, a) => /[.!?]['"”’]?\s*$/.test(a) ? undefined : 'number '); swap(/#\s?(?=\d)/g, () => 'number ');
    swap(/\bvs\b\.?/gi, () => 'versus'); swap(/\be\.\s?g\.,?/gi, () => 'for example,'); swap(/\bi\.\s?e\.,?/gi, () => 'that is,'); swap(/\bapprox\b\.?/gi, () => 'approximately'); swap(/\bw\/\s?(?=\w)/g, () => 'with ');
    swap(/\b(blvd|rd|ave|ln|hwy|pkwy|xing|ped)\b\.?/gi, ([m, x]) => SIGNS[x.toLowerCase()]); swap(/([a-z]) dr\b\.?$/i, ([, x]) => x + ' Drive');
    swap(/[A-Za-z]{2,}/g, ([w]) => (w.match(/[A-Z]/g) || []).length > 1 ? w.toLowerCase() : w); // titles in capitals are words, not letters
    if (!/[.!?,;:]["']?$/.test(t)) { t += '.'; at.push(text.length); }
    return { t, at };
  }

  // ---------- Chinese: characters -> pinyin with tone numbers ----------
  const DIGITS = '零一二三四五六七八九';
  function numberToChinese(s) {
    if (s.length > 4 || (s.length > 1 && s[0] === '0')) return [...s].map(d => DIGITS[+d]).join('');
    let n = +s; if (n === 0) return '零';
    const unit = ['', '十', '百', '千']; let out = '', zero = false;
    const ds = String(n);
    for (let i = 0; i < ds.length; i++) {
      const d = +ds[i], u = ds.length - 1 - i;
      if (d) { if (zero) out += '零'; zero = false; out += DIGITS[d] + unit[u]; } else zero = true;
    }
    return out.replace(/^一十/, '十');
  }
  // Common picture-book words whose reading depends on the word around them.
  const CUSTOM = {
    '长大': 'zhǎng dà', '长高': 'zhǎng gāo', '长出': 'zhǎng chū', '成长': 'chéng zhǎng', '长满': 'zhǎng mǎn', '长得': 'zhǎng de',
    '地上': 'dì shàng', '睡觉': 'shuì jiào', '觉得': 'jué de', '还给': 'huán gěi', '种子': 'zhǒng zi', '种树': 'zhòng shù', '种花': 'zhòng huā', '种下': 'zhòng xià',
    '快乐': 'kuài lè', '音乐': 'yīn yuè', '一行': 'yì háng', '银行': 'yín háng', '数一数': 'shǔ yi shǔ', '数星星': 'shǔ xīng xīng', '数数': 'shǔ shù',
    '头发': 'tóu fa', '发现': 'fā xiàn', '重新': 'chóng xīn', '好奇': 'hào qí', '爱好': 'ài hào', '教我': 'jiāo wǒ', '教你': 'jiāo nǐ',
    '倒水': 'dào shuǐ', '摔倒': 'shuāi dǎo', '空地': 'kòng dì', '着急': 'zháo jí', '睡着了': 'shuì zháo le', '睡不着': 'shuì bù zháo', '得赶快': 'děi gǎn kuài',
    '背着': 'bēi zhe', '背起': 'bēi qǐ', '背包': 'bēi bāo', '盛饭': 'chéng fàn', '盛汤': 'chéng tāng', '呕吐': 'ǒu tù', '扎辫子': 'zā biàn zi', '扎头发': 'zā tóu fa', '切开': 'qiē kāi', '切成': 'qiē chéng', '切菜': 'qiē cài', '切蛋糕': 'qiē dàn gāo', '切水果': 'qiē shuǐ guǒ', '天哪': 'tiān na', '朋友': 'péng you', '月亮': 'yuè liang', '星星': 'xīng xing', '一步一步': 'yí bù yí bù'
  };
  function pinyinTokens(text, PP) {
    if (!PP.__ready) { PP.customPinyin && PP.customPinyin(CUSTOM); PP.__ready = 1; }
    return PP.pinyin(text, { toneType: 'num', type: 'all', v: true });
  }
  // 地 is "de" after a describing word (轻轻地说) and "dì" when it means ground (草地, 地上).
  const PLACE_BEFORE = '大土草空陆田荒天平山雪沙湿园绿工场菜落倒扫满在的此当本各外内基墓耕种该这那块片寸圣胜盆宝实林营', PLACE_AFTER = '上下里方面板球图铁毯震点位区道洞底带形主址理狱瓜窖盘段平';
  function adverbDi(text, u, out) {
    const prev = out[out.length - 1]; if (!prev || !prev.ch || PLACE_BEFORE.includes(prev.ch)) return false;
    const next = (text.match(new RegExp(prev.ch + '地(.)')) || [])[1];
    return !!next && /[\u3400-\u9fff]/.test(next) && !PLACE_AFTER.includes(next);
  }
  // 得: "de" after a verb (跑得快), "děi" when somebody must do something (我得走了), "dé" when getting something (得到).
  function getDe(text, at) {
    const a = text[at - 1] || '', b = text[at + 1] || ''; if (/[到了意奖分胜救出知第病]/.test(b) || /[获取赢舍难觉记值显懂免晓认]/.test(a) || !/[\u3400-\u9fff]/.test(b)) return null;
    if (!a || /[我你他她它们咱您就也还都可总又才妈爸爷奶哥姐弟妹]/.test(a)) return /[\u3400-\u9fff]/.test(a) ? 'dei3' : null; return 'de5';
  }
  // [{py:'zhang3'} | {punct:','}]
  function chineseUnits(text, PP) {
    text = text.replace(/\d+/g, numberToChinese);
    const map = { '，': ',', '、': ',', '；': ';', '：': ',', '。': '.', '？': '?', '！': '!', '…': '.', '—': ',', ',': ',', '.': '.', '?': '?', '!': '!', [SOFT]: SOFT };
    const out = []; let at = 0;
    for (const u of pinyinTokens(text, PP)) {
      const here = text.indexOf(u.origin, at); if (here >= 0) at = here + u.origin.length;
      if (u.isZh) {
        let py = (u.origin === '地' && adverbDi(text, u, out)) ? 'de5' : u.pinyin.replace(/ü/g, 'v').replace(/0$/, '5'); if (!/\d$/.test(py)) py += '5'; if (u.origin === '得' && here >= 0) py = getDe(text, here) || py;
        out.push({ py, ch: u.origin });
      }
      else if (map[u.origin] && out.length && !out[out.length - 1].punct) out.push({ punct: map[u.origin] });
    }
    return out;
  }
  // Third-tone sandhi (3+3 -> 2+3) for voices that expect spoken tones.
  function sandhi(units) {
    const o = units.map(u => ({ ...u }));
    for (let i = o.length - 2; i >= 0; i--)
      if (o[i].py && o[i + 1].py && o[i].py.endsWith('3') && units[i + 1].py.endsWith('3') && o[i + 1].py.endsWith('3')) o[i].py = o[i].py.slice(0, -1) + '2';
    return o;
  }

  // This voice slurs or repeats syllables where words follow each other without a break (红豆粥婆婆 -> 红豆婆婆婆, 都来 -> 都都来).
  // A comma between small groups of words cures it; tighten() then takes the pause out again.
  let words = null;
  function groups(text) {
    if (words === null) words = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('zh', { granularity: 'word' }) : 0; if (!words) return text;
    const HAN = /^[\u3400-\u9fff]+$/, TAIL = /^(了|着|过|的|地|得|吗|呢|吧|啊|呀|们|里|上|下|边|来|去|起来|出来|过来|子|儿|个|只|条|头|家)$/, HEAD = /^(一|两|几|这|那|很|不|又|也|还|在|把|被|给|和|跟|的|小|大|老|好|太|最|真|每|第)$/;
    const w = [...words.segment(text)].map(x => x.segment); let out = '', run = 0;
    w.forEach((x, i) => {
      if (!HAN.test(x)) { out += x; run = 0; return; }
      let rest = 0; for (let j = i; j < w.length && HAN.test(w[j]); j++) rest += w[j].length;
      if (run >= GROUP && rest >= 2 && !TAIL.test(x) && !HEAD.test(w[i - 1]) && !/(一|[一两几这那每].)$/.test(w[i - 1]) && w[i - 1].slice(-1) !== x[0]) { out += SOFT; run = 0; } out += x; run += x.length;
    }); return out;
  }
  const SOFT = '\u2063', GROUP = 3;
  // Shorten the pauses that groups() put in. marks: for every pause inside the text, was it put in?
  function tighten(pcm, rate, marks) {
    if (!marks.includes(true)) return pcm; const n = rate * .01 | 0, N = pcm.length / n | 0, quiet = new Uint8Array(N); let pk = 0; for (const v of pcm) pk = Math.max(pk, Math.abs(v));
    for (let i = 0; i < N; i++) { let e = 0; for (let j = i * n; j < i * n + n; j++) e += pcm[j] * pcm[j]; quiet[i] = Math.sqrt(e / n) < pk * .025 ? 1 : 0; }
    const runs = []; for (let i = 0; i < N;) { if (!quiet[i]) { i++; continue; } let j = i; while (j < N && quiet[j]) j++; if (i > 0 && j < N && j - i >= 7) runs.push([i, j]); i = j; }
    const sure = runs.length === marks.length, all = marks.every(Boolean), keep = 5, cut = runs.filter((_, i) => all || sure && marks[i]); if (!cut.length) return pcm;
    const out = []; let from = 0; const fade = n; for (const [a, b] of cut) { const x = (a + keep / 2 | 0) * n, y = (b - Math.ceil(keep / 2)) * n; if (y <= x + fade) continue; for (let k = 0; k < fade; k++) pcm[y - fade + k] = pcm[x - fade + k] * (1 - k / fade) + pcm[y - fade + k] * k / fade; out.push(pcm.subarray(from, x - fade)); from = y - fade; }
    out.push(pcm.subarray(from)); const o = new Float32Array(out.reduce((s, p) => s + p.length, 0)); let at = 0; for (const p of out) { o.set(p, at); at += p.length; } return o;
  }

  // ---------- Inverse STFT for the Vocos vocoder ----------
  function fft(re, im) { // in-place inverse radix-2, unscaled
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= n; len <<= 1) {
      const a = 2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < h; k++) {
          const p = i + k, q = p + h, xr = re[q] * cr - im[q] * ci, xi = re[q] * ci + im[q] * cr;
          re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }
  function istft(mag, x, y, frames) {
    const N = 1024, hop = 256, bins = 513, len = N + hop * (frames - 1);
    const out = new Float32Array(len), norm = new Float32Array(len), win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let t = 0; t < frames; t++) {
      for (let k = 0; k < bins; k++) {
        const j = k * frames + t; re[k] = mag[j] * x[j]; im[k] = mag[j] * y[j];
        if (k && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
      }
      im[0] = im[N / 2] = 0;
      fft(re, im);
      for (let i = 0; i < N; i++) { out[t * hop + i] += re[i] / N * win[i]; norm[t * hop + i] += win[i] * win[i]; }
    }
    for (let i = 0; i < len; i++) if (norm[i] > 1e-8) out[i] /= norm[i];
    return out.slice(N / 2, len - N / 2);
  }

  // ---------- Finish: trim, soft fade, gentle even loudness ----------
  function finish(pcm, rate, rms = 0.075) {
    let a = 0, b = pcm.length; const th = 0.008;
    while (a < b && Math.abs(pcm[a]) < th) a++; while (b > a && Math.abs(pcm[b - 1]) < th) b--;
    a = Math.max(0, a - (rate * 0.04 | 0)); b = Math.min(pcm.length, b + (rate * 0.12 | 0));
    const o = pcm.slice(a, b); let s = 0, c = 0, pk = 0;
    for (const v of o) { if (Math.abs(v) > 0.01) { s += v * v; c++; } }
    const g = c ? rms / Math.sqrt(s / c) : 1;
    for (let i = 0; i < o.length; i++) { o[i] *= g; pk = Math.max(pk, Math.abs(o[i])); }
    const lim = pk > 0.9 ? 0.9 / pk : 1, f = rate * 0.02 | 0;
    for (let i = 0; i < o.length; i++) o[i] *= lim * Math.min(1, i / f, (o.length - 1 - i) / f);
    o.start = a; return o;
  }

  // ---------- When is each word heard? ----------
  // The voices know how long they hold every sound. who[i]: the place in the text that sound i belongs to (or -1), long[i]: its length in samples.
  // Gives [[place in the text, second], ...].
  function times(who, long, start, rate) {
    const got = []; let at = 0, last = -1;
    who.forEach((w, i) => { if (w >= 0 && w !== last) { got.push([w, at]); last = w; } at += long[i]; });
    return got.map(([w, t]) => [w, +Math.max(0, (t - start) / rate).toFixed(3)]);
  }
  // Where the words of an English text begin, shared out over n spoken words (espeak sometimes says two words as one: "of the").
  function wordPlaces(text, n) { const w = [...text.matchAll(/[A-Za-z0-9][A-Za-z0-9'’-]*/g)].map(m => m.index); return Array.from({ length: n }, (_, i) => w[n === w.length ? i : Math.min(w.length - 1, Math.round(i * w.length / n))]); }
  // The Chinese model's own lengths do not match what is heard, so share the sounding time out over the syllables:
  // light ones are short, the last before a pause is long, and silence belongs to nobody. said: [{at, light, last}]
  function shared(pcm, rate, said) {
    const n = rate * .01 | 0, N = pcm.length / n | 0, loud = []; let pk = 0; for (const v of pcm) pk = Math.max(pk, Math.abs(v)); let run = 0;
    for (let i = 0; i < N; i++) { let e = 0; for (let j = i * n; j < i * n + n; j++) e += pcm[j] * pcm[j]; loud.push(Math.sqrt(e / n) > pk * .03); }
    for (let i = 0; i < N; i++) if (loud[i]) { if (run && run < 6) loud.fill(true, i - run, i); run = 0; } else run++; // a short gap is part of a consonant
    const parts = []; for (let i = 0; i < N;) { if (!loud[i]) { i++; continue; } let j = i; while (j < N && loud[j]) j++; parts.push([i, j]); i = j; }
    const weight = x => (x.light ? .75 : 1) * (x.last ? 1.25 : 1), groups = [[]]; for (const x of said) { groups[groups.length - 1].push(x); if (x.last) groups.push([]); } if (!groups[groups.length - 1].length) groups.pop();
    const place = (list, spans) => { const all = spans.reduce((s, [a, b]) => s + b - a, 0), sum = list.reduce((s, x) => s + weight(x), 0); let c = 0; return list.map(x => { let t = c / sum * all; c += weight(x); for (const [a, b] of spans) { if (t < b - a) return [x.at, +((a + t) * n / rate).toFixed(3)]; t -= b - a; } return [x.at, +(spans[spans.length - 1][1] * n / rate).toFixed(3)]; }); };
    if (!parts.length || !said.length) return null;
    // More gaps than commas? Then the longest gaps are the commas.
    while (parts.length > groups.length) { let k = 1; for (let i = 2; i < parts.length; i++) if (parts[i][0] - parts[i - 1][1] < parts[k][0] - parts[k - 1][1]) k = i; parts[k - 1][1] = parts[k][1]; parts.splice(k, 1); }
    return parts.length === groups.length ? groups.flatMap((g, k) => place(g, [parts[k]])) : place(said, parts);
  }

  // Slower speech without stammering: this voice repeats syllables when asked to speak slowly (轻轻地 -> 轻轻轻地).
  // So it speaks at its own pace, and its sound picture (80 bands, over time) is stretched before it becomes sound.
  function stretch(ort, mel, by) {
    const [, B, L] = mel.dims, N = Math.round(L * by), a = mel.data, o = new Float32Array(B * N); if (N === L) return mel;
    for (let t = 0; t < N; t++) { const p = Math.min(L - 1, t * (L - 1) / (N - 1)), i = Math.min(L - 2, p | 0), f = p - i; for (let b = 0; b < B; b++) o[b * N + t] = a[b * L + i] * (1 - f) + a[b * L + i + 1] * f; }
    return new ort.Tensor('float32', o, [1, B, N]);
  }

  // ---------- Engines ----------
  // env: {ort, load(name)->Promise<ArrayBuffer>, phonemize, PP, opts}
  const i64 = a => BigInt64Array.from(a, v => BigInt(v));
  function parseTokens(buf) {
    const m = {}; for (const l of new TextDecoder().decode(buf).split('\n')) { const i = l.lastIndexOf(' '); if (i >= 0 && l.length > i + 1) m[l.slice(0, i) || ' '] = +l.slice(i + 1); }
    return m;
  }
  const IPA_FIX = [['ɝ', 'ɜɹ'], ['ɚ', 'əɹ'], ['eɪ', 'A'], ['aɪ', 'I'], ['ɔɪ', 'Y'], ['oʊ', 'O'], ['əʊ', 'O'], ['aʊ', 'W'], ['tʃ', 'ʧ'], ['dʒ', 'ʤ'], ['ː', ''], ['g', 'ɡ'], ['r', 'ɹ'], ['e', 'ɛ']];

  async function matcha(env, cfg) {
    const { ort } = env, so = env.opts || {};
    const T = parseTokens(await env.load(cfg.tokens));
    const am = await ort.InferenceSession.create(await env.load(cfg.model), so);
    const voc = await ort.InferenceSession.create(await env.load(cfg.vocoder), so);
    let marks = [], said = [];
    async function ids(text, lang) {
      marks = [];
      const chunks = [];
      if (lang === 'en') {
        for (const c of await ipaChunks(text, env.phonemize)) {
          let s = c.ipa; if (cfg.fix) for (const [a, b] of IPA_FIX) s = s.split(a).join(b);
          chunks.push([...s, c.punct].filter(ch => ch in T).map(ch => T[ch]));
        }
      } else {
        let u = chineseUnits(cfg.groups ? groups(text) : text, env.PP); marks = u.filter((x, i) => x.punct && i < u.length - 1).map(x => x.punct === SOFT); u.forEach(x => { if (x.punct === SOFT) { x.punct = ','; x.soft = true; } }); if (cfg.sandhi) u = sandhi(u);
        let cur = [], from = 0; said = [];
        for (const x of u) {
          const here = x.ch ? text.indexOf(x.ch, from) : -1; if (here >= 0) from = here + x.ch.length;
          if (x.py) { const k = x.py in T ? x.py : x.py.replace('5', '') in T ? x.py.replace('5', '') : null; if (k) { cur.push(T[k]); said.push({ at: here >= 0 ? here : from, light: /5$/.test(x.py), last: false }); } else console.warn('no token', x.py); }
          else if (x.punct in T) { cur.push(T[x.punct]); if (said.length && !x.soft) said[said.length - 1].last = true; }
        }
        chunks.push(cur);
      }
      let all = [].concat(...chunks.map((c, i) => i && lang === 'en' ? [T[' '], ...c] : c));
      if (cfg.bos) all = [T['^'], ...all, T['$']];
      if (cfg.blank !== undefined) { const b = [cfg.blank]; for (const t of all) b.push(t, cfg.blank); all = b; }
      return all;
    }
    return {
      rate: cfg.rate,
      async speak(text, lang, slow = 1) {
        const x = await ids(text, lang);
        const pace = cfg.pace || slow; let { mel } = await am.run({ x: new ort.Tensor('int64', i64(x), [1, x.length]), x_length: new ort.Tensor('int64', i64([x.length]), [1]), noise_scale: new ort.Tensor('float32', [cfg.noise ?? 0.667], [1]), length_scale: new ort.Tensor('float32', [pace], [1]) }); mel = stretch(ort, mel, slow / pace);
        const r = await voc.run({ mels: mel });
        const pcm = finish(tighten(istft(r.mag.data, r.x.data, r.y.data, mel.dims[2]), cfg.rate, marks), cfg.rate); if (lang === 'zh') pcm.times = shared(pcm, cfg.rate, said); return pcm;
      }
    };
  }

  async function piper(env, cfg) {
    const { ort } = env;
    const T = parseTokens(await env.load(cfg.tokens));
    const m = await ort.InferenceSession.create(await env.load(cfg.model), env.opts || {});
    return {
      rate: cfg.rate,
      async speak(text, lang, slow = 1) {
        const seq = [T['^'], T['_']];
        const put = ch => { if (ch in T) seq.push(T[ch], T['_']); };
        if (lang === 'en') (await ipaChunks(text, env.phonemize)).forEach((c, i) => { if (i) put(' '); for (const ch of c.ipa.normalize('NFD')) put(ch); if (c.punct) put(c.punct); });
        seq.push(T['$']);
        const f = { input: new ort.Tensor('int64', i64(seq), [1, seq.length]), input_lengths: new ort.Tensor('int64', i64([seq.length]), [1]), scales: new ort.Tensor('float32', [cfg.noise ?? 0.5, slow, cfg.noiseW ?? 0.6], [3]) };
        if (m.inputNames.includes('sid')) f.sid = new ort.Tensor('int64', i64([cfg.sid || 0]), [1]);
        return finish((await m.run(f)).output.data, cfg.rate);
      }
    };
  }

  // Kitten nano: one storytelling voice. Its style row depends on the length of the text.
  async function kitten(env, cfg) {
    const { ort } = env, T = {};
    for (const l of new TextDecoder().decode(await env.load(cfg.tokens)).split('\n')) { const i = l.lastIndexOf(' '), k = l.slice(0, i) || ' '; if (i >= 0 && l.length > i + 1 && !(k in T)) T[k] = +l.slice(i + 1); }
    const style = new Float32Array(await env.load(cfg.style)), m = await ort.InferenceSession.create(await env.load(cfg.model), env.opts || {});
    return {
      rate: 24000,
      async speak(text, lang, slow = 1) {
        const ids = [0], word = [-1], chunks = await ipaChunks(text, env.phonemize), places = wordPlaces(text, chunks.reduce((n, c) => n + c.ipa.split(/\s+/).length, 0)); let w = -1;
        chunks.forEach((c, i) => { if (i) { ids.push(T[' ']); word.push(-1); } let fresh = true; for (const ch of c.ipa) { if (/\s/.test(ch)) fresh = true; else if (fresh) { w++; fresh = false; } if (ch in T) { ids.push(T[ch]); word.push(/\s/.test(ch) ? -1 : places[w] ?? -1); } } if (c.punct in T) { ids.push(T[c.punct]); word.push(-1); } }); ids.push(10, 0); word.push(-1, -1);
        const at = Math.min(399, text.length) * 256;
        const r = await m.run({ input_ids: new ort.Tensor('int64', i64(ids), [1, ids.length]), style: new ort.Tensor('float32', style.slice(at, at + 256), [1, 256]), speed: new ort.Tensor('float32', [cfg.speed / slow], [1]) });
        const pcm = finish(r[m.outputNames[0]].data, 24000), d = r.duration; if (d && d.data.length === word.length) pcm.times = times(word, [...d.data].map(f => Number(f) * 600), pcm.start, 24000); return pcm;
      }
    };
  }

  async function supertonic(env, cfg) {
    const { ort } = env, so = env.opts || {};
    const idx = new Int32Array(await env.load(cfg.indexer));
    const st = new Float32Array((await env.load(cfg.voices)).slice(48));
    const S = []; for (const n of ['dp', 'enc', 'vec', 'voc']) S.push(await ort.InferenceSession.create(await env.load(cfg[n]), so));
    const [dp, enc, vec, voc] = S, v = cfg.voice, F = (d, s) => new ort.Tensor('float32', d, s);
    const ttl = F(st.slice(v * 12800, v * 12800 + 12800), [1, 50, 256]), sdp = F(st.slice(128000 + v * 128, 128000 + v * 128 + 128), [1, 8, 16]);
    return {
      rate: 44100,
      async speak(text, lang, slow = 1) {
        text = text.normalize('NFKD').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
        if (!/[.!?;:,'"]$/.test(text)) text += '.';
        text = `<${lang}>${text}</${lang}>`;
        const ids = Array.from(text, c => { const k = c.codePointAt(0); return k < idx.length ? idx[k] : -1; }), n = ids.length;
        const ti = new ort.Tensor('int64', i64(ids), [1, n]), tm = F(new Float32Array(n).fill(1), [1, 1, n]);
        const dur = (await dp.run({ text_ids: ti, style_dp: sdp, text_mask: tm })).duration.data[0] * slow;
        const te = (await enc.run({ text_ids: ti, style_ttl: ttl, text_mask: tm })).text_emb;
        const L = Math.ceil(dur * 44100 / 3072); let x = new Float32Array(144 * L);
        for (let i = 0; i < x.length; i++) x[i] = Math.sqrt(-2 * Math.log(Math.max(1e-4, Math.random()))) * Math.cos(2 * Math.PI * Math.random());
        const lm = F(new Float32Array(L).fill(1), [1, 1, L]);
        for (let s = 0; s < cfg.steps; s++) x = (await vec.run({ noisy_latent: F(x, [1, 144, L]), text_emb: te, style_ttl: ttl, latent_mask: lm, text_mask: tm, current_step: F([s], [1]), total_step: F([cfg.steps], [1]) })).denoised_latent.data;
        return finish((await voc.run({ latent: F(x, [1, 144, L]) })).wav_tts.data.slice(0, dur * 44100 | 0), 44100);
      }
    };
  }

  root.TTS = { aloud, groups, matcha, piper, kitten, supertonic, chineseUnits, sandhi, ipaChunks, finish };
})(typeof self !== 'undefined' ? self : globalThis);
