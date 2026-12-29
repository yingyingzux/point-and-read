# Page turns in the real app: does the new page replace the old one, and how fast? usage: flip.py cond pages
import asyncio,json,sys,os,time
from playwright.async_api import async_playwright
T=json.load(open('truth.json'));cd=sys.argv[1];KS=sys.argv[2].split(',')
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--autoplay-policy=no-user-gesture-required','--use-gl=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
        c=await b.new_context(viewport={'width':1112,'height':834},locale='zh-CN');pg=await c.new_page();pg.on('pageerror',lambda e:print('ERR',e))
        await pg.route('**/bench/*',lambda r:r.fulfill(path='/home/user/bench/'+r.request.url.split('/')[-1]))
        await pg.goto('http://127.0.0.1:'+os.environ.get('PORT','8804')+'/')
        await pg.evaluate("""()=>{const c=document.createElement('canvas');c.width=1920;c.height=1440;const x=c.getContext('2d');let im=null,i=0;
          window.showPic=async f=>{const a=new Image();a.src='bench/'+f;await a.decode();im=a};setInterval(()=>{if(im)x.drawImage(im,Math.sin(i++/5)*2,Math.cos(i/7)*2)},100);navigator.mediaDevices.getUserMedia=async()=>c.captureStream(10)}""")
        ok=[]
        for i,k in enumerate(KS):
            await pg.evaluate(f"showPic('{k}_{cd}_p.jpg')")
            if not i: await pg.evaluate("$('cam').click()");await pg.wait_for_function('log.speed.voiceLoadSec',timeout=90000)
            t=time.time();w=T[k][0]['t']
            try: await pg.wait_for_function("w=>page&&!lost&&page.sentences.some(s=>OCR.alike(s.text,w)>.8)",arg=w,timeout=9000);ok.append(round(time.time()-t,1))
            except Exception: ok.append('NEVER '+k+' '+str(await pg.evaluate('page&&page.sentences.map(s=>s.text)'))[:80])
            await pg.wait_for_timeout(1800)
        print(cd,'seconds until the new page is there:',ok);await b.close()
asyncio.run(main())
