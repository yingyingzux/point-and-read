# Serve the hosted build under the real hostname with a stand-in for Google's script.
import asyncio,subprocess,shutil,os
from urllib.parse import unquote
from playwright.async_api import async_playwright
os.makedirs('/tmp/sub',exist_ok=True);shutil.rmtree('/tmp/sub/point-and-read',ignore_errors=True);shutil.copytree('/home/user/host/point-and-read','/tmp/sub/point-and-read');shutil.copy('/mnt/project-files/point-and-read/home/index.html','/tmp/sub/index.html')
async def m():
    s=subprocess.Popen(['python3','/home/user/serve4.py','8811'],stdout=-3,stderr=-3);await asyncio.sleep(1)
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--host-resolver-rules=MAP x.yingyingz.com 127.0.0.1','--unsafely-treat-insecure-origin-as-secure=http://x.yingyingz.com:8811','--no-proxy-server']);c=await b.new_context(viewport={'width':428,'height':926});hits=[]
        async def fake(r): hits.append(r.request.url);await r.fulfill(body='window.gaLoaded=1',content_type='text/javascript',headers={'Cross-Origin-Resource-Policy':'cross-origin'})
        await c.route('**/*googletagmanager*/**',fake)
        g=await c.new_page();g.on('pageerror',lambda e:print('ERR',e));U='http://x.yingyingz.com:8811/point-and-read/'
        await g.goto(U);print('first',await g.evaluate('[crossOriginIsolated,window.dataLayer&&JSON.stringify(dataLayer[1])]'))
        await g.wait_for_function('crossOriginIsolated&&window.gaLoaded',timeout=60000);print('after reload',await g.evaluate('JSON.stringify(dataLayer[1])'),hits)
        await g.reload();await g.wait_for_function('window.gaLoaded');print('manual reload',await g.evaluate('JSON.stringify(dataLayer[1])'))
        await g.wait_for_timeout(4000);await g.evaluate("document.querySelector('[data-page*=page-zh]').click()");await g.wait_for_function('log.reads.length',timeout=90000)
        await g.evaluate("$('parents').hidden=false;document.querySelector('details').open=true;window.open=u=>{window.went=u};window.seen='';document.addEventListener('click',e=>{const a=e.target.closest('a');if(a)seen+=a.href+' '},true);document.addEventListener('click',e=>{const a=e.target.closest('a');if(a)seen+=a.href+' '})")
        await g.click('#github');print('github',unquote(await g.evaluate('went'))[:90])
        nav=[];cd=await c.new_cdp_session(g);await cd.send('Page.enable');cd.on('Page.frameRequestedNavigation',lambda e:nav.append(e['url']))
        await g.click('#send');await g.wait_for_timeout(500);print('mail',[(len(u),unquote(u)[:60]) for u in nav]);print('counter sees',await g.evaluate('seen'))
        await g.evaluate("$('counted').scrollIntoView({block:'center'})");await g.screenshot(path='/tmp/ga.png')
        await g.goto('http://x.yingyingz.com:8811/');await g.wait_for_function('window.gaLoaded');print('index ok')
        h=len(hits);q=await c.new_page();await q.goto('http://127.0.0.1:8811/point-and-read/');await q.wait_for_timeout(2000);print('other host counts:',len(hits)-h,await q.evaluate("[$('counted').hidden,typeof gtag]"));await q.close()
        await c.unroute_all();s.kill();s.wait();await c.route('**/*googletagmanager*/**',lambda r:r.abort())
        g=await c.new_page();g.on('pageerror',lambda e:print('ERR',e));await g.goto(U);await g.wait_for_function("page!==undefined&&crossOriginIsolated");print('server off: opens',await g.title(),await g.evaluate("[!$('home').hidden,log.errors]"))
        await b.close()
asyncio.run(m())
