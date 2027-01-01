# Paints skin, hair and eyes, and packs everything for the game: skater.bin, skater-relief.jpg, skater-paint.webp
import numpy as np,json,sys,os; from PIL import Image; from scipy import ndimage as nd
N=int(sys.argv[1]); DST=sys.argv[2]; HERE=os.path.dirname(os.path.abspath(__file__)); b=np.load(f'{HERE}/out/bake{N}.npz'); m=np.load(f'{HERE}/out/mesh.npz')
rng=np.random.default_rng(7)
pos=b['pos']; has=pos.sum(-1)>5; p=pos-10; p=np.stack([p[...,0],p[...,2],-p[...,1]],-1); H=m['headinv']; q=p@H[:3,:3].T+H[:3,3]; x,y,z=[q[...,i].astype(np.float32) for i in range(3)]; az=abs(z)
# which piece owns each texel: rasterise the near mesh's kinds
from PIL import ImageDraw
im=Image.new('L',(N,N),255); d=ImageDraw.Draw(im); uv=m['n_uv']*N
for t in m['n_idx']: d.polygon([tuple(uv[i]) for i in t],fill=int(m['n_k'][t[0]]),outline=int(m['n_k'][t[0]]))
kind=np.array(im); near=nd.distance_transform_edt(kind==255,return_distances=False,return_indices=True); fill=kind[tuple(near)]
def vnoise(s,seed): # 3-D value noise on the surface
    r=np.random.default_rng(seed).random((64,64,64)).astype(np.float32); c=[(a*s)%64 for a in(x+9,y+9,z+9)]; return nd.map_coordinates(r,[a.ravel() for a in c],order=1,mode='grid-wrap').reshape(x.shape)
ss=lambda a,b_,v:(lambda t:t*t*(3-2*t))(np.clip((v-a)/(b_-a),0,1)); blob=lambda cx,cy,cz,r:np.exp(-(((x-cx)**2+(y-cy)**2+(az-cz)**2)/r**2))
mix=lambda a,c,t:a*(1-t[...,None])+np.array(c)*t[...,None]
# Skin, hair and eyes are kept as layers, so the game can colour each player: red is light and dark detail, green is where hair grows (or the iris), blue is blood near the surface.
n1,n2,n3=vnoise(9,1),vnoise(38,2),vnoise(150,3)
E=json.load(open(HERE+'/face.json')) # landmarks
ex,ey,ez=E['eye']
tone=.93+.07*(n1-.5)+.06*(n2-.5)+.05*(n3-.5)
tone*=1-.16*np.clip(blob(ex,ey-.035,ez,.045)+.5*blob(ex,ey+.03,ez,.05),0,1)
lx,ly,lw=E['lips']; lip=ss(1.15,.8,np.hypot((y-ly)/.03,az/lw))*ss(.02,.05,x-.12)
tone*=1-.55*np.exp(-((y-ly)/.0045)**2)*ss(lw,.7*lw,az)*ss(.14,.18,x)
blood=np.clip(.32*blob(*E['cheek'],.085)+.34*blob(*E['nose'],.05)+.15*ss(.2,.24,az)+.8*lip,0,1)
edge=.012*(vnoise(28,13)-.5)+.012*(n3-.5) # whiskers thin out unevenly at the edge of a beard
line=-.115-.1*ss(.03,.16,az)+.15*ss(.13,.0,x)*ss(.1,.2,az) # from the corner of the mouth back up to the ears
jaw=ss(.03,-.035,y-line+edge)*ss(-.12,-.04,x)*ss(-.47,-.38,y); mouth=np.hypot((y-ly)/.036,az/(lw*1.02))
patch=.55*blob(.27,ly-.045,.045,.018) # bare spots beside the chin tuft
must=ss(.026,.012,abs(y-(ly+.046)+.1*np.clip(az-.03,0,1)))*ss(lw+.03,lw,az)*ss(.15,.2,x); beard=np.clip(np.maximum(jaw*ss(.95,1.3,mouth)*(1-patch),must*ss(.9,1.15,mouth)),0,1)
bx,by,bz=E['brow']; t=(az-bz)/.055; mid=by-.012*t*t+.012*t; brow=ss(.0165,.004,abs(y-mid)*(1+.55*np.clip(t,0,1)+.25*np.clip(-t,0,1)))*ss(1.12,.72,abs(t))*ss(.1,.14,x)
dist=np.sqrt((x-E['ball'][0])**2+(y-E['ball'][1])**2+(az-E['ball'][2])**2)-E['ball'][3]; lash=ss(.011,.003,dist)*ss(ey-.02,ey+.012,y); tone*=1-.5*ss(.011,.003,dist)
out=np.clip(b['paint'],0,1); S3=lambda *a:np.stack(a,-1)
s=(fill==6)&has; out[s]=S3(tone,np.clip(np.maximum(np.maximum(beard,brow*.92),lash),0,1),blood)[s]
s=(fill==7); out[s]=S3(.55+.45*vnoise(60,8),np.ones((N,N)),np.zeros((N,N)))[s]
r=np.hypot(y-E['ball'][1],az-E['ball'][2]-E['gaze']); iris=ss(.0215,.0195,r); light=.86*(1-iris)+iris*(.75+.25*np.sin(np.arctan2(y-E['ball'][1],az-E['ball'][2])*23)*.5); light*=1-.5*ss(.016,.021,r)*ss(.0235,.02,r); light*=1-ss(.0095,.008,r)
s=(fill==10)&has; out[s]=S3(light,iris,.5*ss(.03,.055,r))[s]
# the padded panels of the pants: where each texel sits on the leg, then seams with a puff of padding between them
def cloth(kinds,a): # cloth coordinates over the texture
    o=np.full((N,N,a.shape[1]),np.nan,np.float32)
    for t in m['n_idx']:
        if m['n_k'][t[0]] not in kinds: continue
        q=m['n_uv'][t]*N-.5; lo=np.maximum(np.floor(q.min(0)).astype(int)-1,0); hi=np.minimum(np.ceil(q.max(0)).astype(int)+2,N); X,Y=np.meshgrid(np.arange(lo[0],hi[0]),np.arange(lo[1],hi[1])); e1,e2=q[1]-q[0],q[2]-q[0]; det=e1[0]*e2[1]-e1[1]*e2[0]
        if abs(det)<1e-9: continue
        u=((X-q[0,0])*e2[1]-(Y-q[0,1])*e2[0])/det; v=((Y-q[0,1])*e1[0]-(X-q[0,0])*e1[1])/det; ok=(u>-.15)&(v>-.15)&(u+v<1.15); o[Y[ok],X[ok]]=(a[t[0]]+u[...,None]*(a[t[1]]-a[t[0]])+v[...,None]*(a[t[2]]-a[t[0]]))[ok]
    return o
L=cloth([1],m['n_C'][:,:3]); on=~np.isnan(L[...,0]); L=np.nan_to_num(L); th=np.arctan2(L[...,2],L[...,0]+.02); ly_=L[...,1]
lines=[abs(ly_+.34+.03*np.cos(th*2)),abs(ly_+.66+.05*np.cos(th)),abs(ly_+.94)]+[np.where((ly_<-.3)&(ly_>-.96),abs(th-a)*.3,9) for a in(.62,-.62)]+[np.where(ly_>-.96,abs(th-a)*.3,9) for a in(2.1,-2.1)]
near_=np.minimum.reduce(lines); quilt=np.where(on,3.2*(1-np.exp(-near_/.035))-.5*np.exp(-((near_-.02)/.006)**2)*(np.sin((ly_+th*.3)*150)>0),0); crease=np.where(on,1-.5*np.exp(-(near_/.013)**2),1)
# relief: folds and seams, plus pores and whiskers
nrm=b['normal']*2-1; bare=np.linalg.norm(b['normal'],axis=-1)<.05; nrm[bare]=[0,0,1]
h=(-.3*n3-.4*vnoise(230,11)+.9*nd.gaussian_filter(brow,1)+.5*nd.gaussian_filter(beard,2))*(fill==6)+quilt; gy,gx=np.gradient(nd.gaussian_filter(h,.6)); nrm[...,0]-=gx*.55; nrm[...,1]-=gy*.55; nrm/=np.linalg.norm(nrm,axis=-1,keepdims=True)
ao=b['ao'][...,0]; ao=np.where(bare,1,ao); ao=np.where(fill<3,nd.grey_closing(ao,9),ao); ao=nd.gaussian_filter(ao,1.1*N/1024)*crease
idx=nd.distance_transform_edt(bare,return_distances=False,return_indices=True) # spread colours past the edges
rel=np.stack([nrm[...,0]*.5+.5,nrm[...,1]*.5+.5,ao],-1)[tuple(idx)]; out=out[tuple(idx)]
img=lambda a:Image.fromarray((np.clip(a[::-1],0,1)*255+.5).astype('u1'))
img(rel).save(DST+'/skater-relief.jpg',quality=84,subsampling=0,optimize=True); img(out).save(DST+'/skater-paint.webp',quality=82,method=6)
# packed mesh
head={'bones':np.round(m['bones'].transpose(0,2,1).reshape(-1),5).tolist(),'parts':[]}; blob_=b''
def add(a,t):
    global blob_; a=np.ascontiguousarray(a.astype(t)); o=len(blob_); blob_+=a.tobytes(); blob_+=b'\0'*(-len(blob_)%4); return o
for k in 'nf':
    g=lambda a:m[f'{k}_{a}']; n=len(g('p')); head['parts'].append(dict(verts=n,tris=len(g('idx')),
     p=add(np.c_[np.round(g('p')*5000),g('k')],'<i2'),c=add(np.round(g('C')*8000),'<i2'),uv=add(np.round(np.clip(g('uv'),0,1)*65535),'<u2'),n=add(np.c_[np.round(g('n')*127),np.zeros(n)],'i1'),bi=add(g('bi'),'u1'),bw=add(g('bw'),'u1'),i=add(g('idx'),'<u2')))
head['face']=int(m['face_at']); head['faces']=[dict(verts=len(a),d=add(np.round(a[:,:3]*5000),'<i2'),n=add(np.round(np.clip(a[:,3:],-1,1)*127),'i1')) for a in m['faces']]
head['visor']=dict(verts=len(m['visor_p']),tris=len(m['visor_idx']),p=add(np.c_[np.round(m['visor_p']*5000),np.zeros(len(m['visor_p']))],'<i2'),i=add(m['visor_idx'],'<u2'))
j=json.dumps(head,separators=(',',':')).encode(); j+=b' '*(-len(j)%4); import gzip; open(DST+'/skater.bin','wb').write(gzip.compress(np.uint32(len(j)).tobytes()+j+blob_,9,mtime=0))
print({f:os.path.getsize(f'{DST}/{f}')//1000 for f in('skater.bin','skater-relief.jpg','skater-paint.webp')})
