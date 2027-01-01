# What finish.py and goalie_finish.py share: the sewn panels of the pants, and the file format the game reads.
import numpy as np,json,gzip
def cloth(m,N,kinds,a): # cloth coordinates over the texture
    o=np.full((N,N,a.shape[1]),np.nan,np.float32)
    for t in m['n_idx']:
        if m['n_k'][t[0]] not in kinds: continue
        q=m['n_uv'][t]*N-.5; lo=np.maximum(np.floor(q.min(0)).astype(int)-1,0); hi=np.minimum(np.ceil(q.max(0)).astype(int)+2,N); X,Y=np.meshgrid(np.arange(lo[0],hi[0]),np.arange(lo[1],hi[1])); e1,e2=q[1]-q[0],q[2]-q[0]; det=e1[0]*e2[1]-e1[1]*e2[0]
        if abs(det)<1e-9: continue
        u=((X-q[0,0])*e2[1]-(Y-q[0,1])*e2[0])/det; v=((Y-q[0,1])*e1[0]-(X-q[0,0])*e1[1])/det; ok=(u>-.15)&(v>-.15)&(u+v<1.15); o[Y[ok],X[ok]]=(a[t[0]]+u[...,None]*(a[t[1]]-a[t[0]])+v[...,None]*(a[t[2]]-a[t[0]]))[ok]
    return o
def panels(m,N): # height and shade of the pants' padded panels
    L=cloth(m,N,[1],m['n_C'][:,:3]); on=~np.isnan(L[...,0]); L=np.nan_to_num(L); th=np.arctan2(L[...,2],L[...,0]+.02); ly_=L[...,1]
    lines=[abs(ly_+.34+.03*np.cos(th*2)),abs(ly_+.66+.05*np.cos(th)),abs(ly_+.94)]+[np.where((ly_<-.3)&(ly_>-.96),abs(th-a)*.3,9) for a in(.62,-.62)]+[np.where(ly_>-.96,abs(th-a)*.3,9) for a in(2.1,-2.1)]
    near_=np.minimum.reduce(lines); quilt=np.where(on,3.2*(1-np.exp(-near_/.035))-.5*np.exp(-((near_-.02)/.006)**2)*(np.sin((ly_+th*.3)*150)>0),0); crease=np.where(on,1-.5*np.exp(-(near_/.013)**2),1)
    return quilt,crease
class Pack:
    def __init__(s,bones): s.head={'bones':np.round(bones.transpose(0,2,1).reshape(-1),5).tolist(),'parts':[]}; s.blob=b''
    def add(s,a,t): a=np.ascontiguousarray(a.astype(t)); o=len(s.blob); s.blob+=a.tobytes(); s.blob+=b'\0'*(-len(s.blob)%4); return o
    def part(s,m,k):
        g=lambda a:m[f'{k}_{a}']; n=len(g('p')); add=s.add
        s.head['parts'].append(dict(verts=n,tris=len(g('idx')),p=add(np.c_[np.round(g('p')*5000),g('k')],'<i2'),c=add(np.round(g('C')*8000),'<i2'),uv=add(np.round(np.clip(g('uv'),0,1)*65535),'<u2'),n=add(np.c_[np.round(g('n')*127),np.zeros(n)],'i1'),bi=add(g('bi'),'u1'),bw=add(g('bw'),'u1'),i=add(g('idx'),'<u2')))
    def write(s,f): j=json.dumps(s.head,separators=(',',':')).encode(); j+=b' '*(-len(j)%4); open(f,'wb').write(gzip.compress(np.uint32(len(j)).tobytes()+j+s.blob,9,mtime=0))
