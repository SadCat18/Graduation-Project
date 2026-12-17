import { deckOutline, deckSurfaceHeight, normalizeStageView } from './sceneDimensions'

const VIEW = {
  assembled: [.86,1.055,.13], top:[0,.024,Math.PI/2],
  exploded:[.86,1.96,-.41], side:[Math.PI/2,Math.PI/2-.012,.015]
}
const W = 760, H = 370
const dot = (p,v) => p[0]*v[0]+p[1]*v[1]+p[2]*v[2]
const v = (point, shift) => point.map((value,i)=>value+(shift?.[i] || 0))

export function projectBoardDiagram(data, requestedView) {
  const view = normalizeStageView(requestedView)
  const [theta,phi,roll] = VIEW[view], expanded = view === 'exploded'
  const d=data.dimensions, has=data.present
  const dir = [Math.sin(phi)*Math.sin(theta),Math.cos(phi),Math.sin(phi)*Math.cos(theta)]
  const right = [Math.cos(theta),0,-Math.sin(theta)]
  const up = [-Math.cos(phi)*Math.sin(theta),Math.sin(phi),-Math.cos(phi)*Math.cos(theta)]
  const transform = p => {
    const x=dot(p,right), y=dot(p,up)
    return [x*Math.cos(roll)+y*Math.sin(roll),x*Math.sin(roll)-y*Math.cos(roll)]
  }
  const raw = [], rawLabels = {}, virtual = !Object.values(has).some(Boolean)
  const add = (category, cls, points, closed = true) => raw.push({ category, cls, points, closed,
    depth:points.reduce((sum,p)=>sum+dot(p,dir),0)/points.length })
  const label = (category, p) => { rawLabels[category] = p }
  const outline = deckOutline(d,5)
  const shape = (surface, xScale=1, zScale=1) => outline.map(([x,z])=>{
    const X=x*xScale, Z=z*zScale
    return [X,deckSurfaceHeight(X,Z,d)+surface,Z]
  })
  if (has.DECK) {
    const top = shape(0), bottom = shape(-d.deckThickness)
    add('DECK','deck-lacquer',bottom)
    for(let i=0;i<top.length;i++) {
      const j=(i+1)%top.length
      add('DECK','deck-rail',[top[i],top[j],bottom[j],bottom[i]])
    }
    add('DECK','deck-wood',top)
  } else {
    add('DECK','deck-outline',shape(0))
  }
  label('DECK', [0,1,-d.deckLength*.28])
  if (has.GRIP) {
    const up=expanded ? 8.3 : .1
    add('GRIP','grip',shape(up,Math.min(.968,d.gripWidth/d.deckWidth),Math.min(.974,d.gripLength/d.deckLength)))
    label('GRIP',[0,up,d.deckLength*.13])
  }
  const mountOffset=d.deckWheelbase*.5+2.42
  const mountY=-d.deckThickness-d.riser, axleY=mountY-d.truckHeight
  const axle=d.axleWidth/2, outer=axle-.3, inner=outer-d.wheelWidth
  const ring=(x, y, z, radius) => Array.from({length:24},(_,i)=>{
    const a=i*Math.PI/12
    return [x,y+radius*Math.cos(a),z+radius*Math.sin(a)]
  })
  for (const end of [-1,1]) {
    const Z=end*mountOffset
    if (has.RISER) {
      const sy=expanded?-4.15:0, sz=expanded?end*1.3:0
      add('RISER','riser',[[-3,mountY+sy,Z-3.76+sz],[3,mountY+sy,Z-3.76+sz],
        [3,mountY+sy,Z+3.76+sz],[-3,mountY+sy,Z+3.76+sz]])
      if (end===1) label('RISER',[0,mountY+sy,Z+sz])
    }
    if (has.TRUCK) {
      const sy=expanded?-8.8:0, sz=expanded?end*2.3:0
      add('TRUCK','truck',[[-3,mountY+sy,Z-3.6+sz],[3,mountY+sy,Z-3.6+sz],
        [2.65,mountY+sy,Z+3.5+sz],[-2.65,mountY+sy,Z+3.5+sz]])
      add('TRUCK','truck-pivot',[[0,mountY+sy,Z+end*1.6+sz],[0,axleY+sy,Z+sz]],false)
      add('TRUCK','truck-axle',[[-axle,axleY+sy,Z+sz],[0,axleY+.28+sy,Z+sz],[axle,axleY+sy,Z+sz]],false)
      if (end===-1) label('TRUCK',[0,axleY+.7+sy,Z+sz])
    }
    if (has.HARDWARE) {
      const sh=[expanded?-1:0,expanded?4.1:0,expanded?end*1.8:0]
      for (const x of [-2.065,2.065]) for (const z of [Z-2.42,Z+2.42]) {
        const y=deckSurfaceHeight(x,z,d)+.18
        const hex=Array.from({length:8},(_,i)=>v([x+.38*Math.cos(i*Math.PI/4),y,z+.38*Math.sin(i*Math.PI/4)],sh))
        add('HARDWARE','hardware',hex)
      }
      if(end===1) label('HARDWARE',v([1.8,.55,Z],sh))
    }
    for(const side of [-1,1]) {
      const wheelShift=expanded?[side*7.7,-12.35,end*4.3]:[0,0,0]
      const bearingShift=expanded?[side*11.3,-12.35,end*4.3]:[0,0,0]
      if(has.WHEEL) {
        const wheelRadius=d.wheelDiameter/2
        const nearX=dir[0]*side>=0 ? side*outer : side*inner
        const farX=dir[0]*side>=0 ? side*inner : side*outer
        const a=ring(nearX,axleY,Z,wheelRadius).map(p=>v(p,wheelShift))
        const b=ring(farX,axleY,Z,wheelRadius).map(p=>v(p,wheelShift))
        add('WHEEL','wheel-wall',b)
        for(let i=0;i<a.length;i++){
          const j=(i+1)%a.length
          add('WHEEL','wheel-wall',[b[i],b[j],a[j],a[i]])
        }
        add('WHEEL','wheel-face',a)
        const ink=ring(nearX+Math.sign(dir[0])*.034,axleY,Z,wheelRadius*.68).map(p=>v(p,wheelShift))
        add('WHEEL','wheel-ink',ink)
        if(end===-1&&side===1) label('WHEEL',v([nearX,axleY+.66,Z],wheelShift))
      }
      if(has.BEARING) {
        const nearX=dir[0]*side>=0 ? side*outer : side*inner
        const farX=dir[0]*side>=0 ? side*inner : side*outer
        for(const [i,x] of [farX,nearX].entries()){
          const direction=Math.sign(dir[0])||1
          const faceX=x+(i===1? direction : -direction)*.1
          add('BEARING','bearing',ring(faceX,axleY,Z,1.11).map(p=>v(p,bearingShift)))
          if(i===1) add('BEARING','bearing-inner',ring(faceX+direction*.05,axleY,Z,.65).map(p=>v(p,bearingShift)))
        }
        if(end===1&&side===1) label('BEARING',v([nearX,axleY+.62,Z],bearingShift))
      }
    }
  }
  // Treat deck faces as occlusion masks: depth-sorting whole polygons alone
  // would show remote wheel and baseplate faces through large deck polygons.
  const fromAbove = dir[1] >= 0
  const layer = poly => {
    if (poly.cls === 'deck-outline') return fromAbove ? 1 : 0
    if (poly.category === 'DECK') {
      if (poly.cls === 'deck-rail') return 1.1
      return (poly.cls === 'deck-wood') === fromAbove ? 1.2 : 1
    }
    if (poly.category === 'GRIP') return fromAbove ? 1.3 : 0
    if (poly.category === 'HARDWARE') return fromAbove ? 1.4 : .1
    return fromAbove ? 0 : 2
  }
  const depths = raw.sort((a,b)=>layer(a)-layer(b)||a.depth-b.depth)
  const all=raw.flatMap(poly=>poly.points.map(transform))
  const extrema=all.reduce((b,[x,y])=>[Math.min(x,b[0]),Math.min(y,b[1]),Math.max(x,b[2]),Math.max(y,b[3])],[Infinity,Infinity,-Infinity,-Infinity])
  const [x0,y0,x1,y1]=extrema, cx=(x0+x1)/2, cy=(y0+y1)/2
  const scale=Math.min((W-72)/Math.max(2,x1-x0),(H-64)/Math.max(2,y1-y0),14)
  const fitted=p=>{const [x,y]=transform(p);return [(W/2+(x-cx)*scale).toFixed(1),(H/2+(y-cy)*scale).toFixed(1)]}
  return {
    width:W,height:H,empty:virtual,
    polys:depths.map(({category,cls,points,closed})=>({category,cls,
      d:points.map((point,i)=>(i?'L':'M')+fitted(point).join(',')).join('')+(closed?'Z':'')})),
    labels:Object.fromEntries(Object.entries(rawLabels).map(([key,p])=>[key,fitted(p)]))
  }
}
