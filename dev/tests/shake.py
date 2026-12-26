import cv2,numpy as np,sys
sys.path.insert(0,'/home/user/test');import hand
rng=np.random.default_rng(5);sea=cv2.imread('/home/user/test/ph_sea.jpg')
def pad(a): # portrait frame with room around for shaking
    W,H=1080,1440;s=min(W/a.shape[1],H/a.shape[0]);b=cv2.resize(a,None,fx=s,fy=s,interpolation=cv2.INTER_AREA);o=np.full((H,W,3),90,'u1');y=(H-b.shape[0])//2;x=(W-b.shape[1])//2;o[y:y+b.shape[0],x:x+b.shape[1]]=b;return o
en=pad(cv2.imread('/home/user/test/ph_en1.jpg'));zh=pad(cv2.imread('/home/user/test/ph_zh1.jpg'))
F=[];
def add(im,n,pt=None,pt2=None):
    for i in range(n):
        b=im
        if pt: q=pt if not pt2 else (pt[0]+(pt2[0]-pt[0])*i//n,pt[1]+(pt2[1]-pt[1])*i//n);b=hand.put(im,*q)
        F.append(b)
add(sea,90);add(sea,8,(560,1430),(560,1010));add(sea,40,(560,1030));add(sea,6,(560,1010),(640,740));add(sea,36,(640,730));add(sea,8,(640,740),(640,1430))
add(sea,15);add(en,70);add(en,6,(400,1430),(330,560));add(en,40,(330,520));add(en,10);add(zh,80)
w=cv2.VideoWriter('/tmp/sh.avi',cv2.VideoWriter_fourcc(*'MJPG'),15,(810,1080));t=np.arange(len(F))/15;ph=rng.uniform(0,6,(8,3));fr=rng.uniform(.3,1.6,(8,3))
for i,a in enumerate(F): # hand tremor: slow sway of about 2 percent plus shake
    h,W=a.shape[:2];k=lambda j,A:sum(A/(c+1)*np.sin(2*np.pi*fr[j,c]*t[i]+ph[j,c]) for c in range(3))
    ang=k(0,1.0);sc=1.0+k(1,.012);tx,ty=k(2,.012*W),k(3,.012*W);M=np.vstack([cv2.getRotationMatrix2D((W/2,h/2),ang,sc),[0,0,1]]);M[0,2]+=tx;M[1,2]+=ty;P=np.eye(3);P[2,0]=k(4,1e-5);P[2,1]=k(5,1e-5)
    w.write(cv2.resize(cv2.warpPerspective(a,P@M,(W,h),borderMode=cv2.BORDER_REPLICATE),(810,1080),interpolation=cv2.INTER_AREA))
w.release();print(len(F)/15)
