# Is the website complete and right? Compares every file it serves with the fingerprints in its own sw.js, and its version with the folder given.
# usage: live.py https://x.yingyingz.com/point-and-read/ [docs folder]
import sys,re,json,hashlib,subprocess
U=sys.argv[1];get=lambda p:subprocess.run(['curl','-sf','--compressed','-m','120',U+p],capture_output=True).stdout
s=get('sw.js').decode();m=re.search(r"const V = '(\d+)', FILES = (\{.*?\}), LATER = (\[.*?\]), MODELS = (\{.*\});",s)
if not m: sys.exit('version 21 or older is live')
F=json.loads(m[2]);[F.update(x) for x in json.loads(m[4]).values()];bad=[p for p,h in F.items() if hashlib.sha256(get('' if p=='./' else p)).hexdigest()[:20]!=h]
print('live version',m[1],'|',len(F),'files |','WRONG: '+str(bad) if bad else 'all right')
if len(sys.argv)>2: print('same as the folder' if open(sys.argv[2]+'/sw.js').read()==s else 'NOT the version in the folder')
