// The same File moves from composer to optimistic row and retry.
const jobs = new WeakMap()

export function videoThumbnail(file, signal) {
  if (!jobs.has(file)) jobs.set(file, extract(file, signal))
  return jobs.get(file)
}

function extract(file, signal) {
  return new Promise(resolve => {
    const video = document.createElement('video')
    if (signal.aborted || !video.canPlayType(file.type)) return resolve(null)
    let url
    function finish(blob) {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      video.onerror = video.onloadeddata = null
      if (url) {
        URL.revokeObjectURL(url)
        url = null
        video.removeAttribute('src')
        video.load()
      }
      resolve(blob?.size && blob.size <= 262144 ? blob : null)
    }
    const cancel = () => finish(null)
    const timer = setTimeout(cancel, 1500)
    signal.addEventListener('abort', cancel)
    video.muted = video.playsInline = true
    video.preload = 'auto'
    video.onerror = cancel
    video.onloadeddata = () => {
      try {
        const canvas = document.createElement('canvas')
        const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight))
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(finish, 'image/jpeg', 0.75)
      } catch { cancel() }
    }
    url = URL.createObjectURL(file)
    video.src = url
  }).catch(() => null)
}
