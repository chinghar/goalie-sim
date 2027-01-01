# The CC0 MakeHuman body as a young athlete, standing in the game's joints. Returns game-space vertices.
import numpy as np,gzip,json,os
from rigpose import *
FACE=[(f'eyes/{s}-eye-height{k}-incr',w) for s in 'lr' for k,w in((1,.3),(2,.55),(3,.3))]+[('head/head-square',.45),('nose/nose-scale-depth-decr',.35),('nose/nose-width2-incr',.2),('chin/chin-width-incr',.25),('chin/chin-prominent-incr',.2)]
# Other faces on the same head: how much of each of MakeHuman's three young men, and what is changed.
def both(k,w): return [(k.replace('*',s),w) for s in 'lr']
FACES=[
 (dict(african=1),[('chin/chin-width-incr',.2),('head/head-square',.2)]),
 (dict(asian=1),[('head/head-square',.35),('nose/nose-scale-depth-incr',.2)]),
 (dict(caucasian=.5,african=.5),[('nose/nose-hump-incr',.35),('chin/chin-height-incr',.35),('head/head-oval',.5),*both('cheek/*-cheek-bones-incr',.6)]),
 (dict(caucasian=1),[('nose/nose-hump-incr',.6),('nose/nose-width1-decr',.3),('chin/chin-triangle',.5),('head/head-rectangular',.5),('eyebrows/eyebrows-trans-down',.4),*both('cheek/*-cheek-volume-decr',.5)]),
 (dict(caucasian=.6,asian=.4),[('head/head-round',.6),('nose/nose-point-up',.4),('chin/chin-cleft-incr',.5),*both('cheek/*-cheek-volume-incr',.5)]),
]
def load(D,extra=FACE,race=dict(caucasian=1)):
    V=[];UV=[];F=[];FT=[];G=[];g=''
    for l in open(D+'/3dobjs/base.obj'):
        p=l.split()
        if not p: continue
        if p[0]=='v': V.append([float(x) for x in p[1:4]])
        elif p[0]=='vt': UV.append([float(x) for x in p[1:3]])
        elif p[0]=='g': g=p[1]
        elif p[0]=='f':
            a=[q.split('/') for q in p[1:]]; F.append([int(q[0])-1 for q in a]); FT.append([int(q[1])-1 for q in a]); G.append(g)
    V=np.array(V)
    def target(n,w):
        for l in gzip.open(f'{D}/targets/{n}.target.gz','rt'):
            p=l.split()
            if len(p)==4 and p[0][0]!='#': V[int(p[0])]+=w*np.array([float(x) for x in p[1:]])
    for n,w in (*((f'macrodetails/{r}-male-young',w) for r,w in race.items()),('macrodetails/universal-male-young-averagemuscle-averageweight',.45),('macrodetails/universal-male-young-maxmuscle-averageweight',.55),*extra): target(n,w)
    return V,np.array(UV),F,FT,G
def cube(V,F,G,n):
    return V[sorted({i for f,g in zip(F,G) if g=='joint-'+n for i in f})].mean(0)
def pose(V,F,G,D,q=STANCE):
    """Skin the T-pose body onto the game's joints."""
    FT10=.1*3.28084
    P=np.stack([V[:,2],V[:,1],-V[:,0]],1)*FT10 # game axes, feet
    c=lambda n:(lambda v:np.array([v[2],v[1],-v[0]])*FT10)(cube(V,F,G,n))
    J=joints(q); hipL,hipR=c('l-upper-leg'),c('r-upper-leg'); hip=(hipL+hipR)/2; sh=(c('l-shoulder')+c('r-shoulder'))/2
    H=np.c_[P,np.ones(len(P))]; out={}
    # Trunk: hips at the hip joint, shoulders at the shoulder joints, with a hunch between.
    t=(P[:,1]-hip[1])/(sh[1]-hip[1]); up=4.25-HIP_Y
    q=np.c_[P[:,0]-hip[0]+.3*np.clip(t,0,1.3)**1.5*1.0-(sh[0]-hip[0])*np.clip(t,0,1),t*up,P[:,2]*1.03,np.ones(len(P))]
    out['trunk']=(q@J['torso'].T)[:,:3]
    head=(c('l-eye')+c('r-eye'))/2; out['eye']=head
    # Head: eyes a little above the middle of the joint, as the old face had them.
    HS=.96; out['head']=((np.c_[(P-head)*HS+[.19,.0,0],np.ones(len(P))])@J['head'].T)[:,:3]
    def limb(a,b,name,length,width):
        d=b-a;L=np.linalg.norm(d); M=between(d/L,(0,-1,0))[:3,:3]
        q=(P-a)@M.T; q[:,1]*=length/L; q[:,[0,2]]*=width; out[name]=(np.c_[q,np.ones(len(q))]@J[name].T)[:,:3]
    for s in 'LR':
        l=s.lower(); S,E,W=c(l+'-shoulder'),c(l+'-elbow'),c(l+'-hand'); U,K,A=c(l+'-upper-leg'),c(l+'-knee'),c(l+'-ankle')
        limb(S,E,'upper'+s,UPPER,1);limb(E,W,'fore'+s,FORE-.2,1);limb(U,K,'thigh'+s,THIGH,.98);limb(K,A,'shin'+s,SHIN,.95)
        out['foot'+s]=(np.c_[P-A,np.ones(len(P))]@J['foot'+s].T)[:,:3]
    W=json.load(open(D+'/rigs/standard/weights.mixamo.json'))['weights']
    def key(b):
        b=b.split(':')[1]
        if b=='Head': return 'head'
        if b=='Neck': return 'neck'
        s='L' if b.startswith('Left') else 'R'; r=b[4:] if s=='L' else b[5:]
        if b.startswith(('Hips','Spine')) or r=='Shoulder': return 'trunk'
        return {'Arm':'upper','ForeArm':'fore','UpLeg':'thigh','Leg':'shin','Foot':'foot','ToeBase':'foot'}.get(r,'fore')+s
    ws={}
    for b,l in W.items():
        k=key(b); a=ws.setdefault(k,np.zeros(len(P)))
        for i,w in l: a[int(i)]+=w
    n=ws.pop('neck'); ws['head']+=n*.5; ws['trunk']+=n*.5
    tot=sum(ws.values()); tot[tot==0]=1
    res=sum(out[k]*(w/tot)[:,None] for k,w in ws.items())
    return res,{k:w/tot for k,w in ws.items()},J

def neckline(P,ws,J): # the skin that is kept, the head and the neck down into the collar, and where it goes: the base of the neck is drawn in to a round stem
    q=(P-J['torso'][:3,3])@J['torso'][:3,:3]; a=np.array((.13,1.65,0)); d=np.array((.358,.934,0)); h=(q-a)@d; ax=a+h[:,None]*d; c=q-ax; r=np.linalg.norm(c,axis=1)
    t=np.clip((ws['head']-.35)/.4,0,1); most=.2+.03*np.clip(1-h/.3,0,1); pull=np.where(r>most,most/np.maximum(r,1e-6),1)*(1-t)+t
    return (ws['head']>.12)|((r<.5)&(h>-.15)&(q[:,1]>1.45)),(ax+c*pull[:,None])@J['torso'][:3,:3].T+J['torso'][:3,3]
