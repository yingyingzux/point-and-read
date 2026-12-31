# A tap while the page is still being read: how long until the voice, and is it the sentence that was tapped?
# usage: lag3.py film port cores first|again   first: the first reading of a page. again: the page went out of sight and is read once more.
import asyncio,sys,json,os
from playwright.async_api import async_playwright
vid,port,cores,kind=sys.argv[1:5]
SAY=['Whether called Coho','Chum spend very little','They spend 2-3','This species is found','The largest of the'] if len(sys.argv)<6 else sys.argv[5].split('|')
PL=json.loads(os.environ.get('PLACES','null'))
async def m():
    global PL
    async with async_playwright() as p:
        open('/tmp/w25/chrome.sh','w').write(f'#!/bin/sh\nexec taskset -c {cores} /usr/bin/google-chrome "$@"\n');os.chmod('/tmp/w25/chrome.sh',0o755)
        async def run(k):
            b=await p.chromium.launch(executable_path='/tmp/w25/chrome.sh',args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/home/user/test/'+vid,'--autoplay-policy=no-user-gesture-required'])
            c=await b.new_context(viewport={'width':428,'height':780},permissions=['camera'],locale='zh-CN');g=await c.new_page();g.on('pageerror',lambda e:print('ERR',e));await g.goto(f'http://127.0.0.1:{port}/')
            await g.evaluate("(boot(),0)");await g.wait_for_function("readerOk&&voiceOk",timeout=90000);await g.click('#cam')
            if kind=='again': await g.wait_for_function("page&&page.sentences.length",timeout=60000);await g.wait_for_function("lost&&reading",timeout=60000)
            else: await g.wait_for_function("reading&&reading.fresh",timeout=60000)
            t0=await g.evaluate("performance.now()")
            if k is None: # where does each sentence stand?
                await g.wait_for_function("page&&!page.early&&!busy&&!lost&&page.at>%f"%t0,timeout=90000);r=await g.evaluate("[performance.now()-%f,page.sentences.map(s=>{const g=s.segs[0],q=((g.x0+g.x1)/2-.5)*g.w;return [s.text,(g.cx+q*g.ux)/size()[0],(g.cy+q*g.uy)/size()[1]]})]"%t0);await b.close();return r
            await g.wait_for_timeout(700);r=await g.evaluate("""([x,y])=>new Promise(ok=>{const t0=performance.now(),n=log.voices.length,v=$('view').getBoundingClientRect();const was=reading?reading.lines.length:-1;$('pic').onclick({clientX:v.left+x*v.width,clientY:v.top+y*v.height});const f=()=>{if(log.voices.length>n&&playing&&playing.on)return ok([Math.round(performance.now()-t0),active?active.text:'?',was,busy]);if(performance.now()-t0>45e3)return ok(['never','',was,busy]);setTimeout(f,10)};f()})""",k)
            t1=await g.evaluate("performance.now()");
            try: await g.wait_for_function("page&&!page.early&&!busy",timeout=60000);r.append(await g.evaluate("[page.sentences.length,log.early||0,log.rested||0,log.halted||0,log.errors.length]"))
            except Exception: r.append('page never ready')
            await b.close();return r
        if not PL: t,PL=await run(None);print(port,'whole page read in',round(t),'ms after the start',len(PL),'sentences')
        if os.environ.get('SHOW'): print(json.dumps(PL,ensure_ascii=False))
        for w in SAY:
            q=[x for x in PL if w in x[0]]
            if not q: print('  not on page:',w);continue
            r=await run(q[0][1:]);print('  ',r[0],'RIGHT' if w in r[1] else 'WRONG','| tapped:',q[0][0][:34],'| heard:',r[1][:44],'| lines then:',r[2],'| still reading:',r[3],r[4:])
asyncio.run(m())
