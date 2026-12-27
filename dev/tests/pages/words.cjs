// Makes lib/words.js: English words with a doubled letter (often read with one), and common Chinese letter pairs.
const fs=require('fs');const J=n=>JSON.parse(fs.readFileSync(`x_wordlist-english-1.2.1.tgz/package/english-words-${n}.json`));
const common=[10,20,35].flatMap(J),all=new Set([...common,...[40,50,55].flatMap(J)].map(w=>w.toLowerCase()));const pop=eval(fs.readFileSync('x_popular-english-words-1.0.2.tgz/package/words.js','utf8').match(/\[[^\]]*\]/)[0]);const rank=new Map(pop.map((w,i)=>[w,i]));
const M={};for(const w of common){if(!/^[a-z]+$/.test(w)||!(rank.get(w)<30000))continue;for(let i=1;i<w.length;i++)if(w[i]===w[i-1]){const k=w.slice(0,i)+w.slice(i+1);if(k.length<2||all.has(k))continue;if(!M[k]||rank.get(w)<rank.get(M[k]))M[k]=w}}
for(const w of common){if(!/^[a-z]+$/.test(w)||!(rank.get(w)<20000))continue;for(const m of w.matchAll(/f[li]/g))for(const i of [m.index,m.index+1]){const k=w.slice(0,i)+w.slice(i+1);if(k.length<2||all.has(k))continue;if(!M[k]||rank.get(w)<rank.get(M[k]))M[k]=w}}
M.ll='all';
const s=fs.readFileSync('x_segmentit-2.0.3.tgz/package/dist/cjs/segmentit.js','utf8');const P=new Map();for(const m of s.matchAll(/([\u4e00-\u9fff]{2,4})\|0x\w+\|(\d+)/g)){const w=m[1],f=+m[2];if(w.length===2){P.set(w,Math.max(P.get(w)||0,f))}}
console.log(Object.keys(M).length,P.size,['晚安','星星','唤安','呈星','回答','月亮'].map(w=>w+P.get(w)),['al','wil','hils','litle','bal','tre','sed','sheped','fel','cal','ly','fy','fsh','bigfsh','ower'].map(k=>k+':'+M[k]));
const by={};for(const w of P.keys())(by[w[0]]=by[w[0]]||[]).push(w[1]);
fs.writeFileSync('/home/user/app/lib/words.js','// English words that easily lose a letter (ll, fl, fi), and Chinese character pairs that form words. From wordlist-english and segmentit (both MIT).\n(typeof self !== "undefined" ? self : globalThis).WORDS = { en: '+JSON.stringify(M)+', zh: '+JSON.stringify(Object.entries(by).map(([a,b])=>a+b.join('')).join(' '))+' };\n');
