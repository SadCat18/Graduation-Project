import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { URL as FileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { studyParts } from './studioDemo'
import {
  STREET_MODELS, STREET_MODEL_AXES, STREET_MODEL_LICENSE, STREET_MODEL_METER_TO_SCENE,
  streetModelFor, streetModelForSelection
} from './streetModelRegistry'

const fixture = name => JSON.parse(readFileSync(new FileURL('../../../docs/equipment-data/' + name, import.meta.url), 'utf8'))
const old = fixture('normalized-equipment.reference.v2.json').variants
const pilot = fixture('studio-starter-pilot-20261217.json').variants
const from = (variants,key) => variants.find(row => row.key === key)

describe('reviewed street GLB identities, dimensions and source bytes', () => {
  it('resolves only the five exact category/variant pairs without name, alias or category fallbacks', () => {
    expect(STREET_MODELS).toHaveLength(5)
    expect(STREET_MODELS.map(e => e.category)).toEqual(['DECK','TRUCK','TRUCK','WHEEL','WHEEL'])
    expect(new Set(STREET_MODELS.map(e => e.key)).size).toBe(5)
    expect(new Set(STREET_MODELS.map(e => e.url)).size).toBe(5)
    for (const model of STREET_MODELS) {
      expect(streetModelFor(model.category, model.key)).toBe(model)
      expect(streetModelFor('BEARING', model.key)).toBeNull()
      expect(streetModelFor(model.category, model.key.toLowerCase())).toBeNull()
      expect(streetModelFor(model.category, model.key + ' ')).toBeNull()
      expect(streetModelFor(model.category, model.assetId)).toBeNull()
      expect(streetModelFor(model.category, model.productKey)).toBeNull()
      expect(Object.isFrozen(model.dimensions)).toBe(true)
      expect(Object.isFrozen(model.anchors)).toBe(true)
    }
    expect(streetModelFor('TRUCK', 'TRUCK-001--size-144-stage-11-hollow')).toBeNull()
    expect(streetModelFor('WHEEL', 'WHEEL-001--diameter-52-hardness-101a-shape-formula-four-classic')).toBeNull()
    expect(streetModelFor('WHEEL', 'WHEEL-001--diameter-54-hardness-99a-shape-formula-four-conical')).toBeNull()
    expect(streetModelFor('DECK', '__proto__')).toBeNull()
    expect(streetModelFor('DECK', {})).toBeNull()
  })

  it('allows the verified local demo and reviewed pilot, but not old contradictory live catalog rows', () => {
    for (const row of STREET_MODELS) {
      const demo = studyParts[row.category].find(part => part.key === row.key)
      expect(streetModelForSelection(row.category,demo)).toBe(row)
      expect(from(old,row.key)).toBeTruthy()
      if (row.category === 'WHEEL') {
        expect(streetModelForSelection(row.category,from(old,row.key))).toBeNull()
        expect(streetModelForSelection(row.category,from(pilot,row.key))).toBe(row)
      } else expect(streetModelForSelection(row.category,from(old,row.key))).toBe(row)
    }
  })

  it('keeps the procedural fallback on unknown, conflicting or nonnumeric dimensions and products', () => {
    const deck = studyParts.DECK[0], truck = studyParts.TRUCK[1], wheel = studyParts.WHEEL[1]
    expect(streetModelForSelection('DECK', {...deck,specs:{...deck.specs,widthInch:8.5}})).toBeNull()
    expect(streetModelForSelection('DECK', {...deck,specs:{...deck.specs,wheelbaseInch:null}})).toBeNull()
    expect(streetModelForSelection('DECK', {...deck,productKey:'UNRELATED'})).toBeNull()
    expect(streetModelForSelection('DECK', {...deck,specs:{...deck.specs,tailInch:6.5}})).toBeNull()
    expect(streetModelForSelection('TRUCK', {...truck,specs:{...truck.specs,heightMm:48}})).toBeNull()
    expect(streetModelForSelection('TRUCK', {...truck,specs:{...truck.specs,axleWidthInch:'8.5'}})).toBeNull()
    expect(streetModelForSelection('TRUCK', {...truck,specs:{...truck.specs,construction:'Stage 11 Mid'}})).toBeNull()
    expect(streetModelForSelection('WHEEL', {...wheel,specs:{...wheel.specs,contactPatchMm:16.4}})).toBeNull()
    expect(streetModelForSelection('WHEEL', {...wheel,specs:{...wheel.specs,contactPatchMm:undefined}})).toBeNull()
    expect(streetModelForSelection('WHEEL', {...wheel,specs:{...wheel.specs,hardnessScale:'B'}})).toBeNull()
    expect(streetModelForSelection('WHEEL', {...wheel,specs:{...wheel.specs,diameterMm:Infinity}})).toBeNull()
    expect(streetModelForSelection('TRUCK', {...wheel,category:'TRUCK'})).toBeNull()
    expect(streetModelForSelection('RISER',{})).toBeNull()
  })

  it('ships tightly versioned self-contained GLBs with verified bytes, scale and assembly anchors', () => {
    expect(STREET_MODEL_AXES).toEqual({up:'+Y',nose:'+Z',axle:'X',handedness:'right'})
    expect(STREET_MODEL_METER_TO_SCENE).toBe(100)
    expect(STREET_MODEL_LICENSE).toBe('MIT')
    const filenames=readdirSync(new FileURL('../../public/board-studio/parts/v1/',import.meta.url)).filter(n=>n.endsWith('.glb')).sort()
    expect(filenames).toEqual(STREET_MODELS.map(e=>e.assetId+'.glb').sort())
    for (const model of STREET_MODELS) {
      const buf=readFileSync(new FileURL('../../public'+model.url,import.meta.url))
      expect(buf.toString('ascii',0,4)).toBe('glTF')
      expect(buf.readUInt32LE(4)).toBe(2)
      expect(buf.readUInt32LE(8)).toBe(buf.length)
      expect(buf.length).toBe(model.bytes)
      expect(createHash('sha256').update(buf).digest('hex')).toBe(model.sha256)
      const n=buf.readUInt32LE(12)
      expect(buf.toString('ascii',16,20)).toBe('JSON')
      const data=JSON.parse(buf.toString('utf8',20,20+n))
      expect(buf.toString('ascii',24+n,28+n)).toBe('BIN\u0000')
      expect(data.asset.extras.unit).toBe('metre')
      expect(model.units).toBe('m')
      expect(data.asset.extras.id).toBe(model.assetId)
      expect(new URL(model.sourceUrl).protocol).toBe('https:')
      expect(data.asset.extras.sourceUrl).toBe(model.studySourceUrl || model.sourceUrl)
      expect([...data.buffers,...(data.images || [])].every(r=>r.uri==null)).toBe(true)
      if (model.category==='DECK') {
        expect(data.asset.extras.anchors.frontTruck).toEqual(model.anchors.frontTruck)
        expect(data.asset.extras.anchors.rearTruck).toEqual(model.anchors.rearTruck)
        expect(data.nodes.some(node=>node.name.replaceAll(' ','_')===model.anchors.gripNode)).toBe(true)
      }
      if (model.category==='TRUCK') {
        expect(model.anchors.axle[1]*STREET_MODEL_METER_TO_SCENE).toBeCloseTo(-5.5,8)
        expect(data.asset.extras.anchors.axle).toEqual(model.anchors.axle)
        expect(model.anchors.rearRotateY).toBe(Math.PI)
      }
      if (model.category==='WHEEL') {
        expect(model.anchors.hub).toEqual([0,0,0])
        expect(model.anchors.leftRotateY).toBe(Math.PI)
      }
    }
  })
})
