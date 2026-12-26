import cv2,numpy as np,sys,subprocess
sys.path.insert(0,'/home/user/test');import hand
rng=np.random.default_rng(7)
def pad(a):
    W,H=1080,1440;a=a[60:1380,140:1780];s=W/a.shape[1];b=cv2.resize(a,None,fx=s,fy=s,interpolation=cv2.INTER_AREA);o=np.full((H,W,3),90,'u1');y=(H-b.shape[0])//2;o[y:y+b.shape[0]]=b;return o
A=pad(cv2.imread('/home/user/test/ph_py1.jpg'));B=pad(cv2.imread('/home/user/test/ph_py2.jpg'));F=[]
def add(im,n,pt=None,pt2=None,jolt=0):
    for i in range(n):
        b=im
        if pt: q=pt if not pt2 else (pt[0]+(pt2[0]-pt[0])*i//n,pt[1]+(pt2[1]-pt[1])*i//n);b=hand.put(im,*q)
        F.append((b,jolt*np.sin(np.pi*i/n)))
Y=lambda y:int(y)
add(A,75);add(A,6,(500,1430),(300,1050));add(A,45,(300,1015));add(A,6,(300,1015),(500,1430))
add(A,12,jolt=.35);add(A,45);add(A,6,(500,1430),(250,600));add(A,45,(250,570));add(A,6,(250,570),(500,1430));add(A,8)
add(B,80);add(B,6,(500,1430),(300,760));add(B,45,(300,725));add(B,6,(300,725),(500,1430));add(B,10)
cv2.imwrite('/tmp/A.jpg',hand.put(A,300,1015));cv2.imwrite('/tmp/A2.jpg',hand.put(A,250,570));cv2.imwrite('/tmp/B.jpg',hand.put(B,300,725))
p=subprocess.Popen('ffmpeg -y -v error -f rawvideo -pix_fmt bgr24 -s 1080x1440 -r 15 -i - -c:v mjpeg -q:v 4 /home/user/test/shake2.mjpeg'.split(),stdin=subprocess.PIPE)
ph=rng.uniform(0,6,(8,4));fr=np.array([.4,.9,2.1,4.5])*rng.uniform(.8,1.2,(8,4));amp=[1,.6,.35,.18]
k=lambda j,A,t:sum(amp[c]*A*np.sin(2*np.pi*fr[j,c]*t+ph[j,c]) for c in range(4))
for i,(a,j) in enumerate(F): # strong sway plus tremor, with real motion blur over a 1/30 s exposure
    acc=None
    for q in range(3):
        t=i/15+q/90;M=np.vstack([cv2.getRotationMatrix2D((540,720),k(0,1.6,t),1+k(1,.025,t)),[0,0,1]]);M[0,2]+=k(2,28,t)+j*1080;M[1,2]+=k(3,28,t);P=np.eye(3);P[2,0]=k(4,2e-5,t);P[2,1]=k(5,2e-5,t)
        w=cv2.warpPerspective(a,P@M,(1080,1440),borderMode=cv2.BORDER_REPLICATE).astype('u2');acc=w if acc is None else acc+w
    p.stdin.write((acc//3).astype('u1').tobytes())
p.stdin.close();p.wait();print(len(F)/15)
