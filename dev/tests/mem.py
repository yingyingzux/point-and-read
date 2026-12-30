# Devices with little memory: the app must still start, read, speak and work without internet.
# Usage: mem.py <port> <largest shared memory allowed, MB; 0 = none>
import asyncio,subprocess,shutil,sys,json
from playwright.async_api import async_playwright
P,L=sys.argv[1],int(sys.argv[2]);D=f'/tmp/mem{P}';shutil.rmtree(D,ignore_errors=True);shutil.copytree('/home/user/host/point-and-read',D+'/point-and-read')
w=D+'/point-and-read/worker.js';s=open(w).read();open(w,'w').write("{const M=WebAssembly.Memory;WebAssembly.Memory=function(d){if(d.shared&&d.maximum>%d*16)throw new RangeError('Out of memory');return new M(d)};WebAssembly.Memory.prototype=M.prototype}\n"%L+s)
import hashlib;sha=lambda f:hashlib.sha256(open(f,'rb').read()).hexdigest()[:20]
A=D+'/point-and-read/';o=sha('/home/user/host/point-and-read/worker.js');h0=sha(A+'index.html');t=open(A+'index.html').read().replace(o,sha(w));open(A+'index.html','w').write(t) # the app saves only files with the expected fingerprint
t=open(A+'sw.js').read().replace(o,sha(w)).replace(h0,sha(A+'index.html'));open(A+'sw.js','w').write(t)
async def m():
    v=subprocess.Popen(['python3','-m','http.server',P,'-d',D],stdout=-3,stderr=-3);await asyncio.sleep(1)
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']);c=await b.new_context(viewport={'width':834,'height':1042})
        W="page&&page.sentences.length&&page.sentences.some(s=>s.parts&&soundOf(s,0))"
        for n in('online','offline'):
            if n=='offline': v.kill();v.wait()
            g=await c.new_page();g.on('pageerror',lambda e:print('ERR',e));await g.goto(f'http://127.0.0.1:{P}/point-and-read/')
            if n=='online': await g.wait_for_function('crossOriginIsolated',timeout=60000);await g.wait_for_timeout(1500)
            await g.evaluate("document.querySelector('[data-page*=page-%s]').click()"%('en' if n=='online' else 'zh'))
            try: await g.wait_for_function(W,timeout=90000);await g.wait_for_function('log.speed.voiceLoadSec',timeout=60000);await g.wait_for_function("$('offline').textContent.match(/without internet now/)",timeout=20000)
            except Exception as e: print('FAILED',str(e)[:80])
            print(L,n,await g.evaluate("JSON.stringify([log.device,log.speed.voiceLoadSec,log.reads.map(r=>[r.readySec,r.text[0]]),log.make,log.errors])"));await g.close()
        await b.close()
asyncio.run(m())
