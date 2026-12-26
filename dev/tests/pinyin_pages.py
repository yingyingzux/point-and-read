import re
src=open('mk.py').read()
head=src.split("P={")[0]; tail=src.split("async def main")[1]
tail=tail.split("for k in P: photo(k,k)")[0]
def ruby(s,fs,ps,lh=1.9,font='kuaile'):
    from pypinyin import pinyin,Style
    out='';
    toks=pinyin(s,style=Style.TONE,errors=lambda x:list(x))
    for c,p in zip(s,toks):
        out+=f"<ruby>{c}<rt style='font:{ps}px DejaVu Sans'>{p[0] if p[0]!=c else ''}</rt></ruby>" if '\u4e00'<=c<='\u9fff' else c
    return out
P={}
g=dict(P=P)
code=head+"P=__P\n"
import builtins
exec(head,globals())
P.update({
'py1':(scene.format(sky='#ffe3c2',hill='#9ecf8a'),f"<div style='left:110px;top:90px;width:820px;font:64px/2 kuaile;color:#322;letter-spacing:.35em'>{ruby('小熊抬头看着月亮，轻轻地说：“晚安！”',64,26)}</div><div style='left:110px;top:900px;width:1380px;font:64px/2 kuaile;color:#122;letter-spacing:.35em'>{ruby('小兔子慢慢长大了，它觉得很快乐。它们一起在草地上睡着了。',64,26)}</div>"),
'py2':(scene.format(sky='#fff',hill='#cfe8c4'),f"<div style='left:110px;top:60px;width:850px;font:56px/2.1 Noto Sans CJK SC;color:#322'>{ruby('我的红帽子在哪里？我到处都找不到！',56,30)}</div><div style='left:110px;top:420px;width:640px;font:700 50px/1.3 comic;color:#322'>Where is my red hat? I cannot find it!</div><div style='left:110px;top:930px;width:1380px;font:56px/2.1 Noto Sans CJK SC;color:#122'>{ruby('小鸭子看了看床底下。没有帽子！',56,30)}</div><div style='left:110px;top:1080px;width:1300px;font:700 50px/1.3 comic;color:#122'>The duck looked under the bed. No hat there!</div>"),
'py3':(scene.format(sky='#e8f4ff',hill='#cfe8c4'),"<div style='left:110px;top:80px;font:34px DejaVu Sans'>xiǎo xióng shuì zháo le , yuè liang chū lái le 。</div><div style='left:110px;top:130px;font:64px Noto Sans CJK SC'>小熊睡着了，月亮出来了。</div><div style='left:110px;top:260px;font:34px DejaVu Sans'>wǎn ān</div><div style='left:110px;top:310px;font:64px Noto Sans CJK SC'>晚安！</div><div style='left:110px;top:950px;font:700 54px comic'>Can you see the moon?</div>"),
})
exec("async def main"+tail)
for k in P: photo(k,k); 
photo('py1','py1_tilt',5,40,.9,1.1,18);photo('py2','py2_soft',-4,20,.8,2.2,10)
