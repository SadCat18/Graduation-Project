import { describe, expect, it, vi } from 'vitest'
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { createStreetAssetCache, disposeStreetScene } from './streetModelAssets'
import { createBoardModel } from './sceneModel'
import { normalizeBoardScene } from './sceneDimensions'
import { streetModelForSelection } from './streetModelRegistry'
import { demoSelection, studyParts } from './studioDemo'

describe('street model resource ownership', () => {
  it('deduplicates each request and preserves borrowed resources until cache disposal', async () => {
    const item = { key:'deck' }, resource = { id:'result' }
    const load = vi.fn(async () => resource), dispose = vi.fn()
    const cache = createStreetAssetCache(load, dispose)
    const first = cache.request(item)
    expect(cache.request(item)).toBe(first)
    await expect(first).resolves.toBe(resource)
    expect(cache.ready(item)).toBe(resource)
    expect(load).toHaveBeenCalledTimes(1)
    expect(dispose).not.toHaveBeenCalled()
    cache.dispose()
    cache.dispose()
    expect(dispose.mock.calls).toEqual([[resource]])
    await expect(cache.request(item)).resolves.toBeNull()
  })

  it('aborts outstanding requests and releases a late parser result exactly once', async () => {
    let complete, gotSignal
    const resource = { id:'parsed-too-late' }
    const dispose = vi.fn()
    const cache = createStreetAssetCache((_, signal) => {
      gotSignal = signal; return new Promise(resolve => { complete = resolve })
    }, dispose)
    const pending = cache.request({ key:'deck' })
    await Promise.resolve()
    cache.dispose()
    expect(gotSignal.aborted).toBe(true)
    complete(resource)
    await expect(pending).resolves.toBeNull()
    expect(dispose.mock.calls).toEqual([[resource]])
  })

  it('retains a generic fallback on a failed fetch or parser without retrying every frame', async () => {
    const key = { key:'149' }, load = vi.fn(async () => { throw Error('bad response') })
    const dispose = vi.fn(), cache = createStreetAssetCache(load, dispose)
    await expect(cache.request(key)).resolves.toBeNull()
    await expect(cache.request(key)).resolves.toBeNull()
    expect(cache.ready(key)).toBeNull()
    expect(load).toHaveBeenCalledTimes(1)
    cache.dispose()
    expect(dispose).not.toHaveBeenCalled()
  })
})

describe('street assets mount in the centimetre studio', () => {
  it('mounts the two independently oriented trucks and four wheels, and splits grip and hardware slots', () => {
    const selection = { ...demoSelection(), TRUCK:studyParts.TRUCK[1], WHEEL:studyParts.WHEEL[1] }
    const material = new MeshBasicMaterial(), resources = {}
    const wrap = (slot, dims, y = 0) => {
      const item = streetModelForSelection(slot, selection[slot])
      const scene = new Group(), mesh = new Mesh(new BoxGeometry(...dims), material)
      mesh.position.y = y; scene.add(mesh)
      resources[slot] = { item, scene }
      return mesh.geometry
    }
    const deck = wrap('DECK', [.20955,.0103,.81153], -.00515)
    wrap('TRUCK',[.2159,.02,.04],-.055)
    wrap('WHEEL',[.0335,.054,.054])
    const grip = new Mesh(new BoxGeometry(.201,.001,.802), material)
    grip.name = resources.DECK.item.anchors.gripNode; resources.DECK.scene.add(grip)
    const shared = vi.spyOn(deck,'dispose')
    const procedural = 'maple rail deck grip ghost alloy steel blackAlloy rubber riser wheel ink cream bearing boltSlots'
    const materials = Object.fromEntries(procedural.split(' ').map(key => [key,material]))
    const board = createBoardModel(normalizeBoardScene(selection), materials, resources)
    const bySlot = (build,slot)=>build.parts.filter(p=>p.group.name===slot).map(p=>p.group)
    try {
      const deckRoot = bySlot(board,'DECK')[0], gripRoot = bySlot(board,'GRIP')[0]
      expect(deckRoot.getObjectByName(grip.name)).toBeUndefined()
      expect(gripRoot.getObjectByName(grip.name).userData.category).toBe('GRIP')
      expect(new Box3().setFromObject(deckRoot).max.x).toBeCloseTo(20.955/2)
      const trucks = bySlot(board,'TRUCK')
      expect(trucks.map(group=>group.children[0].rotation.y)).toEqual([Math.PI,0])
      expect(trucks.map(group=>group.children[0].position.y)).toEqual([-1.03,-1.03])
      const wheel = bySlot(board,'WHEEL')[0].children[0]
      expect(wheel.position.y).toBeCloseTo(-6.53)
      expect(wheel.position.z).toBeCloseTo(-20.5175)
      expect(Math.abs(wheel.position.x)).toBeCloseTo(21.59/2-3.35/2-.23)
      expect(wheel.rotation.y).toBe(Math.PI)
      expect(bySlot(board,'WHEEL')).toHaveLength(4)
      const partial = createBoardModel(normalizeBoardScene({...selection,GRIP:null,BEARING:null,HARDWARE:null}),materials,resources)
      try {
        expect(bySlot(partial,'GRIP')[0].children).toHaveLength(0)
        expect(bySlot(partial,'BEARING').every(group=>!group.children.length)).toBe(true)
        expect(bySlot(partial,'HARDWARE').every(group=>!group.children.length)).toBe(true)
      } finally { partial.dispose() }
    } finally {
      board.dispose()
      expect(shared).not.toHaveBeenCalled()
      // Geometry is per loaded GLB; synthetic test groups share a single material.
      for (const {scene} of Object.values(resources)) disposeStreetScene(scene)
    }
    expect(shared).toHaveBeenCalledTimes(1)
  })
})
