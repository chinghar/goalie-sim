# Hard gear: helmet, glove and skate, sculpted finely so their seams, pads and laces can be baked. Saves one object per material.
import sys,os,time,numpy as np; sys.path.insert(0,os.path.dirname(__file__)); D=sys.argv[-1]
import bpy; from body import *; from view import *; from grid import *
t0=time.time(); V,UV,F,FTt,G=load(D); P,ws,J=pose(V,F,G,D); reset()
def put(name,g,d,col): v,f=g.mesh(d); return mesh(name,v,f,col=col)
def pick(ds): # which solid is on top at each point: splits a union into its parts without gaps
    return np.minimum.reduce(ds)
# ---- glove, right hand: the shaft runs through the origin along z, the thumb side is -z, the forearm comes from +y
g=Grid((-.2,-.2,-.23),(.24,.42,.23),.0075,J['handR']); p=g.P
def curl(z,r): return [((.088,.035,z),(.082,-.055,z)),((.06,-.088,z),(-.018,-.092,z)),((-.058,-.07,z),(-.062,.0,z))]
fing=[];tips=[]
for i,z in enumerate((-.102,-.034,.034,.1)):
    s=.94 if i in(0,3) else 1
    for k,(a,b) in enumerate(curl(z,0)):
        a,b=np.array(a),np.array(b);m=(a+b)/2;l=np.linalg.norm(b-a)/2;ang=np.arctan2(*(b-a)[[0,1]])
        d=box(p,m,(.03,l+.022,.0315*s),.017,rz=-ang); fing.append(d)
palm=smin(.03,box(p,(.045,.1,0),(.05,.09,.135),.035),cone(p,(.03,.16,0),(.02,.3,0),.09,.1))
rolls=[box(p,(.1+.004*i,.082+.066*i,z),(.046,.0315,w),.024,rz=.1*i) for i in range(3) for z,w in(((-.072,.064),(.06,.074)) if i<2 else ((0,.135),))]
thumb=[box(p,(.03,.075,-.155),(.035,.055,.034),.022,rz=-.5),box(p,(-.03,.0,-.15),(.03,.055,.032),.022,rz=-.9)]
cf=lambda r:length(p[0]-.02,(p[2])*.86)-(r+.2*np.clip(p[1]-.2,0,.3))
cuff=smax(.012,abs(cf(.115))-.016,abs(p[1]-.285)-.07); cuffpad=smax(.012,abs(cf(.137)-.0)-.013,abs(p[1]-.3)-.042,-(p[0]+.0))
inner=cone(p,(.02,.15,0),(.01,.42,0),.095,.1)
put('u_glove',g,np.minimum.reduce([palm,*fing,*thumb,inner,*rolls,cuff,cuffpad]),(1,0,0,1))
put('glove',g,np.minimum.reduce([palm,*fing,*thumb,inner]),(.12,.12,.13,1))
put('gloveback',g,np.minimum.reduce([*rolls,cuff]),(.2,.2,.22,1)); put('glovetrim',g,cuffpad,(.8,.6,.1,1))
# ---- skate, right foot
g=Grid((-.36,-.43,-.17),(.64,.36,.17),.0075,J['footR']); x,y,z=p=g.P
sole=-.205
boot=smin(.08,cone(p,(-.14,-.09,0),(.12,-.1,0),.13,.122),cone(p,(.1,-.108,0),(.39,-.13,0),.118,.096),cone(p,(-.045,-.05,0),(-.03,.24,0),.132,.138))
boot=smax(.025,boot,sole-y); top=.17+.1*np.clip((-.02-x)*8,0,1); boot=smax(.02,boot,y-top); boot=smax(.014,boot,-cone(p,(-.03,.13,0),(-.0,.5,0),.112))
toe=smax(.008,boot-.009,-(x-.3+(y+.13)*.2)); quarter=smax(.005,boot-.007,x-.03+y*.5,y-.02)
tend=box(p,(-.165,.27,0),(.022,.12,.085),.02,rz=.12)
tong=smin(.03,box(p,(.085,.16,0),(.024,.16,.082),.022,rz=-.12),box(p,(.125,.34,0),(.024,.075,.088),.022,rz=-.42))
s_,f_=(x-y)*.7071,(x+y)*.7071 # laces lie on the front of the boot
def seg(a,b,r): a=np.array(a);d=np.array(b)-a;t=np.clip(((s_-a[0])*d[0]+(z-a[1])*d[1])/(d@d),0,1);return length(s_-a[0]-d[0]*t,z-a[1]-d[1]*t)-r
pat=np.minimum.reduce([seg((-.03+.042*i,-.055*q),(-.005+.042*i,.055*q),.0095) for i in range(7) for q in(1,-1)])
lac=[smax(.006,abs(boot-.006)-.011,pat,-(f_-.06),-(x-.03))]; flap=smax(.006,boot-.004,abs(z)-.045,-(f_-.06),-(x-.03),s_-.27)
plate=smax(.01,boot-.008,abs(y-sole-.008)-.018)
hold=smin(.03,box(p,(-.14,-.262,0),(.1,.065,.046),.03),box(p,(.31,-.262,0),(.095,.065,.042),.03),box(p,(.09,-.325,0),(.42,.028,.021),.014))
hold=smax(.012,hold,-box(p,(-.14,-.268,0),(.045,.022,.2),.015),-box(p,(.31,-.268,0),(.042,.022,.2),.015))
sy=y-np.maximum(0,abs(x-.09)-.34)**2*1.5; steel=box([x,sy,z],(.09,-.37,0),(.47,.032,.011),.006)
put('u_skate',g,np.minimum.reduce([boot,quarter,tend,toe,plate,tong,flap,lac[0]+.004,hold]),(1,0,0,1))
put('boot',g,np.minimum(smin(.006,boot,quarter),tend),(.1,.1,.11,1)); put('toecap',g,np.minimum(toe,plate),(.2,.2,.22,1)); put('tongue',g,np.minimum(tong,flap),(.75,.75,.75,1)); put('laces',g,np.minimum.reduce(lac),(.95,.95,.95,1)); put('holder',g,hold,(.9,.9,.92,1)); put('steel',g,steel,(.6,.65,.7,1))
# ---- helmet, from the head itself
hb=[f for f,gg in zip(F,G) if gg=='body']; g=Grid((-.52,-.5,-.42),(.5,.62,.42),.0095); M=J['head']; I=np.linalg.inv(M); Ph=P@I[:3,:3].T+I[:3,3]; g.frame=M
S=g.body(Ph,hb); x,y,z=p=g.P; az=abs(z)
ears=mir(p); skull=smin(.1,ell(p,(-.055,.105,0),(.335,.3,.262)),ell(p,(-.15,.02,0),(.25,.24,.235))); shape=smin(.06,skull,S+.01)
out=smin(.05,ell(p,(-.05,.12,0),(.385,.335,.312)),ell(p,(-.17,.03,0),(.275,.26,.27)))
ridge=mir(p); out=smin(.05,out,cone(ridge,(.2,.3,.075),(-.34,.26,.095),.06,.06))
low=np.where(x>.1,.135,.135-np.clip((.1-x)/.1,0,1)*.28); low=.135-.27*(lambda t:t*t*(3-2*t))(np.clip((.12-x)/.1,0,1))-.05*(lambda t:t*t*(3-2*t))(np.clip((-.2-x)/.15,0,1))
shell=smax(.018,out,low-y)
earhole=box([x,y,az],(-.03,-.045,.28),(.062,.085,.2),.05); shell=smax(.014,shell,-earhole)
slot=lambda cx,cz,hx,cy=.36:box([x,y,az],(cx,cy,cz),(hx,.2,.013),.012)
for a in((.13,.03,.05),(-.03,.03,.06),(-.2,.035,.05),(.07,.165,.055),(-.1,.175,.06)): shell=smax(.008,shell,-np.maximum(slot(*a),-(out+.03)))
groove=abs(x+.06-.12*(y-.1))-.006; shell=smax(.006,shell,-np.maximum(np.maximum(groove,-(out+.012)),.05-y))
shell=np.maximum(shell,-(np.minimum(S,skull+.02)-.012))
pad_=smax(.01,np.maximum(out+.022,(low-.012)-y),-(S-.004)); pad_=np.maximum(pad_,-earhole-.01)
screw=[ell([x,y,az],(.13,.165,.265),(.022,.022,.03)),ell([x,y,az],(-.2,.1,.27),(.018,.018,.03))]
strap=[cone([x,y,az],(.065,.03,.262),(.1,-.2,.175),.011),cone([x,y,az],(-.13,-.03,.262),(.1,-.2,.175),.011),cone([x,y,az],(.1,-.2,.175),(.16,-.315,.07),.011),cone([x,y,az],(.16,-.315,.07),(.165,-.325,0),.014)]
th=np.arctan2(z,x+.05); strands=.007*np.sin(th*46+np.sin(y*14+th*3)*1.3+y*9)+.005*np.sin(th*83-y*17)
hair=smax(.02,S-.03-strands-.02*np.clip((-.1-y)*4,0,1),y-.16,x+.035+.12*np.clip(-y-.05,0,1)*.0,-.33+.05*np.sin(th*17)-y,np.where(x>-.1,-.02-y,-1)); hair=np.maximum(np.maximum(hair,-earhole-.005),np.maximum(np.hypot(x+.06,z*.95)-.27,-.27-y))
put('hair',g,hair,(.2,.13,.08,1)); put('u_helmet',g,np.minimum(shell,pad_),(1,0,0,1))
put('shell',g,shell,(.85,.86,.88,1)); put('hpad',g,pad_,(.06,.06,.07,1)); put('strap',g,np.minimum.reduce(strap+screw),(.1,.1,.1,1))
# visor: a curved sheet hung from the brow
n,m=28,7; vv=[];ff=[]
for i in range(n+1):
    a=(i/n-.5)*2; th=a*1.42
    for j in range(m+1):
        t=j/m; top=.165-.03*abs(a)**3; bot=-.115+.15*abs(a)**2.6; yy=top+(bot-top)*t; r=1+.02*np.sin(t*2)
        vv.append(((-.02+.385*np.cos(th)**.9*r if np.cos(th)>0 else -.02),yy,.3*np.sin(th)*r))
for i in range(n):
    for j in range(m): a=i*(m+1)+j; ff.append([a,a+1,a+m+2,a+m+1])
vv=np.array(vv)@M[:3,:3].T+M[:3,3]; mesh('visor',vv,ff,col=(.4,.6,.8,1))
keep,Pn=neckline(P,ws,J); mesh('body',Pn,[f for f in hb if 'all' in sys.argv or keep[f].all()],col=(.78,.58,.48,1))
for s in 'lr': mesh('eye'+s,P,[f for f,gg in zip(F,G) if gg==f'helper-{s}-eye'],col=(.95,.95,.95,1))
bpy.ops.wm.save_as_mainfile(filepath=OUT+'/gear.blend'); print('t',round(time.time()-t0,1),{o.name:len(o.data.vertices) for o in bpy.data.objects if o.type=='MESH'})
for o in bpy.data.objects:
    if o.name=='visor' or o.name.startswith('u_'): o.hide_render=True
c=lambda k:(lambda q:(q[0],-q[2],q[1]))(J[k][:3,3])
shots('helmet',target=c('head'),size=1.2); shots('glove',target=c('handR'),size=.9,views=((20,10),(-60,20),(150,10),(-100,-20))); shots('skate',target=c('footR'),size=1.1,views=((30,15),(-90,5),(0,30),(150,10)))
