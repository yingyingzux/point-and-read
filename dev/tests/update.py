# Updating without downloading everything again. usage: update.py old_folder new_folder
# Steps: old -> new -> a made-up next version (one code file and one big file changed) -> back. Also a server that fails or is halfway.
import asyncio,sys,os,shutil,json,re,hashlib;sys.path.insert(0,os.path.dirname(__file__))
from web import Web
from playwright.async_api import async_playwright
OLD,NEW=sys.argv[1:3];P=int(sys.argv[3]) if len(sys.argv)>3 else 8862;U=f'http://127.0.0.1:{P}/point-and-read/'
A=int(re.search(r'const VERSION = (\d+)',open(NEW+'/app.js').read())[1]);B,C=A+1,A+2 # the version tested and two made-up ones after it
sha=lambda b:hashlib.sha256(b).hexdigest()[:20]
def made(src,dst,ver,big=False):
    shutil.rmtree(dst,ignore_errors=True);shutil.copytree(src,dst);rd=lambda f:open(f'{dst}/{f}','rb').read();was=re.search(r"const V = '(\d+)'",rd('sw.js').decode())[1]
    ed=[]
    a=rd('app.js').decode().replace(f'const VERSION = {was}',f'const VERSION = {ver}');ed.append(('app.js',sha(rd('app.js')),a.encode()))
    w=(rd('worker.js').decode()+f'\n// made {ver}\n').encode();ed.append(('worker.js',sha(rd('worker.js')),w))
    s=rd('sw.js').decode().replace(f"const V = '{was}'",f"const V = '{ver}'");h=rd('index.html').decode();home=sha(rd('index.html'))
    if big: # another English voice file: same length, new name
        b=bytearray(rd('models/kit_bin-0.bin'));b[-1]^=1;n='models/kit_bin-0-new.bin';o0=sha(rd('models/kit_bin-0.bin'));ed.append((n,o0,bytes(b)));os.remove(f'{dst}/models/kit_bin-0.bin')
        m=rd('models/manifest.json').decode();ed.append(('models/manifest.json',sha(m.encode()),m.replace('models/kit_bin-0.bin',n).replace(o0,sha(bytes(b))).encode()));s=s.replace('models/kit_bin-0.bin',n)
    for f,o,b in ed: open(f'{dst}/{f}','wb').write(b);s=s.replace(o,sha(b));h=h.replace(o,sha(b))
    h=h.replace(f'?v={was}',f'?v={ver}').encode();open(dst+'/index.html','wb').write(h);open(dst+'/sw.js','w').write(s.replace(home,sha(h)))
bad=0
def ok(what,yes,more=''):
    global bad;bad+=not yes;print('ok  ' if yes else 'BAD ',what,more,flush=True)
async def m():
    w=Web(P,OLD);D=f'/tmp/upd{P}';shutil.rmtree(D,ignore_errors=True);NB,NC=f'/tmp/nB-{P}',f'/tmp/nC-{P}';made(NEW,NB,B,True);made(NEW,NC,C)
    async with async_playwright() as p:
        c=await p.chromium.launch_persistent_context(D,executable_path='/usr/bin/google-chrome',args=['--autoplay-policy=no-user-gesture-required']);errs=[];first=[1]
        async def page(read=True):
            g=await c.new_page();g.on('pageerror',lambda e:errs.append(str(e)));await g.goto(U)
            if read==1 and first: first.clear();await g.wait_for_function('crossOriginIsolated');await g.wait_for_timeout(1500) # version 17 lost an early press
            if read: await works(g)
            return g
        async def works(g):
            await g.evaluate("page=null;0")
            await g.evaluate("document.querySelector('[data-page*=en]').click()");await g.wait_for_function("page&&page.sentences.length>3&&page.sentences.some(s=>s.parts&&soundOf(s,0))",timeout=90000)
        async def fresh(g): d=await c.new_cdp_session(g);await d.send('Network.clearBrowserCache') # the worst case: the browser kept nothing of its own
        mb=lambda:sum((s:=w.take()).values())/1e6
        async def settle(g,v):
            for _ in range(75):
                if await g.evaluate("async v=>{const s=await caches.open('point-and-read-files'),r=await s.match(base+'.saved/version-now');return !!r&&(await r.json()).is===v}",str(v)): return await g.wait_for_timeout(500)
                await g.wait_for_timeout(200)
            print('    '+str(v)+' is ready and waits until the page is closed') # Chrome does this now and then; the next opening has it
        g=await page();await g.wait_for_function("$('offline').textContent.match(/without internet now/)",timeout=90000);await g.wait_for_timeout(1000);v0=await g.evaluate('VERSION');print('first visit, version',v0,'MB %.1f'%mb());await g.close()
        # 1. old -> new, while a page is open and in use
        w.folder=NEW;g=await page();await fresh(g);await g.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())");await settle(g,A);s=mb();ok(f'{v0} -> {A}: open page still {v0}',await g.evaluate('VERSION')==v0);ok('small download',s<1,'MB %.2f'%s)
        old=open(OLD+'/worker.js').read();ok('open page still gets its own worker.js',await g.evaluate("fetch('worker.js'+(typeof V==='string'?V:'')).then(r=>r.text())")==old)
        await g.evaluate("readerW.end();readerW=makeWorker(progress);readerW.call('reader').then(()=>window.again=1);0");await g.wait_for_function('window.again',timeout=60000);ok('open page can restart its reader',True);await g.close()
        g=await page();ok(f'next opening is {A}',await g.evaluate('VERSION')==A);await g.wait_for_function("$('offline').textContent.match(/without internet now/)",timeout=30000);print('    kept:',await g.evaluate("(async()=>{const o={};for(const k of await caches.keys()){let n=0;const c=await caches.open(k),q=await c.keys();for(const r of q)n+=(await (await c.match(r)).arrayBuffer()).byteLength;o[k]=[q.length,+(n/1e6).toFixed(1)]}return JSON.stringify(o)})()"));await g.close();w.take()
        # 2. a server that is halfway or fails: nothing may change
        w.folder=NB
        for how,f in [('cut','app.js'),('other','app.js'),('503','worker.js'),('503','models/kit_bin-0-new.bin')]:
            w.break_=lambda p:how if p==f else None;g=await page(False);await g.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update()).catch(()=>{})");await g.wait_for_timeout(2500);await g.close();g=await page();ok(f'server gives {how} for {f}: stays on {A} and works',await g.evaluate('VERSION')==A);await g.close()
        w.take();w.down=True;g=await page();ok('and works without internet',await g.evaluate('VERSION')==A);await g.close();w.down=False;w.break_=None;w.take()
        # 3. 22 -> 23, one big file changed
        g=await page();await fresh(g);await g.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())");await settle(g,B);s=w.take();ok(f'{A} -> {B} fetches only what changed',sum(s.values())<1.2e6,str(s))
        ok(f'open page keeps worker.js of {A}',f'made {B}' not in await g.evaluate("fetch('worker.js?v=%d').then(r=>r.text())"%A));await works(g);ok('open page still reads',await g.evaluate('VERSION')==A);await g.close()
        w.take();w.down=True;g=await page();ok(f'{B} opens without internet right after the update',await g.evaluate('VERSION')==B);ok('no error',not errs,str(errs));await g.close();w.down=False
        # 4. a tab left open on the start screen changes over when nobody looks
        w.folder=NC;g=await page(False);await g.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())");await settle(g,C);await g.wait_for_timeout(300);await g.evaluate("Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));0");await g.wait_for_timeout(2500);ok(f'start screen left open: now {C}',await g.evaluate('VERSION')==C);await g.close()
        # 4b. saved files that are damaged or lost
        hurt="""(async()=>{const cut=async(c,k)=>{const r=await c.match(k),b=await r.arrayBuffer();await c.put(k,new Response(b.slice(0,b.byteLength/2)))};await cut(await caches.open('point-and-read-models-1'),base+'models/kit_onnx-1.bin');const s=await caches.open('point-and-read-files'),t=await (await s.match(base+'.saved/version-'+VERSION)).json();await s.delete(base+'.saved/'+t.files['lib/phonemizer.js'])})()"""
        g=await page(False);await g.evaluate(hurt);await g.close();g=await page();ok('damaged and lost files are mended',True);await g.wait_for_timeout(1500);await g.close();w.take();w.down=True;g=await page();ok('and then it works without internet',True);await g.close();w.down=False
        # 5. back to 22 by hand
        w.folder=NEW;w.take();g=await page(False);await g.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())");await settle(g,A);await g.close();await asyncio.sleep(1.5);s=mb();g=await page();ok(f'back from {C} to {A}',await g.evaluate('VERSION')==A,await g.evaluate("(async()=>[VERSION,await (await (await caches.open('point-and-read-files')).match(base+'.saved/version-now')).json(),location.href])().then(JSON.stringify)")+'MB %.2f'%s)
        n=await g.evaluate("(async()=>{const s=await caches.open('point-and-read-files'),k=(await s.keys()).map(r=>r.url);const b=await caches.open('point-and-read-models-1');return [k.length,(await b.keys()).map(r=>r.url.split('/').pop()).filter(x=>x.includes('new'))]})()");ok('nothing older piles up',n[0]<42,str(n));await c.close()
        # 6. from the old version straight to one with a changed big file, by someone who did not open it in between
        shutil.rmtree(D+'b',ignore_errors=True);c=await p.chromium.launch_persistent_context(D+'b',executable_path='/usr/bin/google-chrome',args=['--autoplay-policy=no-user-gesture-required']);w.folder=OLD;first.append(1);g=await page();await g.wait_for_function("$('offline').textContent.match(/without internet now/)",timeout=90000);await g.wait_for_timeout(1000);await g.close()
        w.folder=NB;g=await page(False);await g.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())");await settle(g,B);await g.close();await asyncio.sleep(1.5);s=w.take();w.down=True;g=await page();ok(f'{v0} -> {B} at once, then no internet',await g.evaluate('VERSION')==B,'MB %.2f'%(sum(s.values())/1e6));await c.close()
    print('BAD' if bad else 'ALL GOOD',bad)
asyncio.run(m())
