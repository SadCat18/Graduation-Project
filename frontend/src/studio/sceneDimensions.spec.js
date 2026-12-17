import { describe, expect, it } from 'vitest'
import { Box3, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { deckOutline, deckSurfaceHeight, normalizeBoardScene, normalizeStageView, STUDIO_SLOTS } from './sceneDimensions'
import { projectBoardDiagram } from './sceneProjection'
import { createBoardModel } from './sceneModel'

const sample = {
  DECK:{ key:'DECK-825',label:'8.25″',specs:{ widthInch:8.25,lengthInch:31.95,wheelbaseInch:14.25 } },
  TRUCK:{ key:'TRUCK-144',specs:{ axleWidthInch:8.25,heightMm:55 } },
  WHEEL:{ key:'WHEEL-52',specs:{ diameterMm:52,widthMm:32,contactPatchMm:16 } },
  BEARING:{ key:'BEARING-608' },
  GRIP:{ key:'GRIP-9',specs:{ widthInch:9,lengthInch:33 } },
  HARDWARE:{ key:'HARDWARE-1',specs:{ lengthMm:25.4 } },
  RISER:{ key:'RISER-18',specs:{ heightMm:3.175 } }
}
function build(input) {
  const material = new MeshBasicMaterial()
  const names = 'maple rail deck grip ghost alloy steel blackAlloy rubber riser wheel ink cream bearing boltSlots'.split(' ')
  const parts = createBoardModel(normalizeBoardScene(input), Object.fromEntries(names.map(key => [key,material])))
  return { ...parts, close() { parts.dispose(); material.dispose() } }
}
function box(group) { return new Box3().setFromObject(group) }

describe('BoardStage street-deck geometry and dimensions', () => {
  it('defines the exact slot and view contracts and normalizes only source dimensions', () => {
    expect(Object.keys(STUDIO_SLOTS)).toEqual(['DECK','TRUCK','WHEEL','BEARING','GRIP','HARDWARE','RISER'])
    expect(normalizeStageView('fake')).toBe('assembled')
    expect(normalizeStageView('exploded')).toBe('exploded')
    const scene = normalizeBoardScene(sample)
    expect(scene.assumed).toEqual([])
    expect(scene.dimensions.deckWidth).toBeCloseTo(20.955)
    expect(scene.dimensions.deckLength).toBeCloseTo(81.153)
    expect(scene.dimensions.deckWheelbase).toBeCloseTo(36.195)
    expect(scene.dimensions.wheelDiameter).toBeCloseTo(5.2)
    expect(scene.dimensions.riser).toBeCloseTo(.3175)
    expect(scene.dimensions.wheelContact).toBeCloseTo(1.6)
  })

  it('leaves absent slots absent, reports unknown source sizes, and clamps bad values to visual fallbacks', () => {
    const scene = normalizeBoardScene({DECK:{key:'x',specs:{widthInch:'8.5',lengthInch:'31.75in',wheelbaseInch:99999}},
      WHEEL:{key:'y',specs:{ diameterMm:0, widthMm:'NaN' }}})
    expect(scene.present.TRUCK).toBe(false)
    expect(scene.dimensions.riser).toBe(0)
    expect(scene.assumed).toEqual(['DECK.lengthInch','DECK.wheelbaseInch','WHEEL.diameterMm','WHEEL.widthMm'])
    expect(scene.dimensions.deckWidth).toBeCloseTo(8.5*2.54)
    expect(Object.values(scene.dimensions).every(Number.isFinite)).toBe(true)
  })

  it('uses near-parallel broad rails, an upturned nose and tail, and correct face orientations', () => {
    const {dimensions} = normalizeBoardScene(sample)
    const outline = deckOutline(dimensions)
    const neg = outline.filter(([x]) => x < 0)
    expect(neg.some(([x,z])=> Math.abs(x) > dimensions.deckWidth*.465 && z > dimensions.deckLength*.30)).toBe(true)
    expect(neg.some(([x,z])=> Math.abs(x) > dimensions.deckWidth*.455 && z < -dimensions.deckLength*.30)).toBe(true)
    expect(deckSurfaceHeight(0, dimensions.deckLength / 2, dimensions)).toBeGreaterThan(5)
    expect(deckSurfaceHeight(0,-dimensions.deckLength / 2, dimensions)).toBeGreaterThan(5)
    expect(deckSurfaceHeight(0,0,dimensions)).toBe(0)
    expect(deckSurfaceHeight(dimensions.deckWidth / 2,0,dimensions)).toBeGreaterThan(0)
    const m=build(sample)
    try {
      const deck=m.parts.find(p=>p.group.name==='DECK').group
      const up=new Raycaster(new Vector3(0,22,1),new Vector3(0,-1,0))
      const down=new Raycaster(new Vector3(0,-22,1),new Vector3(0,1,0))
      expect(up.intersectObject(deck,true)[0]?.point.y).toBeCloseTo(0)
      expect(down.intersectObject(deck,true)[0]?.point.y).toBeCloseTo(-1.04)
    } finally { m.close() }
  })

  it('positions four wheels below the upright deck, two trucks and eight bearings without slot mixing', () => {
    const m=build(sample)
    try {
      const groups=key=>m.parts.filter(p=>p.group.name===key)
      expect(groups('WHEEL')).toHaveLength(4)
      expect(groups('TRUCK')).toHaveLength(2)
      expect(groups('BEARING')).toHaveLength(4)
      for (const {group,explode} of groups('WHEEL')) {
        expect(box(group).max.y).toBeLessThan(-4)
        expect(Math.abs(explode.x)).toBeGreaterThan(7)
        expect(group.children.every(obj=>obj.userData.category==='WHEEL')).toBe(true)
      }
      expect(groups('BEARING').reduce((n,{group})=> n + group.children.filter(obj=>obj.geometry.type==='RingGeometry').length,0)).toBe(16)
      expect(groups('DECK')[0].explode.length()).toBe(0)
    } finally { m.close() }
  })

  it('the static fallback shows only selected parts and tracks dimensions independently of WebGL', () => {
    const partial={DECK:sample.DECK,WHEEL:sample.WHEEL}
    const fallback=projectBoardDiagram(normalizeBoardScene(partial),'top')
    expect(fallback.empty).toBe(false)
    expect(new Set(fallback.polys.map(poly=>poly.category))).toEqual(new Set(['DECK','WHEEL']))
    expect(fallback.labels.TRUCK).toBeUndefined()
    const newer=projectBoardDiagram(normalizeBoardScene({...partial,WHEEL:{key:'56',specs:{diameterMm:56,widthMm:34}}}),'top')
    expect(newer.polys.find(poly=>poly.cls==='wheel-face').d).not.toEqual(fallback.polys.find(poly=>poly.cls==='wheel-face').d)
    const empty=projectBoardDiagram(normalizeBoardScene({}),'assembled')
    expect(empty.empty).toBe(true)
    expect(empty.polys.map(poly=>poly.cls)).toEqual(['deck-outline'])
  })

  it('the actual wheel geometry changes with size, and revised axle widths change outer wheel positions', () => {
    const a=build(sample), b=build({...sample, TRUCK:{key:'149',specs:{axleWidthInch:8.5,heightMm:55}},
      WHEEL:{key:'56',specs:{diameterMm:56,widthMm:34}}})
    const positive=m=>m.parts.find(p=>p.group.name==='WHEEL' && p.explode.x > 0).group
    try {
      const x=new Vector3(), y=new Vector3()
      box(positive(a)).getSize(x); box(positive(b)).getSize(y)
      expect(y.y-x.y).toBeCloseTo(.4,2)
      expect(box(positive(b)).max.x-box(positive(a)).max.x).toBeCloseTo(.3175,3)
      expect(y.x-x.x).toBeCloseTo(.2,2)
    } finally { a.close(); b.close() }
  })
})
