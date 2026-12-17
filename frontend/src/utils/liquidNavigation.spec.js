import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { groupResults, resultLocation } from './searchResults'
import { safeLoginReturn } from './loginReturn'
import { readSolidMode, writeSolidMode } from './colorMode'
import { cancelPageFocus, focusRoute } from './pageFocus'

const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: {} }] })
beforeEach(() => { localStorage.clear() })
afterEach(() => {
  cancelPageFocus()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('login continuation', () => {
  it('preserves supported publishing filters across login and strips unrelated parameters', () => {
    expect(safeLoginReturn('/community/publish?sort=likes&page=2&next=https://elsewhere.org'))
      .toBe('/community/publish?sort=likes&page=2')
    expect(decodeURI(safeLoginReturn('/bulletins/publish?type=活动通知&archive=1&sort=hot&page=4')))
      .toBe('/bulletins/publish?type=活动通知&sort=hot&archive=1&page=4')
    expect(safeLoginReturn('/bulletins/11?source=home-search')).toBe('/bulletins/11?source=home-search')
    expect(safeLoginReturn('/activities/publish')).toBe('/activities/publish')
  })

  it('resumes a known private profile subsection without allowing untrusted queries or hashes', () => {
    expect(safeLoginReturn('/profile?tab=content&view=watchLater'))
      .toBe('/profile?tab=content&view=watchLater')
    expect(safeLoginReturn('/profile?tab=creation#profile-video-library'))
      .toBe('/profile?tab=creation#profile-video-library')
    expect(safeLoginReturn('/profile?tab=notifications&view=watchLater&next=https://example.org'))
      .toBe('/profile?tab=notifications')
    expect(safeLoginReturn('/profile?tab=content&view=unrecognized')).toBe('/profile?tab=content')
    expect(safeLoginReturn('/profile?tab=content#profile-video-library')).toBe('')
    expect(safeLoginReturn('/profile?tab=creation#other')).toBe('')
  })

  it('allows only explicit board destinations and preserves stage and trick identifiers', () => {
    expect(safeLoginReturn('/board-assistant')).toBe('/board-assistant')
    expect(safeLoginReturn('/profile/board-plans')).toBe('/profile/board-plans')
    expect(safeLoginReturn('/board-assistant?save=1')).toBe('')
    expect(safeLoginReturn('/skate?tab=tricks&stage=braking&trickId=22')).toBe('/skate?tab=tricks&stage=braking&trickId=22')
  })

  it('never permits external, admin, malformed, repeat or unknown routes', () => {
    for (const path of [
      null, ['/', '/community/publish'], 'https://example.com', '//example.com', '/\\example.com',
      '/%2fexample.com', '/community/../admin', '/admin', '/login', '/register', '/unknown', '/community#bad',
      '/community/publish\n', '/community/publish?x=' + 'x'.repeat(2500)
    ]) expect(safeLoginReturn(path)).toBe('')
  })
})

describe('search display and destinations', () => {
  it('folds repeated news but keeps each distinct destination and never merges different venues', () => {
    const rows = [
      { type: 'NEWS', title: '春季赛', routePath: '/news/1', summary: '春季赛' },
      { type: 'NEWS', title: '春季赛', routePath: '/news/2', summary: '新稿' },
      { type: 'NEWS', title: '春季赛', routePath: '/news/2' },
      { type: 'PLACE', title: '滑板公园', routePath: '/places/2', summary: '1111111111' },
      { type: 'PLACE', title: '滑板公园', routePath: '/places/5', summary: '青羊区西门' },
      { type: 'POST', title: '其他', routePath: '//example.com' }
    ]
    const results = groupResults(rows)
    expect(results.map(r => r.path)).toEqual(['/news/1', '/places/2', '/places/5'])
    expect(results[0].related.map(r => r.path)).toEqual(['/news/2'])
    expect(results[0].summary).toBe('')
    expect(results[1].summary).toBe('')
    expect(rows[1].summary).toBe('新稿')
  })

  it('does not replace action identifiers or video context with an unfiltered list', () => {
    expect(resultLocation(router, '/skate?tab=tricks&trickId=22')).toBe('/skate?tab=tricks&trickId=22')
    expect(resultLocation(router, '/videos/2?chapter=1').query).toEqual({ from: 'home', chapter: '1' })
    expect(resultLocation(router, '/community/post/38').query).toEqual({ source: 'home-search' })
  })
})

describe('navigation focus and glass preferences', () => {
  it('waits for the actual list geometry rather than focusing the anchor placeholder', async () => {
    document.body.innerHTML = '<main class="main-container"><div data-route-path="/" data-anchors-ready="false"><h2 id="site-notices">公告</h2></div></main>'
    const notices = document.getElementById('site-notices')
    notices.scrollIntoView = vi.fn()
    await focusRoute({ path: '/', hash: '#site-notices' }, { matched: [] })
    expect(document.activeElement).not.toBe(notices)
    notices.parentNode.dataset.anchorsReady = 'true'
    await Promise.resolve()
    expect(document.activeElement).toBe(notices)
    expect(notices.scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('does not steal focus after the visitor starts using another control', async () => {
    document.body.innerHTML = '<main class="main-container"><div data-route-path="/" data-anchors-ready="false"><h2 id="skate-news">资讯</h2></div></main>'
    const news = document.getElementById('skate-news')
    news.scrollIntoView = vi.fn()
    await focusRoute({ path: '/', hash: '#skate-news' }, { matched: [] })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))
    news.parentNode.dataset.anchorsReady = 'true'
    await Promise.resolve()
    expect(news.scrollIntoView).not.toHaveBeenCalled()
  })

  it('uses reduced transparency by default when requested and persists an explicit override', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    expect(readSolidMode()).toBe(true)
    writeSolidMode(false)
    expect(readSolidMode()).toBe(false)
    writeSolidMode(true)
    expect(readSolidMode()).toBe(true)
  })
})
