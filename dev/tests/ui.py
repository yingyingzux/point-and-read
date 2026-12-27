import asyncio,sys
from playwright.async_api import async_playwright
V='/home/user/test/point2.mjpeg'
async def one(p,name,w,h,cam=True):
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-fake-device-for-media-stream','--use-file-for-fake-video-capture='+V,'--autoplay-policy=no-user-gesture-required','--use-gl=swiftshader','--enable-unsafe-swiftshader']+(['--use-fake-ui-for-media-stream'] if cam else ['--deny-permission-prompts']))
    c=await b.new_context(viewport={'width':w,'height':h},device_scale_factor=1,has_touch=True,permissions=['camera'] if cam else []);pg=await c.new_page();pg.on('pageerror',lambda e:print(name,'ERR',e))
    S=lambda n:pg.screenshot(path=f'/tmp/ui_{name}_{n}.png')
    await pg.goto('http://127.0.0.1:8804/');await S('home');await pg.click('#cam');await pg.wait_for_timeout(700);await S('wait')
    if not cam: print(name,await pg.evaluate("[!$('nocam').hidden,!$('home').hidden]"));await b.close();return
    seen=await pg.evaluate("""()=>new Promise(ok=>{const s=[],t0=Date.now();const i=setInterval(()=>{const m=$('mood').dataset.is;if(s.at(-1)!==m)s.push(m);if(Date.now()-t0>24000||m=='talk'){clearInterval(i);ok(s)}},50)})""")
    await S('last');print(name,seen,await pg.evaluate("[innerWidth,document.documentElement.scrollWidth,view.getBoundingClientRect().toJSON(),active&&active.text]"))
    g=await pg.evaluate("(()=>{const r=$('gear').getBoundingClientRect();return [r.x+30,r.y+30]})()")
    await pg.mouse.move(*g);await pg.mouse.down();await pg.wait_for_timeout(300);await pg.mouse.up();await S('hint');a=await pg.evaluate("$('parents').hidden");await pg.wait_for_timeout(1000);a2=await pg.evaluate("$('parents').hidden")
    await pg.mouse.down();await pg.wait_for_timeout(1100);await pg.mouse.up();print(name,'short press stays closed',a,a2,'long press opens',not await pg.evaluate("$('parents').hidden"));await S('parents')
    await pg.click('#back');await pg.click('#stop');print(name,'home again',not await pg.evaluate("$('home').hidden"));await b.close()
async def main():
    async with async_playwright() as p: await one(p,'phone',428,840);await one(p,'ipad',1112,834)
    async with async_playwright() as p: await one(p,'deny',390,664,False);
asyncio.run(main())
