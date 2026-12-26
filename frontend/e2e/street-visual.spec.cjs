const { test, expect } = require('@playwright/test')
const categories = require('../tests/fixtures/public-remediation-20261023/category-examples.json')['GET /api/public/posts/categories']
const samples = {
  '/api/public/posts/categories': categories,
  '/api/public/notices': [{ noticeId: 21, title: '约板前先确认场地开放时间', content: '发布活动时记得写清集合地点和参与要求。' }],
  '/api/public/bulletins': [{ bulletinId: 81, title: '准备出发？先把护具装好', type: '练习', createTime: '2026-12-13T11:25:00' }],
  '/api/public/news': [{ newsId: 24, title: '周末练习：从平地起步与刹停开始', category: '练习技巧', createTime: '2026-12-13T10:41:00' }],
  '/api/skate/tricks': [
    { trickId: 1, trickName: 'Ollie（豚跳）', category: '基础动作', difficultyLevel: 2, description: '先练站位，逐步连接起跳和前脚带板。' },
    { trickId: 2, trickName: 'Kickturn（踢转）', category: '滑行进阶', difficultyLevel: 1, description: '把重心留在板上，抬前轮后平稳转向。' }
  ]
}

const posts = [
  { postId: 81, title: '第一次把 Ollie 落稳了', authorName: '板友阿青', category: '技巧交流', content: '先在平地练脚位，再把起跳和前脚带板连起来。试了几次，前脚落到桥钉附近果然更稳。', images: [], createTime: '2026-12-13T13:02:00', likeCount: 5, commentCount: 2 },
  { postId: 82, title: '新手想找平整一点的练习地', authorName: '板友木木', category: '场地分享', content: '想找一处地面平整、人少的地方练滑行和刹停，有合适的场地欢迎分享。', images: ['/brand/skate-street-cover.svg'], createTime: '2026-12-13T11:32:00', likeCount: 2, commentCount: 1 }
]
async function withFixtures(page) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    // Simulate an unavailable homepage photo so the bundled local fallback can be inspected.
    if (url.hostname === 'images.pexels.com' && url.pathname === '/photos/1984121/pexels-photo-1984121.jpeg') return route.abort()
    if (!['localhost','127.0.0.1'].includes(url.hostname)) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"/>' })
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const list = url.pathname.includes('posts') && !url.pathname.endsWith('/categories') ? posts : []
    const data = samples[url.pathname] ?? (/\/api\/(public\/(posts|activities)|activities)$/.test(url.pathname) ? { list, total: list.length } : list)
    return route.fulfill({ json: { code: 200, data } })
  })
}
async function fitsViewport(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}
async function capture(page, info, name) {
  await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' })
}

test('desktop home presents the street identity and both main paths', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await withFixtures(page)
  await page.goto('/')
  const hero = page.locator('.hero-stage')
  await expect(hero.getByRole('heading', { level: 1 })).toContainText('滑出自己的路。')
  await expect(hero.getByRole('link', { name: '开始第一次练习' })).toHaveAttribute('href', '/skate?tab=tricks')
  await expect(hero.getByRole('link', { name: '看同城场地' })).toHaveAttribute('href', '/activities?panel=map#city-places')
  await expect(hero.locator('img')).toHaveAttribute('src', '/brand/skate-street-cover.svg')
  const [intro, carousel] = await Promise.all([hero.locator('.home-intro').boundingBox(), hero.locator('.carousel-main').boundingBox()])
  expect(carousel.x).toBeGreaterThan(intro.x)
  expect(carousel.y).toBeCloseTo(intro.y, 0)
  await expect(page.locator('.topbar > .lg-glass')).toHaveCount(3)
  await expect(page.locator('.topbar nav')).toHaveCSS('backdrop-filter', /blur\(20px\)/)
  await expect(page.getByRole('textbox', { name: '搜索帖子、活动、场地、视频和动作' })).toBeVisible()
  await fitsViewport(page)
  await expect(hero.getByRole('button', { name: '暂停轮播' })).toHaveCount(0)
  await expect(hero.getByRole('heading', { level: 1 })).not.toBeFocused()
  await expect(page.getByText('准备出发？先把护具装好')).toBeVisible()
  await capture(page, info, '01-home-desktop')
  await hero.getByRole('link', { name: '开始第一次练习' }).click()
  await expect(page).toHaveURL(/\/skate\?tab=tricks$/)
  await expect(page.getByRole('tab', { name: '学习路径' })).toHaveAttribute('aria-selected','true')
  await expect(page.getByRole('button', { name: /Ollie/ }).last()).toBeVisible()
  await page.evaluate(() => scrollTo(0, 0))
  await capture(page, info, '03-learning-desktop')
})

test('desktop community keeps cards, publish actions and keyboard navigation at laptop widths', async ({ page }, info) => {
  await page.setViewportSize({ width: 1120, height: 920 })
  await withFixtures(page)
  await page.goto('/community')
  await expect(page.getByRole('heading',{ name: '帖子广场' })).toBeVisible()
  await expect(page.getByRole('button', { name: '发布新帖子' })).toBeVisible()
  await expect(page.locator('.post-card-item')).toHaveCount(2)
  await expect(page.getByText(/分类加载失败/)).toHaveCount(0)
  await expect(page.getByText('约板前先确认场地开放时间')).toBeVisible()
  await fitsViewport(page)
  const nav = page.getByRole('navigation', { name: '主导航', exact: true })
  const community = nav.getByRole('button', { name: '社区', exact: true })
  await community.focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Tab')
  await expect(nav.getByRole('link', { name: '帖子广场' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(community).toBeFocused()
  await page.setViewportSize({ width: 1440, height: 1000 })
  await community.blur()
  await capture(page, info, '02-community-desktop')
})

test('mobile hero keeps its photo and actions compact, with a usable carousel and solid dock', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await withFixtures(page)
  await page.goto('/')
  const hero = page.locator('.hero-stage')
  const search = page.getByRole('search', { name: '全站搜索' })
  const dock = page.getByRole('navigation', { name: '移动端主导航' })
  const [heroBox, searchBox, dockBox] = await Promise.all([hero.boundingBox(), search.boundingBox(), dock.boundingBox()])
  expect(heroBox.height).toBeLessThan(310)
  expect(searchBox.y).toBeGreaterThan(heroBox.y + heroBox.height)
  expect(searchBox.y + searchBox.height).toBeLessThan(dockBox.y)
  await expect(dock).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(dock).toHaveCSS('backdrop-filter', 'none')
  await hero.getByRole('button', { name: '暂停轮播' }).press('Enter')
  await expect(hero.getByRole('button', { name: '继续轮播' })).toBeVisible()
  const count = hero.locator('.carousel-count')
  const [current, total] = (await count.innerText()).split('/').map(Number)
  await hero.getByRole('button', { name: '下一张' }).press('Enter')
  await expect(count).toHaveText(String(current % total + 1).padStart(2, '0') + ' / ' + total)
  await fitsViewport(page)
})

test('desktop board, activity and coach pages share the styling without hiding their main controls', async ({ page }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('skate_token', 'SYNTHETIC_VISUAL_TEST')
    localStorage.setItem('skate_role', 'USER')
    localStorage.setItem('skate_name', '测试板友')
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await withFixtures(page)
  for (const [path, title, file] of [
    ['/board-assistant', '选板助手', '04-board-desktop'],
    ['/activities', '同城约板活动', '05-activity-desktop'],
    ['/ai-coach', 'AI 滑板老师', '06-coach-desktop']
  ]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.locator('.topbar nav')).toHaveCSS('background-color','rgba(245, 250, 241, 0.72)')
    await fitsViewport(page)
    if (path === '/ai-coach') {
      const input = page.getByRole('textbox', { name: '向 AI 滑板老师提问' })
      await expect(input).toBeInViewport()
      await expect(page.getByRole('button', { name: '发送问题' })).toBeInViewport()
    }
    if (path === '/board-assistant') {
      const budget = page.getByRole('textbox', { name: '人民币预算（元）' })
      const purpose = page.getByRole('combobox', { name: '主要用途' })
      const submit = page.getByRole('button', { name: '查找方案', exact: true })
      for (const control of [budget, purpose, submit]) {
        await expect(control).toBeInViewport({ ratio: 1 })
        await expect(control).toBeEnabled()
        expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(44)
      }
    }
    await capture(page, info, file)
  }
})

test('the light editorial palette is the default, and the top-right keyboard toggle persists across routes and reloads', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await withFixtures(page)
  await page.goto('/')
  const shell = page.locator('.app-shell')
  const toggle = page.locator('.nav-right').getByRole('button', { name: '深色模式' })
  await expect(shell).toHaveAttribute('data-color-mode', 'light')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(shell).toHaveCSS('color', 'rgb(23, 36, 32)')
  await toggle.press('Space')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(shell).toHaveAttribute('data-color-mode', 'dark')
  await expect(page.locator('.topbar nav')).toHaveCSS('background-color', 'rgba(25, 27, 31, 0.85)')
  await expect(page.locator('.unified-search-box')).toHaveCSS('background-color', 'rgb(25, 27, 31)')
  await expect(page.locator('.hero-stage img')).toHaveAttribute('src', '/brand/skate-street-cover.svg')
  await toggle.blur()
  await capture(page, info, '11-home-dark')

  const nav = page.getByRole('navigation', { name: '主导航', exact: true })
  await nav.getByRole('button', { name: '社区', exact: true }).click()
  await nav.getByRole('link', { name: '帖子广场' }).click()
  await expect(shell).toHaveAttribute('data-color-mode', 'dark')
  await expect(page.locator('.post-card-item')).toHaveCount(2)
  // Feed rows are flat: the opaque reading surface belongs to the parent.
  const feed = page.locator('.community-scene').filter({ has: page.locator('.post-card-item') })
  await expect(feed).toHaveCSS('background-color', 'rgb(25, 27, 31)')
  await expect(feed.getByRole('link', { name: posts[0].title, exact: true })).toHaveCSS('color', 'rgb(244, 244, 245)')
  await capture(page, info, '12-community-dark')
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  const second = await context.newPage()
  await withFixtures(second)
  await second.goto('/board-assistant')
  await expect(second.locator('.app-shell')).toHaveAttribute('data-color-mode', 'dark')
  await expect(second.getByPlaceholder('例如 600.00')).toHaveCSS('background-color', 'rgb(25, 27, 31)')
  await capture(second, info, '14-board-dark')
  await toggle.press('Enter')
  await expect(second.locator('.app-shell')).toHaveAttribute('data-color-mode', 'light')
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
})

test('dark mode keeps the activity filters, AI composer, and mobile toggle usable', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    localStorage.setItem('skatehub.color-mode', 'dark')
    localStorage.setItem('skate_token', 'SYNTHETIC_THEME_TEST')
    localStorage.setItem('skate_role', 'USER')
    localStorage.setItem('skate_name', '测试板友')
  })
  await withFixtures(page)
  for (const [path, name, file] of [
    ['/activities', '同城约板活动', '15-activity-dark'],
    ['/ai-coach', 'AI 滑板老师', '16-coach-dark']
  ]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    await expect(page.locator('.app-shell')).toHaveAttribute('data-color-mode', 'dark')
    await fitsViewport(page)
    if (path === '/ai-coach') {
      await expect(page.getByRole('textbox', { name: '向 AI 滑板老师提问' })).toBeInViewport()
    }
    await capture(page, info, file)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await fitsViewport(page)
  const toggle = page.locator('.nav-right').getByRole('button', { name: '深色模式' })
  await expect(toggle).toBeInViewport()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
})
