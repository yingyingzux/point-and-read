import asyncio,sys,json,time
from playwright.async_api import async_playwright
port=sys.argv[1];mode=sys.argv[2]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/home/user/test/cam.mjpeg','--autoplay-policy=no-user-gesture-required','--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        c=await b.new_context(viewport={'width':1112,'height':834},permissions=['camera']);pg=await c.new_page()
        pg.on('console',lambda m:print('LOG',m.type,m.text[:200]) if m.type in('error','warning') else None)
        await pg.goto(f'http://127.0.0.1:{port}/');await pg.screenshot(path='/home/user/test/s0.png',full_page=True)
        if mode=='sample':
            for q in ['en','zh']:
                await pg.evaluate('page=null');await pg.click(f'[data-page*="page-{q}"]')
                await pg.wait_for_function("page&&page.sentences.length&&page.sentences.every(s=>s.audio||s.bad)",timeout=90000)
                await pg.click('#found li:nth-child(2) button');await pg.wait_for_timeout(500);await pg.screenshot(path=f'/home/user/test/s_{q}.png',full_page=True)
        else:
            await pg.click('#cam');t=time.time()
            for i in range(int(sys.argv[3])):
                await pg.wait_for_timeout(1000)
                st=await pg.evaluate("[document.getElementById('status').textContent,active&&active.text,tip&&[tip.x|0,tip.y|0]]");print(i+1,st[0][:22],"|",await pg.evaluate("page&&page.sentences[0]&&page.sentences[0].text.slice(0,12)"),"|",st[1:])
                if st[2] and st[1]: await pg.screenshot(path='/home/user/test/s_cam.png')
        print(await pg.input_value('#results'));await b.close()
asyncio.run(main())
