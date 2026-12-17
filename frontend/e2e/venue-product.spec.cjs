const { test, expect } = require('@playwright/test')

const empty = { score: null, count: 0, source: 'LOCAL_REVIEWS' }
const venue = {
  placeId: 13, name: '上海滨江滑板公园', address: '上海市徐汇区瑞宁路',
  intro: '上海热门江滨滑板场，适合街式和平地训练，夜间照明较好。',
  suitableLevel: 'BEGINNER', obstacleTags: ['flat'],
  safetyTips: ['Check lighting before night sessions.', 'Check ground, weather, and pedestrian flow before skating.'],
  score: 4.8, reviewCount: 126, localReviewSummary: empty
}
const ok = data => ({ json: { code: 200, data } })
async function localVenue(page, { loggedIn = true, dark = false, badReceipt = false, reviews = [], all = [venue] } = {}) {
  const errors = [], writes = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(({ loggedIn, dark }) => {
    if (loggedIn) {
      localStorage.setItem('skate_token', 'LOCAL_VENUE_FIXTURE')
      localStorage.setItem('skate_role', 'USER')
      localStorage.setItem('skate_name', '测试滑友')
    }
    if (dark) localStorage.setItem('skatehub.color-mode', 'dark')
  }, { loggedIn, dark })
  await page.route('**/*', async route => {
    const req = route.request(), { hostname, pathname } = new URL(req.url())
    if (!['localhost', '127.0.0.1'].includes(hostname)) return route.abort()
    if (!pathname.startsWith('/api/')) return route.continue()
    if (req.method() !== 'GET') writes.push(pathname)
    if (pathname === '/api/public/places') return route.fulfill(ok(all))
    if (pathname === '/api/public/places/13') {
      const summary = reviews.length ? { ...empty, score: reviews[0].score, count: reviews.length } : empty
      return route.fulfill(ok({ ...venue, localReviewSummary: summary }))
    }
    if (pathname === '/api/public/places/13/reviews') return route.fulfill(ok(reviews))
    if (pathname === '/api/files/upload/image') return route.fulfill(ok('/fallback/decoration.svg'))
    if (pathname === '/api/user/place-reviews') {
      if (badReceipt) return route.fulfill(ok(null))
      const receipt = { ...req.postDataJSON(), reviewId: 35, username: '测试滑友', createTime: '2026-12-17T10:30:00' }
      reviews.unshift(receipt)
      return route.fulfill(ok(receipt))
    }
    const data = pathname.endsWith('/activities') ? { list: [], total: 0 } : pathname.endsWith('unread-count') ? { unreadCount: 0 } : []
    return route.fulfill(ok(data))
  })
  return { errors, writes }
}

async function checkWidth(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

for (const [width, height] of [[1440, 900], [320, 568], [390, 844]]) {
  test.describe('Venue ' + width, () => {
    test.use({ viewport: { width, height }, isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce' })
    test('open a real-shaped venue from the area list, navigate and leave a deliberate score', async ({ page }) => {
      const { writes, errors } = await localVenue(page, { dark: width === 390 })
      await page.goto('/activities?panel=map#city-places')
      const link = page.getByRole('link', { name: /上海滨江滑板公园/ })
      await expect(link).toBeVisible()
      if (process.env.VENUE_SHOTS) await page.screenshot({ path: process.env.VENUE_SHOTS + '/list-' + width + '.png' })
      await link.click()
      const title = page.getByRole('heading', { name: venue.name, exact: true })
      await expect(title).toBeVisible()
      await expect(page.getByText('尚无评价，欢迎分享你的体验。')).toBeVisible()
      await expect(page.getByText('正在查找相关活动和视频…')).toHaveCount(0)
      if (process.env.VENUE_SHOTS) await page.screenshot({ path: process.env.VENUE_SHOTS + '/detail-' + width + '.png' })
      await checkWidth(page)
      await expect.poll(() => title.evaluate(el => el.getBoundingClientRect().top >= document.querySelector('.topbar').getBoundingClientRect().bottom)).toBe(true)
      await expect(page.getByRole('link', { name: /高德/ })).toHaveAttribute('href', /^https:\/\/uri\.amap\.com\/search/)
      await expect(page.getByRole('button', {name:'复制地址'})).toBeVisible()
      await expect(page.getByRole('textbox', {name:/评价内容/})).not.toBeVisible()
      await page.getByRole('button', { name: '写评价' }).click()
      const submit = page.getByRole('button', { name: '发布评价' })
      await expect(submit).toBeDisabled()
      await page.getByRole('radio', { name: '4 分' }).check()
      const note = page.getByRole('textbox', { name: /评价内容/ })
      await note.fill('江边风大，出发前留意天气。')
      await page.getByRole('button', { name: '收起评价' }).click()
      await page.getByRole('button', { name: '写评价' }).click()
      await expect(note).toHaveValue('江边风大，出发前留意天气。')
      await expect(page.getByRole('radio', { name: '4 分' })).toBeChecked()
      await checkWidth(page)
      if (process.env.VENUE_SHOTS) await page.screenshot({ path: process.env.VENUE_SHOTS + '/review-' + width + '.png' })
      await submit.click()
      await expect(page.getByText('评价已发布。')).toBeVisible()
      await expect(page.getByText('江边风大，出发前留意天气。')).toBeVisible()
      await expect(page.getByText(/4\.0 分/)).toBeVisible()
      await expect(page.getByText('暂无本站评分')).toHaveCount(0)
      await page.getByRole('button', { name: '查看附近活动' }).click()
      await expect(page).toHaveURL(/\/activities\?placeId=13/)
      expect(writes).toEqual(['/api/user/place-reviews'])
      expect(errors).toEqual([])
    })
  })
}

test('a city with no coordinates never opens a default city map and preserves its venue directory on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const other = { placeId: 14, address: '成都市武侯区', name: '成都测试场地' }
  const { errors, writes } = await localVenue(page, { loggedIn: false, all: [venue, other] })
  await page.addInitScript(() => {
    window.mapCreations = 0
    window.AMap = { Map: class { constructor() { window.mapCreations++ } } }
  })
  for (const [city, row, absent] of [['上海市', venue, other], ['成都市', other, venue]]) {
    await page.goto('/activities?panel=map&city=' + encodeURIComponent(city) + '#city-places')
    await expect(page.getByRole('link', { name: row.name })).toBeVisible()
    await expect(page.getByRole('link', { name: absent.name })).toHaveCount(0)
    await expect(page.getByText(/暂无可标注的集合点/)).toBeVisible()
    await expect(page.locator('.ex-map')).toBeHidden()
    await expect(page.getByRole('button', { name: '加载地图' })).not.toBeVisible()
    expect(await page.evaluate(() => window.mapCreations)).toBe(0)
    await page.getByRole('button', { name: '看全国' }).click()
    await expect(page.getByRole('link', { name: absent.name })).toBeVisible()
    await expect(page.getByRole('button', { name: '地图与场地' })).toHaveAttribute('aria-pressed', 'true')
    await checkWidth(page)
  }
  expect(errors).toEqual([])
  expect(writes).toEqual([])
})

test('activity and venue pins use their supplied coordinates and are removed across cities', async ({ page }) => {
  const other = { placeId: 14, address: '成都市武侯区', name: '成都测试场地' }
  const { errors } = await localVenue(page, {
    loggedIn: false, all: [{ ...venue, longitude: 121.5, latitude: 31.1 }, other]
  })
  await page.addInitScript(() => {
    window.inView = []
    window.AMap = {
      Map: class {
        constructor(el, options) { window.initialCenter = options.center }
        setFitView(markers) { window.inView = markers.map(item => item.point) }
        setZoomAndCenter(zoom, center) { window.inView = [center] }
        destroy() { window.inView = [] }
      },
      Marker: class {
        constructor({position}) { this.point = position }
        on() {}
        setMap() {}
      }
    }
  })
  await page.route('**/api/public/activities?**', route => {
    const list = [
      { activityId: 10, title: '集合点', city: '上海市', longitude: 121.4, latitude: 31.2, activityTime: '2099-12-20T11:00:00' },
      { activityId: 12, title: '其他城市', city: '北京市', longitude: 116.4, latitude: 39.9, activityTime: '2099-12-20T11:00:00' }
    ]
    return route.fulfill(ok({ list, total: list.length }))
  })
  await page.goto('/activities?city=上海市')
  await expect(page.getByRole('link', { name: venue.name })).toBeVisible()
  await page.getByRole('button', { name: '加载地图' }).click()
  await expect.poll(() => page.evaluate(() => window.initialCenter)).toEqual([121.4, 31.2])
  await expect.poll(() => page.evaluate(() => window.inView)).toEqual([[121.4, 31.2], [121.5, 31.1]])
  await page.getByLabel('城市', { exact: true }).fill('成都市')
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(page.getByText(/暂无可标注的集合点/)).toBeVisible()
  await expect(page.getByRole('link', { name: other.name })).toBeVisible()
  await expect(page.locator('.ex-map')).toBeHidden()
  expect(await page.evaluate(() => window.inView)).toEqual([])
  expect(errors).toEqual([])
})

test('quiet venues remain searchable beyond the first eight even if one spot has a meetup', async ({ page }) => {
  const all = Array.from({ length: 9 }, (_, i) => ({
    placeId: i + 1, name: '测试场地 ' + (i + 1), address: '测试地址 ' + (i + 1)
  })).concat(venue)
  const { errors } = await localVenue(page, { loggedIn: false, all })
  await page.route('**/api/public/activities?**', route => route.fulfill(ok({
    list: [{ activityId: 2, title: '本周约板', placeId: 1, activityTime: '2099-12-20T11:00:00' }], total: 1
  })))
  await page.goto('/activities?panel=map#city-places')
  await expect(page.getByRole('button', { name: '看 1 场相关活动' })).toBeVisible()
  const rows = page.locator('#city-places article')
  await expect(rows).toHaveCount(8)
  await page.getByRole('button', { name: /查看更多场地/ }).click()
  await expect(rows).toHaveCount(10)
  const search = page.getByRole('searchbox', { name: '搜索场地名称或地址' })
  await search.fill('不存在的场地')
  await page.getByRole('button', { name: '清除搜索' }).click()
  await expect(rows).toHaveCount(8)
  await search.fill('瑞宁路')
  await expect(rows).toHaveCount(1)
  await page.getByRole('link', { name: venue.name }).click()
  await expect(page.getByRole('link', { name: '登录后评价' })).toHaveAttribute('href', /returnTo=.*places.*13/)
  await page.getByRole('button', { name: '返回', exact: true }).click()
  await expect(search).toHaveValue('瑞宁路')
  expect(errors).toEqual([])
})

test('pending reviews are not empty; bad pictures fall back and the remaining review photos open', async ({ page }) => {
  const { errors } = await localVenue(page, { loggedIn: false })
  let release
  const waiting = new Promise(resolve => { release = resolve })
  await page.route('**/api/public/places/13/reviews', async route => {
    await waiting
    return route.fulfill(ok([{
      reviewId: 1, placeId: 13, username: '滑友', content: '路面平整', score: 4,
      images: '/broken-venue.jpg,/fallback/decoration.svg,/fallback/avatar.svg'
    }]))
  })
  await page.route('**/broken-venue.jpg', route => route.fulfill({ status: 404, body: '' }))
  await page.goto('/places/13')
  await expect(page.getByRole('status', { name: '评价加载中' })).toBeVisible()
  await expect(page.getByText('暂无本站评分')).toHaveCount(0)
  await expect(page.getByText(/尚无评价/)).toHaveCount(0)
  release()
  const trigger = page.getByRole('button', { name: '滑友照片 · 2 张' })
  await trigger.click()
  const modal = page.getByRole('dialog', { name: '滑友照片' })
  await expect(modal).toBeVisible()
  await modal.getByRole('button', { name: '下一张' }).click()
  await expect(modal.locator('img')).toHaveAttribute('src', '/fallback/avatar.svg')
  await page.keyboard.press('Escape')
  await expect(modal).toBeHidden()
  await expect(trigger).toBeFocused()
  expect(errors).toEqual([])
})

test('an unconfirmed review cannot silently post twice; selected photos and draft stay in place', async ({ page }) => {
  const { writes, errors } = await localVenue(page, { badReceipt: true })
  await page.goto('/places/13')
  await page.getByRole('button', { name: '写评价' }).click()
  await page.getByRole('radio', { name: '3 分' }).check()
  await page.getByLabel('添加照片').setInputFiles({
    name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from('local upload stub')
  })
  await expect(page.getByRole('button', { name: '移除照片 1' })).toBeVisible()
  const note = page.getByRole('textbox', { name: /评价内容/ })
  await note.fill('人多时注意安全')
  const submit = page.getByRole('button', { name: '发布评价' })
  await submit.click()
  await expect(submit).toBeDisabled()
  await expect(note).toHaveValue('人多时注意安全')
  await expect(page.getByText('评价已发布。')).toHaveCount(0)
  await page.getByRole('button', { name: '确认未发布' }).click()
  await expect(submit).toBeEnabled()
  await page.getByRole('button', { name: '移除照片 1' }).click()
  await expect(page.getByRole('button', { name: '移除照片 1' })).toHaveCount(0)
  expect(writes).toEqual(['/api/files/upload/image', '/api/user/place-reviews'])
  expect(errors).toEqual([])
})
