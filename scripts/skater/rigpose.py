# Joint frames of the game's skater (rig.ts), in the pose the model is built in. Game axes: X forward, Y up, Z right; feet.
import numpy as np
HIP_Y,HIP_Z,THIGH,SHIN,UPPER,FORE=2.6,.35,1.25,.95,.78,.76
def R(ax,a):
    c,s=np.cos(a),np.sin(a); m=np.eye(4)
    i,j=[(1,2),(2,0),(0,1)]['xyz'.index(ax)]
    m[i,i]=m[j,j]=c; m[i,j]=-s; m[j,i]=s
    return m
def T(x,y,z): m=np.eye(4); m[:3,3]=(x,y,z); return m
def between(a,b): # shortest rotation, as setFromUnitVectors
    a=np.asarray(a,float);b=np.asarray(b,float);a/=np.linalg.norm(a);b/=np.linalg.norm(b)
    v=np.cross(a,b);c=a@b;K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]])
    m=np.eye(4);m[:3,:3]=np.eye(3)+K+K@K/(1+c);return m
# lean, hip, knee, ankle, legs apart, arm and forearm directions in the chest's frame (right side)
STANCE=dict(lean=.3,flex=.5,knee=.85,ankle=.4,abd=.12,arm=(.42,-.72,.52),fore=(.86,-.42,-.1))
STRAIGHT=dict(lean=.06,flex=.1,knee=.16,ankle=.08,abd=.15,arm=(.12,-.74,.66),fore=(.3,-.74,.58)) # clothes are cut in this pose
def between_poses(t): return {k:tuple(np.array(a)*(1-t)+np.array(STANCE[k])*t) if isinstance(a,tuple) else a*(1-t)+STANCE[k]*t for k,a in STRAIGHT.items()}
def joints(q=STANCE):
    J={}
    pel=T(0,HIP_Y,0); tor=pel@R('z',-q['lean']); J['torso']=tor
    J['chest']=tor@T(.1,3.55-HIP_Y,0)@R('z',-.2)
    J['head']=tor@T(.4,4.85-HIP_Y,0)@R('z',q['lean']*.78)
    for s,n in((-1,'L'),(1,'R')):
        u=np.array(q['arm'])*(1,1,s);f=np.array(q['fore'])*(1,1,s)
        sh=tor@T(.3,4.25-HIP_Y,.62*s)@between((0,-1,0),u); J['upper'+n]=sh
        d=between((0,-1,0),u)[:3,:3].T@(f/np.linalg.norm(f))
        el=sh@T(0,-UPPER,0)@between((0,-1,0),d); J['fore'+n]=el; J['hand'+n]=el@T(0,-FORE,0)
        hip=pel@T(0,0,s*HIP_Z)@R('x',-s*q['abd'])@R('z',q['flex']); J['thigh'+n]=hip
        kn=hip@T(0,-THIGH,0)@R('z',-q['knee']); J['shin'+n]=kn; J['foot'+n]=kn@T(0,-SHIN,0)@R('z',q['ankle'])
    return J
BONES=['torso','chest','head','upperL','foreL','handL','upperR','foreR','handR','thighL','shinL','footL','thighR','shinR','footR']
