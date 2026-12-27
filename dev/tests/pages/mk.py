# Made-up picture book pages with known sentences, photographed under several conditions, with a pointing hand pasted in.
import asyncio,json,sys,os,numpy as np,cv2
from concurrent.futures import ProcessPoolExecutor
from playwright.async_api import async_playwright
sys.path.insert(0,'/home/user/test')
FD='file:///home/user/test/fonts/%s/package/files/%s'
F="".join(f"@font-face{{font-family:'{n}';src:url('{FD%(p,f)}')}}" for n,p,f in [('kuaile','zcool-kuaile','zcool-kuaile-chinese-simplified-400-normal.woff2'),('xiaowei','zcool-xiaowei','zcool-xiaowei-chinese-simplified-400-normal.woff2'),('comic','comic-neue','comic-neue-latin-700-normal.woff2'),('baloo','baloo-2','baloo-2-latin-700-normal.woff2'),('patrick','patrick-hand','patrick-hand-latin-400-normal.woff2')])
def art(sky,hill,c,seed):
    r=np.random.default_rng(seed);x=int(r.integers(950,1250));s=f"<svg viewBox='0 0 1600 1200' style='position:absolute;inset:0'><rect width='1600' height='1200' fill='{sky}'/><path d='M0 780 Q400 {640+int(r.integers(0,120))} 800 780 T1600 740 V1200 H0Z' fill='{hill}'/>"
    for i in range(9): s+=f"<circle cx='{int(r.integers(900,1580))}' cy='{int(r.integers(30,760))}' r='{int(r.integers(8,60))}' fill='{c}' opacity='.45'/>"
    s+=f"<ellipse cx='{x}' cy='640' rx='130' ry='150' fill='{c}'/><circle cx='{x}' cy='450' r='95' fill='{c}'/><circle cx='{x-35}' cy='440' r='11'/><circle cx='{x+35}' cy='440' r='11'/></svg>"
    return s
# page: art, then blocks (x,y,width,css,[sentences]) ; not-to-be-read bits (page numbers) have no sentences
B={
'a1':(('#cfe8f5','#8cc27a','#d98a4a',1),[(110,110,780,'700 58px/1.35 comic;color:#223',['Mia had a tiny red boat.','It was her favorite toy in the whole world.']),(110,850,1380,'700 58px/1.35 comic;color:#122',['One windy day, the boat floated away!','“Come back, little boat!” she called.'])],'7'),
'a2':(('#fbe3ef','#f2b8a0','#7a5aa8',2),[(100,100,800,'700 62px/1.3 baloo;color:#4a1f5c',['Who took my cookies?','Was it you, Mr. Fox?']),(100,860,1400,'48px/1.4 patrick;color:#222',['“Not me,” said the fox, but there were crumbs on his nose.','Everybody laughed.'])],'8'),
'a3':(('#1f2c54','#33466e','#e0c050',3),[(110,120,800,'700 60px/1.35 baloo;color:#fff',['The stars came out one by one.','Goodnight, sleepy owl.']),(110,870,1380,'52px/1.4 patrick;color:#ffe9a8',['Tomorrow we will fly over the river and far beyond the hills.'])],'19'),
'a4':(('#fffdf5','#fffdf5','#6fb7a8',4),[(120,110,1000,'40px/1.5 Liberation Serif;color:#111',['Ben counted three ducks, two frogs, and a very grumpy turtle.','He wrote it all down in his notebook.']),(120,860,1300,'40px/1.5 Liberation Serif;color:#111',['“What are you doing?” asked Grandma.','Ben smiled.','“I am making a map of the pond.”'])],'21'),
'c1':(('#ffe3c2','#9ecf8a','#8a5a36',5),[(110,110,800,'62px/1.5 kuaile;color:#322',['小猴子爬上了大树。','它看见远处有一座长长的桥。']),(110,850,1380,'62px/1.45 kuaile;color:#122',['“快来看呀！”它高兴地大喊。','朋友们都跑过来了。'])],'5'),
'c2':(('#d6ecf7','#b5d99c','#e07a7a',6),[(110,120,820,'56px/1.55 xiaowei;color:#222',['春天来了，花园里开满了花。','蝴蝶在花丛中飞来飞去。']),(110,860,1380,'56px/1.5 xiaowei;color:#222',['小红问妈妈：“花儿为什么这样香？”','妈妈笑着没有回答。'])],'6'),
'c3':(('#fffaf0','#fffaf0','#6a9fd8',7),[(120,110,820,'46px/1.6 Noto Serif CJK SC;color:#111',['从前，有一只小乌龟，它总是走得很慢。','可是它从来不放弃。']),(120,870,1350,'46px/1.6 Noto Sans CJK SC;color:#111',['大家都睡觉了，小乌龟还在一步一步往前走。'])],'14'),
'c4':(('#243a5e','#2f5470','#f2c14e',8),[(110,120,800,'60px/1.5 kuaile;color:#fff',['月亮出来了，星星也出来了。','晚安，小熊。']),(110,870,1380,'60px/1.45 kuaile;color:#ffe9a8',['明天我们再一起去河边玩吧！'])],'30'),
'm1':(('#e8f3d6','#a9cf8f','#c96f4a',9),[(110,100,820,'700 56px/1.3 comic;color:#222',['Can you hear the rain?','It goes drip, drop, drip.']),(110,330,820,'54px/1.45 kuaile;color:#4a2b12',['你听见下雨了吗？','滴答，滴答，滴答。']),(110,900,1380,'700 54px/1.3 baloo;color:#123',['Let’s jump in the puddles together!'])],'3'),
'm2':(('#fff1c9','#f3c98b','#5b8f6b',10),[(110,110,820,'56px/1.5 xiaowei;color:#322',['小猫钓到了一条大鱼。','它把鱼分给了大家。']),(110,870,1380,'50px/1.35 patrick;color:#222',['The little cat caught a big fish.','She shared it with all of her friends.'])],'4'),
}
async def render():
    out={}
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome');pg=await b.new_page(viewport={'width':1600,'height':1200})
        for k,(a,bl,num) in B.items():
            h=f"<meta charset=utf8><style>{F}body{{margin:0}}div{{position:absolute}}</style>"+art(*a)
            for x,y,w,css,ss in bl: h+=f"<div style='left:{x}px;top:{y}px;width:{w}px;font:{css}'>"+('' if ord(ss[0][-2])>9999 else ' ').join(f'<span>{s}</span>' for s in ss)+'</div>'
            h+=f"<div style='left:780px;top:1130px;font:34px comic'>{num}</div>"
            open(k+'.html','w').write(h);await pg.goto(f'file:///home/user/bench/{k}.html');await pg.evaluate('document.fonts.ready');await pg.wait_for_timeout(200);await pg.screenshot(path=k+'.png')
            out[k]=await pg.evaluate("[...document.querySelectorAll('span')].map(e=>({t:e.textContent,r:[...e.getClientRects()].map(r=>[r.x,r.y,r.width,r.height])}))")
        await b.close()
    return out
C={'flat':dict(),'tilt':dict(ang=8,tilt=70,curve=22,bright=.9,blur=1.1),'dim':dict(ang=-3,tilt=20,bright=.33,blur=1.3),'small':dict(ang=2,hand=.55),'cover':dict(ang=-2,cover=1),'far':dict(ang=4,tilt=30,scale=.72,hand=.6)}
def photo(a):
    k,c,sents,i=a;import hand;o=C[c];rng=np.random.default_rng(i);im=cv2.imread(k+'.png');h,w=im.shape[:2];W,H=1920,1440;cu=o.get('curve',0);ang=o.get('ang',0)*(1 if i%2 else -1)
    if cu:
        yy,xx=np.mgrid[0:h,0:w].astype('f');im=cv2.remap(im,xx,yy+cu*np.sin(np.pi*xx/w)-cu/2,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    q=np.array([[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]],'f')*1.02*o.get('scale',1);t=o.get('tilt',0);q[0,0]+=t;q[1,0]-=t
    r=np.radians(ang);q=q@np.array([[np.cos(r),-np.sin(r)],[np.sin(r),np.cos(r)]]).T+[W/2,H/2];M=cv2.getPerspectiveTransform(np.array([[0,0],[w,0],[w,h],[0,h]],'f'),q.astype('f'))
    base=cv2.warpPerspective(im,M,(W,H),borderValue=(96,120,150))
    def finish(x):
        x=cv2.GaussianBlur(x,(0,0),o.get('blur',.8)).astype('f4')*np.linspace(1,.8,W)[None,:,None]*o.get('bright',1)+rng.normal(0,3+4*(o.get('bright',1)<.6),x.shape);return np.clip(x,0,255).astype('u1')
    s=o.get('hand',.85)
    def put(x,y):
        hh=cv2.resize(hand.h,None,fx=s,fy=s,interpolation=cv2.INTER_AREA);m=cv2.resize(hand.m,(hh.shape[1],hh.shape[0]))[...,None];x0,y0=int(x-hand.tipx*s),int(y-hand.tipy*s);O=base.copy();a0,b0=max(0,x0),max(0,y0);a1,b1=min(W,x0+hh.shape[1]),min(H,y0+hh.shape[0])
        R=(slice(b0-y0,b1-y0),slice(a0-x0,a1-x0));O[b0:b1,a0:a1]=(O[b0:b1,a0:a1]*(1-m[R])+hh[R]*m[R]);return O
    n=f'{k}_{c}';cv2.imwrite(n+'_p.jpg',finish(base),[1,88]);pts=[]
    if o.get('cover'): cv2.imwrite(n+'_c.jpg',finish(put(620,330)),[1,88])
    for j,s_ in enumerate(sents):
        x,y,ww,hh=s_['r'][int(rng.integers(len(s_['r'])))];X=x+ww*rng.uniform(.25,.75);Y=y+hh*.86;Y+=cu*(.5-np.sin(np.pi*X/w)) if cu else 0
        v=M@[X,Y,1];pts.append([float(v[0]/v[2]),float(v[1]/v[2])]);cv2.imwrite(f'{n}_{j}.jpg',finish(put(v[0]/v[2],v[1]/v[2])),[1,88])
    return n,pts
if __name__=='__main__':
    S=asyncio.run(render());json.dump(S,open('truth.json','w'),ensure_ascii=False)
    with ProcessPoolExecutor(4) as e: json.dump(dict(e.map(photo,[(k,c,S[k],i) for i,k in enumerate(S) for c in C])),open('tips.json','w'))
