# The game-size skater as plain arrays: near and far meshes, joint weights, and where each point sits on the clothes.
import sys,os,numpy as np; sys.path.insert(0,os.path.dirname(__file__)); D=sys.argv[-1]
import bpy; from body import *; from mathutils.kdtree import KDTree
OUT=os.path.dirname(__file__)+'/out'; bpy.ops.wm.open_mainfile(filepath=OUT+'/low.blend'); O=bpy.data.objects
V,UV,F,FT,G=load(D); P,ws,J=pose(V,F,G,D); J0=joints(STRAIGHT); inv=np.linalg.inv
at=lambda M,v:v@M[:3,:3].T+M[:3,3]
KEYS=sorted(ws); WB=np.stack([ws[k] for k in KEYS],1); used=sorted({i for f,g in zip(F,G) if g=='body' for i in f}); kd=KDTree(len(used)); [kd.insert(P[i],i) for i in used]; kd.balance()
BI={b:i for i,b in enumerate(BONES)}; sm=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def soft(v,F,it):
    w=np.array([WB[kd.find(p)[1]] for p in v]); e=np.array([(f[i],f[(i+1)%3]) for f in F for i in range(3)]); deg=np.bincount(e.ravel(),minlength=len(v))[:,None]
    for _ in range(it): a=np.zeros_like(w); np.add.at(a,e[:,0],w[e[:,1]]); np.add.at(a,e[:,1],w[e[:,0]]); w=.5*w+.5*a/np.maximum(deg,1)
    W=np.zeros((len(v),15)); ty=at(inv(J['torso']),v)[:,1]; c=sm(.55,1.15,ty)
    for i,k in enumerate(KEYS):
        if k=='trunk': W[:,BI['torso']]+=w[:,i]*(1-c); W[:,BI['chest']]+=w[:,i]*c
        else: W[:,BI[k]]+=w[:,i]
    return W
def game(o): v=np.empty(len(o.data.vertices)*3); o.data.vertices.foreach_get('co',v); v=v.reshape(-1,3); return np.c_[v[:,0],v[:,2],-v[:,1]]
def rest(name,v): # cloth coordinates from before draping, at the nearest spot on the draped cloth
    from mathutils.bvhtree import BVHTree; from mathutils.interpolate import poly_3d_calc
    o=O[name]; r=np.empty(len(o.data.vertices)*3,np.float32); o.data.attributes['rest'].data.foreach_get('vector',r); r=r.reshape(-1,3); r=np.c_[r[:,0],r[:,2],-r[:,1]]
    g=game(o); F_=[list(p.vertices) for p in o.data.polygons]; t=BVHTree.FromPolygons([tuple(p) for p in g],F_); q=np.zeros_like(v)
    for i,p in enumerate(v): hit,_,f,_=t.find_nearest(tuple(p)); q[i]=np.array(poly_3d_calc([tuple(g[j]) for j in F_[f]],hit))@r[F_[f]]
    return q
def cloth(name,v,W,tri):
    q=rest(name,v)
    c=at(inv(J0['chest']),q); arm=np.zeros(len(v))
    if name=='jersey':
        for s in 'LR':
            u=-at(inv(J0['upper'+s]),q)[:,1]; f=UPPER-at(inv(J0['fore'+s]),q)[:,1]; side=q[:,2]*(1 if s=='R' else -1)>0
            a=np.where(u<UPPER,u,f); aw=(W[:,BI['upper'+s]]+W[:,BI['fore'+s]]); arm+=side*a*sm(.25,.7,aw)
        return np.c_[c,arm]
    M=[inv(J0[('thigh' if name=='pants' else 'shin')+s]) for s in 'LR']; l,rr=at(M[0],q),at(M[1],q); right=(q[:,2]>0)[:,None]; t=np.where(right,rr,l*[1,1,-1]); return np.c_[t,np.zeros(len(v))]
KIND=dict(jersey=0,pants=1,sockR=2,glove=3,skate=4,helmet=5,body=6,eyel=10,eyer=10,hair=7,strap=8,steel=9)
SRC={}
def build(ratio):
    out=[];n0=0; S_={};A_={}
    for n,kind in KIND.items():
        o=O['low_'+n]; c=o.copy(); c.data=o.data.copy(); bpy.context.collection.objects.link(c); bpy.context.view_layer.objects.active=c; [x.select_set(False) for x in bpy.context.selected_objects]; c.select_set(True)
        r=max(ratio,.5) if n in('steel','eyel','eyer') else ratio
        for t,k in((('TRIANGULATE',{}),)+((('DECIMATE',dict(ratio=r)),) if r<1 else ())):
            m=c.modifiers.new('m',t); [setattr(m,a,b) for a,b in k.items()]; bpy.ops.object.modifier_apply(modifier='m')
        if ratio<1 and n in('strap','eyel','eyer'): bpy.data.objects.remove(c); continue
        v=game(c); nn=np.empty(len(v)*3); c.data.vertices.foreach_get('normal',nn); nn=nn.reshape(-1,3); nn=np.c_[nn[:,0],nn[:,2],-nn[:,1]]
        tri=np.array([p.vertices[:] for p in c.data.polygons]); uv=np.empty(len(c.data.loops)*2); c.data.uv_layers[0].data.foreach_get('uv',uv); uv=uv.reshape(-1,2)[np.array([p.loop_indices[:] for p in c.data.polygons]).ravel()]
        W=np.zeros((len(v),15)); C=np.zeros((len(v),4))
        if n in('jersey','pants','sockR'):
            W=soft(v,tri,8); C=cloth(n,v,W,tri)
            if n=='sockR': W[:,[i for i,b in enumerate(BONES) if b not in('thighR','shinR','footR')]]=0
        elif n=='glove': h=at(inv(J['handR']),v); W[:,BI['handR']]=1; C[:,:3]=h # the cuff turns with the hand, inside the sleeve
        elif n in('skate','steel'): W[:,BI['footR']]=1; C[:,:3]=at(inv(J['footR']),v)
        elif n=='body': W=soft(v,tri,2); C[:,:3]=at(inv(J['head']),v)
        else: W[:,BI['head']]=1; C[:,:3]=at(inv(J['head']),v)
        W/=W.sum(1,keepdims=True)
        key=np.c_[tri.ravel(),np.round(uv*16384)].astype(int); _,first,idx=np.unique(key,axis=0,return_index=True,return_inverse=True); idx=idx.reshape(-1,3); src=tri.ravel()[first]
        part=dict(p=v[src],n=nn[src],uv=uv[first],W=W[src],C=C[src],k=np.full(len(src),kind))
        sides=[part]; S_[n]=(v,tri,src); A_[n]=n0
        if n in('sockR','glove','skate','steel'):
            Wl=part['W'].copy()
            for b in('fore','hand','thigh','shin','foot','upper'): Wl[:,[BI[b+'L'],BI[b+'R']]]=Wl[:,[BI[b+'R'],BI[b+'L']]]
            sides.append(dict(part,p=part['p']*[1,1,-1],n=part['n']*[1,1,-1],W=Wl))
        for i,s in enumerate(sides): s['idx']=(idx if i==0 else idx[:,::-1])+n0; n0+=len(src); out.append(s)
        bpy.data.objects.remove(c)
    if ratio==1: SRC.update(src=S_,at=A_)
    r={k:np.concatenate([s[k] for s in out]) for k in out[0]}
    o=np.argsort(-r['W'],1)[:,:4]; w=np.take_along_axis(r['W'],o,1); w/=w.sum(1,keepdims=True); wi=np.round(w*255).astype(int); wi[:,0]+=255-wi.sum(1); r['bi']=o;r['bw']=wi; r.pop('W'); print(ratio,len(r['p']),'verts',len(r['idx']),'tris'); return r
A={f'n_{k}':v for k,v in build(1).items()}; A|={f'f_{k}':v for k,v in build(.24).items()}
# The other faces: how far each point of the skin and eyes moves, and how its normal turns. What the helmet and the collar hold stays.
from mathutils.bvhtree import BVHTree; from mathutils.interpolate import poly_3d_calc
def normals(v,t): n=np.zeros_like(v); c=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); [np.add.at(n,t[:,i],c) for i in range(3)]; return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
base=neckline(P,ws,J)[1]; hq=at(inv(J['head']),P); keep_=sm(.1,.35,ws['head'])*(1-sm(.12,.2,hq[:,1]))*sm(-.12,.02,hq[:,0]); FD=[]
for race,extra in FACES:
    V2=load(D,extra,race)[0]; P2,w2,J2=pose(V2,F,G,D); d=P2-P; row=[]
    for n,grp in(('body','body'),('eyel','helper-l-eye'),('eyer','helper-r-eye')):
        v_,tri_,src_=SRC['src'][n]; fs=[f for f,g in zip(F,G) if g==grp]; t=BVHTree.FromPolygons([tuple(p) for p in (base if n=='body' else P)],fs); m=np.zeros_like(v_); k=keep_ if n=='body' else np.ones(len(P))
        for i,p in enumerate(v_): hit,_,f,_=t.find_nearest(tuple(p)); w=np.array(poly_3d_calc([tuple((base if n=='body' else P)[j]) for j in fs[f]],hit)); m[i]=w@(d[fs[f]]*k[fs[f],None])
        row.append(np.c_[m,normals(v_+m,tri_)-normals(v_,tri_)][src_])
    FD.append(np.concatenate(row)); print('face',race,'moves',np.linalg.norm(FD[-1][:,:3],axis=1).max().round(3))
A['faces']=np.array(FD); A['face_at']=SRC['at']['body']
v=at(inv(J['head']),game(O['visor'])); nn=np.empty(len(v)*3); O['visor'].data.vertices.foreach_get('normal',nn)
A['visor_p']=v; A['visor_idx']=np.array([[t for q in((0,2,1),(0,3,2)) for t in(p.vertices[i] for i in q)] for p in O['visor'].data.polygons]).reshape(-1,3)
A['bones']=np.stack([inv(J[b]) for b in BONES]); A['headinv']=inv(J['head'])
np.savez(OUT+'/mesh.npz',**A)
