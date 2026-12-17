import bpy, math, os, sys, tempfile
from pathlib import Path
from mathutils import Vector
from math import sin,cos,pi
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
def mat(n,col,metal=0,r=.33):
 m=bpy.data.materials.new(n);m.diffuse_color=(*col,1);m.use_nodes=True
 b=m.node_tree.nodes.get("Principled BSDF");b.inputs["Base Color"].default_value=(*col,1);b.inputs["Metallic"].default_value=metal;b.inputs["Roughness"].default_value=r
 return m
green=mat("Forest lacquer",(.022,.088,.053),.24,.27); dark=mat("Deep design line",(.013,.038,.029),.17,.34); maple=mat("Maple veneer",(.62,.37,.16),0,.42); ply=mat("Ply seam",(.24,.116,.052),0,.49)
grip=mat("Graphite grip tape",(.034,.036,.035),.02,.93)
nodes=grip.node_tree.nodes;links=grip.node_tree.links
noise=nodes.new('ShaderNodeTexNoise');noise.inputs["Scale"].default_value=185;noise.inputs["Detail"].default_value=1.7
bump=nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.30;bump.inputs['Distance'].default_value=.028
links.new(noise.outputs["Fac"],bump.inputs["Height"]);links.new(bump.outputs["Normal"],nodes.get("Principled BSDF").inputs["Normal"])
alu=mat("Brushed alloy",(.42,.49,.50),.7,.24); steel=mat("Hardware",(.095,.115,.12),.7,.29); ivory=mat("Warm ivory urethane",(.84,.77,.60),.04,.34); wheelring=mat("Rubber seals",(.09,.115,.105),.09,.48); gold=mat("Gold ink",(.94,.68,.32),.26,.41); lime=mat("Sage ink",(.47,.66,.46),.10,.38)
def solid(name, verts,faces,m):
 me=bpy.data.meshes.new(name);me.from_pydata(verts,[],faces);me.update();o=bpy.data.objects.new(name,me);bpy.context.collection.objects.link(o);o.data.materials.append(m);return o
def bevel(o,amount,seg=3):
 v=o.modifiers.new('Round profiles','BEVEL');v.width=amount;v.segments=seg
 o.modifiers.new('Weighted normals','WEIGHTED_NORMAL');return o
def cyl(name,a,b,r,m,segments=48,be=.022):
 a,b=Vector(a),Vector(b);d=b-a
 bpy.ops.mesh.primitive_cylinder_add(vertices=segments,radius=r,depth=d.length,location=(a+b)/2)
 o=bpy.context.object;o.name=name;o.rotation_euler=d.to_track_quat('Z','Y').to_euler();o.data.materials.append(m)
 for p in o.data.polygons:p.use_smooth=len(p.vertices)==4
 return bevel(o,be)
def cube(name,loc,dim,m,amount=.04):
 bpy.ops.mesh.primitive_cube_add(size=1,location=loc);o=bpy.context.object;o.name=name;o.dimensions=dim;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(m);return bevel(o,amount)
# Units are chosen so 31.95 in is 7.44 scene units.
U=7.44/31.95
NOSE=3.749
TAIL=7.44-NOSE
W=8.25*U/2
def surface(x,y):
 a=abs(y);limit=NOSE if y>=0 else TAIL
 start=2.16 if y>=0 else 2.13
 u=max(0,(a-start)/(limit-start));kick=(.65 if y>=0 else .60)*u**1.20
 return .108*(abs(x)/W)**2 * (1-u**2) + kick
def bez(a,b,c,d,t):
 return tuple((1-t)**3*a[k]+3*(1-t)**2*t*b[k]+3*(1-t)*t*t*c[k]+t**3*d[k] for k in (0,1))
def board(name,z,t,m):
 z*=.55; t*=.55
 # Near-parallel center rails and broad rounded ends for a popsicle street deck.
 # Original profile informed by published dimensions, not a scanned mould.
 outline=[]
 curves=[
 ((0,-TAIL),(.60,-TAIL),(.90,-TAIL+.42),(.929,-2.58)),
 ((.929,-2.58),(.95,-1.90),(W,-.93),(W,0)),
 ((W,0),(W,1.00),(.960,1.95),(.950,2.61)),
 ((.950,2.61),(.920,NOSE-.41),(.60,NOSE),(0,NOSE)),
 ((0,NOSE),(-.60,NOSE),(-.920,NOSE-.41),(-.950,2.61)),
 ((-.950,2.61),(-.960,1.95),(-W,1.00),(-W,0)),
 ((-W,0),(-W,-.93),(-.95,-1.90),(-.929,-2.58)),
 ((-.929,-2.58),(-.90,-TAIL+.42),(-.60,-TAIL),(0,-TAIL))]
 for controls in curves:
  outline.extend(bez(*controls,i/20) for i in range(20))
 n=len(outline);rings=16
 v=[];f=[]
 for side in range(2):
  height=z+side*t;center=len(v);v.append((0,0,height))
  for ring in range(1,rings+1):
   for x,y in outline:
    p=ring/rings;v.append((x*p,y*p,surface(x*p,y*p)+height))
  for i in range(n):
   j=(i+1)%n
   face=(center,center+1+i,center+1+j)
   f.append(face if side else face[::-1])
   for ring in range(1,rings):
    lo=center+1+(ring-1)*n; hi=lo+n
    face=(lo+i,hi+i,hi+j,lo+j)
    f.append(face if side else face[::-1])
 outer=1+(rings-1)*n; upper=outer+1+rings*n
 for i in range(n):
  j=(i+1)%n;f.append((outer+i,outer+j,upper+j,upper+i))
 o=solid(name,v,f,m)
 for poly in o.data.polygons:poly.use_smooth=True
 return bevel(o,.012,2)

def inkline(name,points,r,m,off=-.091):
 cu=bpy.data.curves.new(name,'CURVE');cu.dimensions='3D';cu.bevel_depth=r;cu.bevel_resolution=3
 sp=cu.splines.new('POLY');sp.points.add(len(points)-1)
 for p,(x,y) in zip(sp.points,points): p.co=(x,y,surface(x,y)+off,1)
 o=bpy.data.objects.new(name,cu);bpy.context.collection.objects.link(o);o.data.materials.append(m)
board('Lower lacquer',-.15,.034,green)
for i in range(5):board('Sliced maple',-.115+i*.021,.022,maple if i%2==0 else ply)
board('Grip',-.007,.032,grip)
# abstract original contour print; no brand graphics
for j in range(6):
 points=[(.71*sin(v*2.15+j*.26),v) for v in [(-2.75+i*5.50/99) for i in range(100)]]
 inkline('Topographic ink '+str(j),points,.009,lime if j in (0,4) else dark)
for k in range(9):
 y=-.7+k*.145;inkline('Ticks',[(.46,y),(.62,y+.07)],.008,gold)
parts=[]
for y in (-(14.25/2+.955)*U,(14.25/2+.955)*U):
 before={o.name for o in bpy.context.scene.objects}
 base=cube('Mount plate',(0,y,-.18),(.61,.72,.085),alu)
 # kingpin, bushings, axle and bridge
 cyl('Pivot',(0,y+.23,-.18),(0,y-.03,-.46),.113,alu)
 cyl('Kingpin',(0,y-.24,-.22),(0,y-.14,-.48),.078,steel)
 cyl('Cushion',(0,y-.16,-.41),(0,y-.13,-.43),.121,wheelring)
 cyl('Alloy hanger',(0,y,-.51),(.75,y,-.46),.081,alu)
 cyl('Alloy hanger',(0,y,-.51),(-.75,y,-.46),.081,alu)
 cyl('Axle',(-W,y,-.48),(W,y,-.48),.047,steel)
 for xx in (-.203,.203):
  for yy in (-.955*U,.955*U):
   cyl('Mount bolt',(xx,y+yy,-.21),(xx,y+yy,-.145),.034,steel)
   h=surface(xx,y+yy)-.035
   cyl('Flush screw head',(xx,y+yy,h-.041),(xx,y+yy,h+.008),.042,steel,24,.004)
 truck=[o for o in bpy.context.scene.objects if o.name not in before]
 parts.extend((o,Vector((0,0,-.46))) for o in truck)
 for side in (-1,1):
  before={o.name for o in bpy.context.scene.objects}
  v=lambda x:(side*x,y,-.48)
  cyl('Urethane wheel',v(.655),v(.939),52/25.4*U/2,ivory,64,.025)
  cyl('Side print ring',v(.937),v(.944),.163,lime,64,.004)
  cyl('Hub',v(.940),v(.948),.099,wheelring,48,.005)
  cyl('Bearing',v(.946),v(.952),.075,alu,40,.004)
  cyl('Nut',v(.950),v(.965),.044,steel,6,.004)
  parts.extend((o,Vector((side*.66,0,-.87))) for o in bpy.context.scene.objects if o.name not in before)
for o,_ in parts:o.location.z+=.048
def point(o,to):
 o.rotation_euler=(Vector(to)-o.location).to_track_quat('-Z','Y').to_euler()
def light(name,loc,power,size,color):
 bpy.ops.object.light_add(type="AREA",location=loc);o=bpy.context.object;o.name=name;o.data.energy=power;o.data.shape='DISK';o.data.size=size;o.data.color=color;point(o,(0,0,0))
light('Large softbox',(4,-2,-6),1050,5,(.86,.94,1))
light('Rim',(-4,1,-2),850,4,(.73,.99,.84))
light('Warm fill',(0,4,-4),650,5,(1,.91,.72))
light('Top fill',(4,2,5),925,5,(.91,.96,1))
light('Grip texture rim',(-5,-3,3.75),710,4,(1,.92,.78))
bpy.ops.object.camera_add(location=(6,-6,-7));cam=bpy.context.object
cam.data.type='ORTHO';cam.data.ortho_scale=9.2;point(cam,(0,0,-.32));cam.rotation_euler.rotate_axis('Z',-.19)
s=bpy.context.scene;s.camera=cam;s.render.engine='CYCLES';s.cycles.samples=64;s.cycles.use_denoising=False;s.render.film_transparent=True
s.render.resolution_x=1060;s.render.resolution_y=760;s.render.resolution_percentage=100;s.render.image_settings.file_format='PNG'
s.world.use_nodes=True;s.world.node_tree.nodes.get('Background').inputs[0].default_value=(.23,.28,.26,1);s.world.node_tree.nodes.get('Background').inputs[1].default_value=.45
s.view_settings.view_transform='AgX' if bpy.app.version[0]>=4 else 'Filmic'
out=Path(os.getenv("BOARD_RENDER_DIR", str(Path(tempfile.gettempdir()) / "skatehub-board-studio-renders")))
out.mkdir(parents=True,exist_ok=True)
requested=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['hero','exploded','side','top']
if requested != ['hero','exploded','side','top']:
 raise SystemExit("Render geometry states in order: -- hero exploded side top")
for fmt in requested:
 if fmt=='hero':
  cam.location=(7,-5,4.6);point(cam,(0,0,-.07));cam.rotation_euler.rotate_axis('Z',.23);cam.data.ortho_scale=8.0
 if fmt=='exploded':
  for obj,offset in parts:obj.location+=offset
  cam.location=(5,-5,-6);point(cam,(0,0,-.50));cam.rotation_euler.rotate_axis('Z',-.14);cam.data.ortho_scale=9
 if fmt=='side':
  for obj,offset in parts:obj.location-=offset
  cam.location=(9,0,0);point(cam,(0,0,.03));cam.data.ortho_scale=8.50
 if fmt=='top':
  cam.location=(0,0,10);cam.rotation_euler=(0,0,math.pi/2);cam.data.ortho_scale=8.53
 s.render.filepath=str(out/(fmt+'.png'));bpy.ops.render.render(write_still=True)
