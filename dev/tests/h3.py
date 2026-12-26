import asyncio,subprocess,time
from playwright.async_api import async_playwright
def srv(): return subprocess.Popen(['python3','/home/user/serve4.py','8803'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
async def main():
    s=srv();time.sleep(1)
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=swiftshader','--enable-unsafe-swiftshader']);c=await b.new_context(locale='zh-CN',viewport={'width':428,'height':926});pg=await c.new_page()
        pg.on('pageerror',lambda e:print('PE',e))
        await pg.goto('http://127.0.0.1:8803/point-and-read/');await pg.wait_for_timeout(3000)
        W="page&&page.sentences.length&&page.sentences.every(s=>s.bad||(s.parts&&soundOf(s,0)))"
        await pg.evaluate("document.querySelector('[data-page*=page-zh]').click()");await pg.wait_for_function(W,timeout=60000)
        await pg.evaluate("document.querySelector('#whole').click()");await pg.wait_for_timeout(12000)
        print(await pg.evaluate("[crossOriginIsolated,log.device,log.reads[0].readySec,log.voices,log.soundStarts,log.errors,$('offline').textContent]"));await pg.screenshot(path='/home/user/test/phone.png')
        s.kill();s.wait();await pg.close();pg=await c.new_page();await pg.goto('http://127.0.0.1:8803/point-and-read/')
        await pg.evaluate("document.querySelector('[data-page*=page-en]').click()");await pg.wait_for_function(W,timeout=50000);await pg.evaluate("document.querySelector('#found button').click()");await pg.wait_for_timeout(500)
        print('OFFLINE',await pg.evaluate("[log.device.threads,log.reads.map(r=>[r.readySec,r.text]),log.voices,log.speed,log.errors]"))
asyncio.run(main())
