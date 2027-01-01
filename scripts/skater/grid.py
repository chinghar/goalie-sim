# Solids as distance fields on a grid (numpy), meshed with OpenVDB. Game axes, feet.
import numpy as np, openvdb as vdb
def length(*a): return np.sqrt(sum(x*x for x in a))
class Grid:
    """A box of sample points, optionally in a joint's own frame."""
    def __init__(s,lo,hi,h,frame=None):
        s.lo=np.array(lo,np.float32);s.h=h;s.n=np.ceil((np.array(hi)-lo)/h).astype(int)+1;s.frame=frame
        ax=[lo[i]+h*np.arange(s.n[i],dtype=np.float32) for i in range(3)]
        s.P=np.meshgrid(*ax,indexing='ij')
    def at(s,M): # the grid's points in frame M (4x4)
        I=np.linalg.inv(M).astype(np.float32); x,y,z=s.P; return [I[i,0]*x+I[i,1]*y+I[i,2]*z+I[i,3] for i in range(3)]
    def mesh(s,d,iso=0.,adapt=0.):
        g=vdb.FloatGrid(1.0); g.copyFromArray(np.clip(d,-4*s.h,4*s.h).astype(np.float32),tolerance=0); 
        v,t,q=g.convertToPolygons(iso,adapt); v=np.asarray(v,float)*s.h+s.lo
        f=[list(a) for a in t]+[list(a) for a in q]
        if s.frame is not None: v=v@s.frame[:3,:3].T+s.frame[:3,3]
        return v,f
    def body(s,P,F): # signed distance to a closed mesh
        tri=[];
        for f in F:
            tri.append(f[:3]); 
            if len(f)==4: tri.append([f[0],f[2],f[3]])
        pts=((np.asarray(P)-s.lo)/s.h).astype(np.float32); tri=np.array(tri,np.uint32)
        g=vdb.FloatGrid.createLevelSetFromPolygons(pts,triangles=tri,transform=vdb.createLinearTransform(1.0),halfWidth=14)
        a=np.full(s.n,14,np.float32); g.copyToArray(a,ijk=(0,0,0)); return a*s.h
def cone(p,a,b,ra,rb=None):
    rb=ra if rb is None else rb; a=np.array(a,float);d=np.array(b,float)-a;l=d@d
    q=[p[i]-a[i] for i in range(3)]; t=np.clip(sum(q[i]*d[i] for i in range(3))/l,0,1)
    return length(*[q[i]-d[i]*t for i in range(3)])-(ra+(rb-ra)*t)
def ell(p,c,r):
    q=[(p[i]-c[i])/r[i] for i in range(3)];k=length(*q);g=length(*[q[i]/r[i] for i in range(3)]);return k*(k-1)/np.maximum(g,1e-6)
def box(p,c,h,r,rz=0.,rx=0.,ry=0.):
    x,y,z=[p[i]-c[i] for i in range(3)]
    if rz: cs,sn=np.cos(rz),np.sin(rz); x,y=x*cs+y*sn,y*cs-x*sn
    if rx: cs,sn=np.cos(rx),np.sin(rx); y,z=y*cs+z*sn,z*cs-y*sn
    if ry: cs,sn=np.cos(ry),np.sin(ry); z,x=z*cs+x*sn,x*cs-z*sn
    q=[abs(a)-b+r for a,b in zip((x,y,z),h)]
    return length(*[np.maximum(a,0) for a in q])+np.minimum(np.maximum(np.maximum(q[0],q[1]),q[2]),0)-r
def smin(k,*d):
    o=d[0]
    for e in d[1:]: h=np.maximum(k-abs(o-e),0)/k; o=np.minimum(o,e)-h*h*k*.25
    return o
def smax(k,*d): return -smin(k,*[-x for x in d])
def mir(p): return [p[0],p[1],abs(p[2])]
