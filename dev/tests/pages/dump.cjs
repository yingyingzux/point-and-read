const fs=require('fs'),cp=require('child_process'),ort=require('/home/user/dl/t/onnxruntime-web_1.18.0/package/dist/ort.node.min.js');ort.env.wasm.numThreads=1;ort.env.logLevel='error';
for(const f of ['lib/words.js','ocr.js'])(0,eval)(fs.readFileSync('/home/user/app/'+f,'utf8'));
const [i,n]=process.argv.slice(2).map(Number);
(async()=>{const o=await OCR.create({ort,load:async f=>fs.readFileSync('/home/user/app/models/'+f),opts:{executionProviders:['wasm']}});
const fl=[...fs.readdirSync('.').filter(f=>/png$/.test(f)).map(f=>[f,null]),...fs.readdirSync('/tmp/raw').map(f=>[f,1])];
for(let k=i;k<fl.length;k+=n){const [f,raw]=fl[k],to='j/'+f+'.json';if(fs.existsSync(to))continue;let W,H,d;if(raw){W=1920;H=1440;d=fs.readFileSync('/tmp/raw/'+f);}else{[W,H]=cp.execFileSync('ffprobe',['-v','error','-show_entries','stream=width,height','-of','csv=p=0',f]).toString().trim().split(',').map(Number);d=cp.execFileSync('ffmpeg',['-v','error','-i',f,'-f','rawvideo','-pix_fmt','rgba','-'],{maxBuffer:1e9});}
const r=await o.read({data:d,width:W,height:H},960);fs.writeFileSync(to,JSON.stringify({W,H,lines:r.lines}));}})();
