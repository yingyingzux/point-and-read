# The sound line: starts, ends, gets stuck, is interrupted, rests with the camera closed. usage: sound.py port
import asyncio,sys
from playwright.async_api import async_playwright
bad=0
def ok(w,y,m=''):
    global bad;bad+=not y;print('ok  ' if y else 'BAD ',w,m,flush=True)
async def m():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/home/user/test/z58.mjpeg'])
        c=await b.new_context(viewport={'width':428,'height':780},permissions=['camera'],locale='zh-CN')
        async def fresh(init=''):
            g=await c.new_page();g.on('pageerror',lambda e:ok('page error',False,str(e)))
            if init: await g.add_init_script(init)
            await g.goto(f'http://127.0.0.1:{sys.argv[1]}/');await g.click('#cam');await g.wait_for_function("page&&page.sentences.length>3&&voiceOk&&!busy",timeout=90000);return g
        say="(k=>{const s=page.sentences[k];lastHit=s;choose(s,performance.now(),'tap');return 0})(%d)"
        async def heard(g,k,ms=15000):
            await g.evaluate("starts.length=0;window.t9=performance.now();0");await g.evaluate(say%k)
            try: await g.wait_for_function("playing&&playing.on&&heardFor()>.2",timeout=ms);return await g.evaluate("starts[starts.length-1]")
            except Exception as e: return None
        async def ends(g): 
            try: await g.wait_for_function("!playing&&!active&&$('mood').dataset.is==='point'",timeout=20000);return True
            except Exception: return False
        g=await fresh();r=await heard(g,1);ok('a sentence sounds on the line',r and r[0]=='line',r);ok('orange word on',await g.evaluate("!!wordNow()"));ok('ends by itself',await ends(g))
        r=await heard(g,2);await g.evaluate(say%3);await g.wait_for_timeout(1500);ok('another one at once cuts it',await g.evaluate("active===page.sentences[3]&&!!playing"));await ends(g)
        # the clock stands still though the line says it is running; closing and opening helps
        await g.evaluate("""{const C=line,d=Object.getOwnPropertyDescriptor(BaseAudioContext.prototype,'currentTime');window.froze=C.currentTime;Object.defineProperty(C,'currentTime',{configurable:true,get(){return froze===null?d.get.call(C):froze}});const s=C.suspend.bind(C);C.suspend=()=>{froze=null;return s()}}0""")
        r=await heard(g,1);ok('stuck line opened again',r and r[0]=='line' and r[1]<900,r);await ends(g)
        # nothing helps: the old way
        await g.evaluate("froze=line.currentTime;line.suspend=()=>Promise.resolve();0")
        r=await heard(g,1);ok('stuck for good: the element speaks',r and r[0]=='tag',r);ok('ends by itself',await ends(g))
        for _ in range(3): await heard(g,1);await ends(g)
        ok('line given up',not await g.evaluate('lineOk'));await g.evaluate("$('sound').onclick();0");r=await heard(g,1);ok('a tap on Sound opens a new one',r and r[0]=='line',r);await ends(g)
        # a hint is still being unpacked when a sentence starts
        await g.evaluate("{const d=line.decodeAudioData.bind(line);line.decodeAudioData=async b=>{const r=await d(b);await sleep(500);return r};hintedAt={};hinting=0;hint('near',0)}0");r=await heard(g,1);await g.wait_for_timeout(700);ok('a late hint does not cut the sentence',await g.evaluate("!!playing&&!!node&&node.at===playing.at"));ok('ends',await ends(g));await g.close()
        # a call in the middle
        g=await fresh();await heard(g,1);await g.evaluate("line.suspend();line.resume();0");await g.wait_for_timeout(500);ok('a short break: the sentence goes on',await g.evaluate("!!playing&&!!active&&line.state==='running'"));await g.evaluate("line.resume=()=>Promise.reject(0);line.suspend();0");await g.wait_for_timeout(900);await g.evaluate("delete line.resume;0");ok('a call in the middle: nothing hangs',await g.evaluate("!playing&&!active&&$('mood').dataset.is==='point'"))
        r=await heard(g,1);ok('and afterwards it speaks again',r and r[0]=='line',r)
        await g.click('#stop');await g.wait_for_timeout(400);ok('camera closed: the line rests',await g.evaluate("line.state==='suspended'&&!playing"))
        await g.click('#cam');await g.wait_for_function("page&&page.sentences.length>3&&!busy",timeout=30000);r=await heard(g,1);ok('opened again: speaks',r and r[0]=='line',r);await g.close()
        # an old iPhone without the setting that beats the silent switch
        g=await fresh("Object.defineProperty(navigator,'userAgent',{get:()=>'Mozilla/5.0 (iPhone; CPU iPhone OS 15_6 like Mac OS X) Version/15.6 Safari/604.1'})")
        r=await heard(g,1);ok('old iPhone: the element speaks',r and r[0]=='tag',r);ok('ends',await ends(g))
        # the element needs a second try
        await g.evaluate("{const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');window.dead=1;const l=out.load.bind(out);Object.defineProperty(out,'currentTime',{configurable:true,get(){return dead?0:d.get.call(out)}});out.load=()=>{dead=0;return l()}}0")
        r=await heard(g,1);ok('element that stays silent is started again',r and r[0]=='tag' and r[1]<2500,r);await ends(g)
        await g.evaluate("dead=1;out.load=()=>{};out.play=()=>new Promise(()=>{});0");r=await heard(g,1,7000);ok('never any sound: asks for a tap',r is None and await g.evaluate("!$('sound').hidden&&!playing&&$('mood').dataset.is!=='talk'"));await g.close()
        g=await fresh();await g.evaluate("active=null;sorry('zh',page.sentences[1]);0");await g.wait_for_timeout(1200);ok('try again is said',await g.evaluate("!!playing&&playing.on&&puzzled===page.sentences[1]"));await g.wait_for_timeout(5000);ok('and ends',await g.evaluate("!playing&&!puzzled"))
        ok('hints are spoken',await g.evaluate("hintedAt={},hint('point',0)||hint('look',0)"));ok('no errors',await g.evaluate("log.errors.length")==0,await g.evaluate("log.errors+''"))
        await b.close()
    print('ALL GOOD' if not bad else f'{bad} BAD')
asyncio.run(m())
