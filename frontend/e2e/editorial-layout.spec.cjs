const { test, expect } = require('@playwright/test')

const categories = ['技巧交流', '装备讨论', '活动讨论'].map(key => ({ key, label: key }))
const posts = [
  { postId: 9, title: '东郊练板：第一次稳稳停下', category: '技巧交流', publisherName: '客服', authorName: '新滑手', content: '先找一块没有车的地方练。'.repeat(5), images: '/sample-layout.svg', createTime: '2026-12-16T17:45:00' },
  { postId: 10, title: '装备页：更换轮子前先量轴宽', category: '装备讨论', authorName: '板友', content: '这里记录尺寸，不是商品报价。'.repeat(5), images: '/sample-layout.svg', createTime: '2026-12-16T17:45:00' }
]
const news = {
  newsId: 5, title: '周末开放时间调整', category: '周边资讯', cover: '/sample-layout.svg',
  content: '先读得到正文。保留封面和来源。', createTime: '2026-12-16T16:00:00',
  sourceName: '场地通知', sourceUrl: 'https://example.invalid/news'
}
const bulletins = [{
  bulletinId: 1, title: '北门施工，周末从南门进入', bulletinType: '场地通知',
  imageUrls: '/sample-layout.svg', content: '请核实路线。', createTime: '2026-12-16T17:00:00'
}, {
  bulletinId: 2, title: '近期开板时留意雨天', bulletinType: '安全提醒',
  content: '湿地减速。', createTime: '2026-12-16T17:00:00'
}]

async function setup(page, { dark = false, intercept } = {}) {
  const observation = { writes: [], errors: [], posts: [] }
  await page.clock.setFixedTime(new Date('2026-12-17T03:10:00Z'))
  await page.addInitScript(dark => localStorage.setItem('skatehub.color-mode', dark ? 'dark' : 'light'), dark)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  page.on('pageerror', err => observation.errors.push(err.message))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname.endsWith('.svg')) {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="225"><path fill="#35554a" d="M0 0H320V225H0z"/></svg>' })
    }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    if (request.method() !== 'GET') observation.writes.push(url.pathname)
    const query = Object.fromEntries(url.searchParams)
    let data
    if (url.pathname === '/api/public/posts') observation.posts.push(query)
    if (intercept) {
      const response = await intercept(url.pathname, query)
      if (response !== undefined) return route.fulfill({ json: response })
    }
    switch (url.pathname) {
      case '/api/public/posts': data = { list: query.category ? posts.filter(p => p.category === query.category) : posts, total: query.category === '活动讨论' ? 0 : 12 }; break
      case '/api/public/posts/categories': data = { filterOptions: categories, createOptions: categories, aliasMap: {}, legacyFilterOptions: [{ label: '历史标签示例', key: '历史标签示例' }] }; break
      case '/api/public/bulletins/all': data = bulletins; break
      case '/api/public/bulletins/1': data = bulletins[0]; break
      case '/api/public/news': data = [news]; break
      case '/api/public/news/5': data = news; break
      case '/api/public/notices': data = [
        { noticeId: 1, title: '短公告原文', content: '确认场地。' },
        { noticeId: 2, title: '较长公告可展开', content: '安排以最后一次确认的通知为准。'.repeat(25) }
      ]; break
      case '/api/public/activities': data = { list: [], total: 0 }; break
      default: data = []
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  return observation
}

function geometry(page, controls) {
  return page.evaluate(selectors => {
    const box = selector => {
      const el = document.querySelector(selector)
      return el?.getBoundingClientRect()
    }
    const dock = box('.mobile-bottom-nav')
    const fold = dock && dock.height ? dock.top : innerHeight
    const selects = [...document.querySelectorAll(selectors.toolbar + ' select')].map(el => el.getBoundingClientRect())
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      title: box('main h1')?.top, cta: box(selectors.cta)?.top,
      content: box(selectors.content)?.bottom, fold, toolbar: box(selectors.toolbar)?.height,
      filterRowDelta: Math.abs(selects[0].top - selects[1].top)
    }
  }, controls)
}

for (const width of [320, 390, 1440]) {
  test.describe('reading layout ' + width + 'px', () => {
    test.use({ isMobile: width < 900, hasTouch: width < 900, viewport: { width, height: width === 320 ? 640 : width === 390 ? 844 : 900 } })
    test('navigation, co-located actions and readable first result', async ({ page }) => {
      const observed = await setup(page, { dark: width === 390 })
      await page.goto('/')
      const navigation = page.getByRole('navigation', { name: width < 900 ? '移动端主导航' : '主导航', exact: true })
      const activate = locator => width < 900 ? locator.tap() : locator.click()
      await activate(navigation.getByRole('button', { name: '社区', exact: true }))
      await activate(navigation.getByRole('link', { name: '帖子广场', exact: true }))
      const first = page.getByRole('link', { name: posts[0].title, exact: true })
      await expect(first).toBeVisible()
      const list = await geometry(page, { cta: '.community-heading button', content: '.post-card-item h3', toolbar: '.feed-toolbar' })
      expect(list.overflow).toBeLessThanOrEqual(1)
      expect(Math.abs(list.title - list.cta)).toBeLessThan(26)
      expect(list.content).toBeLessThan(list.fold - 48)
      expect(list.filterRowDelta).toBeLessThan(2)
      // OS-native select height varies, but never allow a third line of filters.
      expect(list.toolbar).toBeLessThan(width < 600 ? 120 : 60)
      await activate(navigation.getByRole('button', { name: '社区', exact: true }))
      await activate(navigation.getByRole('link', { name: '社区快讯', exact: true }))
      await expect(page.getByRole('link', { name: '读完整快讯：' + bulletins[0].title })).toBeVisible()
      const notices = await geometry(page, { cta: '.index-head .ed-primary', content: '.lead h3', toolbar: '.index-filters' })
      expect(notices.overflow).toBeLessThanOrEqual(1)
      expect(Math.abs(notices.title - notices.cta)).toBeLessThan(26)
      expect(notices.content).toBeLessThan(notices.fold - 48)
      expect(notices.filterRowDelta).toBeLessThan(2)
      expect(notices.toolbar).toBeLessThan(60)
      await expect(page.getByRole('heading', { name: '全站最新', exact: false })).toHaveCount(0)
      await activate(page.getByRole('link', { name: '读完整快讯：' + bulletins[0].title }))
      await expect(page.getByRole('button', { name: '返回快讯列表' })).toBeVisible()
      expect(observed.writes).toEqual([])
      expect(observed.errors).toEqual([])
    })
  })
}

test('dark empty state, retry and delayed stale requests never replace a new filtered result', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let resumeOld, initial = true, failing = true
  const delayed = new Promise(resolve => { resumeOld = resolve })
  const seen = await setup(page, {
    dark: true, intercept: async (pathname, query) => {
      if (pathname === '/api/public/news') return { code: 500, message: '通报暂不可用' }
      if (pathname !== '/api/public/posts') return undefined
      if (!query.category && initial) {
        initial = false
        await delayed
        return { code: 200, data: { list: [posts[0]], total: 18 } }
      }
      if (query.category === '装备讨论' && failing) {
        failing = false
        return { code: 500, message: '暂时读取不到帖子。' }
      }
    }
  })
  try {
    await page.goto('/community')
    const filter = page.getByLabel('帖子分类'), sort = page.getByLabel('排序方式')
    await filter.selectOption('活动讨论')
    await expect(page.getByText('没有符合条件的帖子。')).toBeVisible()
    await expect(page.getByRole('button', { name: '清除筛选', exact: true })).toBeInViewport()
    await filter.selectOption('装备讨论')
    await expect(page.getByRole('alert')).toContainText('暂时读取不到帖子。')
    await expect(page.getByText('没有符合条件的帖子。')).toHaveCount(0)
    await page.getByRole('button', { name: '重试', exact: true }).click()
    await expect(page.getByRole('link', { name: posts[1].title })).toBeVisible()
    resumeOld()
    await expect.poll(() => seen.posts.length).toBeGreaterThanOrEqual(3)
    await sort.selectOption('comments')
    await expect(page).toHaveURL(/sort=comments/)
    await page.reload()
    await expect(filter).toHaveValue('装备讨论')
    await expect(sort).toHaveValue('comments')
    await expect(page.getByRole('link', { name: posts[1].title })).toBeVisible()
    await expect(page.getByRole('link', { name: posts[0].title })).toHaveCount(0)
    await page.getByRole('button', { name: '清除筛选', exact: true }).click()
    await expect(filter).toHaveValue('')
    await expect(sort).toHaveValue('latest')
    await expect(page.getByRole('heading', { name: '帖子结果' })).toBeFocused()
    await expect(page.getByRole('link', { name: posts[0].title })).toBeVisible()
    expect(seen.writes).toEqual([])
    expect(seen.errors).toEqual([])
  } finally { resumeOld() }
})

test('community news returns to exact filters, scroll position and source link', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const observation = await setup(page)
  await page.goto('/community?category=' + encodeURIComponent('装备讨论') + '&sort=hot&page=2&keyword=轮子')
  const exact = page.url()
  await expect(page.getByLabel('帖子分类')).toHaveValue('装备讨论')
  const rail = page.getByRole('complementary', { name: '社区动态' })
  await expect(rail.getByText('确认场地。')).toBeVisible()
  await expect(rail.getByText(/安排以最后一次确认/)).toBeHidden()
  await rail.getByText('较长公告可展开').click()
  await expect(rail.getByText(/安排以最后一次确认/)).toBeVisible()
  const link = rail.getByRole('link', { name: /周末开放时间调整/ })
  await link.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const offset = await page.evaluate(() => scrollY)
  expect(offset).toBeGreaterThan(100)
  await link.press('Enter')
  await expect(page.getByRole('heading', { name: news.title, level: 1 })).toBeVisible()
  const article = page.locator('main article')
  expect(await article.locator('.ed-body').evaluate(el => el.compareDocumentPosition(el.parentElement.querySelector('img')))).toBe(4)
  await page.getByRole('button', { name: '返回帖子列表' }).click()
  await expect(page).toHaveURL(exact)
  await expect(link).toBeFocused()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(offset)
  await expect(page.getByLabel('搜索帖子')).toHaveValue('轮子')
  expect(observation.writes).toEqual([])
  expect(observation.errors).toEqual([])
})
