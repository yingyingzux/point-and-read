import os,re,json,shutil
S='/home/user/site/';D='/home/user/host/point-and-read/';shutil.rmtree(D,ignore_errors=True);shutil.copytree(S,D)
M=json.load(open(D+'models/manifest.json'));keep={'det.ort','rec.onnx','dict.txt','duo.onnx','duo.txt','voc16.onnx','hand.bin','kit.onnx','kit.txt','kit.bin'}
for k in list(M):
    if k not in keep:
        for p in M[k]['parts']: os.remove(D+p)
        del M[k]
json.dump(M,open(D+'models/manifest.json','w'))
h=open(D+'index.html').read()
# Visit counting, only on Yingying's own website. The first visit reloads itself once; that reload is not counted again.
COUNT='''
<script>
if (/(^|\\.)yingyingz\\.com$/.test(location.hostname)) addEventListener('load', () => {
  let again; try { again = sessionStorage.getItem('once') === '1'; if (again) sessionStorage.setItem('once', 2); } catch {}
  document.getElementById('counted').hidden = false;
  window.dataLayer = window.dataLayer || []; window.gtag = function () { dataLayer.push(arguments); };
  gtag('js', new Date()); gtag('config', 'G-W2JSH7KK3C', { send_page_view: !again, allow_google_signals: false, allow_ad_personalization_signals: false });
  const s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=G-W2JSH7KK3C'; document.head.append(s);
});
</script>'''
import hashlib
sha=lambda f:hashlib.sha256(open(D+f,'rb').read()).hexdigest()[:20]
VER=re.search(r'const VERSION = (\d+)',open(D+'app.js').read())[1]
LOCK=json.load(open('/home/user/names.json'));LATER=['lib/ort-wasm-simd.wasm']
MODELS={k:{p:sha(p) for p in M[k]['parts']} for k in M if k!='hand.bin'};big=[p for m in MODELS.values() for p in m]
def finish(h):
    files=[f for f in sorted(os.path.relpath(os.path.join(d,f),D) for d,_,fs in os.walk(D) for f in fs) if f not in big and f not in('index.html','sw.js','_headers','.htaccess','licences.txt')]
    FILES={f:sha(f) for f in files}
    # These are asked for without a version, so their contents must never change under the same name (see sw.js).
    for f in [*big,*(f for f in files if f.startswith('models/') and f.endswith('.bin') or f.startswith('lib/ort') and f.endswith('.wasm') or f.startswith('lib/mp/'))]:
        if LOCK.setdefault(f,sha(f))!=sha(f): raise SystemExit(f+' has new contents: give it a new name')
    json.dump(LOCK,open('/home/user/names.json','w'),indent=0,sort_keys=True)
    import gzip
    size=sum(len(gzip.compress(open(D+f,'rb').read())) if f.endswith(('.js','.mjs','.json','.wasm')) else os.path.getsize(D+f) for f in files if f not in LATER)
    h=h.replace('@LIST@',json.dumps([FILES[f] for f in files if f not in LATER])).replace('@SPARE@',FILES[LATER[0]]).replace('@BYTES@',str(size))
    h=re.sub(r'<script src="([\w/.]+\.js)"',r'<script src="\1?v='+VER+'"',h);open(D+'index.html','w').write(h)
    FILES={'./':sha('index.html'),**FILES}
    s=open('/home/user/sw.src.js').read()
    for k,v in dict(V=VER,FILES=json.dumps(FILES),LATER=json.dumps(LATER),MODELS=json.dumps(MODELS)).items(): s=s.replace('@'+k+'@',v)
    open(D+'sw.js','w').write(s)
# The first visit reloads once, so that several processor cores can be used. Never after a press: that would throw the press away. The next visit then has the cores without a reload.
h=h.replace('</title>','</title>\n<link rel="manifest" href="app.webmanifest"><link rel="apple-touch-icon" href="icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="点读">\n<script>window.OFFLINE_FILES=@LIST@;window.SPARE="@SPARE@";window.OFFLINE_BYTES=@BYTES@;let touched=false;for(const e of["pointerdown","touchstart","keydown","click"])addEventListener(e,()=>{touched=true},{capture:true,passive:true});if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(()=>navigator.serviceWorker.ready).then(()=>{setTimeout(()=>{if(!touched&&!crossOriginIsolated&&!sessionStorage.getItem("once")){sessionStorage.setItem("once",1);location.reload()}},300)}).catch(()=>{})</script>'+COUNT,1)
json.dump({'name':'Point and Read 点读','short_name':'点读','start_url':'./','display':'standalone','background_color':'#ffd640','theme_color':'#ffd640','icons':[{'src':'icon.png','sizes':'512x512','type':'image/png'}]},open(D+'app.webmanifest','w'),ensure_ascii=False)
shutil.copy('/home/user/licences.txt',D+'licences.txt')
open(D+'.htaccess','w').write('''# Apache servers: send the two big program files compressed (20 MB become 6 MB on a first visit).
<IfModule mod_mime.c>
  AddType application/wasm .wasm
</IfModule>
<IfModule mod_filter.c>
  <IfModule mod_deflate.c>
    AddOutputFilterByType DEFLATE application/wasm
  </IfModule>
</IfModule>
''')
open(D+'_headers','w').write('/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Resource-Policy: same-origin\n')
from PIL import Image,ImageDraw
i=Image.new('RGB',(512,512),'#ffd640');d=ImageDraw.Draw(i);d.rounded_rectangle((70,120,442,400),30,fill='#fff');d.line((256,120,256,400),fill='#0c5c66',width=10)
for y in(190,240,290):d.line((110,y,220,y),fill='#0c5c66',width=14);d.line((292,y,402,y),fill='#0c5c66',width=14)
d.ellipse((300,300,380,380),fill='#e84855');i.save(D+'icon.png')
finish(h)
