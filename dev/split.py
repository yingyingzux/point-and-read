import os,json,shutil
S='/home/user/app/models/';H='/home/user/dl/tts/kokoro-int8-multi-lang-v1_1/';D='/home/user/site/';shutil.rmtree(D,ignore_errors=True);shutil.copytree('/home/user/app',D,ignore=lambda d,n:['models'] if d=='/home/user/app' else []);os.makedirs(D+'models');M={}
def put(name,b):
    P=20_000_000;ps=[]
    for i in range(0,len(b),P):
        f=f'models/{name.replace(".","_")}-{i//P}.bin';open(D+f,'wb').write(b[i:i+P]);ps.append(f)
    M[name]={'size':len(b),'parts':ps}
for f in sorted(os.listdir(S)): put(f,open(S+f,'rb').read())
json.dump(M,open(D+'models/manifest.json','w'),indent=0)
