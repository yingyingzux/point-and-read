# Awkward moments while a page is being read: X and Start again, two quick taps, a tap in empty space, the camera reopening, a sample page. Nothing may hang.
import asyncio,sys
from playwright.async_api import async_playwright
P=sys.argv[1];bad=0
def ok(n,v,x=''):
    global bad; bad+=not v; print('ok  ' if v else 'BAD ',n,x)
async def m():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/home/user/test/e64.mjpeg','--autoplay-policy=no-user-gesture-required'])
        c=await b.new_context(viewport={'width':428,'height':780},permissions=['camera'],locale='zh-CN');g=await c.new_page();errs=[];g.on('pageerror',lambda e:errs.append(str(e)));await g.goto(f'http://127.0.0.1:{P}/');await g.evaluate("(boot(),0)");await g.wait_for_function("readerOk&&voiceOk",timeout=90000)
        tap="([x,y])=>{const v=view.getBoundingClientRect();$('pic').onclick({clientX:v.left+x*v.width,clientY:v.top+y*v.height})}"
        COHO,CHUM,PINK=[.525,.3525],[.505,.5497],[.472,.796]
        heard=lambda w:g.wait_for_function("w=>playing&&playing.on&&active&&active.text.includes(w)",arg=w,timeout=25000)
        async def full(n):
            try: await g.wait_for_function("page&&!page.early&&!busy&&page.sentences.length>20&&!held",timeout=40000);ok(n+': the whole page is there in the end',True)
            except Exception: ok(n+': the whole page is there in the end',False,await g.evaluate("JSON.stringify([!!page,page&&page.early,busy,held,making,lost])"))
        start=lambda:g.wait_for_function("reading&&reading.fresh&&src===video",timeout=30000)
        async def hears(n,w):
            try: await heard(w);ok(n,True)
            except Exception: ok(n,False,await g.evaluate("JSON.stringify([active&&active.text,!!playing,making,held,!!tapped])"))
        await g.click('#cam');await start();await g.wait_for_timeout(500);await g.evaluate(tap,COHO);await hears('tap while reading','Whether called');ok('  heard before the page was done',await g.evaluate("busy||page.early"));await full('1')
        await g.wait_for_function("!playing&&!active",timeout=40000)
        await g.click('#stop');await g.wait_for_timeout(300);await g.click('#cam');await start();await g.wait_for_timeout(500);await g.click('#stop');await g.wait_for_timeout(100);await g.click('#cam');await g.wait_for_timeout(300);await g.evaluate(tap,CHUM);await hears('X and Start during reading, then a tap','Chum spend');await full('2')
        await g.click('#stop');await g.wait_for_timeout(300);await g.click('#cam');await start();await g.wait_for_timeout(500);await g.evaluate(tap,COHO);await g.wait_for_timeout(1300);await g.evaluate(tap,PINK);await hears('two taps: the second counts','This species');await full('3')
        await g.click('#stop');await g.wait_for_timeout(300);await g.click('#cam');await start();await g.wait_for_timeout(500);await g.evaluate(tap,COHO);await g.wait_for_function("page&&page.early",timeout=20000);await g.evaluate(tap,CHUM);await hears('a tap right after the first sentence was found','Chum spend');await full('4');ok('  marks and voice on the same object',await g.evaluate("!active||page.sentences.includes(active)"))
        await g.click('#stop');await g.wait_for_timeout(300);await g.click('#cam');await start();await g.wait_for_timeout(400);await g.evaluate(tap,[.02,.02]);await full('5, a tap beside the text')
        await g.click('#stop');await g.wait_for_timeout(300);await g.click('#cam');await start();await g.wait_for_timeout(500);await g.evaluate(tap,COHO);await g.wait_for_timeout(1500);await g.evaluate("(openCamera(),0)");await g.wait_for_timeout(1500);await full('6, the camera opens anew')
        await g.evaluate(tap,COHO);await hears('  and a tap speaks','Whether called')
        await g.click('#stop');await g.click('#cam');await start();await g.wait_for_timeout(300);await g.click('#stop');await g.evaluate("document.querySelector('[data-page*=page-en]').click()");await g.wait_for_timeout(800);await g.evaluate(tap,[.5,.5])
        try: await g.wait_for_function("page&&!page.early&&!busy&&page.sentences.some(s=>/little bear/i.test(s.text))",timeout=30000);ok('sample page after X',True)
        except Exception: ok('sample page after X',False)
        await g.click('#stop');await g.click('#cam');await start();await g.wait_for_timeout(500);await g.evaluate(tap,COHO);await g.wait_for_function("page&&page.early",timeout=20000);ok('whole-page button waits for the page',await g.evaluate("$('whole').disabled"));await full('8')
        ok('no errors',not errs and not await g.evaluate("log.errors.length"),str(errs)+str(await g.evaluate("log.errors")));await b.close()
    print('ALL GOOD' if not bad else f'{bad} BAD')
asyncio.run(m())
