import { describe, it, expect, vi, afterEach } from 'vitest'
import { safeHttpUrl, normalizeMediaUrl } from './url'
import { ownerTag, requestKey } from '../training/work'

describe('code-review-20261229 frontend fixes regression', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('P1-16: safeHttpUrl allows http/https/relative and blocks javascript/data/vbscript', () => {
    expect(safeHttpUrl('https://example.com/news/1')).toBe('https://example.com/news/1')
    expect(safeHttpUrl('/community/post/1')).toBe('/community/post/1')
    expect(safeHttpUrl('javascript:alert(1)')).toBe('')
    expect(safeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe('')
    expect(safeHttpUrl('vbscript:msgbox(1)')).toBe('')
    expect(safeHttpUrl('https://user:pass@example.com/')).toBe('')
  })

  it('P1-16: normalizeMediaUrl blocks data:text/html and data:image/svg+xml while keeping safe raster & blob', () => {
    expect(normalizeMediaUrl('data:text/html,<script>alert(1)</script>')).toBe('')
    expect(normalizeMediaUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe('')
    expect(normalizeMediaUrl('javascript:alert(1)')).toBe('')
    expect(normalizeMediaUrl('blob:http://127.0.0.1/abc')).toBe('blob:http://127.0.0.1/abc')
    expect(normalizeMediaUrl('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=')
  })

  it('P2-16: training work.js requestKey and ownerTag work even without crypto.subtle / randomUUID', async () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (arr) => {
        for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 37 + 11) & 0xff
        return arr
      }
    })
    const key = requestKey()
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    const tag1 = await ownerTag('USER:token-alpha')
    const tag2 = await ownerTag('USER:token-beta')
    expect(tag1).toMatch(/^[0-9a-f]{32}$/)
    expect(tag1).not.toBe(tag2)
  })
})
