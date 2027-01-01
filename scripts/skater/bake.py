# Bakes folds, seams, shade and paint marks into one layout; writes arrays for finish.py.
import sys,os,time,numpy as np; sys.path.insert(0,os.path.dirname(__file__)); D=sys.argv[-1]; N=int(sys.argv[sys.argv.index('size')+1])
import bpy
OUT=os.path.dirname(__file__)+'/out'; t0=time.time(); bpy.ops.wm.open_mainfile(filepath=OUT+'/low.blend'); O=bpy.data.objects; sc=bpy.context.scene
pr=bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type='METAL'; pr.get_devices(); [setattr(d,'use',d.type=='METAL') for d in pr.devices]
sc.render.engine='CYCLES'; sc.cycles.device='GPU'; sc.cycles.use_denoising=False; w=bpy.data.worlds.new('w'); sc.world=w; w.light_settings.distance=1.1
HI=dict(jersey=['hi_jersey'],pants=['hi_pants'],sockR=['hi_sockR'],glove=['u_glove'],skate=['u_skate'],helmet=['u_helmet'],body=['hi_body'],hair=['hair'],strap=['strap'],steel=['steel'],eyel=['eyel'],eyer=['eyer'])
PAINT=dict(glove=dict(glove=(0,0,0),gloveback=(.06,0,0),glovetrim=(0,1,0)),skate=dict(boot=(0,0,0),toecap=(.06,0,0),tongue=(.62,0,0),laces=(1,0,0),holder=(.9,0,0)),helmet=dict(shell=(0,0,0),hpad=(0,0,1)))
ins={k:bpy.data.images.new(k,N,N,float_buffer=True,is_data=True) for k in('normal','ao','paint','pos')}
def mat(name,color=None,pos=False):
    m=bpy.data.materials.new(name); m.use_nodes=True; t=m.node_tree; t.nodes.clear(); e=t.nodes.new('ShaderNodeEmission'); o=t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(e.outputs[0],o.inputs[0])
    if pos: g=t.nodes.new('ShaderNodeNewGeometry'); a=t.nodes.new('ShaderNodeVectorMath'); a.operation='ADD'; a.inputs[1].default_value=(10,10,10); t.links.new(g.outputs['Position'],a.inputs[0]); t.links.new(a.outputs[0],e.inputs[0])
    else: e.inputs[0].default_value=(*color,1)
    return m
target=bpy.data.materials.new('bake'); target.use_nodes=True; tn=target.node_tree.nodes.new('ShaderNodeTexImage'); target.node_tree.nodes.active=tn
plain=mat('plain',(0,0,0)); posm=mat('pos',pos=True)
def setm(o,m): o.data.materials.clear(); o.data.materials.append(m)
every=[h for v in HI.values() for h in v]; kinds=[k for v in PAINT.values() for k in v]
for n in HI: setm(O['low_'+n],target)
def bake(n,highs,typ,img,samples,ext,**k):
    tn.image=ins[img]; sc.cycles.samples=samples; lo=O['low_'+n]
    for o in O:
        o.select_set(False)
        if o.type=='MESH': o.hide_render=not(o.name in highs or o is lo or (typ=='AO' and o.name in every))
    for h in highs: O[h].hide_render=False; O[h].hide_set(False); O[h].select_set(True)
    lo.select_set(True); bpy.context.view_layer.objects.active=lo
    bpy.ops.object.bake(type=typ,use_selected_to_active=True,cage_extrusion=ext,max_ray_distance=ext*2.2,margin=5,use_clear=False,**k)
for n,h in HI.items():
    ext={'jersey':.05,'pants':.05,'sockR':.03}.get(n,.014)
    for x in h: setm(O[x],plain)
for n,h in HI.items():
    ext={'jersey':.05,'pants':.05,'sockR':.03,'body':.01}.get(n,.014)
    bake(n,h,'NORMAL','normal',1,ext,normal_space='TANGENT'); bake(n,h,'AO','ao',32,ext)
    if n in PAINT:
        for k,c in PAINT[n].items(): setm(O[k],mat(k,c))
        bake(n,list(PAINT[n]),'EMIT','paint',1,.018)
    if n in('body','hair','eyel','eyer'):
        setm(O[h[0]],posm); bake(n,h,'EMIT','pos',1,ext)
    print(n,round(time.time()-t0,1))
A={}
for k,i in ins.items(): a=np.empty(N*N*4,np.float32); i.pixels.foreach_get(a); A[k]=a.reshape(N,N,4)[...,:3].astype(np.float32)
np.savez(OUT+f'/bake{N}.npz',**A); print('done',round(time.time()-t0,1))
