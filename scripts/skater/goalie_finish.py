# Packs the goalie's clothes for the game: skater-goalie.bin, skater-goalie-relief.jpg
import sys,os,numpy as np; from PIL import Image; from scipy import ndimage as nd; from pack import *
DST=sys.argv[1]; HERE=os.path.dirname(os.path.abspath(__file__)); b=np.load(HERE+'/out/goalie_bake.npz'); m=np.load(HERE+'/out/goalie.npz'); N=len(b['ao'])
quilt,crease=panels(m,N); nrm=b['normal']*2-1; bare=np.linalg.norm(b['normal'],axis=-1)<.05; nrm[bare]=[0,0,1]; gy,gx=np.gradient(nd.gaussian_filter(quilt,.6)); nrm[...,0]-=gx*.55; nrm[...,1]-=gy*.55; nrm/=np.linalg.norm(nrm,axis=-1,keepdims=True)
ao=np.where(bare,1,nd.grey_closing(b['ao'][...,0],9)); ao=nd.gaussian_filter(ao,1.1*N/1024)*crease; idx=nd.distance_transform_edt(bare,return_distances=False,return_indices=True)
rel=np.stack([nrm[...,0]*.5+.5,nrm[...,1]*.5+.5,ao],-1)[tuple(idx)]; Image.fromarray((np.clip(rel[::-1],0,1)*255+.5).astype('u1')).save(DST+'/skater-goalie-relief.jpg',quality=82,subsampling=0,optimize=True)
P=Pack(m['bones']); P.part(m,'n'); P.part(m,'f'); P.write(DST+'/skater-goalie.bin'); print({f:os.path.getsize(f'{DST}/{f}')//1000 for f in('skater-goalie.bin','skater-goalie-relief.jpg')})
