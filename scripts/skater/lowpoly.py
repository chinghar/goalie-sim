# Game-size meshes with one texture layout, from the sculpted pieces. Saves low.blend.
import sys,os,time,numpy as np; sys.path.insert(0,os.path.dirname(__file__)); D=sys.argv[-1]
import bpy,bmesh; from body import *; from view import *; from mathutils.kdtree import KDTree
t0=time.time(); reset(); O=bpy.data.objects
for f,names in(('cA',['jersey','pants','sockR']),('gear',None)):
    with bpy.data.libraries.load(f'{OUT}/{f}.blend') as (a,b): b.objects=[n for n in a.objects if (names is None or n in names)]
    for o in b.objects:
        if o and o.type=='MESH': bpy.context.collection.objects.link(o)
V,UV,F,FT,G=load(D); P,ws,J=pose(V,F,G,D); J0=joints(STRAIGHT)
def active(o):
    for x in bpy.context.selected_objects: x.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active=o
def apply(o,t,**k):
    m=o.modifiers.new('m',t)
    for a,b in k.items(): setattr(m,a,b)
    active(o); bpy.ops.object.modifier_apply(modifier='m')
tris=lambda o:sum(len(p.vertices)-2 for p in o.data.polygons)
def dup(o,n): c=o.copy(); c.data=o.data.copy(); c.name=n; bpy.context.collection.objects.link(c); return c
def game(o): v=np.empty(len(o.data.vertices)*3); o.data.vertices.foreach_get('co',v); v=v.reshape(-1,3); return np.c_[v[:,0],v[:,2],-v[:,1]]
for n in('jersey','pants','sockR'): # round off the solver's facets, then a fine copy to bake from
    o=O[n]; apply(o,'SMOOTH',factor=.35,iterations=2); h=dup(o,'hi_'+n); apply(h,'SUBSURF',levels=2)
BUD=dict(jersey=5200,pants=1700,sockR=620,u_glove=1150,u_skate=1250,u_helmet=1500,body=2700,hair=260,strap=180,steel=36)
DENS=dict(jersey=1,pants=.75,sockR=.8,u_glove=1.5,u_skate=1.3,u_helmet=1.2,body=2.5,hair=1.3,strap=.5,steel=.5,eyel=2.5,eyer=2.5)
low=[]
# The head keeps the layout it came with; what the helmet hides goes.
o=O['body']; keep,_=neckline(P,ws,J); used=sorted({i for f,g in zip(F,G) if g=='body' and keep[f].all() for i in f}); uvm={}
for f,t,g in zip(F,FT,G):
    if g=='body': uvm[frozenset(f)]=dict(zip(f,t))
u=o.data.uv_layers.new(name='uv')
for p in o.data.polygons:
    vs=[used[i] for i in p.vertices]; t=uvm[frozenset(vs)]
    for li,vi in zip(p.loop_indices,vs): u.data[li].uv=UV[t[vi]]
hi=dup(o,'hi_body'); apply(hi,'SUBSURF',levels=2)
H=np.linalg.inv(J['head']); q=game(o)@H[:3,:3].T+H[:3,3]
bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
bmesh.ops.delete(bm,geom=[bm.verts[i] for i in range(len(q)) if q[i,1]>.2 or (q[i,1]>.02 and q[i,0]<-.2)],context='VERTS'); bm.to_mesh(o.data); bm.free()
for n,b in BUD.items():
    o=dup(O[n],'low_'+n.replace('u_','')); low.append(o)
    if n in('jersey','pants','sockR'): apply(o,'TRIANGULATE')
    if tris(o)>b: apply(o,'DECIMATE',ratio=b/tris(o))
    print(n,tris(o))
for e in('eyel','eyer'): # the front of each eyeball
    o=dup(O[e],'low_'+e); q=game(o)@H[:3,:3].T+H[:3,3]; bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); c=q.mean(0)
    bmesh.ops.delete(bm,geom=[bm.verts[i] for i in range(len(q)) if q[i,0]<c[0]-.005],context='VERTS'); bm.to_mesh(o.data); bm.free(); low.append(o); print(e,tris(o))
for o in low:
    o.data.shade_smooth(); active(o); n=o.name[4:]; key=next(k for k in DENS if k.replace('u_','')==n)
    if n!='body':
        while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
        o.data.uv_layers.new(name='uv'); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.4,island_margin=.002,area_weight=.3); bpy.ops.object.mode_set(mode='OBJECT')
    uv=np.empty(len(o.data.loops)*2); o.data.uv_layers[0].data.foreach_get('uv',uv); uv=uv.reshape(-1,2); a3=sum(p.area for p in o.data.polygons); a2=0
    for p in o.data.polygons:
        t=uv[list(p.loop_indices)]; a2+=abs(sum(t[i,0]*t[(i+1)%len(t),1]-t[(i+1)%len(t),0]*t[i,1] for i in range(len(t))))/2
    uv*=DENS[key]*np.sqrt(a3/a2)*.1; o.data.uv_layers[0].data.foreach_set('uv',uv.ravel())
for x in bpy.context.selected_objects: x.select_set(False)
for o in low: o.select_set(True)
bpy.context.view_layer.objects.active=low[0]; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True,scale=True,margin_method='FRACTION',margin=.003,shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
ar=0
for o in low:
    uv=np.empty(len(o.data.loops)*2); o.data.uv_layers[0].data.foreach_get('uv',uv); uv=uv.reshape(-1,2); ar+=sum(abs(sum(t[i,0]*t[(i+1)%len(t),1]-t[(i+1)%len(t),0]*t[i,1] for i in range(len(t))))/2 for t in(uv[list(p.loop_indices)] for p in o.data.polygons)); print(o.name,uv.min(0).round(2),uv.max(0).round(2))
print('atlas used',round(ar,2),'tris',sum(tris(o) for o in low),'t',round(time.time()-t0,1))
bpy.ops.wm.save_as_mainfile(filepath=OUT+'/low.blend')
for o in bpy.data.objects:
    if o.type=='MESH': o.hide_render=not o.name.startswith('low_')
shots('low',size=5.4)
