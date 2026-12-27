# Runs the real app on the made-up pages through a pretend camera. usage: run.py out.json cond,cond [page,page]
import asyncio,json,sys,re,os
from playwright.async_api import async_playwright
T=json.load(open('truth.json'));out,conds=sys.argv[1],sys.argv[2].split(',');pages=sys.argv[3].split(',') if len(sys.argv)>3 else list(T)
n=lambda s:re.sub(r'[^0-9a-z\u3400-\u9fff]','',s.lower())
async def main():
    R=[]
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--autoplay-policy=no-user-gesture-required','--use-gl=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
        c=await b.new_context(viewport={'width':1112,'height':834},locale='zh-CN');pg=await c.new_page();pg.on('pageerror',lambda e:print('ERR',e))
        await pg.route('**/bench/*',lambda r:r.fulfill(path='/home/user/bench/'+r.request.url.split('/')[-1]))
        await pg.goto('http://127.0.0.1:'+os.environ.get('PORT','8804')+'/')
        await pg.evaluate("""()=>{const c=document.createElement('canvas');c.width=1920;c.height=1440;const x=c.getContext('2d');let im=null,i=0;
          window.showPic=async f=>{const a=new Image();a.src='bench/'+f;await a.decode();im=a};setInterval(()=>{if(im)x.drawImage(im,Math.sin(i++/5)*2,Math.cos(i/7)*2)},100);
          navigator.mediaDevices.getUserMedia=async()=>c.captureStream(10);window.spoke=[];const S=speak;speak=(s,a,h,e)=>{spoke.push([s.text,s.conf]);return S(s,a,h,e)};const Q=sorry;sorry=l=>{spoke.push(['?',0]);return Q(l)}}""")
        first=True
        for cd in conds:
            for k in pages:
                name=f'{k}_{cd}';cover=os.path.exists(name+'_c.jpg')
                await pg.evaluate(f"showPic('{name}_{'c' if cover else 'p'}.jpg')")
                if first: await pg.evaluate("$('cam').click()");await pg.wait_for_function('log.speed.voiceLoadSec',timeout=90000);first=False
                else: await pg.evaluate("page=null;lost=false;active=null;lastHit=null;stopVoice()")
                try: await pg.wait_for_function('page&&page.sentences.length',timeout=9000)
                except Exception: pass
                if cover: await pg.wait_for_timeout(800);await pg.evaluate(f"showPic('{name}_p.jpg')")
                await pg.wait_for_timeout(4500 if cover else 2500)
                for j,s in enumerate(T[k]):
                    await pg.evaluate(f"spoke.length=0;showPic('{name}_{j}.jpg')")
                    try: await pg.wait_for_function('spoke.length',timeout=3500)
                    except Exception: pass
                    got=await pg.evaluate('spoke.slice()');want=n(s['t']);g=n(got[0][0]) if got else ''
                    v='ok' if g==want else 'none' if not got else 'unsure' if got[0][0]=='?' else 'near' if want and (want in g or g in want) else 'wrong'
                    R.append([cd,k,j,v,s['t'],got]);
                    if v!='ok': print(cd,k,j,v,'| want:',s['t'],'| got:',got,flush=True)
                    await pg.evaluate(f"showPic('{name}_p.jpg')");await pg.wait_for_timeout(700);await pg.evaluate("stopVoice();active=null")
        L=await pg.evaluate("({v:log.voices.map(x=>x.afterRestSec),r:log.reads.map(x=>x.readySec),e:log.errors,u:log.unsure})")
        for cd in conds: q=[r for r in R if r[0]==cd];print('==',cd,sum(r[3]=='ok' for r in q),'of',len(q))
        v=sorted(L['v']);r=sorted(L['r']);print('voice after rest: median',v[len(v)//2],'worst',v[-1],'| page ready: median',r[len(r)//2],'worst',r[-1],L['e'],L['u']);json.dump([R,L],open(out,'w'),ensure_ascii=False);await b.close()
asyncio.run(main())
