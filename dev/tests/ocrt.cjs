const fs=require('fs');const ort=require('/home/user/dl/t/onnxruntime-web_1.18.0/package/dist/ort.node.min.js');ort.env.wasm.numThreads=+(process.env.TH||1);ort.env.logLevel='error';
(0,eval)(fs.readFileSync('/home/user/app/ocr.js','utf8'));
(async()=>{const o=await OCR.create({ort,load:async f=>fs.readFileSync('/home/user/app/models/'+f),opts:{executionProviders:['wasm']}});
for(const n of process.argv.slice(3)){const d=fs.readFileSync(`/home/user/test/ph_${n}.rgba`);const r=await o.read({data:d,width:1920,height:1440},+process.argv[2]);console.log('##',n,Object.entries(r.ms).map(([k,v])=>k+' '+(v|0)).join(' '),'lines',r.lines.length);for(const s of OCR.sentences(r.lines,1920,1440))console.log('  ',s.lang,s.conf.toFixed(2),s.segs.length,s.text)}process.exit(0)})()
