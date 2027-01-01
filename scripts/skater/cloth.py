# Jersey, pants and socks: cut loose around the padded body, then draped by Blender's cloth solver. Saves raw garments.
import sys,os,time,numpy as np; sys.path.insert(0,os.path.dirname(__file__)); D=sys.argv[-1]; QUICK='quick' in sys.argv; TAG=sys.argv[sys.argv.index('tag')+1]; GROW,BEND=[float(x) for x in sys.argv[sys.argv.index('tag')+2:sys.argv.index('tag')+4]]
import bpy,bmesh; from body import *; from view import *; from grid import *
from mathutils import Vector
MOVE0,GAP,SETTLE=3,4,10
t0=time.time(); V,UV,F,FTt,G=load(D); P,ws,J=pose(V,F,G,D,STRAIGHT); P1,_,J1=pose(V,F,G,D); reset()
from mathutils.kdtree import KDTree
b=[f for f,g in zip(F,G) if g=='body']
g=Grid((-1.3,-.1,-2.2),(1.6,5.6,2.2),.035); t_=(ws['head']*1.6).clip(0,1)[:,None]; P_=P*(1-t_)+(J['torso'][:3,:3]@np.array((.34,2.12,0))+J['torso'][:3,3])*t_; S=g.body(P_,b) # the head is tucked into the neck: clothes stop there
ch=mir(g.at(J['chest'])); tor=g.at(J['torso']); tm=mir(tor)
# Pads: shoulder caps, chest and back plates, elbow pads, padded pants, shin guards.
# The torso keeps the size of the game's sculpted skater (front, back and half width by height, in the torso's frame), so the gloves clear the jersey.
SIZE=np.array([(-.6,.40,-.45,.55),(.1,.40,-.45,.55),(.3,.41,-.46,.60),(.5,.42,-.43,.57),(.7,.46,-.33,.53),(.9,.50,-.29,.54),(1.1,.53,-.22,.56),(1.3,.56,-.20,.60),(1.5,.55,-.15,.62),(1.7,.50,-.08,.56),(1.9,.46,.0,.34),(2.1,.44,.1,.2)])
fx,bx_,hz=[np.interp(tor[1],SIZE[:,0],SIZE[:,i])-.05 for i in(1,2,3)]; hx=(fx-bx_)/2+.05
trunk=smax(.08,(((np.abs((tor[0]-(fx+bx_)/2)/hx)**2.2+np.abs(tor[2]/hz)**2.2)**(1/2.2))-1)*np.minimum(hx,hz),tor[1]-1.85)
pad=smin(.16,trunk,cone(tor,(.16,1.6,0),(.34,2.12,0),.2,.19),ell(ch,(.0,.64,.55),(.2,.15,.19)))
for s in 'LR':
    u,f,th,sh=(g.at(J[k+s]) for k in('upper','fore','thigh','shin'))
    pad=smin(.1,pad,cone(u,(0,-.02,0),(0,-.5,0),.145,.13),ell(u,(-.02,-.77,0),(.135,.18,.135)),cone(f,(0,-.1,0),(0,-.5,0),.115,.105))
def th_(s): return g.at(J['thigh'+s])
legs=[smin(.1,cone(th_(s),(0,-.05,.02*(1 if s=='R' else -1)),(.03,-.92,.02*(1 if s=='R' else -1)),.3,.285),box(th_(s),(.17,-.5,.0),(.1,.34,.17),.08),box(th_(s),(.0,-.45,.17*(1 if s=='R' else -1)),(.18,.36,.1),.08)) for s in 'LR']
seat=box(tor,(-.03,.1,0),(.35,.4,.5),.25)
pants=smin(.1,np.minimum(*legs),seat)
shins=[smin(.09,cone(k,(.05,.1,0),(.0,-.86,0),.185,.13),cone(k,(.1,.02,0),(.07,-.66,0),.15,.1),ell(k,(-.07,-.3,0),(.15,.29,.155)),cone(t,(.0,-.8,0),(.02,-1.25,0),.21,.18),ell(k,(.08,.06,0),(.145,.2,.145))) for k,t in((g.at(J['shin'+s]),th_(s)) for s in 'LR')]
def cut(bm,plane_p,plane_n,sel=None): # removes what lies beyond a plane, for the picked vertices only
    n=Vector(plane_n); p=Vector(plane_p); ve={v for v in bm.verts if sel is None or sel(v.co)}
    ge=list(ve)+[e for e in bm.edges if e.verts[0] in ve and e.verts[1] in ve]+[f for f in bm.faces if all(v in ve for v in f.verts)]
    bmesh.ops.bisect_plane(bm,geom=ge,plane_co=p,plane_no=n,clear_outer=True)
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if (sel is None or sel(v.co)) and (v.co-p).dot(n)>1e-4],context='VERTS')
def bv(v): return Vector((v[0],-v[2],v[1]))
def garment(name,d,cuts,col,smooth=6,faces=7000):
    v,f=g.mesh(d); o=mesh(name,v,f,col=col); bm=bmesh.new(); bm.from_mesh(o.data)
    for c in cuts: c(bm) if callable(c) else cut(bm,*c)
    # keep the biggest piece(s)
    bm.verts.ensure_lookup_table(); seen=set(); parts=[]
    for v0 in bm.verts:
        if v0 in seen: continue
        st=[v0]; comp=[]; seen.add(v0)
        while st:
            x=st.pop(); comp.append(x)
            for e in x.link_edges:
                y=e.other_vert(x)
                if y not in seen: seen.add(y); st.append(y)
        parts.append(comp)
    big=max(len(c) for c in parts); bmesh.ops.delete(bm,geom=[v for c in parts if len(c)<big*.4 for v in c],context='VERTS')
    for _ in range(smooth): bmesh.ops.smooth_vert(bm,verts=[v for v in bm.verts if not v.is_boundary],factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
    bm.to_mesh(o.data); bm.free(); bpy.context.view_layer.objects.active=o; o.select_set(True); bpy.ops.object.quadriflow_remesh(mode='FACES',target_faces=faces,use_preserve_boundary=True,use_mesh_symmetry=False,seed=1); o.select_set(False); o.data.shade_smooth(); return o
def fr(k,p,n): M=J[k]; return bv(M[:3,:3]@np.array(p)+M[:3,3]),bv(M[:3,:3]@np.array(n,float))
near=lambda k,lo,hi,rad:(lambda M:lambda co:(lambda q:lo<q[1]<hi and q[0]**2+q[2]**2<rad**2)(M[:3,:3]@np.array((co.x,co.z,-co.y))+M[:3,3]))(np.linalg.inv(J[k]))
def sel(k,lo,hi,rad): return near(k,lo,hi,rad)
def tbox(f): # test in the torso's frame
    M=np.linalg.inv(J['torso']); return lambda co:f(M[:3,:3]@np.array((co.x,co.z,-co.y))+M[:3,3])
loose=np.where(abs(tor[2])>.85,.06,.045)+.03*np.clip((.9-tor[1])/1.1,0,1)
jersey=smax(.06,smin(.16,pad-loose,smax(.05,np.minimum(seat,pants)-.06,tor[1]-.9)),-(tor[1]+.5))
NA=np.array((.13,1.65,0)); ND=np.array((.23,.6,0))/np.hypot(.23,.6) # the collar is cut across the neck, leaving the shoulders alone
def neckhole(q): # below 0: inside the collar's opening, which dips at the front
    h=(q-NA)@ND; c=q-NA-h*ND; r=np.linalg.norm(c); a=r-.285-.07*max(0,c[0])/max(r,1e-6); e=(2.0-q[0]-q[1])*.7; k=max(.14-abs(a-e),0)/.14; return max(a,e)+k*k*.035
MTOR=J['torso']; ITOR=np.linalg.inv(MTOR)
def collar(bm): # opens the neck, then moves the torn edge onto a clean ring
    f=lambda c:neckhole(ITOR[:3,:3]@np.array((c[0],c[2],-c[1]))+ITOR[:3,3])
    def snap(v):
        for _ in range(3): c=np.array(v.co); d=f(c); n=np.array([(f(c+e)-f(c-e))/2e-3 for e in np.eye(3)*1e-3]); v.co=Vector(c-n*d/max(n@n,.2))
    for v in bm.verts:
        if abs(f(v.co))<.019: snap(v)
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if f(v.co)<-.002],context='VERTS')
    ring=[v for v in bm.verts if v.is_boundary and abs(f(v.co))<.04]
    for _ in range(8):
        bmesh.ops.smooth_vert(bm,verts=ring,factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
        for v in ring: snap(v)
cutsJ=[(*fr('torso',(0,-.06,0),(-.06,-1,0)),None),collar]
for s in 'LR': cutsJ.append((*fr('fore'+s,(0,-.5,0),(0,-1,0)),sel('fore'+s,-2,-.3,.42)))
# The hem must not catch the sleeves: arms hang above it.
jm=garment('jersey',jersey,cutsJ,(.8,.78,.74,1))
pm=garment('pants',pants,[(*fr('torso',(0,.5,0),(0,1,0)),None)]+[(*fr('thigh'+s,(0,-.98,0),(0,-1,0)),sel('thigh'+s,-3,-.7,.55)) for s in 'LR'],(.15,.16,.18,1),faces=4500)
sm=[garment('sock'+s,d-.012,[(*fr('shin'+s,(0,-.86,0),(0,-1,0)),None),(*fr('thigh'+s,(0,-.82,0),(0,1,0)),None)],(.8,.3,.25,1),4,1800) for s,d in zip('LR',shins)]
kd=KDTree(len(P)); used=sorted({i for f in b for i in f}); [kd.insert(P[i],i) for i in used]; kd.balance()
KEYS=sorted(ws); WB=np.stack([ws[k] for k in KEYS],1); BONE=lambda k:'torso' if k=='trunk' else k
def weights(v,F): # the body's own weights, smoothed over the solid
    w=np.array([WB[kd.find(p)[1]] for p in v]); e=np.array([(f[i],f[(i+1)%len(f)]) for f in F for i in range(len(f))]); deg=np.bincount(e.ravel(),minlength=len(v))[:,None]
    for _ in range(12):
        a=np.zeros_like(w); np.add.at(a,e[:,0],w[e[:,1]]); np.add.at(a,e[:,1],w[e[:,0]]); w=.5*w+.5*a/np.maximum(deg,1)
    return w/w.sum(1,keepdims=True)
STEPS=8
def moved(v,w,t):
    Jt=joints(between_poses(t)); H=np.c_[v,np.ones(len(v))]
    return sum(w[:,i:i+1]*(H@(Jt[BONE(k)]@np.linalg.inv(J[BONE(k)])).T)[:,:3] for i,k in enumerate(KEYS))
def solid(n,d): v,f=g.mesh(d); return follow(mesh(n,v,f),v,f,True)
def follow(o,v,f,hard=False): # the mesh moves with the body from the straight pose into the stance
    w=weights(v,f); o.shape_key_add(name='b')
    for i in range(1,STEPS+1):
        k=o.shape_key_add(name=str(i)); k.data.foreach_set('co',B(moved(v,w,i/STEPS)).astype(np.float32).ravel())
        for fr_,val in ((MOVE0+(i-1)*GAP,0.),(MOVE0+i*GAP,1.),(MOVE0+(i+1)*GAP,0. if i<STEPS else 1.)): k.value=val; k.keyframe_insert('value',frame=fr_)
    for c in o.data.shape_keys.animation_data.action.layers[0].strips[0].channelbags[0].fcurves:
        for kp in c.keyframe_points: kp.interpolation='LINEAR'
    if not hard: return o
    o.modifiers.new('c','COLLISION'); o.collision.thickness_outer=.012; o.collision.cloth_friction=2; o.hide_render=True; return o
padO=solid('pads',pad); pantC=solid('pantsolid',pants+.02); under=solid('under',smin(.12,pants-.02,pad)); legC=[solid('leg'+s,smin(.05,d,S)+.014) for s,d in zip('LR',shins)]
print('built',round(time.time()-t0,1),len(jm.data.vertices),len(pm.data.vertices),[len(o.data.vertices) for o in sm])
def game(o): v=np.array([q.co[:] for q in o.data.vertices]); return np.c_[v[:,0],v[:,2],-v[:,1]],[list(p.vertices) for p in o.data.polygons]
def drape(o,grow,bend,frames,pin=None,grav=1.,hits=(),selfc=True):
    for c in bpy.data.objects:
        if c.type=='MESH' and c.modifiers.get('c'): c.collision.use=c in hits
    if pin is not None:
        vg=o.vertex_groups.new(name='pin'); 
        for i,w in enumerate(pin):
            if w>0: vg.add([i],float(w),'REPLACE')
        follow(o,*game(o))
    m=o.modifiers.new('cloth','CLOTH'); s=m.settings; s.quality=5; s.mass=.3; s.tension_stiffness=s.compression_stiffness=25; s.shear_stiffness=8; s.bending_stiffness=bend; s.air_damping=2
    s.shrink_min=-grow; s.effector_weights.gravity=grav
    if pin is not None: s.vertex_group_mass='pin'; s.pin_stiffness=1
    c=m.collision_settings; c.use_collision=True; c.collision_quality=3; c.distance_min=.012; c.use_self_collision=selfc; c.self_distance_min=.01; c.self_friction=4
    m.point_cache.frame_start=1; m.point_cache.frame_end=frames; sc=bpy.context.scene; sc.frame_end=frames
    for i in range(1,frames+1): sc.frame_set(i)
    dg=bpy.context.evaluated_depsgraph_get(); me=bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); o.shape_key_clear() if o.data.shape_keys else None; o.data=me
    bm=bmesh.new(); bm.from_mesh(me)
    for _ in range(3): bmesh.ops.smooth_vert(bm,verts=[v for v in bm.verts if not v.is_boundary],factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True) # evens out crumpling finer than a fold
    bm.to_mesh(me); bm.free(); me.shade_smooth()
if 'raw' in sys.argv:
    for o in (padO,pantC,under,*legC):
        bm=bmesh.new(); bm.from_mesh(o.data); print(o.name,'volume',bm.calc_volume(signed=True)); bm.free(); o.hide_render=True
    mesh('body',P,[f for f in b if (ws['head'][f]>.04).all()],col=(.75,.55,.45,1)); shots('raw',views=((35,8),(90,0),(180,5),(0,25)),target=(.2,0,3.9),size=3.6); sys.exit()
n=MOVE0+GAP*STEPS+SETTLE; bpy.context.scene.gravity=tuple(B((J1['torso'][:3,:3]@np.array((-.25,-1,0))*31)[None])[0]) # along the torso: in play the jersey stays close to the belly
for o in (jm,pm,*sm): # where each point of cloth started, for stripes that follow the cloth
    a=o.data.attributes.new('rest','FLOAT_VECTOR','POINT'); a.data.foreach_set('vector',np.array([v.co[:] for v in o.data.vertices],np.float32).ravel())

def edge(o,soft=.0,which=None): # the garment's open edges are sewn to the body: 1 there, fading out
    v,f=game(o); bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); w=np.array([1. if q.is_boundary else 0. for q in bm.verts])
    if which: w*=np.array([1. if which(p) else 0. for p in v])
    for _ in range(3): w=np.array([max(w[q.index],*(.6*w[e.other_vert(q).index] for e in q.link_edges)) for q in bm.verts])
    bm.free(); w[w<.3]=0; return np.maximum(w,soft)
MT=np.linalg.inv(J['torso'])
up=lambda co:(MT@np.array((co.x,co.z,-co.y,1)))
drape(pm,.055,1.2,n,pin=edge(pm,which=lambda p:(MT@np.r_[p,1])[1]>.3),hits=[pantC],grav=.1); print('pants',round(time.time()-t0,1))
for o,l in zip(sm,legC): drape(o,.05,.5,n,hits=[l],grav=.0,pin=edge(o))
print('socks',round(time.time()-t0,1))
drape(jm,GROW,BEND,n,pin=edge(jm,which=lambda p:(MT@np.r_[p,1])[1]>1.5 or abs(p[2])>1.),hits=[under]); print('jersey',round(time.time()-t0,1))
for o in (padO,pantC,under,*legC): bpy.data.objects.remove(o)
mesh('body',P1,b,col=(.75,.55,.45,1))
bpy.ops.wm.save_as_mainfile(filepath=OUT+f'/{TAG}.blend'); shots(TAG,size=5.6)
