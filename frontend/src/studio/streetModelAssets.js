// Renderer-owned cache: cloned scene nodes borrow these resources. A failed or
// unrelated selection must never make the whole 3D stage unavailable.
export function createStreetAssetCache(load, dispose) {
  const records = new Map()
  let closed = false
  function request(item) {
    if (closed) return Promise.resolve(null)
    const old = records.get(item.key)
    if (old) return old.promise
    const pending = { control: new AbortController(), value: null }
    records.set(item.key, pending)
    pending.promise = Promise.resolve().then(() => closed ? null : load(item, pending.control.signal)).then(value => {
      if (closed) { if (value) dispose(value); return null }
      pending.value = value
      return value
    }).catch(() => null)
    return pending.promise
  }
  return {
    request,
    ready: item => closed ? null : records.get(item.key)?.value || null,
    dispose() {
      if (closed) return
      closed = true
      for (const entry of records.values()) {
        entry.control.abort()
        if (entry.value) dispose(entry.value)
      }
      records.clear()
    }
  }
}

function isExpectedGlb(buffer, item) {
  if (buffer.byteLength !== item.bytes || buffer.byteLength < 24) return false
  const header = new DataView(buffer)
  return header.getUint32(0, true) === 0x46546c67 && header.getUint32(4, true) === 2
    && header.getUint32(8, true) === buffer.byteLength
}
async function checkDigest(buffer, sha256) {
  // Secure contexts can also verify the full published hash. Control the URL,
  // expected file length, format and parsed identity independently of SubtleCrypto.
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return true
  const digest = new Uint8Array(await subtle.digest('SHA-256', buffer))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') === sha256
}
export function disposeStreetScene(scene) {
  if (!scene) return
  const geometries = new Set(), materials = new Set(), textures = new Set(), images = new Set()
  scene.traverse(object => {
    if (!object.isMesh) return
    if (object.geometry) geometries.add(object.geometry)
    for (const material of [object.material].flat()) if (material) materials.add(material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value)
    material.dispose()
  }
  for (const texture of textures) {
    if (texture.source?.data?.close) images.add(texture.source.data)
    texture.dispose()
  }
  for (const image of images) image.close()
}
export async function loadStreetModel(item, signal) {
  const response = await fetch(item.url, { signal, credentials: 'same-origin' })
  if (!response.ok || signal.aborted) return null
  const buffer = await response.arrayBuffer()
  if (signal.aborted || !isExpectedGlb(buffer, item) || !await checkDigest(buffer, item.sha256) || signal.aborted) return null
  // No loader chunk, GLB download or parsing until an approved slot and WebGL are active.
  const { GLTFLoader } = await import(/* webpackChunkName: "skate-street-gltf" */ 'three/addons/loaders/GLTFLoader.js')
  if (signal.aborted) return null
  const result = await new GLTFLoader().parseAsync(buffer, new URL('.',new URL(item.url, location.origin)).href)
  const scene = result.scene
  let hasMesh = false
  scene?.traverse(node => { if (node.isMesh) hasMesh = true })
  if (signal.aborted || !scene || !hasMesh || result.asset?.extras?.id !== item.assetId ||
    (item.category === 'DECK' && !scene.getObjectByName(item.anchors.gripNode)?.isMesh)) {
    disposeStreetScene(scene)
    return null
  }
  return { item, scene }
}
