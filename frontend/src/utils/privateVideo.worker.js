// Loaded only for high-bitrate clips. Keep AAC packets unchanged.
import { BlobSource, BufferTarget, Conversion, Input, MP4, Mp4OutputFormat, Output, QTFF, StreamTarget } from 'mediabunny'

async function compress({ file, temp }) {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF] })
  try {
    const duration = await input.getDurationFromMetadata()
    if (!(duration > 0 && Number.isFinite(duration)) || file.size * 8 / duration < 6000000) return
    const videos = await input.getVideoTracks()
    const audio = await input.getAudioTracks()
    if (videos.length !== 1 || audio.length > 1 || (audio.length && await audio[0].getCodec() !== 'aac')) return
    const width = await videos[0].getDisplayWidth()
    const height = await videos[0].getDisplayHeight()
    const longest = Math.max(width, height)
    if (longest < 960 || longest > 4096 || width * height > 4096 * 2160) return
    const large = duration > 75 || file.size > 128 * 1024 ** 2
    const limit = Math.min(file.size * 0.8, large ? Infinity : 32 * 1024 ** 2)
    let handle
    if (large) {
      const { quota, usage } = await navigator.storage.estimate()
      if (!(quota - usage > limit + 64 * 1024 ** 2)) return
      const dir = await navigator.storage.getDirectory()
      handle = await dir.getFileHandle(temp, { create: true })
    }
    const target = handle
      ? new StreamTarget(await handle.createWritable(), { chunked: true, chunkSize: 2 * 1024 ** 2 })
      : new BufferTarget()
    // Reserve the header instead of buffering a second copy for Fast Start.
    const output = new Output({ target, format: new Mp4OutputFormat({ fastStart: 'reserve' }) })
    target.onwrite = (_, end) => { if (end > limit) throw new Error('Output limit') }
    const conversion = await Conversion.init({
      input, output, showWarnings: false,
      video: {
        codec: 'avc', bitrate: 3000000, forceTranscode: true, allowTransformationMetadata: false,
        [width >= height ? 'width' : 'height']: Math.min(longest, 1280)
      },
      audio: { codec: 'aac' }
    })
    if (!conversion.isValid || conversion.discardedTracks.length) return
    let previous = -1, lastUpdate = 0
    conversion.onProgress = fraction => {
      const percent = Math.min(99, Math.floor(fraction * 100))
      if (percent !== previous || Date.now() - lastUpdate > 3000) {
        previous = percent
        lastUpdate = Date.now()
        self.postMessage(percent)
      }
    }
    await conversion.execute()
    const result = handle ? await handle.getFile() : target.buffer
    const size = handle ? result.size : result?.byteLength
    if (!size || size > limit) return
    const payload = new File([result], file.name.replace(/\.[^.]+$/, '.mp4'), { type: 'video/mp4' })
    const check = new Input({ source: new BlobSource(payload), formats: [MP4] })
    try {
      const length = await check.getDurationFromMetadata()
      if (!length || Math.abs(length - duration) > 0.5 || (await check.getAudioTracks()).length !== audio.length) return
      return payload
    } finally { check.dispose() }
  } finally {
    input.dispose()
  }
}

self.onmessage = ({ data }) => {
  compress(data).then(result => self.postMessage(result || null), () => self.postMessage(null))
}
