import onnx,numpy as np,sys
from onnx import numpy_helper as nh,helper
def conv(a,b):
    m=onnx.load(a);g=m.graph;new=[];casts=[]
    for t in g.initializer:
        if t.data_type==1 and np.prod(t.dims)>=1024:
            x=nh.to_array(t);f=nh.from_array(np.clip(x,-65504,65504).astype('f2'),t.name+'_f16');new.append(f)
            casts.append(helper.make_node('Cast',[t.name+'_f16'],[t.name],to=1,name='up_'+t.name))
        else:new.append(t)
    # big Constant nodes too
    for n in g.node:
        if n.op_type=='Constant' and n.attribute[0].name=='value' and n.attribute[0].t.data_type==1 and np.prod(n.attribute[0].t.dims)>=1024:
            x=nh.to_array(n.attribute[0].t);o=n.output[0];new.append(nh.from_array(x.astype('f2'),o+'_f16'));casts.append(helper.make_node('Cast',[o+'_f16'],[o],to=1));n.op_type='Identity';n.output[0]=o+'_unused';n.input.append(o+'_f16');del n.attribute[:]
    names={i.name for i in new}
    keep=[i for i in g.input if i.name not in {c.output[0] for c in casts}];del g.input[:];g.input.extend(keep)
    del g.initializer[:];g.initializer.extend(new);nodes=casts+list(g.node);del g.node[:];g.node.extend(nodes)
    onnx.save(m,b)
T='dl/tts/';O='app/models/'
conv(T+'matcha-icefall-zh-en/model-steps-3.onnx',O+'duo.onnx')
conv(T+'vocos-16khz-univ.onnx',O+'voc16.onnx')
conv(T+'matcha-icefall-zh-baker/model-steps-3.onnx',O+'baker.onnx')
conv(T+'vocos-22khz-univ.onnx',O+'voc22.onnx')
conv(T+'vits-piper-en_US-amy-medium/en_US-amy-medium.onnx',O+'amy.onnx')
