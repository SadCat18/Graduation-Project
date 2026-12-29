import { describe, expect, it, beforeEach } from 'vitest'
import {
  FALLBACK_PACKS,
  formatWechatDateLabel,
  isGroupedWithPrevious,
  loadRecentStickers,
  parseSiteLinkCard,
  pushRecentSticker,
  resolveBuiltinStickerUrl,
  safeHttpUrl,
  suggestStickersByText,
  tokenizeMessageText
} from './messageRich'

describe('messageRich helpers', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('safely validates http/https URLs and rejects javascript/data schemes', () => {
    expect(safeHttpUrl('https://skatehub.example/places/1')).toBe('https://skatehub.example/places/1')
    expect(safeHttpUrl('http://localhost:8080/activities/2')).toBe('http://localhost:8080/activities/2')
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(safeHttpUrl('vbscript:msgbox(1)')).toBeNull()
  })

  it('tokenizes inline emoji shortcodes and safe links without HTML injection', () => {
    const tokens = tokenizeMessageText('今晚去刷街[滑板]看 https://skatehub.local/places/5 <img onerror=alert(1)>')
    expect(tokens.some(t => t.type === 'emoji' && t.code === '[滑板]' && t.url === '/stickers/inline/skate.png')).toBe(true)
    expect(tokens.some(t => t.type === 'link' && t.href === 'https://skatehub.local/places/5')).toBe(true)
    const rawHtmlToken = tokens.find(t => t.type === 'text' && t.value.includes('<img'))
    expect(rawHtmlToken).toBeTruthy()
  })

  it('parses SkateHub internal URLs into card metadata', () => {
    expect(parseSiteLinkCard('看看这个活动 https://skatehub.local/activities/42')).toEqual({
      cardType: 'activity',
      refId: 42,
      label: '站内活动 #42'
    })
    expect(parseSiteLinkCard('https://skatehub.local/places/8')).toEqual({
      cardType: 'place',
      refId: 8,
      label: '站内场地 #8'
    })
    expect(parseSiteLinkCard('https://example.com/other')).toBeNull()
  })

  it('formats WeChat-style date labels accurately', () => {
    const now = new Date(2026, 11, 29) // 2026-12-29 (Tue)
    expect(formatWechatDateLabel('2026-12-29', now)).toBe('今天')
    expect(formatWechatDateLabel('2026-12-28', now)).toBe('昨天')
    expect(formatWechatDateLabel('2026-12-26', now)).toBe('周六')
    expect(formatWechatDateLabel('2026-11-01', now)).toBe('11月01日')
    expect(formatWechatDateLabel('2025-10-05', now)).toBe('2025-10-05')
  })

  it('groups consecutive messages from the same sender within 2 minutes', () => {
    const m1 = { senderId: 7, mine: true, messageType: 'text', createTime: '2026-12-29T10:00:00' }
    const m2 = { senderId: 7, mine: true, messageType: 'text', createTime: '2026-12-29T10:01:30' }
    const m3 = { senderId: 7, mine: true, messageType: 'text', createTime: '2026-12-29T10:05:00' }
    const m4 = { senderId: 9, mine: false, messageType: 'text', createTime: '2026-12-29T10:01:40' }
    const nudge = { senderId: 7, mine: true, messageType: 'nudge', createTime: '2026-12-29T10:01:45' }

    expect(isGroupedWithPrevious(m1, m2)).toBe(true)
    expect(isGroupedWithPrevious(m2, m3)).toBe(false)
    expect(isGroupedWithPrevious(m1, m4)).toBe(false)
    expect(isGroupedWithPrevious(m2, nudge)).toBe(false)
  })

  it('suggests stickers by keyword and resolves built-in URLs safely', () => {
    const hits = suggestStickersByText('滑板', FALLBACK_PACKS, 6)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0].key).toBe('skateboard')
    expect(resolveBuiltinStickerUrl('fluent-3d', 'skateboard')).toBe('/stickers/skateboard.png')
    expect(resolveBuiltinStickerUrl('skate-life', 'ollie_clean')).toBe('/stickers/skate-life/ollie_clean.png')
    expect(resolveBuiltinStickerUrl('../etc', 'passwd')).toBe('')
  })

  it('persists up to 10 recent stickers per user', () => {
    for (let i = 1; i <= 12; i++) {
      pushRecentSticker(7, { source: 'builtin', pack: 'skate-life', key: `k${i}`, label: `L${i}`, url: `/k${i}.png` })
    }
    const list = loadRecentStickers(7)
    expect(list).toHaveLength(10)
    expect(list[0].key).toBe('k12')
    expect(loadRecentStickers(8)).toHaveLength(0)
  })
})
