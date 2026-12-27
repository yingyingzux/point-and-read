import asyncio,time,json
from playwright.async_api import async_playwright
A=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/home/user/test/point2.mjpeg','--autoplay-policy=no-user-gesture-required','--use-gl=swiftshader','--enable-unsafe-swiftshader']
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=A);c=await b.new_context(locale='zh-CN',viewport={'width':428,'height':900},permissions=['camera'])
        async def opn():
            pg=await c.new_page();pg.on('pageerror',lambda e:print('ERR',e));await pg.goto('http://127.0.0.1:8804/');return pg
        pg=await opn();await pg.wait_for_timeout(1500);print('first: booted before tap?',await pg.evaluate("[!!booting,$('offline').textContent]"))
        t=time.time();await pg.click('#cam');await pg.wait_for_function("page&&page.ready!==undefined||page&&page.sentences.length",timeout=90000);print('first open to page',time.time()-t)
        await pg.wait_for_function("log.speed.voiceLoadSec",timeout=60000);await pg.wait_for_timeout(2500);print(await pg.evaluate("[log.speed,log.errors,$('offline').textContent]"));await pg.close()
        pg=await opn();await pg.wait_for_timeout(5000);print('second: ready before tap',await pg.evaluate("[!!booting,readerOk,log.speed]"))
        t=time.time();await pg.click('#cam');await pg.wait_for_function("page&&page.sentences.length",timeout=60000);print('tap to page',time.time()-t)
        await pg.wait_for_function("playing&&active",timeout=40000);print('spoke',await pg.evaluate("active.text"))
        # not sure
        await pg.evaluate("window.said=[];{const S=synth;synth=(t,l)=>{said.push([t,l]);return S(t,l)}};window.R=readPage;readPage=async()=>{};page.sentences.forEach(s=>s.conf=.5);void choose(page.sentences[0],performance.now(),'tap')")
        await pg.evaluate("window.tl=[];{const t0=performance.now();setInterval(()=>tl.push([performance.now()-t0|0,$('mood').dataset.is,!!playing]),150)}");await pg.wait_for_timeout(700);print('unsure',await pg.evaluate("[said,sounds.size,log.unsure,log.errors]"));await pg.screenshot(path='/tmp/v7_again.png');await pg.wait_for_timeout(2500);print('then',await pg.evaluate('tl.slice(0,20)'));await pg.evaluate("readPage=R")
        # settings
        await pg.evaluate("$('parents').hidden=false");await pg.click('[data-pref="read:en"]');await pg.click('[data-pref="pace:slow"]');await pg.wait_for_timeout(5000);await pg.screenshot(path='/tmp/v7_par.png',full_page=False);print('en only',await pg.evaluate("[page&&page.sentences.map(s=>s.lang+s.text.slice(0,12)),localStorage.getItem('point-and-read')]"))
        await pg.click('#back')
        # idle and auto off
        await pg.evaluate("usedAt=performance.now()-3e5-10");await pg.wait_for_timeout(600);print('auto off',await pg.evaluate("[!$('home').hidden,stream===null||stream.getTracks().map(t=>t.readyState),log.autoOff]"))
        await pg.click('#cam');await pg.wait_for_function("page",timeout=30000);await pg.evaluate("stream.getTracks().forEach(t=>t.stop());document.dispatchEvent(new Event('visibilitychange'))");await pg.wait_for_timeout(1500);print('camera again',await pg.evaluate("stream.getTracks().map(t=>t.readyState)"))
        await pg.close();pg=await opn();await pg.wait_for_timeout(500);print('remembered',await pg.evaluate("[prefs,document.querySelectorAll('.on').length]"),await pg.evaluate("log.errors"));await b.close()
        # no internet at first
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=A);c=await b.new_context(locale='zh-CN',viewport={'width':428,'height':900},permissions=['camera']);bad=[1]
        async def h(r):
            if bad: await r.abort()
            else: await r.continue_()
        await c.route('**/models/**',h);pg=await opn();await pg.click('#cam');await pg.wait_for_timeout(1500);print('no net',await pg.evaluate("$('mood').dataset.is"));await pg.screenshot(path='/tmp/v7_net.png');bad.clear();await pg.click('#mood');await pg.wait_for_function("page",timeout=60000);print('recovered');await b.close()
asyncio.run(main())
