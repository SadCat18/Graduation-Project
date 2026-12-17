import { describe, expect, it } from 'vitest'
import { groupResults, searchExcerpt } from './searchResults'

describe('readable global search hits', () => {
  it('uses a neutral teaching label without promising that video is available', () => {
    expect(groupResults([{ type: 'VIDEO', title: '基础课', routePath: '/videos/2' }])[0].label).toBe('教学')
  })
  it('takes the section around the literal hit instead of the whole post', () => {
    const excerpt = searchExcerpt('🛹'.repeat(80) + '先练 (脚刹) 再提速。' + '板'.repeat(100), '(脚刹)')
    expect(excerpt.match).toBe('(脚刹)')
    expect(excerpt.before.startsWith('…')).toBe(true)
    expect(excerpt.after.endsWith('…')).toBe(true)
    expect(excerpt.before + excerpt.after).not.toContain('\uFFFD')
  })
  it('shows a short preview when the exact search term exists only in the title', () => {
    expect(searchExcerpt('滑了三次。', '标题关键词')).toEqual({ before: '滑了三次。', match: '', after: '' })
  })
})
