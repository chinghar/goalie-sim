# Cutting and draping cloth in Blender, shared by the skater's and the goalie's clothes.
import bpy,bmesh,numpy as np; from view import *
def cut(bm,plane_p,plane_n,sel=None): # removes what lies beyond a plane, for the picked vertices only
    n=Vector(plane_n); p=Vector(plane_p); ve={v for v in bm.verts if sel is None or sel(v.co)}
    ge=list(ve)+[e for e in bm.edges if e.verts[0] in ve and e.verts[1] in ve]+[f for f in bm.faces if all(v in ve for v in f.verts)]
    bmesh.ops.bisect_plane(bm,geom=ge,plane_co=p,plane_no=n,clear_outer=True)
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if (sel is None or sel(v.co)) and (v.co-p).dot(n)>1e-4],context='VERTS')
def bv(v): return Vector((v[0],-v[2],v[1]))
def garment(g,name,d,cuts,col,smooth=6,faces=7000):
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
def game(o): v=np.array([q.co[:] for q in o.data.vertices]); return np.c_[v[:,0],v[:,2],-v[:,1]],[list(p.vertices) for p in o.data.polygons]
def drape(o,grow,bend,frames,pin=None,grav=1.,hits=(),selfc=True,move=None):
    for c in bpy.data.objects:
        if c.type=='MESH' and c.modifiers.get('c'): c.collision.use=c in hits
    if pin is not None:
        vg=o.vertex_groups.new(name='pin'); 
        for i,w in enumerate(pin):
            if w>0: vg.add([i],float(w),'REPLACE')
        if move: move(o,*game(o))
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
def edge(o,soft=.0,which=None): # the garment's open edges are sewn to the body: 1 there, fading out
    v,f=game(o); bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); w=np.array([1. if q.is_boundary else 0. for q in bm.verts])
    if which: w*=np.array([1. if which(p) else 0. for p in v])
    for _ in range(3): w=np.array([max(w[q.index],*(.6*w[e.other_vert(q).index] for e in q.link_edges)) for q in bm.verts])
    bm.free(); w[w<.3]=0; return np.maximum(w,soft)
