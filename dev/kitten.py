# Prepares the English voice: weights stored at half precision (half the download), and only the one voice that is used.
import onnx,numpy as np
from onnx import numpy_helper as H,helper as h,TensorProto as P
D='/home/user/dl/tts/kitten-nano-en-v0_8-fp32/';O='/home/user/app/models/'
m=onnx.load(D+'model.fp32.onnx');keep=[];casts=[];n=0
for t in m.graph.initializer:
    if t.data_type==P.FLOAT and np.prod(t.dims)>=256:
        a=H.to_array(t);assert abs(a).max()<65000,t.name
        keep.append(H.from_array(a.astype(np.float16),t.name+'_h'));casts.append(h.make_node('Cast',[t.name+'_h'],[t.name],name='c_'+str(n),to=P.FLOAT));n+=1
    else: keep.append(t)
del m.graph.initializer[:];m.graph.initializer.extend(keep);nodes=casts+list(m.graph.node);del m.graph.node[:];m.graph.node.extend(nodes)
onnx.save(m,O+'kit.onnx');open(O+'kit.bin','wb').write(open(D+'voices.bin','rb').read()[5*409600:6*409600]);open(O+'kit.txt','wb').write(open(D+'tokens.txt','rb').read());print(n)
