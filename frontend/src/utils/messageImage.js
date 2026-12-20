// Prepare both variants while the original object URL is already visible.
export function prepareImage(file, signal) {
  const url = URL.createObjectURL(file)
  let stopped = false
  let disposed = false
  let stop
  const ready = new Promise(resolve => {
    stop = () => { stopped = true; resolve({}) }
    const timer = setTimeout(stop, 1500)
    variants(file, () => stopped).then(resolve, stop).finally(() => clearTimeout(timer))
  })
  function dispose() {
    if (disposed) return
    disposed = true
    signal.removeEventListener('abort', dispose)
    URL.revokeObjectURL(url)
    stop()
  }
  signal.addEventListener('abort', dispose, { once: true })
  return { url, ready, dispose, original: false, percent: 0 }
}

async function variants(file, cancelled) {
  const bitmap = await createImageBitmap(file)
  try {
    const longEdge = Math.max(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    function jpeg(edge, quality) {
      if (cancelled()) return null
      const scale = Math.min(1, edge / longEdge)
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const ctx = canvas.getContext('2d', { alpha: false })
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    }
    let thumbnail = await jpeg(480, 0.8)
    if (thumbnail?.size > 102400) thumbnail = await jpeg(480, 0.65)
    if (!thumbnail?.size || thumbnail.type !== 'image/jpeg' || thumbnail.size > 262144) thumbnail = null
    let smaller
    if (longEdge > 2048 && /\.jpe?g$/i.test(file.name) && file.type === 'image/jpeg') {
      const blob = await jpeg(2048, 0.88)
      if (blob?.size && blob.type === 'image/jpeg' && blob.size < file.size) {
        smaller = new File([blob], file.name, { type: blob.type })
      }
    }
    return { thumbnail, smaller }
  } finally {
    bitmap.close()
  }
}
