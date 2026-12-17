import { CanvasTexture, MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, SRGBColorSpace } from 'three'

function map(width, height, paint, color = true) {
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: true })
  if (!ctx) return null
  paint(ctx, width, height)
  const texture = new CanvasTexture(canvas)
  if (color) texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function grain(seed) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

export function createBoardMaterials() {
  const textures = []
  const tex = (w, h, paint, color) => {
    const texture = map(w, h, paint, color)
    if (texture) textures.push(texture)
    return texture
  }
  const lacquerPrint = tex(256, 1024, (ctx, w, h) => {
    const sweep = ctx.createLinearGradient(0, 0, w, h)
    sweep.addColorStop(0, '#2c6750'); sweep.addColorStop(.42, '#142f26')
    sweep.addColorStop(.70, '#2c5442'); sweep.addColorStop(1, '#162d27')
    ctx.fillStyle = sweep; ctx.fillRect(0, 0, w, h)
    const random = grain(78)
    for (let n = 0; n < 2100; n++) {
      ctx.fillStyle = random() < .5 ? 'rgba(9,20,14,.12)' : 'rgba(219,240,186,.08)'
      ctx.fillRect(random() * w, random() * h, random() * 3.2 + 1, random() * 13 + 1)
    }
    for (let line = 0; line < 15; ++line) {
      ctx.beginPath()
      for (let y = 0; y <= h; y += 3) {
        const k = y / h
        const x = w * .52 + Math.sin(k * 8.6 + line * .100) * w * .36 + Math.cos(k * 15.5 + line * .082) * w * .082 + (line - 7) * 11
        if (y === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = line % 5 === 0 ? '#9caf7d' : line % 2 === 0 ? '#24493c' : '#45765b'
      ctx.globalAlpha = line % 5 === 0 ? .56 : .52; ctx.lineWidth = line % 5 === 0 ? 1.65 : 1.25
      ctx.stroke()
    }
    ctx.globalAlpha = .85
    ctx.textAlign = 'center'; ctx.font = '600 19px sans-serif'; ctx.fillStyle = '#e7cc92'
    ctx.fillText('SKATEHUB', w / 2, h * .56)
    ctx.font = '11px monospace'; ctx.fillStyle = '#cbd8b7'
    ctx.fillText('S T U D I O   /   0 1', w / 2, h * .585)
    ctx.strokeStyle = '#c7a979'; ctx.lineWidth = 1.1; ctx.beginPath()
    for (let i = 0; i < 9; i++) {
      const y = h * .694 + i * 12
      ctx.moveTo(w * .61, y); ctx.lineTo(w * (i % 3 === 0 ? .72 : .67), y - 1)
    }
    ctx.stroke()
  })
  const mapleEdge = tex(64, 64, (ctx, w, h) => {
    const random = grain(25), colors = ['#744930','#c28a55','#966139','#d39b63','#a97544','#d5a16b','#b4844e']
    for (let i = 0; i < colors.length; i++) {
      ctx.fillStyle = colors[i]; ctx.fillRect(0, i / colors.length * h, w, Math.ceil(h / colors.length))
    }
    for (let n = 0; n < 170; n++) {
      ctx.fillStyle = random() < .5 ? 'rgba(84,44,21,.20)' : 'rgba(243,207,129,.23)'
      ctx.fillRect(random() * w, random() * h, random() * w * .45+4, random() * 1.2 + .3)
    }
  })
  const grit = tex(128, 512, (ctx, w, h) => {
    const random = grain(77), img = ctx.createImageData(w, h)
    for (let p = 0; p < img.data.length; p += 4) {
      const v = Math.round(72 + 156 * Math.pow(random(), 1.7))
      img.data.set([v, v, v, 255], p)
    }
    ctx.putImageData(img, 0, 0)
  }, false)
  const shadow = tex(128, 256, (ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2)
    gradient.addColorStop(0, 'rgba(3,7,5,.58)'); gradient.addColorStop(.40, 'rgba(4,9,6,.37)')
    gradient.addColorStop(.79, 'rgba(5,11,7,.10)')
    gradient.addColorStop(1, 'rgba(10,23,18,0)')
    ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(1, h / w); ctx.translate(-w / 2, -h / 2)
    ctx.fillStyle = gradient; ctx.fillRect(0, h / 2 - w / 2, w, w); ctx.restore()
  })

  function physical(values) { return new MeshPhysicalMaterial(values) }
  function standard(values) { return new MeshStandardMaterial(values) }
  const materials = {
    deck: physical({ color: lacquerPrint ? 0xffffff : 0x315643, map: lacquerPrint, roughness: .44, metalness: .10, clearcoat: .33, clearcoatRoughness: .34 }),
    rail: standard({ color: mapleEdge ? 0xffffff : 0xc18b54, map: mapleEdge, roughness: .65 }),
    maple: standard({ color: 0xa2734c, roughness: .68 }),
    grip: standard({ color: 0x151a17, roughness: .94, metalness: .03, bumpMap: grit, bumpScale: .13 }),
    alloy: physical({ color: 0xabb7ba, metalness: .73, roughness: .31, clearcoat: .09, envMapIntensity: 1.08 }),
    blackAlloy: standard({ color: 0x374447, metalness: .79, roughness: .33 }),
    steel: standard({ color: 0x555954, metalness: .72, roughness: .36 }),
    rubber: standard({ color: 0x182a23, roughness: .94, metalness: .02 }),
    riser: standard({ color: 0x30473d, roughness: .85, metalness: .03 }),
    wheel: physical({ color: 0xe5cf9c, roughness: .48, metalness: .03, clearcoat: .09 }),
    ink: standard({ color: 0x5f8166, roughness: .60, metalness: .12 }),
    cream: standard({ color: 0xd8c797, roughness: .58, metalness: .05 }),
    bearing: standard({ color: 0xc1c5c3, metalness: .84, roughness: .25 }),
    boltSlots: standard({ color: 0x151d1a, roughness: .68, metalness: .22 }),
    ghost: new MeshBasicMaterial({ color: 0x698578, transparent: true, opacity: .14, depthWrite: false }),
    shadow: new MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false, toneMapped: false, opacity: shadow ? .78 : 0 })
  }
  return { ...materials, dispose() {
    for (const material of Object.values(materials)) material.dispose()
    for (const texture of textures) texture.dispose()
  } }
}
