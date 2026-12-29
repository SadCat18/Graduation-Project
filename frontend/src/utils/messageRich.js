// Safe rich-text, sticker-pack, WeChat-style time formatting, and site-link helpers.
// Strictly avoids v-html: every output is a structured token array rendered by Vue templates.

export const REACTION_EMOJIS = ['🛹', '🔥', '💯', '👍', '😂', '🙏', '❤️', '👀']

export const INLINE_EMOJI_MAP = {
  '[滑板]': { key: 'skate', label: '滑板', url: '/stickers/inline/skate.png' },
  '[赞]': { key: 'thumbs', label: '赞', url: '/stickers/inline/thumbs.png' },
  '[火]': { key: 'fire', label: '火', url: '/stickers/inline/fire.png' },
  '[满分]': { key: 'hundred', label: '满分', url: '/stickers/inline/hundred.png' },
  '[笑哭]': { key: 'joy', label: '笑哭', url: '/stickers/inline/joy.png' },
  '[收到]': { key: 'salute', label: '收到', url: '/stickers/inline/salute.png' },
  '[加油]': { key: 'flex', label: '加油', url: '/stickers/inline/flex.png' },
  '[比心]': { key: 'heart_hands', label: '比心', url: '/stickers/inline/heart_hands.png' },
  '[鼓掌]': { key: 'clap', label: '鼓掌', url: '/stickers/inline/clap.png' },
  '[酷]': { key: 'cool', label: '酷', url: '/stickers/inline/cool.png' },
  '[偷看]': { key: 'peek', label: '偷看', url: '/stickers/inline/peek.png' },
  '[思考]': { key: 'think', label: '思考', url: '/stickers/inline/think.png' },
  '[震惊]': { key: 'shock', label: '震惊', url: '/stickers/inline/shock.png' },
  '[晚安]': { key: 'sleep', label: '晚安', url: '/stickers/inline/sleep.png' },
  '[感谢]': { key: 'thanks', label: '感谢', url: '/stickers/inline/thanks.png' },
  '[爱心]': { key: 'love', label: '爱心', url: '/stickers/inline/love.png' }
}

const SHORTCODE_AND_URL_RE = /(\[[^\]]{1,8}\]|https?:\/\/[^\s<>"'`]+)/g
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:'])

export function safeHttpUrl(raw) {
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed = new URL(raw)
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return null
    return parsed.href
  } catch {
    return null
  }
}

export function tokenizeMessageText(text) {
  if (!text) return []
  const tokens = []
  let lastIndex = 0
  const str = String(text)
  SHORTCODE_AND_URL_RE.lastIndex = 0
  let match
  while ((match = SHORTCODE_AND_URL_RE.exec(str)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: str.slice(lastIndex, match.index) })
    }
    const piece = match[0]
    if (piece.startsWith('[')) {
      const emoji = INLINE_EMOJI_MAP[piece]
      if (emoji) {
        tokens.push({ type: 'emoji', code: piece, label: emoji.label, url: emoji.url })
      } else {
        tokens.push({ type: 'text', value: piece })
      }
    } else {
      const safe = safeHttpUrl(piece)
      if (safe) {
        tokens.push({ type: 'link', href: safe, label: piece })
      } else {
        tokens.push({ type: 'text', value: piece })
      }
    }
    lastIndex = SHORTCODE_AND_URL_RE.lastIndex
  }
  if (lastIndex < str.length) {
    tokens.push({ type: 'text', value: str.slice(lastIndex) })
  }
  return tokens
}

export function parseSiteLinkCard(text) {
  if (!text) return null
  const m = String(text).match(/https?:\/\/[^\s]+/)
  if (!m) return null
  const safe = safeHttpUrl(m[0])
  if (!safe) return null
  try {
    const u = new URL(safe)
    const path = u.pathname
    let mId = path.match(/^\/activities\/(\d+)/)
    if (mId) return { cardType: 'activity', refId: Number(mId[1]), label: `站内活动 #${mId[1]}` }
    mId = path.match(/^\/places\/(\d+)/)
    if (mId) return { cardType: 'place', refId: Number(mId[1]), label: `站内场地 #${mId[1]}` }
    mId = path.match(/^\/posts\/(\d+)/)
    if (mId) return { cardType: 'post', refId: Number(mId[1]), label: `社区帖子 #${mId[1]}` }
    mId = path.match(/^\/training\/plans\/(\d+)/)
    if (mId) return { cardType: 'training_plan', refId: Number(mId[1]), label: `训练计划 #${mId[1]}` }
  } catch {
    return null
  }
  return null
}

let cachedPacksPromise = null
export const FALLBACK_PACKS = {
  version: 1,
  inline: Object.entries(INLINE_EMOJI_MAP).map(([code, v]) => ({ code, ...v, keywords: [v.label] })),
  packs: [
    {
      id: 'fluent-3d',
      name: '经典立体',
      icon: '/stickers/skateboard.png',
      items: [
        { key: 'skateboard', label: '去滑板', url: '/stickers/skateboard.png', keywords: ['滑板', '刷街'] },
        { key: 'thumbs_up', label: '赞', url: '/stickers/thumbs_up.png', keywords: ['赞', '好的'] },
        { key: 'face_with_tears_of_joy', label: '笑哭', url: '/stickers/face_with_tears_of_joy.png', keywords: ['哈哈', '笑哭'] },
        { key: 'saluting_face', label: '收到', url: '/stickers/saluting_face.png', keywords: ['收到', 'ok'] },
        { key: 'fire', label: '火热', url: '/stickers/fire.png', keywords: ['火', '炸'] },
        { key: 'hundred_points', label: '满分', url: '/stickers/hundred_points.png', keywords: ['满分', '稳'] }
      ]
    }
  ]
}

export function loadStickerPacks() {
  if (!cachedPacksPromise) {
    cachedPacksPromise = fetch('/stickers/packs.json', { mode: 'same-origin' })
      .then(res => (res.ok ? res.json() : FALLBACK_PACKS))
      .catch(() => FALLBACK_PACKS)
  }
  return cachedPacksPromise
}

export function resolveBuiltinStickerUrl(pack, key) {
  if (!pack || !key) return ''
  if (!/^[a-z0-9_-]{1,32}$/.test(pack) || !/^[a-z0-9_-]{1,64}$/.test(key)) return ''
  const rootFluent = new Set([
    'skateboard', 'thumbs_up', 'face_with_tears_of_joy', 'saluting_face', 'clapping_hands',
    'fire', 'smiling_face_with_sunglasses', 'heart_hands', 'pleading_face', 'melting_face',
    'thinking_face', 'loudly_crying_face', 'face_screaming_in_fear', 'face_with_peeking_eye',
    'flexed_biceps', 'hundred_points', 'party_popper', 'sleeping_face', 'folded_hands', 'red_heart'
  ])
  if (pack === 'fluent-3d' && rootFluent.has(key)) return `/stickers/${key}.png`
  return `/stickers/${pack}/${key}.png`
}

export function suggestStickersByText(text, manifest, limit = 3) {
  const kw = (text || '').trim().toLowerCase()
  if (!kw || kw.length > 10 || !manifest?.packs) return []
  const hits = []
  for (const pack of manifest.packs) {
    for (const item of pack.items || []) {
      const label = (item.label || '').toLowerCase()
      const keys = item.keywords || []
      if (label.includes(kw) || keys.some(k => kw.includes(k.toLowerCase()) || k.toLowerCase().includes(kw))) {
        hits.push({ pack: pack.id, key: item.key, label: item.label, url: item.url })
        if (hits.length >= limit) return hits
      }
    }
  }
  return hits
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export function formatWechatDateLabel(isoDateStr, now = new Date()) {
  if (!isoDateStr) return ''
  const parts = String(isoDateStr).split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDateStr
  const [y, m, d] = parts
  const target = new Date(y, m - 1, d)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diffDays = Math.round((today - target) / 86400000)
  if (diffDays === 0) return '今天'
  if (diffDays === 1) return '昨天'
  if (diffDays > 1 && diffDays < 7) return WEEKDAYS[target.getDay()]
  if (y === now.getFullYear()) return `${String(m).padStart(2, '0')}月${String(d).padStart(2, '0')}日`
  return isoDateStr
}

export function parseMessageTimestamp(value) {
  if (!value) return 0
  const normalized = String(value).replace(' ', 'T')
  const ms = Date.parse(normalized)
  return Number.isNaN(ms) ? 0 : ms
}

export function isGroupedWithPrevious(prev, curr) {
  if (!prev || !curr) return false
  if (prev.messageType === 'nudge' || curr.messageType === 'nudge') return false
  if (typeof prev.mine === 'boolean' && typeof curr.mine === 'boolean' && prev.mine !== curr.mine) return false
  if ((prev.senderRole || '') !== (curr.senderRole || '')) return false
  if (prev.senderId != null && curr.senderId != null && prev.senderId !== curr.senderId) return false
  const t1 = parseMessageTimestamp(prev.createTime)
  const t2 = parseMessageTimestamp(curr.createTime)
  if (!t1 || !t2) return false
  return Math.abs(t2 - t1) <= 120000
}

export function recentStickersKey(userId) {
  return `skatehub_recent_stickers_${userId || 'guest'}`
}

export function loadRecentStickers(userId) {
  try {
    const raw = localStorage.getItem(recentStickersKey(userId))
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.slice(0, 10) : []
  } catch {
    return []
  }
}

export function pushRecentSticker(userId, entry) {
  const list = loadRecentStickers(userId).filter(
    item => !(item.source === entry.source && item.pack === entry.pack && item.key === entry.key && item.stickerId === entry.stickerId)
  )
  list.unshift(entry)
  const trimmed = list.slice(0, 10)
  try {
    localStorage.setItem(recentStickersKey(userId), JSON.stringify(trimmed))
  } catch { /* ignore quota */ }
  return trimmed
}
