import asyncio,sys,json,time
from playwright.async_api import async_playwright
port,sec,vid=sys.argv[1],int(sys.argv[2]),sys.argv[3]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/home/user/test/'+vid,'--autoplay-policy=no-user-gesture-required','--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        c=await b.new_context(viewport={'width':420,'height':900},permissions=['camera']);pg=await c.new_page()
        pg.on('pageerror',lambda e:print('ERR',e))
        await pg.goto(f'http://127.0.0.1:{port}/');await pg.click('#cam');await pg.wait_for_function('readerOk',timeout=60000)
        await pg.evaluate("""()=>{window.ev=[];const t0=performance.now();let a='',b='',l=0,ls=0,n=0;const q=(k,v)=>ev.push([((performance.now()-t0)/1000).toFixed(1),k,v]);
          const P=play;play=(...x)=>{q('PLAY',active?active.text:'bell');return P(...x)};const D=digest;let np=0;digest=r=>{D(r);if(r.hand&&r.hand.tip)np++;window.np=np};
          setInterval(()=>{n++;if(lost||!page)ls++;const p=page?page.sentences.map(s=>s.text).join(' / '):'(none)';if(p!==a){a=p;q('page',p)}},50);window.lostShare=()=>ls/n}""")
        for i in range(sec):
            await pg.wait_for_timeout(1000)
            if i==9: await pg.screenshot(path='/home/user/test/s_shake.png')
        for e in await pg.evaluate('ev'): print(*e)
        print('without page',await pg.evaluate('lostShare()'));print('looks with a pointing finger',await pg.evaluate('window.np'));r=json.loads(await pg.input_value('#results'));print(json.dumps({k:r.get(k) for k in('voices','lookedAgain','errors','speed')}));print([x['readySec'] for x in r['reads']]);await b.close()
asyncio.run(main())
