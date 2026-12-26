import asyncio,os,json
from playwright.async_api import async_playwright
F="".join(f"@font-face{{font-family:'{n}';src:url('file:///home/user/test/fonts/{p}/package/files/{f}')}}" for n,p,f in [('kuaile','zcool-kuaile','zcool-kuaile-chinese-simplified-400-normal.woff2'),('comic','comic-neue','comic-neue-latin-700-normal.woff2'),('baloo','baloo-2','baloo-2-latin-700-normal.woff2'),('patrick','patrick-hand','patrick-hand-latin-400-normal.woff2')])
scene="""<svg viewBox='0 0 1600 1200' style='position:absolute;inset:0'><rect width='1600' height='1200' fill='{sky}'/><circle cx='1330' cy='190' r='95' fill='#fff3b8'/><path d='M0 820 Q400 700 800 820 T1600 780 V1200 H0Z' fill='{hill}'/><circle cx='1050' cy='640' r='120' fill='#8a5a36'/><circle cx='960' cy='545' r='42' fill='#8a5a36'/><circle cx='1140' cy='545' r='42' fill='#8a5a36'/><circle cx='1010' cy='620' r='11'/><circle cx='1090' cy='620' r='11'/><ellipse cx='1050' cy='670' rx='40' ry='28' fill='#e9c9a4'/><ellipse cx='1050' cy='850' rx='150' ry='140' fill='#8a5a36'/></svg>"""
P={
'en1':(scene.format(sky='#bfe0f2',hill='#8cc27a'),"<div style='left:110px;top:120px;width:760px;font:700 60px/1.35 comic;color:#223'>The little bear looked up at the moon. It was round and bright, like a silver plate.</div><div style='left:110px;top:930px;width:1300px;font:700 60px/1.35 comic;color:#122'>“Good night, moon,” he whispered. Then he closed his eyes and fell asleep.</div><div style='left:780px;top:1130px;font:40px comic'>12</div>"),
'zh1':(scene.format(sky='#ffe3c2',hill='#9ecf8a'),"<div style='left:110px;top:120px;width:800px;font:64px/1.5 kuaile;color:#322'>小熊抬头看着月亮，轻轻地说：“晚安！”月亮又圆又亮，好像一个大盘子。</div><div style='left:110px;top:930px;width:1350px;font:64px/1.45 kuaile;color:#122'>小兔子慢慢长大了，它觉得很快乐。它们一起在草地上睡着了。</div><div style='left:780px;top:1130px;font:40px comic'>13</div>"),
'mix':(scene.format(sky='#2b3a67',hill='#40587c'),"<div style='left:110px;top:110px;width:800px;font:700 62px/1.3 baloo;color:#fff'>Where is my red hat? I cannot find it anywhere!</div><div style='left:110px;top:340px;width:780px;font:58px/1.45 kuaile;color:#ffe9a8'>我的红帽子在哪里？我到处都找不到！</div><div style='left:110px;top:950px;width:1300px;font:66px/1.3 patrick;color:#fff'>The duck looked under the bed. No hat there!</div>"),
}
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome');pg=await b.new_page(viewport={'width':1600,'height':1200})
        for k,(s,t) in P.items():
            open(f'{k}.html','w').write(f"<meta charset=utf8><style>{F}body{{margin:0}}div{{position:absolute}}</style>{s}{t}")
            await pg.goto(f'file:///home/user/test/{k}.html');await pg.evaluate('document.fonts.ready');await pg.wait_for_timeout(300);await pg.screenshot(path=f'{k}.png')
        await b.close()
asyncio.run(main())
import cv2,numpy as np
rng=np.random.default_rng(1)
def photo(k,name,ang=0,tilt=0,bright=1,blur=.8,curve=0):
    im=cv2.imread(f'{k}.png');h,w=im.shape[:2];W,H=1920,1440
    if curve:
        yy,xx=np.mgrid[0:h,0:w].astype('f');im=cv2.remap(im,xx,yy+curve*np.sin(np.pi*xx/w)-curve/2,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    s=1.02;q=np.array([[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]],'f')*s
    q[0,0]+=tilt;q[1,0]-=tilt
    a=np.radians(ang);R=np.array([[np.cos(a),-np.sin(a)],[np.sin(a),np.cos(a)]]);q=q@R.T+[W/2,H/2]
    M=cv2.getPerspectiveTransform(np.array([[0,0],[w,0],[w,h],[0,h]],'f'),q.astype('f'))
    o=cv2.warpPerspective(im,M,(W,H),borderValue=(96,120,150))
    g=np.linspace(1,.78,W)[None,:,None];o=np.clip(cv2.GaussianBlur(o,(0,0),blur)*g*bright+rng.normal(0,3+4*(bright<.6),o.shape),0,255).astype('u1')
    cv2.imwrite(f'ph_{name}.jpg',o,[1,88]);r=cv2.cvtColor(o,cv2.COLOR_BGR2RGBA);r.tofile(f'ph_{name}.rgba')
for k in P: photo(k,k)
photo('en1','en1_tilt',7,40,.9,1.1,18);photo('zh1','zh1_tilt',-6,40,.9,1.1,18);photo('en1','en1_dim',3,20,.35,1.3);photo('zh1','zh1_dim',3,20,.35,1.3)
