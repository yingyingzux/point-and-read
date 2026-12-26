import cv2,numpy as np
pg=cv2.imread('/home/user/test/ph_en1.jpg');zh=cv2.imread('/home/user/test/ph_zh1.jpg')
h=cv2.imread('/home/user/test/hands/pointing_up.jpg');hsv=cv2.cvtColor(h,cv2.COLOR_BGR2YCrCb)
m=((hsv[...,1]>138)&(hsv[...,1]<180)&(hsv[...,2]<125)).astype('u1')*255
m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((9,9)));n,l,s,_=cv2.connectedComponentsWithStats(m);m=(l==1+s[1:,4].argmax()).astype('u1')*255
f=2.0;h=cv2.resize(h,None,fx=f,fy=f,interpolation=cv2.INTER_CUBIC);m=cv2.GaussianBlur(cv2.resize(m,(h.shape[1],h.shape[0])),(0,0),2)[...,None]/255.
tipx,tipy=int(172*f),int(66*f)
def put(b,x,y):
    o=b.copy();x0,y0=x-tipx,y-tipy;H,W=o.shape[:2];a0,b0=max(0,x0),max(0,y0);a1,b1=min(W,x0+h.shape[1]),min(H,y0+h.shape[0])
    if a1<=a0 or b1<=b0:return o
    r=(slice(b0-y0,b1-y0),slice(a0-x0,a1-x0));o[b0:b1,a0:a1]=(o[b0:b1,a0:a1]*(1-m[r])+h[r]*m[r]).astype('u1');return o
cv2.imwrite('/home/user/test/hand_en.jpg',put(pg,560,330))
if __name__=='__main__':
    w=cv2.VideoWriter('/home/user/test/cam.avi',cv2.VideoWriter_fourcc(*'MJPG'),10,(1280,960))
    def add(im,n):
        im=cv2.resize(im,(1280,960),interpolation=cv2.INTER_AREA)
        for _ in range(n): w.write(im)
    add(pg,100)                                   # 10 s still page
    P=[(560,330),(760,430)]                       # rest under sentence 1, then sentence 2
    for i in range(6): add(put(pg,560,1300-i*190),1)
    add(put(pg,*P[0]),35)
    for i in range(5): add(put(pg,560+i*50,330+i*25),1)
    add(put(pg,760,520),35)
    for i in range(6): add(put(pg,760,520+i*180),1)
    add(pg,10);add(zh,80)
    w.release()
