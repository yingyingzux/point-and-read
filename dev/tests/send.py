# The message and GitHub links carry the record; nothing else is needed first.
import asyncio
from urllib.parse import unquote
from playwright.async_api import async_playwright
async def m():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']);c=await b.new_context(**{**p.devices['iPhone 13 Pro Max'],'locale':'zh-CN','default_browser_type':None} if False else {k:v for k,v in p.devices['iPhone 13 Pro Max'].items() if k!='default_browser_type'},locale='zh-CN');g=await c.new_page();g.on('pageerror',lambda e:print('ERR',e));await g.goto('http://127.0.0.1:8804/')
        await g.evaluate("document.querySelector('[data-page*=page-zh]').click()");await g.wait_for_function('log.reads.length',timeout=60000)
        await g.evaluate("$('parents').hidden=false;$('trouble').open=true;$('trouble').scrollIntoView();window.open=u=>{window.went=u};addEventListener('click',e=>{const a=e.target.closest('a');if(a)window.seen=(window.seen||'')+a.href+' '},true)")
        nav=[];cd=await c.new_cdp_session(g);await cd.send('Page.enable');cd.on('Page.frameRequestedNavigation',lambda e:nav.append(e['url']))
        await g.tap('#send');await g.wait_for_timeout(500);h=nav[-1];print(len(h),unquote(h)[:700]);await g.tap('#github');h=await g.evaluate('went');print(len(h),'小熊' in unquote(h),unquote(h)[:120]);await g.screenshot(path='/tmp/tr.png');await b.close()
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome');g=await b.new_page();await g.goto('http://127.0.0.1:8804/');print('computer: email link',await g.evaluate("$('send').click===undefined?'':$('send').getAttribute('href')"));await b.close()
asyncio.run(m())
