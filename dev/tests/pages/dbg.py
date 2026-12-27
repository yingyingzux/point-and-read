import asyncio,sys,base64
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome');pg=await b.new_page();await pg.route('**/bench/*',lambda r:r.fulfill(path='/home/user/bench/'+r.request.url.split('/')[-1]))
        await pg.goto('http://127.0.0.1:8804/index.html');await pg.add_script_tag(url='track.js')
        src=open('/home/user/app/watch.js').read().replace("importScripts('track.js')","0").replace("const out = new Uint8ClampedArray","const out = self.DBG = new Uint8ClampedArray").replace("img: new ImageData(out, SIDE, SIDE)","img: self.IMG = new ImageData(out, SIDE, SIDE)").replace("let base, hand = null","let base, hand = {detectForVideo:()=>({landmarks:[]})}")
        await pg.evaluate("s=>{(0,eval)(s)}",src)
        for i,f in enumerate(sys.argv[1:]):
            u=await pg.evaluate("""async f=>{self.IMG=null;const g=async(f,m)=>{const a=new Image();a.src='bench/'+f+'.jpg';await a.decode();return WATCH.look({pic:await createImageBitmap(a),boxes:[],...m})};await g(f.replace(/_\\d$/,'_p'),{full:true,fresh:true});await g(f);await g(f);if(!IMG)return'';const c=document.createElement('canvas');c.width=IMG.width;c.height=IMG.height;c.getContext('2d').putImageData(IMG,0,0);return c.toDataURL('image/jpeg')}""",f)
            print(f,len(u));u and open(f'/tmp/d{i}.jpg','wb').write(base64.b64decode(u.split(',')[1]))
        await b.close()
asyncio.run(main())
