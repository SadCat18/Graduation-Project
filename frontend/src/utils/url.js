const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpe?g|webp|gif);base64,/i

export function safeHttpUrl(value) {
  if (!value) return ''
  const raw = String(value).trim()
  if (!raw) return ''
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw
  try {
    const parsed = new URL(raw)
    if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) {
      return parsed.href
    }
  } catch {
    return ''
  }
  return ''
}

export function normalizeMediaUrl(value) {
  if (!value) return ''
  const raw = String(value).trim()
  if (!raw) return ''

  const url = raw.replace(/\\/g, '/')
  if (/^(?:javascript|vbscript):/i.test(url)) return ''
  if (
    url.startsWith('http://') ||
    url.startsWith('https://') ||
    url.startsWith('blob:') ||
    SAFE_DATA_IMAGE.test(url)
  ) {
    return url
  }
  if (/^data:/i.test(url)) {
    return ''
  }
  if (url.startsWith('//')) {
    return `${window.location.protocol}${url}`
  }
  if (url.startsWith('/')) {
    return url
  }
  return `/${url}`
}
export function parseImages(images) {
  if (!images) return []
  return String(images)
    .split(',')
    .map(item => item.trim())
    .map(item => normalizeMediaUrl(item))
    .filter(Boolean)
}

export function firstImage(images) {
  const list = parseImages(images)
  return list.length ? list[0] : ''
}
