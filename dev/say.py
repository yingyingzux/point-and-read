# the spoken hints, made once with the app's own two voices and kept in the app
import asyncio,json,base64,wave,struct
from playwright.async_api import async_playwright
P={'look':('我在看，等一下哦。',"I'm looking. Just a moment."),'load':('正在准备，等一下哦。','Getting ready. Just a moment.'),'wait':('马上就好。','Almost there.'),'book':('把书放到镜头下面。','Put the book under the camera.'),'again':('没看清。把书放平，再指一次。',"I can't see it well. Lay the book flat, and point again."),'near':('离近一点。','Come a little closer.'),'dark':('有点暗，开开灯。',"It's a bit dark. Turn on a light.")}
async def m():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']);g=await b.new_page();await g.goto('http://127.0.0.1:8804/');await g.evaluate("document.querySelector('[data-page*=zh]').click()");await g.wait_for_function("log.speed.voiceLoadSec",timeout=90000)
        o={}
        for k,(z,e) in P.items():
            for l,t in(('zh',z),('en',e)):
                r=await g.evaluate("async([t,l])=>{const ps=OCR.pieces(t,l);const a=await synth(t,l);const q=new Int16Array(a.pcm.length);for(let i=0;i<q.length;i++)q[i]=Math.max(-1,Math.min(1,a.pcm[i]))*32767;let s='';const u=new Uint8Array(q.buffer);for(let i=0;i<u.length;i+=9000)s+=String.fromCharCode(...u.subarray(i,i+9000));return[btoa(s),a.rate]}",[t,l]);o[k+'_'+l]=[r[1],r[0]]
                raw=base64.b64decode(r[0]);w=wave.open(f'/tmp/rec4/{k}_{l}.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(r[1]);w.writeframes(raw);w.close();print(k,l,len(raw)//2/r[1])
        open('/home/user/app/lib/say.js','w').write('// Short spoken hints, made beforehand with the two voices of this app: 16-bit sound as base64, with its rate.\nwindow.SPOKEN = '+json.dumps(o)+';\n');await b.close()
asyncio.run(m())
