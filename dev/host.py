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
files=['./']+[os.path.relpath(os.path.join(d,f),D) for d,_,fs in os.walk(D) for f in fs]+['sw.js','icon.png','app.webmanifest'];files=[f for f in files if f not in('index.html','sw.js','lib/ort-wasm-simd.wasm')]
big=[p for k in M if k!='hand.bin' for p in M[k]['parts']];small=[f for f in files if f not in big]
# The first visit reloads once, so that several processor cores can be used. Never after a press: that would throw the press away. The next visit then has the cores without a reload.
h=h.replace('</title>','</title>\n<link rel="manifest" href="app.webmanifest"><link rel="apple-touch-icon" href="icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="点读">\n<script>window.OFFLINE_FILES='+json.dumps(files)+';let touched=false;for(const e of["pointerdown","touchstart","keydown","click"])addEventListener(e,()=>{touched=true},{capture:true,passive:true});if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").then(()=>navigator.serviceWorker.ready).then(()=>{setTimeout(()=>{if(!touched&&!crossOriginIsolated&&!sessionStorage.getItem("once")){sessionStorage.setItem("once",1);location.reload()}},300)}).catch(()=>{})</script>'+COUNT,1)
open(D+'index.html','w').write(h)
json.dump({'name':'Point and Read 点读','short_name':'点读','start_url':'./','display':'standalone','background_color':'#ffd640','theme_color':'#ffd640','icons':[{'src':'icon.png','sizes':'512x512','type':'image/png'}]},open(D+'app.webmanifest','w'),ensure_ascii=False)
open(D+'_headers','w').write('/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Resource-Policy: same-origin\n')
open(D+'sw.js','w').write('''// Saves the app on the device so it opens without internet, and lets it use several processor cores.
const NAME = 'point-and-read-v19', SMALL = '''+json.dumps(small)+''';
const key = u => new URL(u, self.registration.scope).pathname;
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(NAME).then(async c => { for (const f of SMALL) { const r = await fetch(f, { cache: 'no-cache' }); if (r.ok) await c.put(key(f), r); } })); });
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (/^point-and-read-v/.test(k) && k !== NAME) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(NAME), old = await c.match(u.pathname);
    const r = old || await fetch(e.request);
    const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
  })());
});
''')
from PIL import Image,ImageDraw
i=Image.new('RGB',(512,512),'#ffd640');d=ImageDraw.Draw(i);d.rounded_rectangle((70,120,442,400),30,fill='#fff');d.line((256,120,256,400),fill='#0c5c66',width=10)
for y in(190,240,290):d.line((110,y,220,y),fill='#0c5c66',width=14);d.line((292,y,402,y),fill='#0c5c66',width=14)
d.ellipse((300,300,380,380),fill='#e84855');i.save(D+'icon.png')
