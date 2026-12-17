const { test, expect } = require('@playwright/test')
const categories = require('../tests/fixtures/public-remediation-20261023/category-examples.json')['GET /api/public/posts/categories']

// Exercise the built site using only local, non-production responses.
const data = {
  '/api/public/posts': { list: [{ postId: 4, title: '脚刹的三个细节', category: '技巧交流' }] },
  '/api/public/posts/categories': categories,
  '/api/public/activities': { list: [] },
  '/api/public/news': Array.from({ length: 6 }, (_, i) => ({ newsId: 10 + i, title: '备战街式赛 ' + i })),
  '/api/public/news/10': { newsId: 10, title: '备战街式赛 0', content: '备战笔记' },
  '/api/public/bulletins': [{ bulletinId: 4, title: '周末开放报名', bulletinType: '活动通知', createTime: '2020-05-03' }],
  '/api/public/notices': [{ noticeId: 1, title: '平台约定', content: '请尊重每一位板友。'.repeat(30) }],
  '/api/auth/login/user': { name: '回归测试', role: 'USER', token: 'OFFLINE_FIXTURE' }
}

async function offline(page, lookup = () => undefined) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    const path = url.pathname
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || path === '/api/auth/captcha') {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="48" />' })
    }
    if (!path.startsWith('/api/')) return route.continue()
    return route.fulfill({ json: { code: 200, data: await lookup(path, url.searchParams) ?? data[path] ?? [] } })
  })
}

test('deferred notices and article anchors are visible on direct load, reload, and history return', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await offline(page, async path => {
    if (path === '/api/public/news') await new Promise(resolve => setTimeout(resolve, 120))
  })
  await page.goto('/#site-notices')
  for (let index = 0; index < 2; index++) {
    if (index) await page.reload()
    await expect(page.locator('#site-notices')).toBeFocused()
    await expect(page.locator('#site-notices')).toBeInViewport()
    await expect(page.locator('.notice-item summary')).toBeVisible()
  }
  await page.locator('.notice-item summary').press('Enter')
  await expect(page.locator('.notice-item details p')).toHaveText(data['/api/public/notices'][0].content)
  const nav = page.getByRole('navigation', { name: '主导航', exact: true })
  await nav.getByRole('button', { name: '社区', exact: true }).click()
  await nav.getByRole('link', { name: '滑板资讯' }).click()
  await expect(page.locator('#skate-news')).toBeFocused()
  await expect(page.locator('.bulletins-stage')).toContainText('往期快讯')
  const link = page.getByRole('link', { name: /备战街式赛 0/ })
  await page.keyboard.press('Tab')
  await expect(link).toBeFocused()
  await link.press('Enter')
  await expect(page).toHaveURL(/\/news\/10\?source=home/)
  await expect(page.locator('main h1')).toContainText('备战街式赛 0')
  await page.goBack()
  await expect(page.locator('#skate-news')).toBeFocused()
  const box = await page.locator('#skate-news').boundingBox()
  const bar = await page.locator('.topbar').boundingBox()
  expect(box.y).toBeGreaterThan(bar.y + bar.height)
  expect(box.y).toBeLessThan(780)
})

test('three islands retain contrast controls and the open menu closes on focus exit', async ({ page }) => {
  await offline(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.locator('.unified-search-box')).toBeInViewport()
  await expect(page.locator('.digest-row').first()).toBeInViewport()
  const nav = page.getByRole('navigation', { name: '主导航', exact: true })
  const current = nav.getByRole('link', { name: '首页', exact: true })
  await expect(current).toHaveCSS('background-color', 'rgb(16, 44, 39)')
  const theme = page.getByRole('button', { name: '深色模式' })
  await theme.click()
  await expect(current).toHaveCSS('background-color', 'rgb(204, 231, 133)')
  await theme.click()
  const trigger = nav.getByRole('button', { name: '社区', exact: true })
  await trigger.press('Enter')
  await nav.getByRole('button', { name: '关闭社区导航' }).press('Tab')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('button', { name: '学滑板', exact: true })).toBeFocused()
  await trigger.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await page.getByRole('button', { name: '降低透明度' }).click()
  await expect(nav).toHaveCSS('backdrop-filter', 'none')
  await page.reload()
  await expect(page.getByRole('button', { name: '降低透明度' })).toHaveAttribute('aria-pressed', 'true')
  await expect(nav).toHaveCSS('background-color', 'rgb(255, 255, 255)')
})

test('captcha input and refresh stay fully visible and keyboard operable at narrow widths', async ({ page }) => {
  await offline(page)
  await page.goto('/login')
  const row = page.locator('.captcha-row')
  const input = page.getByLabel('验证码', { exact: true })
  const refresh = page.getByRole('button', { name: '看不清？换一张验证码' })
  for (const width of [320, 360, 390, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    const [container, field, button] = await Promise.all([row.boundingBox(), input.boundingBox(), refresh.boundingBox()])
    for (const element of [field, button]) {
      expect(element.x).toBeGreaterThanOrEqual(container.x - 1)
      expect(element.x + element.width).toBeLessThanOrEqual(container.x + container.width + 1)
    }
    if (width <= 360) expect(button.y).toBeGreaterThan(field.y)
    else expect(button.x).toBeGreaterThan(field.x + field.width)
  }
  const image = refresh.locator('img')
  const before = await image.getAttribute('src')
  await input.fill('1234')
  await input.press('Tab')
  await expect(refresh).toBeFocused()
  await refresh.press('Enter')
  await expect(input).toHaveValue('')
  await expect(image).not.toHaveAttribute('src', before)
  await expect(page).toHaveURL(/\/login$/)
})

test('guest registration mounts one form and resumes the intended publishing screen without submitting it', async ({ page }) => {
  const writes = []
  await offline(page, path => {
    if (path === '/api/auth/register' || path === '/api/auth/login/user') writes.push(path)
  })
  await page.goto('/community/publish?category=' + encodeURIComponent('装备讨论'))
  await expect(page).toHaveURL(/\/login\?returnTo=/)
  await expect(page.locator('.register-scene')).toHaveCount(0)
  const switchLink = page.getByRole('link', { name: '马上注册' })
  await switchLink.press('Tab')
  await expect(page.locator('.login-scene')).toBeInViewport()
  await switchLink.press('Enter')
  await expect(page.locator('#auth-title')).toBeFocused()
  await expect(page.locator('.login-scene')).toHaveCount(0)
  await page.locator('#username').press('Shift+Tab')
  await expect(page.getByRole('link', { name: '返回首页' })).toBeFocused()
  await page.goBack()
  await expect(page.locator('#auth-title')).toHaveText('登录')
  await switchLink.press('Enter')
  await page.locator('#username').fill('回归测试')
  await page.locator('#phone').fill('13800000001')
  await page.locator('#new-password').fill('OfflineOnly7')
  await page.locator('#confirm-password').fill('OfflineOnly7')
  await page.locator('#confirm-password').press('Enter')
  await expect(page.getByText('账号已创建，登录后继续。')).toBeVisible()
  await expect(page.locator('#account')).toHaveValue('回归测试')
  await expect(page.locator('#password')).toHaveValue('')
  await page.locator('#password').fill('OfflineOnly7')
  await page.locator('#captcha').fill('1234')
  await page.locator('#captcha').press('Enter')
  await expect(page).toHaveURL(url => url.pathname === '/community/publish')
  expect(new URL(page.url()).searchParams.get('category')).toBe('装备讨论')
  expect(writes).toEqual(['/api/auth/register', '/api/auth/login/user'])
})

test('search discards stale responses, exposes recovery and restores visited links', async ({ page }) => {
  let release
  const pending = new Promise(resolve => { release = resolve })
  await offline(page, async (path, query) => {
    if (path !== '/api/public/search') return
    if (query.get('keyword') === '旧词') {
      await pending
      return [{ id: 9, type: 'NEWS', routePath: '/news/9', title: '不应出现' }]
    }
    if (query.get('keyword') !== '脚刹') return []
    return [10, 20].map(id => ({ id, type: 'NEWS', routePath: '/news/' + id, title: '备战街式赛 0' }))
  })
  await page.goto('/')
  const hero = page.locator('.unified-search-box input')
  await hero.fill('旧词')
  await hero.press('Enter')
  const dialog = page.getByRole('dialog', { name: '全站搜索' })
  const input = dialog.getByLabel('搜索关键词')
  await expect(dialog.getByRole('status')).toContainText('正在搜索')
  await input.fill('无此结果')
  release()
  await input.press('Enter')
  await expect(dialog.getByRole('status')).toContainText('没有匹配结果')
  await expect(input).toBeFocused()
  await expect(dialog.getByText('不应出现')).toHaveCount(0)
  await dialog.getByRole('button', { name: '清空搜索' }).click()
  await expect(input).toHaveValue('')
  await expect(input).toBeFocused()
  await dialog.getByRole('button', { name: '脚刹' }).click()
  await expect(dialog.getByRole('link')).toHaveCount(1)
  await dialog.getByRole('button', { name: /同标题资讯/ }).click()
  await expect(dialog.getByRole('link')).toHaveCount(2)
  await dialog.getByRole('link').first().press('Enter')
  await expect(page.locator('main h1')).toContainText('备战街式赛 0')
  await expect(dialog).toHaveCount(0)
  await page.goBack()
  await expect(dialog).toBeVisible()
  await expect(input).toHaveValue('脚刹')
  await expect(dialog.getByRole('link').first()).toBeFocused()
  await input.fill('')
  await expect(dialog.getByRole('link')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(hero).toHaveValue('')
})

test.describe('touch navigation', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 660 } })

  test('compact guest header keeps theme and login continuation within thumb reach', async ({ page }) => {
    await offline(page)
    await page.goto('/')
    const viewportFits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    expect(await viewportFits()).toBe(true)
    const header = page.locator('.topbar')
    const theme = header.getByRole('button', { name: '深色模式' })
    await theme.tap()
    await page.reload()
    await expect(theme).toHaveAttribute('aria-pressed', 'true')
    const dock = page.getByRole('navigation', { name: '移动端主导航' })
    for (const label of ['社区', '学滑板', '选装备', '去滑板']) {
      const trigger = dock.getByRole('button', { name: label, exact: true })
      const bounds = await trigger.boundingBox()
      expect(bounds.width).toBeGreaterThanOrEqual(44)
      expect(bounds.height).toBeGreaterThanOrEqual(44)
      await trigger.tap()
      await expect(trigger).toHaveAttribute('aria-expanded', 'true')
      await dock.getByRole('button', { name: '关闭' + label + '导航' }).tap()
    }
    await dock.getByRole('button', { name: '社区', exact: true }).tap()
    await dock.getByRole('link', { name: '帖子广场', exact: true }).tap()
    await page.getByRole('button', { name: '发布新帖子' }).tap()
    await expect(page.getByRole('heading', { name: '登录', exact: true })).toBeVisible()
    await page.locator('#account').fill('回归测试')
    await page.locator('#password').fill('OfflineOnly7')
    await page.locator('#captcha').fill('1234')
    await page.getByRole('button', { name: '立即登录' }).tap()
    await expect(page).toHaveURL(url => url.pathname === '/community/publish')
    expect(await viewportFits()).toBe(true)
    await header.getByRole('button', { name: '账户选项' }).tap()
    await expect(header.getByRole('link', { name: '个人中心', exact: true })).toBeVisible()
    await header.getByRole('button', { name: '降低透明度', exact: true }).tap()
    await expect(header.getByRole('button', { name: '降低透明度', exact: true })).toHaveAttribute('aria-pressed', 'true')
  })

  test('login returns to the exact profile subsection and its approved anchor', async ({ page }) => {
    await offline(page)
    const destination = '/profile?tab=creation#profile-video-library'
    await page.goto(destination)
    await expect(page.getByRole('heading', { name: '登录', exact: true })).toBeVisible()
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe(destination)
    await page.locator('#account').fill('回归测试')
    await page.locator('#password').fill('OfflineOnly7')
    await page.locator('#captcha').fill('1234')
    await page.getByRole('button', { name: '立即登录' }).tap()
    await expect(page).toHaveURL(/\/profile\?tab=creation#profile-video-library$/)
    await expect(page.locator('#profile-video-library')).toBeInViewport()
    await page.goto('/profile?tab=content&view=watchLater')
    await expect(page.getByRole('button', { name: '我的内容', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: '稍后再看', exact: true })).toHaveAttribute('aria-pressed', 'true')
  })

  test('explicit Home leaves search closed; browser Back still returns to the search results', async ({ page }) => {
    await offline(page, path => path === '/api/public/search'
      ? [{ id: 10, type: 'NEWS', routePath: '/news/10', title: '备战街式赛 0' }] : undefined)
    await page.goto('/')
    const menu = page.getByRole('navigation', { name: '移动端主导航' })
    const dialog = page.getByRole('dialog', { name: '全站搜索' })
    await page.getByRole('button', { name: '打开全站搜索' }).tap()
    await dialog.getByRole('button', { name: '脚刹', exact: true }).tap()
    const result = dialog.getByRole('link', { name: '资讯 备战街式赛 0', exact: true })
    await result.tap()
    await expect(page).toHaveURL(/\/news\/10\?source=home-search/)
    await page.goBack()
    await expect(result).toBeFocused()
    await result.tap()
    await menu.getByRole('link', { name: '首页', exact: true }).tap()
    await expect(page).toHaveURL(/\/$/)
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('#home-title')).toBeInViewport()
    await page.getByRole('link', { name: '登录', exact: true }).tap()
    await expect(page.locator('#auth-title')).toHaveText('登录')
  })
})
