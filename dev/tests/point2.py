# A real photo page (from a recording) with a small sway and a pointing finger pasted in
import cv2,numpy as np,sys,subprocess
sys.path.insert(0,'/home/user/test');import hand
A=cv2.cvtColor(np.fromfile('/home/user/test/ph_v17.rgba','u1').reshape(1440,1080,4),cv2.COLOR_RGBA2BGR);F=[A]*150
for (x,y) in [(560,800),(840,1035)]: F+=[hand.put(A,x,1400-(1400-y)*i//8) for i in range(8)]+[hand.put(A,x,y)]*75+[hand.put(A,x,y+(1400-y)*i//8) for i in range(8)]+[A]*30
p=subprocess.Popen('ffmpeg -y -v error -f rawvideo -pix_fmt bgr24 -s 1080x1440 -r 30 -i - -pix_fmt yuvj420p -c:v mjpeg -q:v 4 /home/user/test/point2.mjpeg'.split(),stdin=subprocess.PIPE)
for i,a in enumerate(F):
    t=i/30;M=cv2.getRotationMatrix2D((540,720),1.2*np.sin(2*t),1+.015*np.sin(1.3*t));M[0,2]+=14*np.sin(2.7*t);M[1,2]+=14*np.sin(1.9*t);p.stdin.write(cv2.warpAffine(a,M,(1080,1440),borderMode=cv2.BORDER_REPLICATE).tobytes())
p.stdin.close();p.wait();print(len(F)/30)
