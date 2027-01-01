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
skin=np.ones((N,N,3))*[.80,.64,.55]
n1,n2,n3=vnoise(9,1),vnoise(38,2),vnoise(150,3)
E=json.load(open(HERE+'/face.json')) # landmarks
ex,ey,ez=E['eye']
skin*= (1+.07*(n1-.5)+.07*(n2-.5)+.05*(n3-.5))[...,None]
red=np.clip(.75*blob(*E['cheek'],.085)+.8*blob(*E['nose'],.05)+.35*ss(.2,.24,az),0,1); skin=mix(skin,[.76,.49,.43],red*.42)
skin=mix(skin,[.66,.47,.41],.5*np.clip(blob(ex,ey-.035,ez,.045)+.5*blob(ex,ey+.03,ez,.05),0,1))
lx,ly,lw=E['lips']; lip=ss(1.15,.8,np.hypot((y-ly)/.03,az/lw))*ss(.02,.05,x-.12); skin=mix(skin,[.66,.43,.40],lip*.7)
skin*=(1-.55*np.exp(-((y-ly)/.0045)**2)*ss(lw,.7*lw,az)*ss(.14,.18,x))[...,None]
strand=.5+.5*np.sin((z*np.sign(x+.02)*260+y*40)+9*n2+14*n1); fine=vnoise(210,5)
jaw=ss(-.085,-.16,y)*ss(-.10,.02,x)*ss(-.44,-.36,y); around=np.clip(jaw*(1-ss(.03,.0,abs(y-ly)-.02)*ss(lw+.02,lw-.02,az)*.95)*(1-blob(.12,-.1,.12,.055)),0,1)
must=ss(.02,.008,abs(y-(ly+.045)))*ss(.085,.05,az)*ss(.15,.2,x); beard=np.clip(around+must,0,1)*(.72+.28*ss(.25,.7,fine*.7+.45*n3))
HAIR=[.15,.11,.085]; skin=mix(skin,HAIR,beard*.74)
bx,by,bz=E['brow']; t=(az-bz)/.055; brow=ss(.0155,.006,abs(y-by+.012*t*t-.012*t)*(1+.35*np.clip(t,0,1)))*ss(1.08,.85,abs(t))*ss(.1,.14,x); skin=mix(skin,HAIR,brow*(.62+.3*ss(.3,.6,fine)))
eyec=np.array([ex,ey,ez]); dist=np.sqrt((x-E['ball'][0])**2+(y-E['ball'][1])**2+(az-E['ball'][2])**2)-E['ball'][3]
lid=ss(.011,.003,dist); skin=mix(skin,[.24,.13,.10],lid*.85)
out=b['paint'].copy(); out=np.clip(out,0,1)
s=(fill==6)&has; out[s]=skin[s]
hair=np.ones((N,N,3))*HAIR*(.75+.7*vnoise(60,8))[...,None]; s=(fill==7); out[s]=hair[s]
r=np.hypot(y-E['ball'][1],az-E['ball'][2]-E['gaze']); eye=np.ones((N,N,3))*[.80,.77,.74]; eye=mix(eye,[.72,.48,.44],ss(.03,.055,r)*.5)
eye=mix(eye,[.20,.32,.38],ss(.0215,.0195,r)); eye=mix(eye,[.10,.15,.18],ss(.016,.021,r)*ss(.0225,.02,r)); eye=mix(eye,[.02,.02,.02],ss(.0095,.008,r)); s=(fill==10)&has; out[s]=eye[s]
# relief: folds and seams, plus pores and whiskers
nrm=b['normal']*2-1; bare=np.linalg.norm(b['normal'],axis=-1)<.05; nrm[bare]=[0,0,1]
h=(-.35*n3-.5*vnoise(230,11)-.35*beard*fine-.3*brow*fine)*(fill==6); gy,gx=np.gradient(nd.gaussian_filter(h,.6)); nrm[...,0]-=gx*.55; nrm[...,1]-=gy*.55; nrm/=np.linalg.norm(nrm,axis=-1,keepdims=True)
ao=b['ao'][...,0]; ao=np.where(bare,1,ao); ao=nd.gaussian_filter(ao,1.1*N/1024)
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
head['visor']=dict(verts=len(m['visor_p']),tris=len(m['visor_idx']),p=add(np.c_[np.round(m['visor_p']*5000),np.zeros(len(m['visor_p']))],'<i2'),i=add(m['visor_idx'],'<u2'))
j=json.dumps(head,separators=(',',':')).encode(); j+=b' '*(-len(j)%4); import gzip; open(DST+'/skater.bin','wb').write(gzip.compress(np.uint32(len(j)).tobytes()+j+blob_,9,mtime=0))
print({f:os.path.getsize(f'{DST}/{f}')//1000 for f in('skater.bin','skater-relief.jpg','skater-paint.webp')})
