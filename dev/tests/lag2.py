# tap five sentences right after the page is ready; when does each sound? args: film port cores secs
import asyncio,sys
from playwright.async_api import async_playwright
vid,port,cores=sys.argv[1:4]
async def m():
    async with async_playwright() as p:
        open('/tmp/v/chrome_ts.sh','w').write(f'#!/bin/sh\nexec taskset -c {cores} /usr/bin/google-chrome "$@"\n');import os;os.chmod('/tmp/v/chrome_ts.sh',0o755)
        b=await p.chromium.launch(executable_path='/tmp/v/chrome_ts.sh',args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/home/user/test/'+vid])
        c=await b.new_context(viewport={'width':428,'height':780},permissions=['camera'],locale='zh-CN');g=await c.new_page();g.on('pageerror',lambda e:print('ERR',e));await g.goto(f'http://127.0.0.1:{port}/')
        await g.click("#cam");await g.wait_for_timeout(25000);print(await g.evaluate("[readerOk,voiceOk,busy,!!page,src?video.videoWidth:0,log.errors,document.getElementById(\"mood\").dataset.is,crossOriginIsolated,log.device.threads].map(String).join()"));await g.wait_for_function("page&&page.sentences.length&&voiceOk",timeout=70000);r=[]
        for k in ('Whether|Salmonidae Oncorhynchus kisutch|Oncorhynchus kisutch','They are found','Can weigh gen','They spend 2','Chum average','In WA this','These fish'):
            t=await g.evaluate("""k=>new Promise(ok=>{const s=page.sentences.find(s=>new RegExp('^['+String.fromCharCode(39)+']?('+k+')').test(s.text)&&!/^Oncorhynchus kisutch$/.test(s.text));if(!s)return ok([k,'not on page']);const t0=performance.now(),n=log.voices.length;lastHit=s;choose(s,t0,'tap');const f=()=>{if(log.voices.length>n)return ok([k,Math.round(performance.now()-t0),busy]);if(performance.now()-t0>40e3)return ok([s.text,'never',busy]);setTimeout(f,10)};f()})""",k);r.append(t);await g.wait_for_function("!playing&&!active",timeout=40000);await g.wait_for_timeout(1000)
        for t in r: print('  ',t)
        print(port,'reads',await g.evaluate("[log.reads.length,log.lookedAgain,log.halted,log.starts,log.lineStuck,log.errors,log.work,line&&line.sampleRate].map(x=>JSON.stringify(x)).join(' ')") if port!='8822' else await g.evaluate("JSON.stringify([log.lookedAgain,log.halted])"),await g.evaluate("JSON.stringify(log.make.slice(0,6))"));await b.close()
asyncio.run(m())
