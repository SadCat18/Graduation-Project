import {
  ACESFilmicToneMapping, Box3, Color, DirectionalLight, HemisphereLight, Mesh,
  OrthographicCamera, PlaneGeometry, PMREMGenerator, Raycaster, Scene, SRGBColorSpace,
  Vector2, Vector3, WebGLRenderer
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { createBoardMaterials } from './sceneMaterials'
import { createBoardModel } from './sceneModel'
import { normalizeBoardScene, normalizeStageView } from './sceneDimensions'
import { streetModelForSelection } from './streetModelRegistry'
import { createStreetAssetCache, disposeStreetScene, loadStreetModel } from './streetModelAssets'

const PRESETS = {
  assembled: { theta: .97, phi: 1.19, roll: .12, expanded: 0 },
  top: { theta: 0, phi: .024, roll: Math.PI / 2, expanded: 0 },
  side: { theta: Math.PI / 2, phi: Math.PI / 2 - .012, roll: .015, expanded: 0 },
  exploded: { theta: .86, phi: 1.96, roll: -.41, expanded: 1 }
}
const TRACK_KEYS = ['theta', 'phi', 'roll', 'expanded']
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const shorter = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from))
const ACCENT = new Color(0x95d6b0)
const STREET_SLOTS = ['DECK','TRUCK','WHEEL']

export function createStageRenderer(canvas, options) {
  let renderer, materials, shadowGeometry, environmentTexture, room, pmrem
  const scene = new Scene()
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'default', depth: true })
  if (!gl) throw new Error('WebGL2 unavailable')
  try {
    renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
    renderer.setClearColor(0x000000, 0)
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.toneMappingExposure = 1
    renderer.outputColorSpace = SRGBColorSpace
    pmrem = new PMREMGenerator(renderer)
    room = new RoomEnvironment()
    environmentTexture = pmrem.fromScene(room, .055)
    // Release generator and source meshes immediately; keep only the filtered reflection map.
    room.dispose(); room = null
    pmrem.dispose(); pmrem = null
    scene.environment = environmentTexture.texture
    scene.environmentIntensity = .62
    materials = createBoardMaterials()
    shadowGeometry = new PlaneGeometry(1, 1)
  } catch (error) {
    room?.dispose(); pmrem?.dispose(); environmentTexture?.dispose(); materials?.dispose()
    shadowGeometry?.dispose(); renderer?.dispose()
    throw error
  }
  const camera = new OrthographicCamera(-50, 50, 40, -40, .5, 620)
  const ray = new Raycaster()
  const shadow = new Mesh(shadowGeometry, materials.shadow)
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow)
  const sky = new HemisphereLight(0xdfede3, 0x6e6156, .88); scene.add(sky)
  function light(color, power, x, y, z) {
    const l = new DirectionalLight(color, power); l.position.set(x, y, z); scene.add(l)
  }
  light(0xffeed5, 2.85, -46, 71, 19)
  light(0xd2ece7, 2.26, 28, 44, -51)
  light(0xf2e2d0, .38, 25, -10, -49)
  const cameraTarget = new Vector3()
  const cameraSpace = new Box3(), worldBounds = new Box3()
  const hotspotWorld = new Vector3()
  const tinted = new Map()
  const streetCache = createStreetAssetCache(loadStreetModel, value => disposeStreetScene(value.scene))
  let selectionEpoch = 0, selectionSignature = '', appliedModels = {}
  const meshes = []
  let model, data, width = 0, height = 0, frame = 0, framesDrawn = 0, lastTime = null
  let released = false, visible = true, lost = false, needsPosition = true, reduced = !!options.reduced
  let zoom = null, active = '', moving = false
  let desired = { ...PRESETS[normalizeStageView(options.view)] }, current = { ...desired }
  let renderScale = 1

  function select(category) {
    active = typeof category === 'string' ? category : ''
    for (const mesh of meshes) {
      const original = mesh.userData.studioOriginalMaterial
      const chosen = mesh.userData.category === active
      if (chosen && original?.emissive) {
        if (!tinted.has(original)) {
          const copy = original.clone()
          copy.emissive.copy(ACCENT)
          copy.emissiveIntensity = .065
          tinted.set(original, copy)
        }
        mesh.material = tinted.get(original)
      } else mesh.material = original
    }
    schedule()
  }

  function rebuild(next, assets) {
    const candidate = createBoardModel(next, materials, assets)
    if (model) { scene.remove(model.model); model.dispose() }
    data = next
    model = candidate
    appliedModels = Object.fromEntries(Object.entries(assets).map(([slot, asset]) => [slot, asset.item.key]))
    meshes.length = 0
    model.model.traverse(object => {
      if (!object.isMesh) return
      object.userData.studioOriginalMaterial = object.material
      meshes.push(object)
    })
    scene.add(model.model)
    positionParts()
    select(active)
    // Swapping models does not reset an already framed camera; opening the
    // drawer, resizing, orbiting and choosing a new preset still reframe it.
    if (!framesDrawn) needsPosition = true
    schedule()
  }

  function setSelection(selection) {
    if (released || lost) return
    const next = normalizeBoardScene(selection)
    const wanted = STREET_SLOTS.flatMap(slot => {
      const item = streetModelForSelection(slot, selection?.[slot])
      return item ? [[slot,item]] : []
    })
    const signature = JSON.stringify([next.signature, wanted.map(([slot,item]) => [slot,item.key])])
    if (signature === selectionSignature) return
    selectionSignature = signature
    const epoch = ++selectionEpoch
    const cached = () => Object.fromEntries(wanted.flatMap(([slot,item]) => {
      const asset = streetCache.ready(item)
      return asset ? [[slot,asset]] : []
    }))
    const available = cached()
    rebuild(next, available)
    if (wanted.every(([slot]) => available[slot])) return
    void Promise.all(wanted.map(([,item]) => streetCache.request(item))).then(() => {
      if (released || lost || epoch !== selectionEpoch) return
      const completed = cached()
      if (wanted.some(([slot]) => completed[slot] !== available[slot])) rebuild(next, completed)
    }).catch(() => {
      // A malformed optional asset must not take the procedural board away.
    })
  }

  function setView(view) {
    const next = PRESETS[normalizeStageView(view)]
    desired = { ...next, theta: shorter(current.theta, next.theta), roll: shorter(current.roll, next.roll) }
    zoom = null; needsPosition = true; schedule()
  }

  function orbit(dx, dy) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
    desired.theta -= dx * .009
    desired.phi = clamp(desired.phi - dy * .009, .047, Math.PI - .047)
    // Smooth input within a frame without spinning or inertial motion after a gesture.
    needsPosition = true; schedule()
  }

  function setDragging(value) {
    moving = value
    if (moving && height > 0) zoom = camera.top
    else zoom = null
    needsPosition = true; schedule()
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect()
    const w = Math.round(bounds.width), h = Math.round(bounds.height)
    const smaller = w < 616
    const cap = smaller ? 1.45 : 1.65
    const ratio = Math.min(window.devicePixelRatio || 1, cap, Math.sqrt(1_150_000 / Math.max(1,w*h)))
    if (w === width && h === height && ratio === renderScale) return
    width = w; height = h; renderScale = ratio
    if (w > 0 && h > 0) {
      renderer.setPixelRatio(ratio)
      renderer.setSize(w, h, false)
      needsPosition = true; schedule()
    }
  }

  function positionParts() {
    if (!model) return
    const value = current.expanded
    for (const part of model.parts) part.group.position.copy(part.explode).multiplyScalar(value)
    const d = data.dimensions
    shadow.position.y = model.baseY - value * 12.35
    shadow.scale.set((Math.max(d.deckWidth,d.axleWidth) + 22 + value * 20) * 1.04, d.deckLength * 1.18, 1)
    materials.shadow.opacity = .96 - value * .36
    model.model.updateMatrixWorld(true)
  }

  function positionCamera() {
    worldBounds.setFromObject(model.model)
    if (worldBounds.isEmpty()) worldBounds.set(new Vector3(-15,-5,-39), new Vector3(15,5,39))
    worldBounds.getCenter(cameraTarget)
    camera.position.setFromSphericalCoords(225, current.phi, current.theta).add(cameraTarget)
    camera.lookAt(cameraTarget)
    camera.rotateZ(current.roll)
    camera.updateMatrixWorld(true)
    const a = Math.max(.15, width / height)
    cameraSpace.copy(worldBounds).applyMatrix4(camera.matrixWorldInverse)
    const extentX = Math.max(cameraSpace.max.x, -cameraSpace.min.x)
    const extentY = Math.max(cameraSpace.max.y, -cameraSpace.min.y)
    // Give the product edge and the two kicktails a deliberate margin in each preset.
    const room = width < 540 ? 6.8 : 9.5
    const bound = Math.max(extentY + room, (extentX + room) / a)
    const h = Math.max(zoom || 0, 11, bound)
    camera.left = -h * a; camera.right = h * a; camera.top = h; camera.bottom = -h
    camera.updateProjectionMatrix()
  }

  function pick(clientX, clientY) {
    if (released || lost || !width || !height) return ''
    const bounds = canvas.getBoundingClientRect()
    ray.setFromCamera(new Vector2(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1), camera)
    return ray.intersectObjects(meshes, false)[0]?.object?.userData?.category || ''
  }

  function projections() {
    const anchors = {}
    if (!model) return anchors
    for (const [key, { group, local }] of model.anchors) {
      hotspotWorld.copy(local).applyMatrix4(group.matrixWorld).project(camera)
      const x = (hotspotWorld.x + 1) / 2 * 100, y = (1 - hotspotWorld.y) / 2 * 100
      if (x >= 2 && x <= 98 && y >= 4 && y <= 96) anchors[key] = [Math.round(x * 10) / 10, Math.round(y * 10) / 10]
    }
    return anchors
  }

  function draw(time) {
    frame = 0
    if (released || lost || !visible || !width || !height || !model) return
    const elapsed = lastTime == null ? 16 : Math.min(44, time - lastTime)
    lastTime = time
    let animate = false, position = needsPosition
    const factor = reduced ? 1 : moving ? .62 : 1 - Math.exp(-elapsed / 54)
    for (const k of TRACK_KEYS) {
      const rema = desired[k] - current[k]
      if (Math.abs(rema) > .0002) {
        if (Math.abs(rema) < .002 || reduced) current[k] = desired[k]
        else { current[k] += rema * factor; animate = true }
        position = true
      }
    }
    if (position) {
      positionParts(); positionCamera(); needsPosition = false
    }
    try {
      renderer.render(scene, camera)
      framesDrawn++
      const pose = [...camera.position.toArray(), ...camera.quaternion.toArray(),
        camera.left,camera.right,camera.top,camera.bottom].map(value => value.toFixed(5)).join(':')
      options.frame?.(projections(), framesDrawn, appliedModels, pose)
      if (framesDrawn === 1) options.ready?.()
    } catch (error) {
      lost = true
      options.failure?.(error)
      return
    }
    if (animate) schedule()
    else lastTime = null
  }

  function schedule() {
    if (!frame && !released && !lost && visible && width > 0 && height > 0) frame = requestAnimationFrame(draw)
  }
  function setVisible(value) {
    visible = value
    if (!visible && frame) { cancelAnimationFrame(frame); frame = 0; lastTime = null }
    if (visible) { needsPosition = true; schedule() }
  }
  function reducedMotion(value) { reduced = value; schedule() }
  function contextLost(event) {
    event.preventDefault()
    if (released || lost) return
    lost = true; options.failure?.(new Error('WebGL context lost'))
  }
  canvas.addEventListener('webglcontextlost', contextLost)
  setSelection(options.selection)
  select(options.activeCategory)
  resize()

  return {
    setSelection, setView, setActive: select, orbit, setDragging, resize, pick, setVisible, reducedMotion,
    dispose() {
      if (released) return
      released = true
      ++selectionEpoch
      if (frame) cancelAnimationFrame(frame)
      canvas.removeEventListener('webglcontextlost', contextLost)
      model?.dispose()
      for (const material of tinted.values()) material.dispose()
      tinted.clear(); meshes.length = 0
      streetCache.dispose()
      materials.dispose(); shadowGeometry.dispose()
      environmentTexture.dispose(); scene.clear()
      renderer.dispose()
    }
  }
}
