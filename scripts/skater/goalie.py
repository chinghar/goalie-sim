# The goalie's draped jersey and padded pants, around the game's own goalie (goalieLinks.ts) in the crouch. Pads, gloves, stick and mask are not touched: the game sculpts them to the sizes it plays with.
# Saves out/goalie.npz (meshes, joint weights, cloth coordinates) and out/goalie_bake.npz (folds and shade).
import sys,os,time,numpy as np; sys.path.insert(0,os.path.dirname(__file__)); N=int(sys.argv[sys.argv.index('size')+1]); QUICK='quick' in sys.argv
import bpy,bmesh; from rigpose import between,T as move_,UPPER,FORE; from view import *; from grid import *; from sew import *
t0=time.time(); reset(); S_=lambda *a:np.diag((*a,1.)); inv=np.linalg.inv; at=lambda M,v:v@M[:3,:3].T+M[:3,3]; ss=lambda a,b,v:(lambda t:t*t*(3-2*t))(np.clip((v-a)/(b-a),0,1))
# ---- joints: the same sums as `place` in goalieLinks.ts, for STANCES.crouch in src/sim/config.ts. Forward, up, right.
C=np.array((.3,3.15,0)); E=np.array((.5,.95,.9)); HEAD=np.array((.5,4.45,0)); SLEEVE=1.15
def span(p,q,l,most): d=q-p; n=np.linalg.norm(d); return move_(*p)@between((0,-1,0),d/n)@S_(1,min(most,n/l),1)
J={'torso':move_(*C)@S_(*(2*E)),'hips':move_(C[0],C[1]-E[1],0)}; PT={}
for s,k,h,up in((-1,'L',(2.5,3.1,-1.25),.6),(1,'R',(2.5,2.8,1.25),.65)):
    h=np.array(h); rz=h[2]-s*E[2]*.8; ry=h[1]-(C[1]+E[1]*.44)
    a=np.array((C[0]+.04,C[1]+E[1]*.44+np.clip(ry*.22,-.22,.22),s*E[2]*.8+np.clip(rz*.26,-.35,.35))); b=np.array((h[0]-.24,h[1]-up*.68,h[2])); d=b-a; n=np.linalg.norm(d); d/=n
    L=np.clip(n*.52,SLEEVE,SLEEVE*1.22); pole=np.array((-.35,-.75,s*.7)); pole-=d*(pole@d); pole/=np.linalg.norm(pole); m=(a+b)/2+pole*np.sqrt(max(0,L*L-n*n/4))
    J['upper'+k]=span(a,m,SLEEVE,1.24); J['fore'+k]=span(m,b,SLEEVE,1.24); PT[k]=(a,m,b)
    p=np.array((C[0]-.03,C[1]-E[1]-.38,s*.37)); q=np.array((.25-.14,1.25+1.25*.62,s*.75)); J['thigh'+k]=span(p,q,1,2); PT['t'+k]=(p,q)
BONES=['torso','hips','upperL','foreL','upperR','foreR','thighL','thighR']
# ---- what is under the cloth: chest protector, arm pads, padded pants
g=Grid((-.7,1.1,-1.9),(2.8,4.6,1.9),.04 if QUICK else .032); x,y,z=p=g.P; yt=y-C[1]; az=abs(z)
SIZE=np.array([(-1.4,.40,-.42,.76),(-.95,.40,-.40,.75),(-.6,.42,-.37,.73),(-.1,.45,-.35,.76),(.3,.44,-.33,.78),(.55,.36,-.31,.70),(.75,.26,-.27,.48),(.95,.16,-.2,.25)])
fx,bx,hz=[np.interp(yt,SIZE[:,0],SIZE[:,i])-.05 for i in(1,2,3)]; hx=(fx-bx)/2
trunk=smax(.1,(((np.abs((x-C[0]-(fx+bx)/2)/hx)**2.5+np.abs(z/hz)**2.5)**(1/2.5))-1)*np.minimum(hx,hz),yt-.84)
neck=cone(p,(C[0]-.02,C[1]+.6,0),(.42,4.25,0),.19,.17)
trunk=smin(.12,trunk,box([x-C[0],yt,az],(.28,.28,.3),(.1,.24,.25),.09),neck)
arm={}
for k,s in(('L',-1),('R',1)):
    a,m,b=PT[k]; d1=(m-a)/np.linalg.norm(m-a); cap=ell(p,a+(-.02,.03,-.02*s),(.29,.25,.25))
    up=smin(.1,cone(p,a,m,.235,.2),cap,ell(p,m+(-.03,-.03,.0),(.2,.2,.2)),cone(p,a+d1*.3+(0,.05,.1*s),a+d1*.95+(0,.05,.07*s),.16,.15)); fo=cone(p,m,m+(b-m)*1.25,.2,.13); arm[k]=(up,fo)
seat=smax(.1,(((np.abs((x-C[0]+.02)/.40)**2.6+np.abs(z/.70)**2.6)**(1/2.6))-1)*.4,y-2.42,1.52-y)
legs=[smin(.12,cone(p,*PT['t'+k],.31,.3),box(p,PT['t'+k][0]*.45+PT['t'+k][1]*.55+(.03,-.12,0),(.31,.28,.3),.16)) for k in 'LR']
pants=smin(.14,seat,*legs)
pad=smin(.15,trunk,*[smin(.09,*arm[k]) for k in 'LR'])
loose=.05+.035*np.clip((.3-yt)/1.4,0,1)
jersey=smax(.06,smin(.18,pad-loose,smax(.06,seat-.06,yt+.7)),-(yt+1.36))
NA=np.array((C[0]-.02,C[1]+.72,0)); ND=np.array((.22,.975,0)); ND/=np.linalg.norm(ND)
def neckhole(q): h=(q-NA)@ND; c=q-NA-h*ND; r=np.linalg.norm(c); a=r-.27-.05*max(0,c[0])/max(r,1e-6); e=-.12-h; k=max(.1-abs(a-e),0)/.1; return max(a,e)+k*k*.025
def collar(bm):
    f=lambda c:neckhole(np.array((c[0],c[2],-c[1])))
    def snap(v):
        for _ in range(3): c=np.array(v.co); d=f(c); n=np.array([(f(c+e)-f(c-e))/2e-3 for e in np.eye(3)*1e-3]); v.co=Vector(c-n*d/max(n@n,.2))
    for v in bm.verts:
        if abs(f(v.co))<.017: snap(v)
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if f(v.co)<-.002],context='VERTS'); ring=[v for v in bm.verts if v.is_boundary and abs(f(v.co))<.04]
    for _ in range(8):
        bmesh.ops.smooth_vert(bm,verts=ring,factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True); [snap(v) for v in ring]
cuts=[(bv((C[0],C[1]-1.31,0)),bv((-.05,-1,0)),None),collar]
for k in 'LR':
    a,m,b=PT[k]; d=(b-m)/np.linalg.norm(b-m); cuts.append((bv(m+(b-m)*1.13),bv(d),lambda co,m=m,d=d:(np.array((co.x,co.z,-co.y))-m)@d>.4))
jm=garment(g,'jersey',jersey,cuts,(.2,.3,.8,1),faces=5000 if QUICK else 9000)
pm=garment(g,'pants',pants,[],(.15,.16,.18,1),4,2600)
for o in(jm,pm): o.data.attributes.new('rest','FLOAT_VECTOR','POINT').data.foreach_set('vector',np.array([v.co[:] for v in o.data.vertices],np.float32).ravel())
v,f=g.mesh(smin(.1,pad,pants)); under=mesh('under',v,f); under.modifiers.new('c','COLLISION'); under.collision.thickness_outer=.012; under.collision.cloth_friction=6; under.hide_render=True
print('built',round(time.time()-t0,1),len(jm.data.vertices),len(pm.data.vertices)); bpy.context.scene.gravity=(0,0,-32)
drape(jm,.09,.9,24 if QUICK else 40,pin=edge(jm,which=lambda p:p[1]>C[1]+.5 or p[0]>1.6),hits=[under]); print('draped',round(time.time()-t0,1)); bpy.data.objects.remove(under)
# ---- weights: whichever pad is nearest, smoothed over the cloth
def sample(d,v): # a field at points
    from itertools import product
    q=(v-g.lo)/g.h; i=np.clip(np.floor(q).astype(int),0,g.n-2); t=q-i; return sum(d[i[:,0]+a,i[:,1]+b,i[:,2]+c]*np.prod(np.where((a,b,c),t,1-t),1) for a,b,c in product((0,1),repeat=3))
def weights(name,v,tri):
    near={'torso':trunk,'upperL':arm['L'][0],'foreL':arm['L'][1],'upperR':arm['R'][0],'foreR':arm['R'][1]} if name=='jersey' else {'hips':seat,'thighL':legs[0],'thighR':legs[1]}
    D=np.stack([sample(d,v) for d in near.values()],1); w=np.exp(-(D-D.min(1,keepdims=True))/.045); w/=w.sum(1,keepdims=True); e=np.array([(f[i],f[(i+1)%3]) for f in tri for i in range(3)]); deg=np.bincount(e.ravel(),minlength=len(v))[:,None]
    for _ in range(10): a=np.zeros_like(w); np.add.at(a,e[:,0],w[e[:,1]]); np.add.at(a,e[:,1],w[e[:,0]]); w=.5*w+.5*a/np.maximum(deg,1)
    W=np.zeros((len(v),8))
    for i,k in enumerate(near): W[:,BONES.index(k)]=w[:,i]
    if name=='jersey': h=ss(-.75,-1.05,v[:,1]-C[1]); W[:,1]=W[:,0]*h; W[:,0]*=1-h
    return W
def cloth(name,q,W): # where a point sits on the clothes, in the measures of the skater's jersey, so the same stripes fit
    if name=='pants': return np.c_[q[:,0]-C[0],q[:,1]-2.3,abs(q[:,2])-.37,np.zeros(len(q))]
    along=np.zeros(len(q))
    for k,s in(('L',-1),('R',1)):
        a,m,b=PT[k]; l1=np.linalg.norm(m-a); l2=np.linalg.norm(b-m); u=(q-a)@(m-a)/l1; f=l1+(q-m)@(b-m)/l2; w=W[:,BONES.index('upper'+k)]+W[:,BONES.index('fore'+k)]; past=W[:,BONES.index('fore'+k)]/np.maximum(w,1e-6); along+=(q[:,2]*s>0)*(u*(1-past)+f*past)*(UPPER+FORE)/(l1+l2)*ss(.25,.7,w)
    return np.c_[q[:,0]-C[0],(q[:,1]-C[1]+1.31)*.904-1,q[:,2]*.75,along]
# ---- game-size meshes, one texture layout, baked folds
O=bpy.data.objects
def active(o): [q.select_set(False) for q in bpy.context.selected_objects]; o.hide_set(False); o.select_set(True); bpy.context.view_layer.objects.active=o
def apply(o,t,**k):
    m=o.modifiers.new('m',t); [setattr(m,a,b) for a,b in k.items()]; active(o); bpy.ops.object.modifier_apply(modifier='m')
def dup(o,n): c=o.copy(); c.data=o.data.copy(); c.name=n; bpy.context.collection.objects.link(c); return c
pts=lambda o:game(o)[0]; low=[]
for o,b in((jm,5200),(pm,1300)):
    apply(o,'SMOOTH',factor=.35,iterations=2); h=dup(o,'hi_'+o.name); apply(h,'SUBSURF',levels=2); l=dup(o,'low_'+o.name); apply(l,'TRIANGULATE')
    bm=bmesh.new(); bm.from_mesh(l.data); inside=[v.index for v in bm.verts if not any(w.is_boundary for w in [v]+[e.other_vert(v) for e in v.link_edges])]; bm.free(); l.vertex_groups.new(name='in').add(inside,1,'REPLACE') # open edges keep their points, so they stay round
    apply(l,'DECIMATE',ratio=min(1,b/len(l.data.polygons)),vertex_group='in',vertex_group_factor=10); print(o.name,len(l.data.polygons)); l.data.shade_smooth(); low.append(l)
    l.data.uv_layers.new(name='uv'); active(l); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.4,island_margin=.002,area_weight=.3); bpy.ops.object.mode_set(mode='OBJECT')
    uv=np.empty(len(l.data.loops)*2); l.data.uv_layers[0].data.foreach_get('uv',uv); uv=uv.reshape(-1,2); a3=sum(q.area for q in l.data.polygons); a2=sum(abs(np.linalg.det(np.c_[uv[list(q.loop_indices)],np.ones(3)]))/2 for q in l.data.polygons)
    l.data.uv_layers[0].data.foreach_set('uv',(uv*np.sqrt(a3/a2)*(.1 if o is jm else .075)).ravel())
active(low[0]); low[1].select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True,scale=True,margin_method='FRACTION',margin=.004,shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
sc=bpy.context.scene; pr=bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type='METAL'; pr.get_devices(); [setattr(d,'use',d.type=='METAL') for d in pr.devices]
sc.render.engine='CYCLES'; sc.cycles.device='GPU'; sc.cycles.use_denoising=False; sc.world=bpy.data.worlds.new('w'); sc.world.light_settings.distance=1.1
m=bpy.data.materials.new('bake'); m.use_nodes=True; tn=m.node_tree.nodes.new('ShaderNodeTexImage'); m.node_tree.nodes.active=tn; [l.data.materials.append(m) for l in low]; ims={}
for k,typ,n in(('normal','NORMAL',1),('ao','AO',48)):
    tn.image=ims[k]=bpy.data.images.new(k,N,N,float_buffer=True,is_data=True); sc.cycles.samples=n
    for l in low:
        h=O['hi_'+l.name[4:]]
        for q in O:
            if q.type=='MESH': q.select_set(False); q.hide_render=not(q is l or q is h or(typ=='AO' and q.name.startswith('hi_')))
        h.select_set(True); l.select_set(True); bpy.context.view_layer.objects.active=l; bpy.ops.object.bake(type=typ,use_selected_to_active=True,cage_extrusion=.05,max_ray_distance=.11,margin=5,use_clear=False,**({'normal_space':'TANGENT'} if typ=='NORMAL' else {}))
A={}
for k,i in ims.items(): a=np.empty(N*N*4,np.float32); i.pixels.foreach_get(a); A[k]=a.reshape(N,N,4)[...,:3]
np.savez(OUT+'/goalie_bake.npz',**A); print('baked',round(time.time()-t0,1))
from mathutils.bvhtree import BVHTree; from mathutils.interpolate import poly_3d_calc
def build(ratio):
    out=[];n0=0
    for kind,o in enumerate((jm,pm)):
        c=dup(O['low_'+o.name],'c')
        if ratio<1: apply(c,'DECIMATE',ratio=ratio)
        v=pts(c); nn=np.empty(len(v)*3); c.data.vertices.foreach_get('normal',nn); nn=nn.reshape(-1,3); nn=np.c_[nn[:,0],nn[:,2],-nn[:,1]]; tri=np.array([q.vertices[:] for q in c.data.polygons]); uv=np.empty(len(c.data.loops)*2); c.data.uv_layers[0].data.foreach_get('uv',uv); uv=uv.reshape(-1,2)
        r=np.empty(len(o.data.vertices)*3,np.float32); o.data.attributes['rest'].data.foreach_get('vector',r); r=r.reshape(-1,3); r=np.c_[r[:,0],r[:,2],-r[:,1]]; gv,F=game(o); t=BVHTree.FromPolygons([tuple(q) for q in gv],F); rest=np.zeros_like(v)
        for i,q in enumerate(v): hit,_,f,_=t.find_nearest(tuple(q)); rest[i]=np.array(poly_3d_calc([tuple(gv[j]) for j in F[f]],hit))@r[F[f]]
        W=weights(o.name,rest,tri); K=cloth(o.name,rest,W); key=np.c_[tri.ravel(),np.round(uv*16384)].astype(int); _,first,idx=np.unique(key,axis=0,return_index=True,return_inverse=True); src=tri.ravel()[first]
        out.append(dict(p=v[src],n=nn[src],uv=uv[first],W=W[src],C=K[src],k=np.full(len(src),kind),idx=idx.reshape(-1,3)+n0)); n0+=len(src); O.remove(c)
    r={k:np.concatenate([s[k] for s in out]) for k in out[0]}; o=np.argsort(-r['W'],1)[:,:4]; w=np.take_along_axis(r['W'],o,1); w/=w.sum(1,keepdims=True); wi=np.round(w*255).astype(int); wi[:,0]+=255-wi.sum(1); r['bi']=o; r['bw']=wi; r.pop('W'); print(ratio,len(r['p']),'verts',len(r['idx']),'tris'); return r
M={f'n_{k}':v for k,v in build(1).items()}|{f'f_{k}':v for k,v in build(.24).items()}; M['bones']=np.stack([inv(J[b]) for b in BONES]); np.savez(OUT+'/goalie.npz',**M)
for o in O:
    if o.type=='MESH': o.hide_render=not o.name.startswith('low_')
sc.world=None; shots('goalie',target=(.8,0,2.9),size=4.6,views=((35,10),(90,0),(180,5),(0,40))); print('done',round(time.time()-t0,1))
