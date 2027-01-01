# Paints skin, hair and eyes, and packs everything for the game: skater.bin, skater-relief.jpg, skater-paint.webp
import numpy as np,json,sys,os; from PIL import Image; from scipy import ndimage as nd
from pack import *
N=int(sys.argv[1]); DST=sys.argv[2]; HERE=os.path.dirname(os.path.abspath(__file__)); b=np.load(f'{HERE}/out/bake{N}.npz'); m=np.load(f'{HERE}/out/mesh.npz')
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
quilt,crease=panels(m,N)
# relief: folds and seams, plus pores and whiskers
nrm=b['normal']*2-1; bare=np.linalg.norm(b['normal'],axis=-1)<.05; nrm[bare]=[0,0,1]
h=(-.3*n3-.4*vnoise(230,11)+.9*nd.gaussian_filter(brow,1)+.5*nd.gaussian_filter(beard,2))*(fill==6)+quilt; gy,gx=np.gradient(nd.gaussian_filter(h,.6)); nrm[...,0]-=gx*.55; nrm[...,1]-=gy*.55; nrm/=np.linalg.norm(nrm,axis=-1,keepdims=True)
ao=b['ao'][...,0]; ao=np.where(bare,1,ao); ao=np.where(fill<3,nd.grey_closing(ao,9),ao); ao=nd.gaussian_filter(ao,1.1*N/1024)*crease
idx=nd.distance_transform_edt(bare,return_distances=False,return_indices=True) # spread colours past the edges
rel=np.stack([nrm[...,0]*.5+.5,nrm[...,1]*.5+.5,ao],-1)[tuple(idx)]; out=out[tuple(idx)]
img=lambda a:Image.fromarray((np.clip(a[::-1],0,1)*255+.5).astype('u1'))
img(rel).save(DST+'/skater-relief.jpg',quality=84,subsampling=0,optimize=True); img(out).save(DST+'/skater-paint.webp',quality=82,method=6)
# packed mesh
P=Pack(m['bones']); P.part(m,'n'); P.part(m,'f')
P.head['face']=int(m['face_at']); P.head['faces']=[dict(verts=len(a),d=P.add(np.round(a[:,:3]*5000),'<i2'),n=P.add(np.round(np.clip(a[:,3:],-1,1)*127),'i1')) for a in m['faces']]
v=m['visor_p']; P.head['visor']=dict(verts=len(v),tris=len(m['visor_idx']),p=P.add(np.c_[np.round(v*5000),np.zeros(len(v))],'<i2'),i=P.add(m['visor_idx'],'<u2'))
P.write(DST+'/skater.bin')
print({f:os.path.getsize(f'{DST}/{f}')//1000 for f in('skater.bin','skater-relief.jpg','skater-paint.webp')})
