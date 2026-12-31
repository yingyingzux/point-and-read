// Pointing at a line while the page is still being read: is the sentence the same as when the whole page is known, and how many lines had to be read?
const fs=require('fs');const g={};new Function('self',fs.readFileSync('/home/user/app/lib/words.js','utf8')+'\n'+fs.readFileSync('/home/user/app/ocr.js','utf8')).call(g,g);const O=g.OCR;let same=0,all=0,none=0,worse=0,N=[],T=[];const bad=[];
for(const f of fs.readdirSync('j')){const hand=/fing|^h_/.test(f),t=fs.readFileSync('j/'+f,'utf8'),{W,H,lines}=JSON.parse(t),fin=O.sentences(JSON.parse(t).lines,W,H,hand),near=Math.max(W,H)*.05;
 for(const l of lines){if(!/[A-Za-z\u3400-\u9fff]{2}/.test(l.text))continue;const p={x:l.cx+l.w*.2*l.ux,y:l.cy+l.w*.2*l.uy},want=O.hit(fin,p.x,p.y,near);if(!want)continue;all++;
  const left=lines.slice().sort((a,b)=>b.h-a.h),got=[];let r;for(;;){r=O.toward(p,left,got,W,H,hand,near);if(!r.read)break;left.splice(left.indexOf(r.read),1);got.push(r.read)}
  (global.B=global.B||{});if(lines.length>18)(B[f]=B[f]||[lines.length]).push(got.length);N.push(got.length);T.push(lines.length);if(!r.s){none++;continue}if(r.s.text===want.text)same++;else{const a=O.alike(r.s.text,want.text);if(a<.9){worse++;bad.push([f,a.toFixed(2),r.s.text,'<>',want.text].join(' | '))}else same++}}}
const m=a=>a.sort((x,y)=>x-y)[a.length>>1];console.log({all,same,none,worse,medianRead:m(N),p90:N[N.length*.9|0],medianLines:m(T)});console.log(bad.filter((_,i)=>i%Math.ceil(bad.length/40)===0).join('\n').slice(0,9000));
for(const f in B)console.log(f,"lines",B[f][0],"read before the sentence is sure:",B[f].slice(1).join(" "))
