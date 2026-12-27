# Page turns: does the watcher notice that this is another page? Also the same page a little moved, which must count as the same.
import asyncio,json,sys
from playwright.async_api import async_playwright
T=json.load(open('truth.json'));KS=list(T)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome');pg=await b.new_page();await pg.route('**/bench/*',lambda r:r.fulfill(path='/home/user/bench/'+r.request.url.split('/')[-1]));await pg.goto('http://127.0.0.1:8804/index.html');await pg.add_script_tag(url='track.js');await pg.add_script_tag(url='lib/words.js');await pg.add_script_tag(url='ocr.js')
        src=open('/home/user/app/watch.js').read().replace("let base, hand = null","let base, hand = {detectForVideo:()=>({landmarks:[]})}")
        await pg.evaluate("s=>{(0,eval)(s)}",src)
        await pg.evaluate("""()=>{window.pic=async(f,mv)=>{const a=new Image();a.src='bench/'+f+'.jpg';await a.decode();const c=document.createElement('canvas');c.width=1920;c.height=1440;const x=c.getContext('2d');if(mv){x.translate(960,720);x.rotate(.03);x.scale(1.03,1.03);x.translate(-940,-735)}x.drawImage(a,0,0);return createImageBitmap(c)}}""")
        J=json.load(open('boxes.json'))
        for cd in sys.argv[1].split(','):
            for i,k in enumerate(KS):
                await pg.evaluate("async k=>{WATCH.forget();await WATCH.look({pic:await pic(k),full:true,fresh:true})}",f'{k}_{cd}_p')
                row=[]
                for o in [k]+[x for x in KS if x!=k]: 
                    r=await pg.evaluate("async([k,b,mv])=>{let r;for(let i=0;i<3;i++)r=await WATCH.look({pic:await pic(k,mv),boxes:b});return [r.track.score,r.track.same]}",[f'{o}_{cd}_p',J[f'{k}_{cd}'],o==k]);row.append('%.2f/%.2f%s'%(*r,'' if (r[0]>.5 and r[1]>=.7)==(o==k) else '  <<<'))
                print(cd,k,'same page:',row[0],'| others:',*row[1:],flush=True)
        await b.close()
asyncio.run(main())
