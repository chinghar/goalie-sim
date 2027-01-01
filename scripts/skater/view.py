import bpy,numpy as np,os,math
from mathutils import Matrix,Vector
OUT=os.path.dirname(__file__)+'/out'; os.makedirs(OUT,exist_ok=True)
def reset(): bpy.ops.wm.read_factory_settings(use_empty=True)
B=lambda P:np.c_[P[:,0],-P[:,2],P[:,1]] # game to Blender axes
def mesh(n,P,F,smooth=True,col=(.7,.7,.7,1)):
    m=bpy.data.meshes.new(n); used=sorted({i for f in F for i in f}); r={j:i for i,j in enumerate(used)}
    m.from_pydata(B(np.asarray(P)[used]).tolist(),[],[[r[i] for i in f] for f in F]); m.update()
    if smooth: m.shade_smooth()
    o=bpy.data.objects.new(n,m); bpy.context.collection.objects.link(o); o.color=col; o['used']=0; return o
def ball(n,c,r):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r,location=(c[0],-c[2],c[1]),segments=12,ring_count=8); o=bpy.context.object;o.color=(1,0,0,1);o.show_in_front=True;return o
def shots(tag,views=((35,5),(90,0),(180,5),(-60,10)),target=(.2,0,2.7),size=6,res=(500,640)):
    s=bpy.context.scene; s.render.engine='BLENDER_WORKBENCH'; sh=s.display.shading; sh.light='STUDIO'; sh.color_type='OBJECT'; sh.show_cavity=True; sh.cavity_type='BOTH'; sh.show_shadows=True
    s.render.resolution_x,s.render.resolution_y=res; c=bpy.data.cameras.new('c'); c.type='ORTHO'; c.ortho_scale=size; o=bpy.data.objects.new('c',c); s.collection.objects.link(o); s.camera=o
    s.world=bpy.data.worlds.new('w') ; 
    fs=[]
    for i,(az,el) in enumerate(views):
        a,e=math.radians(az),math.radians(el); d=Vector((math.cos(a)*math.cos(e),math.sin(a)*math.cos(e),math.sin(e)))
        o.location=Vector(target)+d*20; o.rotation_euler=d.to_track_quat('Z','Y').to_euler(); s.render.filepath=f'{OUT}/{tag}-{i}.png'; bpy.ops.render.render(write_still=True); fs.append(s.render.filepath)
    px=[]
    for f in fs:
        im=bpy.data.images.load(f); px.append(np.array(im.pixels[:],dtype=np.float32).reshape(res[1],res[0],4))
    A=np.concatenate(px,1); im=bpy.data.images.new('sheet',A.shape[1],A.shape[0]); im.pixels=A.ravel(); im.filepath_raw=f'{OUT}/{tag}.png'; im.file_format='PNG'; im.save()
    for f in fs: os.remove(f)
