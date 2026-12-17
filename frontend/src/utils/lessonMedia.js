import { normalizeMediaUrl } from './url'

export function lessonMedia(value, origin = window.location.origin) {
  if (!value) return { direct: '', external: '' }
  const url = normalizeMediaUrl(value)
  let parsed
  try { parsed = new URL(url, origin) } catch { return { direct: '', external: '' } }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return { direct: '', external: '' }
  const path = parsed.pathname.replace(/\/+$/, '')
  // Seed data contains site homepages, not lesson URLs. Never present them as playable courses.
  if (!path || /^\/(?:en|home|index(?:\.html)?|video|videos|search)$/i.test(path)) return { direct: '', external: '' }
  const direct = /\.(?:mp4|m4v|webm|ogv|ogg|mov)$/i.test(path) ||
    (parsed.origin === origin && /^\/uploads?\/(?:videos?\/)?[^/]+/i.test(path))
  // A watch URL can be useful without being a native playable file.
  if (direct) return { direct: url, external: '' }
  if (parsed.origin !== origin) return { direct: '', external: parsed.href }
  return { direct: '', external: '' }
}

export function lessonTopic(value) {
  const text = String(value || '')
  if (/脚刹|低速控板|foot brake/i.test(text)) return 'brake'
  if (/护具|摔倒|头盔|护腕/.test(text)) return 'protection'
  if (/选板|选购|第一块|装备/.test(text)) return 'gear'
  if (/ollie|豚跳/i.test(text)) return 'ollie'
  return ''
}

export function lessonFocus(video) {
  // Use the actual published topic; for unknown lessons the creator's description is all we know.
  const kind = lessonTopic(video?.title)
  return {
    brake: ['低速、平地练习，先观察前脚怎样留在板上承重。', '后脚轻触地面逐步减速；别把体重突然压过去。'],
    protection: ['核对头盔、护腕、护膝和护肘的穿戴是否稳固。', '受伤、疼痛或不适时先停练，不要照着示范硬撑。'],
    gear: ['先确认用途和预算，再核对板面尺寸与桥宽是否匹配。', '对照轮子的软硬、场地路面和护具预算，别只看配色。'],
    ollie: ['观察后脚点板、前脚刷板与收腿的先后。', '在安全可控的平地练习，重点观察落地重心和板面稳定。']
  }[kind] || []
}
