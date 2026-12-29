# First visit in a fresh browser, pressing a button early. The page must not go back to the start. usage: first.py folder port [slow]
import time,asyncio,subprocess,sys,http.server,threading,functools
from playwright.async_api import async_playwright
D,PORT=sys.argv[1],int(sys.argv[2])
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
    def do_GET(s):
        if len(sys.argv)>3 and s.path.endswith('pinyin-pro.js'): time.sleep(4) # a slow network: saving the app takes longer
        super().do_GET()
H.extensions_map.update({'.wasm':'application/wasm','.mjs':'text/javascript'})
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',PORT),functools.partial(H,directory=D)).serve_forever,daemon=True).start()
async def m():
    async with async_playwright() as p:
        for what,when in [('#cam',.5),('#cam',2.5),('page',1.5)] if len(sys.argv)>3 else [('none',0),('#cam',0),('#cam',.4),('#cam',1),('#cam',2),('#cam',4),('page',.2),('page',1),('page',3),('gear',.3)]:
            b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/home/user/test/cam.mjpeg','--autoplay-policy=no-user-gesture-required','--use-gl=swiftshader','--enable-unsafe-swiftshader'])
            c=await b.new_context(viewport={'width':834,'height':1112},permissions=['camera']);g=await c.new_page();loads=[];g.on('load',lambda _:loads.append(1));g.on('pageerror',lambda e:print('ERR',e))
            await g.goto(f'http://127.0.0.1:{PORT}/');await g.wait_for_timeout(int(when*1000)+30);before=len(loads)
            if what=='#cam': await g.click('#cam')
            elif what=='page': await g.evaluate("$('parents').hidden=false;$('home').inert=false");await g.click('[data-page*=en]')
            elif what=='gear': await g.hover('#gear');await g.mouse.down();await g.wait_for_timeout(1200);await g.mouse.up()
            if what in('#cam','page'):
                try: await g.wait_for_function("page&&page.sentences.length&&log.speed.voiceLoadSec",timeout=25000)
                except Exception: pass
            await g.wait_for_timeout(8000 if what in('none','gear') else 2500)
            s=await g.evaluate("[$('home').hidden,$('parents').hidden,crossOriginIsolated,page?page.sentences.length:0,log.device.threads,log.speed.voiceLoadSec,log.errors]");n=len(loads)-before
            if what in('#cam','page'):
                try: await g.evaluate("speak(page.sentences[0],performance.now(),'tap');0");await g.wait_for_function('speaking&&playing',timeout=30000);s.append('speaks')
                except Exception as e: s.append('no voice')
            await g.goto(f'http://127.0.0.1:{PORT}/');k=len(loads);await g.wait_for_timeout(1500)
            print(what,when,'s | reloads after press',n,'| home hidden, grown-ups hidden, cores, sentences, threads, sec, errors',s,'| next visit: cores',await g.evaluate('crossOriginIsolated'),'reloads',len(loads)-k,flush=True);await b.close()
asyncio.run(m())
