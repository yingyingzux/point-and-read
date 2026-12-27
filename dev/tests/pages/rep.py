# Replays a filmed session as the camera: when is each page ready, and how long until the voice after a tap? usage: rep.py port seconds video
import asyncio,sys,json
from playwright.async_api import async_playwright
port,sec,vid=sys.argv[1],int(sys.argv[2]),sys.argv[3]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/home/user/test/'+vid,'--autoplay-policy=no-user-gesture-required','--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        c=await b.new_context(viewport={'width':428,'height':926},permissions=['camera']);pg=await c.new_page();pg.on('pageerror',lambda e:print('ERR',e))
        await pg.goto(f'http://127.0.0.1:{port}/');await pg.evaluate("boot()");await pg.wait_for_timeout(500);
        await pg.evaluate("""()=>{window.ev=[];let t0=0,a='',m='',tp='';const q=(k,v)=>ev.push([t0?((performance.now()-t0)/1000).toFixed(1):'-',k,v]);
          const O=openCamera;openCamera=async()=>{await O();t0=performance.now()};const P=play;play=(...x)=>{q('PLAY',active?active.text:'bell');return P(...x)};
          setInterval(()=>{const p=page?page.sentences.map(s=>s.text).join(' / '):'(none)';if(p!==a){a=p;q('page',p)}const n=$('mood').dataset.is+(lost?' (lost)':'');if(n!==m){m=n;q('   mood',n)}
            if(page&&page.sentences.length&&!lost&&!playing&&!active&&$('mood').dataset.is==='point'){const s=page.sentences[0];if(!tp||OCR.alike(tp,s.text)<.5){tp=s.text;q('tap',s.text);choose(s,performance.now(),'tap')}}},50)}""")
        await pg.click('#cam');await pg.wait_for_timeout(sec*1000)
        for e in await pg.evaluate('ev'): print(*e)
        print(json.dumps(await pg.evaluate('({s:log.speed,v:log.voices.map(x=>x.afterRestSec),r:log.reads.map(x=>x.readySec),e:log.errors,l:log.look})')));await b.close()
asyncio.run(main())
