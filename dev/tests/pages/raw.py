import cv2,sys
for f in sys.argv[1:]:
    cv2.cvtColor(cv2.imread(f'/home/user/bench/{f}.jpg'),cv2.COLOR_BGR2RGBA).tofile(f'/home/user/test/ph_b_{f}.rgba')
