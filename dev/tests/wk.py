import json,urllib.request as u,time,base64,sys
P='http://127.0.0.1:4455'
def r(m,p,b=None):
    q=u.Request(P+p,method=m,data=json.dumps(b).encode() if b is not None else None,headers={'Content-Type':'application/json'})
    try: return json.load(u.urlopen(q,timeout=100))['value']
    except u.HTTPError as e: print(e.read()[:400]); raise
s=r('POST','/session',{'capabilities':{'alwaysMatch':{'webkitgtk:browserOptions':{'binary':'/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser','args':['--automation']}}}})['sessionId'];S='/session/'+s
js=lambda c:r('POST',S+'/execute/sync',{'script':c,'args':[]})
r('POST',S+'/url',{'url':sys.argv[1]});print(js('return navigator.userAgent+" iso "+crossOriginIsolated+" gpu "+!!navigator.gpu'))
if sys.argv[2]=='sample':
    for q in ['en','zh']:
        js(f"page=null;document.querySelector('[data-page*=page-{q}]').click()");t=time.time()
        while time.time()-t<60:
            time.sleep(1);st=js("return [document.getElementById('status').textContent,page&&page.sentences.map(s=>[s.text,!!s.audio,s.bad,s.audio&&s.audio.ms,s.audio&&s.audio.sec])]")
            if st[1] and all(x[1] or x[2] for x in st[1]): break
        print(json.dumps(st,ensure_ascii=False))
    js("document.querySelector('#found button').click()");time.sleep(1)
else:
    js("document.getElementById('speed').click()");t=time.time()
    while time.time()-t<100 and js("return document.getElementById('speed').disabled"): time.sleep(2)
    print(js("return document.getElementById('times').innerText"))
open('/home/user/test/wk.png','wb').write(base64.b64decode(r('GET',S+'/screenshot')))
print(js("return document.getElementById('results').value"));r('DELETE',S)
