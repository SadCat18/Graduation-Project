const MiB = 1024 ** 2

export function compressVideo(file, signal, progress) {
  if (signal.aborted || !window.VideoEncoder || !window.VideoDecoder || !window.Worker ||
    file.size < 4 * MiB || file.type === 'video/webm') return Promise.resolve({ payload: file })
  return new Promise(resolve => {
    let worker, timer, temp
    async function dispose() {
      if (!temp) return
      try {
        const dir = await navigator.storage.getDirectory()
        try { await dir.removeEntry(temp) }
        catch (error) {
          if (error.name !== 'NoModificationAllowedError') return
          // A cancelled worker may still be releasing its writable handle.
          await new Promise(resolve => setTimeout(resolve, 500))
          await dir.removeEntry(temp)
        }
      } catch { /* The worker can exit before creating a temporary file. */ }
    }
    const finish = result => {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      worker?.terminate()
      if (!result) void dispose()
      resolve(result ? { payload: result, dispose } : { payload: file })
    }
    const cancel = () => finish(null)
    const heartbeat = () => {
      clearTimeout(timer)
      timer = setTimeout(cancel, 45000)
    }
    heartbeat()
    signal.addEventListener('abort', cancel, { once: true })
    try {
      worker = new Worker(new URL('./privateVideo.worker.js', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }) => {
        if (typeof data !== 'number') return finish(data)
        heartbeat()
        progress(data)
      }
      worker.onerror = cancel
      temp = 'pm-' + crypto.randomUUID() + '.mp4'
      worker.postMessage({ file, temp })
    } catch { cancel() }
  })
}

export function videoProgress({ loaded, total, rate, estimated }) {
  if (!total) return '上传中…'
  if (loaded >= total) return '等待确认'
  const percent = Math.floor(loaded * 100 / total)
  if (!(rate > 0)) return '上传中 ' + percent + '%'
  const speed = rate >= MiB ? (rate / MiB).toFixed(1) + ' MB/s' : Math.ceil(rate / 1024) + ' KB/s'
  const seconds = Math.ceil(estimated)
  const eta = seconds > 0 && seconds < 86400 ? ' · 约' + (seconds < 60 ? seconds + '秒' : Math.ceil(seconds / 60) + '分钟') : ''
  return percent + '% · ' + speed + eta
}
