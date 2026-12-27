# Does the finger finder see the pasted hand, and is the page followed? Straight to watch.js, no app around it.
import asyncio,json,sys
from playwright.async_api import async_playwright
K=json.load(open('tips.json'))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=swiftshader','--enable-unsafe-swiftshader']);pg=await b.new_page()
        await pg.route('**/bench/*',lambda r:r.fulfill(path='/home/user/bench/'+r.request.url.split('/')[-1]));await pg.goto('http://127.0.0.1:8804/samples/');await pg.goto('http://127.0.0.1:8804/track.js')
        await pg.goto('http://127.0.0.1:8804/index.html')
        await pg.evaluate("""async()=>{window.w=makeWorker(null,'watch.js');await w.ready;window.L=async(f,m)=>{const a=new Image();a.src='bench/'+f+'.jpg';await a.decode();const pic=await createImageBitmap(a);return w.call('look',{pic,flip:false,boxes:[],...m},[pic])};for(let i=0;i<200;i++){const r=await L('a1_flat_0');if(r.hand)break;await sleep(100)}}""")
        OFF={};n={}
        S,N=int(sys.argv[1]),int(sys.argv[2])
        for k,pts in [q for q in K.items() if len(sys.argv)<4 or sys.argv[3] in q[0]][S::N]:
            cd=k.split('_')[1]
            await pg.evaluate("async k=>{await w.call('forget');await L(k+'_p',{full:true,fresh:true})}",k)
            R=await pg.evaluate("""async([k,n])=>{const o=[];for(let j=0;j<n;j++){let r;await L(k+'_p');for(let i=0;i<4;i++)r=await L(k+'_'+j);o.push([r.hand,r.track&&r.track.score,r.track&&r.track.same])}return o}""",[k,len(pts)])
            for j,((h,sc,sm),(x,y)) in enumerate(zip(R,pts)):
                t=h and h['tip'];d=t and ((t['x']*1920-x)**2+(t['y']*1440-y)**2)**.5;ok=t and d<45;OFF.setdefault(cd,[]).append((round(t['x']*1920-x),round(t['y']*1440-y))) if t else 0;n.setdefault(cd,[0,0,0]);n[cd][0]+=1;n[cd][1]+=bool(ok);n[cd][2]+=sc>.5
                if not ok or sc<=.5: print(k,j,'tip y',round(y),'seen' if h['seen'] else 'no hand','off %d'%d if t else '-','track %.2f'%sc)
        print(await pg.evaluate("w.call('tune')"));print(OFF);print('condition: [asked, finger right, page followed]',n);await b.close()
asyncio.run(main())
