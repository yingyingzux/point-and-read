import asyncio
from playwright.async_api import async_playwright
E1="The fox ran over the hill to see his friend the hen. She was sweeping the yard with a big old broom."
E2="Down in the pond the frogs began to sing. One small frog did not know the words, so she hummed along."
Z1="小熊早上起床，发现窗外下了好大的雪。他穿上靴子，跑到院子里堆雪人。"
Z2="小兔子正在厨房里烤饼干。香味飘出窗外，大家都忍不住流口水了。"
P={}
def cols(a,b,gap,fs,w,lang): return f'<div style="display:flex;gap:{gap}px;font-size:{fs}px"><div style="width:{w}px">{a}</div><div style="width:{w}px">{b}</div></div>'
P['en_wide']=cols(E1,E2,70,38,480,'en');P['en_narrow']=cols(E1,E2,34,38,480,'en');P['en_tight']=cols(E1,E2,24,34,480,'en')
P['zh_wide']=cols(Z1,Z2,70,42,470,'zh');P['zh_narrow']=cols(Z1,Z2,40,42,470,'zh')
P['bi']=cols(E1,Z1,40,38,480,'en')
P['three']='<div style="display:flex;gap:40px;font-size:30px">'+''.join(f'<div style="width:330px">{t}</div>' for t in(E1,E2,E1.replace('fox','cat')))+'</div>'
P['words']='<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:70px 40px;font-size:44px">'+''.join(f'<div>{t}</div>' for t in 'apple banana cherry grape orange lemon melon peach'.split())+'</div>'
P['zhwords']='<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:70px 60px;font-size:44px">'+''.join(f'<div>{t}</div>' for t in '苹果 香蕉 樱桃 葡萄 橘子 柠檬 西瓜 桃子 草莓 菠萝'.split())+'</div>'
P['capt']='<div style="font-size:26px;display:flex;justify-content:space-between"><i>Felis catus</i><i>Family of cats</i></div><div style="font-size:30px">The house cat sleeps for most of the day and hunts at night. It can see in very dim light.</div>'
P['uneven']=cols(E1,'A frog sat on a log.',40,38,480,'en')
P['one']=f'<div style="font-size:40px">{E1} {E2}</div>'
P['just']=f'<div style="font-size:44px;text-align:justify;width:800px">{E1} {E2}</div>'
P['poem']='<div style="font-size:42px">Little Bear<br>went out to play<br>in the snow one day.<br><br>He made a ball<br>and he made it roll.</div>'
P['title']='<div style="font-size:40px">Little Bear<br>Went to the River to look for a fish</div>'
P['speech']=f'<div style="font-size:36px;display:flex;justify-content:space-between"><div style="width:380px">“Where are you going?” asked the owl.</div><div style="width:420px">“I am going home,” said the little mouse.</div></div>'
async def m():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome');g=await b.new_page(viewport={'width':1280,'height':960})
        for k,h in P.items():
            for n,t in {'flat':'none','tilt':'rotate(4deg) scale(.95)','persp':'perspective(1500px) rotateX(18deg) rotateZ(-5deg) scale(.95)'}.items():
                await g.set_content(f'<body style="margin:0;background:#c9c2b4;overflow:hidden"><div style="position:absolute;inset:60px 90px;padding:120px 40px;background:#fffdf6;font-family:Georgia,\'Noto Sans SC\',\'Noto Sans CJK SC\',sans-serif;line-height:1.45;transform:{t}">{h}</div>');await g.screenshot(path=f'p_{k}_{n}.png')
        await b.close()
asyncio.run(m())
