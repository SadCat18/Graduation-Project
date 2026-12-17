import {
  BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute,
  Group, LatheGeometry, Mesh, RingGeometry, Shape, Vector2, Vector3
} from 'three'
import { deckOutline, deckSurfaceHeight, STUDIO_SLOTS } from './sceneDimensions'
import { STREET_MODEL_METER_TO_SCENE } from './streetModelRegistry'

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0)
const PI2 = Math.PI * 2
const MOUNT_HALF_Z = 2.42, MOUNT_HALF_X = 2.065

function surface(dims, level, upward, scaleX = 1, scaleZ = 1) {
  const outline = deckOutline(dims,10), count = outline.length, rings = 20
  const pos = [0, level, 0], uv = [.5, .5], index = []
  for (let ring = 1; ring <= rings; ring++) {
    for (const [x, z] of outline) {
      const vx = x * ring / rings * scaleX, vz = z * ring / rings * scaleZ
      pos.push(vx, deckSurfaceHeight(vx, vz, dims) + level, vz)
      uv.push(.5 + vx / dims.deckWidth, .5 + vz / dims.deckLength)
    }
  }
  const triangle = (a, b, c) => upward ? index.push(a, c, b) : index.push(a, b, c)
  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count
    triangle(0, i + 1, next + 1)
    for (let ring = 2; ring <= rings; ring++) {
      const near = 1 + (ring - 2) * count, far = near + count
      triangle(near + i, far + i, far + next)
      triangle(near + i, far + next, near + next)
    }
  }
  return geometry(pos, uv, index)
}

function sidewall(dims) {
  const outline = deckOutline(dims,10), count = outline.length, pos = [], uv = [], index = []
  for (let i = 0; i <= count; i++) {
    const [x, z] = outline[i % count], top = deckSurfaceHeight(x, z, dims)
    pos.push(x, top - dims.deckThickness, z, x, top, z)
    uv.push(i / count, 0, i / count, 1)
    if (i > 0) {
      const p = (i - 1) * 2, q = i * 2
      index.push(p, q + 1, q, p, p + 1, q + 1)
    }
  }
  const g = geometry(pos, uv, index)
  const normal = g.getAttribute('normal')
  for (let r = 0; r < 2; r++) {
    const l = count * 2 + r, a = new Vector3().fromBufferAttribute(normal, r)
    a.add(new Vector3().fromBufferAttribute(normal, l)).normalize()
    normal.setXYZ(r, a.x, a.y, a.z); normal.setXYZ(l, a.x, a.y, a.z)
  }
  return g
}

function geometry(positions, uv, indices) {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setIndex(indices); g.computeVertexNormals()
  return g
}

function cBetween(geoCache, parent, lengthOrKey, a, b, top, bottom, material, segments = 14) {
  const start = new Vector3(...a), end = new Vector3(...b), delta = end.clone().sub(start)
  const length = delta.length(), key = lengthOrKey ?? JSON.stringify([length, top, bottom, segments])
  let geometry = geoCache.get(key)
  if (!geometry) {
    geometry = new CylinderGeometry(top, bottom, length, segments, 1, false)
    geoCache.set(key, geometry)
  }
  const mesh = new Mesh(geometry, material)
  mesh.position.copy(start).addScaledVector(delta, .5)
  mesh.quaternion.setFromUnitVectors(Y, delta.normalize())
  parent.add(mesh)
  return mesh
}

function roundedSlab(width, depth, height, radius) {
  const x = width / 2, z = depth / 2, r = radius
  const shape = new Shape()
  shape.moveTo(-x + r, -z); shape.lineTo(x - r, -z); shape.quadraticCurveTo(x, -z, x, -z + r)
  shape.lineTo(x, z - r); shape.quadraticCurveTo(x, z, x - r, z)
  shape.lineTo(-x + r, z); shape.quadraticCurveTo(-x, z, -x, z - r)
  shape.lineTo(-x, -z + r); shape.quadraticCurveTo(-x, -z, -x + r, -z)
  const g = new ExtrudeGeometry(shape, { depth: height * .76, steps: 1, curveSegments: 4,
    bevelEnabled: true, bevelSize: height * .12, bevelThickness: height * .12, bevelSegments: 2 })
  g.rotateX(-Math.PI / 2); g.translate(0, -height * .38, 0)
  return g
}

function wheelShape(dims) {
  const r = dims.wheelDiameter / 2, h = dims.wheelWidth / 2
  const shoulder = Math.max(.27, Math.min(.64, (dims.wheelWidth - dims.wheelContact) * .36, r * .22))
  const c = Math.min(h - shoulder * .45, dims.wheelContact / 2)
  const lip = Math.max(1.2, r - shoulder * 1.48)
  const profile = [[.73,-h+.14],[1.08,-h],[lip,-h],[r-shoulder*.82,-h+.10],[r-shoulder*.36,-h+.30],
    [r-.07,-c-.18],[r,-c],[r,c],[r-.07,c+.18],[r-shoulder*.36,h-.30],
    [r-shoulder*.82,h-.10],[lip,h],[1.08,h],[.73,h-.14],[.73,-h+.14]]
  const g = new LatheGeometry(profile.map(([radial, lateral]) => new Vector2(radial, lateral)), 32, 0, PI2)
  return g
}

function faceRing(rInner, rOuter, side) {
  const g = new RingGeometry(rInner, rOuter, 32)
  g.rotateY((side > 0 ? 1 : -1) * Math.PI / 2)
  return g
}
function wheelBore(parent, g, material, lateral, y, z) {
  const ring = new Mesh(g, material)
  ring.position.set(lateral, y, z); parent.add(ring)
  return ring
}

// GLB resources belong to the renderer's cache. Each mount clones only nodes,
// not expensive geometry, textures or materials.
function mountedStreetModel(group, asset, position, rotation = 0, keepMesh = null, scale = [1,1,1]) {
  const wrapper = new Group(), clone = asset.scene.clone(true), discard = []
  clone.traverse(object => {
    if (!object.isMesh) return
    if (keepMesh && !keepMesh(object)) discard.push(object)
    else object.userData.streetBorrowed = true
  })
  for (const object of discard) object.removeFromParent()
  wrapper.position.set(...position)
  wrapper.rotation.y = rotation
  wrapper.scale.set(...scale.map(value => value * STREET_MODEL_METER_TO_SCENE))
  wrapper.add(clone); group.add(wrapper)
}
const inScene = value => value * STREET_MODEL_METER_TO_SCENE

export function createBoardModel(data, m, street = {}) {
  const d = data.dimensions, model = new Group()
  const loadedDeck = street.DECK, loadedTruck = street.TRUCK, loadedWheel = street.WHEEL
  const parts = [], anchors = new Map(), reusable = new Map()
  function part(category, explode = [0, 0, 0]) {
    const target = new Group()
    target.name = category
    target.userData.category = category
    model.add(target)
    parts.push({ group: target, explode: new Vector3(...explode) })
    return target
  }
  function anchor(category, group, local) {
    if (!anchors.has(category)) anchors.set(category, { group, local: new Vector3(...local) })
  }
  const mountOffset = d.deckWheelbase / 2 + MOUNT_HALF_Z
  const lateralH = d.axleWidth / 2
  const axleClearance = loadedTruck ? inScene(loadedTruck.item.anchors.shaftClearanceM) : .30
  const wheelX = lateralH - d.wheelWidth / 2 - axleClearance
  const radius = d.wheelDiameter / 2
  let floor = -d.deckThickness
  const deck = part('DECK')
  anchor('DECK', deck, [-d.deckWidth * .06, 1.1, -d.deckLength * .27])
  if (data.present.DECK && loadedDeck) {
    mountedStreetModel(deck, loadedDeck, [0,0,0], 0, mesh => mesh.name !== loadedDeck.item.anchors.gripNode)
  } else if (data.present.DECK) {
    deck.add(new Mesh(surface(d, -d.deckThickness, false), m.deck))
    deck.add(new Mesh(surface(d, 0, true), m.maple))
    deck.add(new Mesh(sidewall(d), m.rail))
  } else {
    // A visual attachment reference only, not a selected deck or a purchaseable item.
    deck.add(new Mesh(surface(d, 0, true), m.ghost))
    deck.add(new Mesh(surface(d, -d.deckThickness, false), m.ghost))
  }
  const grip = part('GRIP', [0, 8.3, 0])
  anchor('GRIP', grip, [0, .3, d.deckLength * .08])
  if (data.present.GRIP && loadedDeck) {
    mountedStreetModel(grip, loadedDeck, [0,0,0], 0, mesh => mesh.name === loadedDeck.item.anchors.gripNode, [
      Math.min(1, d.gripWidth / d.deckWidth), 1, Math.min(1, d.gripLength / d.deckLength)
    ])
  } else if (data.present.GRIP) {
    grip.add(new Mesh(surface(d, .145, true, Math.min(.968, d.gripWidth / d.deckWidth),
      Math.min(.974, d.gripLength / d.deckLength)), m.grip))
  }

  const plateG = roundedSlab(6.0, 7.5, .83, .83)
  const padG = d.riser > 0 ? roundedSlab(6.1, 7.52, d.riser, .48) : null
  const wheelG = wheelShape(d)
  const keyholes = new BoxGeometry(.50, .027, .095)
  const bearingOuter = [faceRing(.51, 1.12, -1), faceRing(.51, 1.12, 1)]
  const bearingSeal = [faceRing(.61, .995, -1), faceRing(.61, .995, 1)]
  const wheelPrint = [faceRing(radius * .66, radius * .695, -1), faceRing(radius * .66, radius * .695, 1)]
  const wheelPrintFine = [faceRing(radius * .628, radius * .636, -1), faceRing(radius * .628, radius * .636, 1)]

  for (const end of [-1, 1]) {
    const truckAnchor = loadedDeck?.item.anchors[end > 0 ? 'frontTruck' : 'rearTruck']
    const [x, deckBottom, boltZ] = truckAnchor?.map(inScene) || [0,-d.deckThickness,end * mountOffset]
    const mountingBottom = deckBottom - d.riser
    const axleAnchor = loadedTruck?.item.anchors.axle
    const axleY = mountingBottom + (axleAnchor ? inScene(axleAnchor[1]) : -d.truckHeight)
    const z = boltZ + (axleAnchor ? end * inScene(axleAnchor[2]) : 0)
    if (data.present.WHEEL || data.present.TRUCK) floor = Math.min(floor, axleY - radius)
    const truck = part('TRUCK', [0, -8.8, end * 2.3])
    if (end === -1) anchor('TRUCK', truck, [x, axleY + .70, z])
    if (data.present.TRUCK && loadedTruck) {
      mountedStreetModel(truck, loadedTruck, [x,mountingBottom,boltZ],
        loadedTruck.item.anchors[end > 0 ? 'frontRotateY' : 'rearRotateY'])
    } else if (data.present.TRUCK) {
      const plate = new Mesh(plateG, m.alloy); plate.position.set(0, mountingBottom - .45, z); truck.add(plate)
      // Cast hanger: tapered, sloping arms join the pivot, with the steel axle separate.
      for (const side of [-1, 1]) {
        cBetween(reusable, truck, 'hanger-root', [side * .25, axleY - .1,z], [side * lateralH * .48, axleY + .11,z - .11 * end], .78, 1.43, m.alloy, 18)
        cBetween(reusable, truck, 'hanger-tip', [side * lateralH * .47, axleY + .11,z - .11 * end], [side * lateralH * .79,axleY+.05,z], .53, .78, m.alloy, 15)
      }
      cBetween(reusable, truck, 'full-axle', [-lateralH,axleY,z], [lateralH,axleY,z], .39,.39,m.steel,16)
      cBetween(reusable, truck, 'cast-pivot', [0, mountingBottom-.52,z+2.57*end], [0, axleY+.30,z-.32*end], .92,1.17,m.alloy,20)
      cBetween(reusable, truck, 'kingpin', [0,mountingBottom-.6,z-2.6*end], [0,axleY-.24,z-1.45*end], .47,.45,m.steel,12)
      cBetween(reusable, truck, 'bushing', [0,axleY+.88,z-1.71*end], [0,axleY+.11,z-1.50*end], .94,1.1,m.rubber,22)
      cBetween(reusable, truck, 'lock-pin', [0,axleY-.22,z-1.46*end], [0,axleY-.55,z-1.39*end], .63,.63,m.blackAlloy,6)
    }
    const pad = part('RISER', [0,-4.15, end * 1.3])
    if (end === 1) anchor('RISER', pad, [x, deckBottom - .18, boltZ])
    if (padG) {
      const mesh = new Mesh(padG,m.riser); mesh.position.set(x,deckBottom - d.riser * .5,boltZ); pad.add(mesh)
    }
    const hardware = part('HARDWARE', [-1,4.1, end * 1.8])
    if (end === 1) anchor('HARDWARE', hardware, [1.8, .55, boltZ + MOUNT_HALF_Z * .6])
    if (data.present.HARDWARE) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const x = MOUNT_HALF_X * sx, mountZ = boltZ + sz * MOUNT_HALF_Z
        const surfaceY = deckSurfaceHeight(x, mountZ, d)
        cBetween(reusable, hardware, 'screw-shank', [x,surfaceY+.04,mountZ], [x,surfaceY-d.hardwareLength,mountZ], .19,.19,m.steel,10)
        const y = surfaceY + (data.present.GRIP ? .175 : .045)
        cBetween(reusable, hardware, 'screw-head', [x,y-.20,mountZ], [x,y+.035,mountZ], .42,.28,m.steel,16)
        for (const angle of [0, Math.PI / 2]) {
          const slot = new Mesh(keyholes,m.boltSlots); slot.position.set(x,y+.040,mountZ); slot.rotation.y=angle+.38; hardware.add(slot)
        }
      }
    }
    for (const side of [-1, 1]) {
      const idx = side > 0 ? 1 : 0
      const wheel = part('WHEEL', [side * 7.7, -12.35, end * 4.3])
      if (end === -1 && side === 1) anchor('WHEEL', wheel, [side * (lateralH - .35), axleY+.66,z])
      if (data.present.WHEEL && loadedWheel) {
        const rotation = loadedWheel.item.anchors[side > 0 ? 'rightRotateY' : 'leftRotateY']
        mountedStreetModel(wheel, loadedWheel, [x + side * wheelX,axleY,z], rotation)
      } else if (data.present.WHEEL) {
        const roller = new Mesh(wheelG,m.wheel); roller.quaternion.setFromUnitVectors(Y,X)
        roller.position.set(side * wheelX,axleY,z); wheel.add(roller)
        const outer = side * (wheelX + d.wheelWidth / 2)
        wheelBore(wheel,wheelPrint[idx],m.ink,outer+side*.006,axleY,z)
        wheelBore(wheel,wheelPrintFine[idx],m.cream,outer+side*.007,axleY,z)
      }
      const bearings = part('BEARING', [side * 11.3,-12.35, end * 4.3])
      if (end === 1 && side === 1) anchor('BEARING', bearings, [side * (lateralH - .17),axleY+.42,z])
      if (data.present.BEARING) {
        const outer = lateralH - axleClearance, inner = outer - d.wheelWidth
        // Eight bearings in all: one at the inner and outer face of each wheel.
        for (const s of [-1,1]) {
          const x = side * (s > 0 ? outer : inner), face = side * s
          cBetween(reusable,bearings,'bearing-core',[x-face*.37,axleY,z],[x+face*.025,axleY,z],1.075,1.075,m.blackAlloy,22)
          wheelBore(bearings,bearingOuter[face > 0 ? 1 : 0],m.bearing,x+face*.032,axleY,z)
          wheelBore(bearings,bearingSeal[face > 0 ? 1 : 0],m.rubber,x+face*.038,axleY,z)
        }
        cBetween(reusable,bearings,'wheel-nut',[side*(lateralH-.21),axleY,z],[side*(lateralH+.08),axleY,z],.55,.57,m.steel,6)
      }
    }
  }
  model.traverse(object => {
    if (!object.isMesh) return
    let parent = object.parent
    while (parent && !parent.userData.category) parent = parent.parent
    object.userData.category = parent?.userData.category || 'DECK'
  })
  const geometries = new Set([...reusable.values(), plateG, padG, wheelG, keyholes, ...bearingOuter, ...bearingSeal, ...wheelPrint, ...wheelPrintFine].filter(Boolean))
  model.traverse(object => { if (object.isMesh && !object.userData.streetBorrowed) geometries.add(object.geometry) })
  return {
    model, anchors, parts, maxRadius: radius,
    baseY: floor - .16,
    dispose() { for (const g of geometries) g.dispose() },
    categories: Object.keys(STUDIO_SLOTS).filter(key => data.present[key])
  }
}
