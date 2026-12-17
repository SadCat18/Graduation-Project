const { test, expect } = require('@playwright/test')

const fixtures = [
  { postId: 517, title: '第一次把 Ollie 落稳了', category: '技巧交流', authorName: '板友小桥', images: '/fixtures/practice-cover.svg' },
  { postId: 518, title: '新手想找平整一点的练习地，想问问下雨后哪里不容易积水也不挡到别人滑行', category: '场地分享' },
  { postId: 519, title: '纯文字讨论', images: '/fixtures/missing-practice.png' }
]

async function setup(page, { width, mode, posts = fixtures }) {
  const pageErrors = [], writes = []
  page.on('pageerror', err => pageErrors.push(err.message))
  await page.setViewportSize({ width, height: width > 755 ? 900 : 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(mode => localStorage.setItem('skatehub.color-mode', mode), mode)
  await page.route('**/*', async route => {
    const request = route.request()
    const { hostname, pathname } = new URL(request.url())
    if (!['127.0.0.1', 'localhost'].includes(hostname)) return route.abort()
    if (pathname === '/fixtures/practice-cover.svg') {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="48"><rect width="56" height="48" fill="#405648"/></svg>' })
    }
    if (pathname === '/fixtures/missing-practice.png') return route.fulfill({ status: 404 })
    if (!pathname.startsWith('/api/')) return route.continue()
    if (request.method() !== 'GET') writes.push(pathname)
    const data = ['/api/public/posts', '/api/public/activities'].includes(pathname)
      ? { list: pathname.endsWith('/posts') ? posts : [], total: pathname.endsWith('/posts') ? posts.length : 0 }
      : []
    return route.fulfill({ json: { code: 200, data } })
  })
  return { pageErrors, writes }
}

for (const { width, mode } of [
  { width: 320, mode: 'light' }, { width: 390, mode: 'dark' }, { width: 1918, mode: 'light' }
]) {
  test('home practice and real community posts stay readable at ' + width + 'px in ' + mode, async ({ page }) => {
    const desktop = width > 755
    const { pageErrors, writes } = await setup(page, { width, mode })

    await page.goto('/')
    const section = page.getByRole('region', { name: '今天，想练什么？' })
    const practice = section.getByRole('article', { name: '低速脚刹练习' })
    const discussion = section.getByRole('region', { name: '板友在聊' })
    const action = practice.getByRole('link', { name: '练习脚刹' })
    const more = discussion.getByRole('link', { name: '更多讨论' })
    const rows = discussion.locator('.digest-row')
    await expect(action).toHaveAttribute('href', '/skate?tab=tricks&stage=braking')
    await expect(action).toHaveCSS('background-color', mode === 'dark' ? 'rgb(36, 85, 65)' : 'rgb(204, 231, 133)')
    await expect(more).toHaveAttribute('href', '/community')
    await expect(rows).toHaveCount(3)
    await expect(section.locator('a svg')).toHaveCount(0)
    await expect(section.locator('a').filter({ hasText: /[→↗]/ })).toHaveCount(0)
    for (const name of ['选板与护具', '问 AI 滑板老师', '找同城板友', '全部快讯']) {
      await expect(page.getByRole('link', { name, exact: true })).toHaveText(name)
    }
    await expect(page.getByRole('button', { name: '下一张', exact: true }).locator('svg')).toHaveCount(1)
    await expect(rows.nth(0)).toContainText('技巧交流 · 板友小桥')
    await expect(rows.nth(0)).toHaveAttribute('href', '/community/post/517?source=home')
    await expect(rows.nth(1).locator('.meta')).toHaveText('场地分享')
    await expect(rows.nth(1).locator('img')).toHaveCount(0)
    await expect(rows.nth(2).locator('.meta')).toHaveCount(0)
    await expect(practice.getByText(/^01/)).toHaveCount(0)

    await discussion.scrollIntoViewIfNeeded()
    await expect.poll(() => rows.nth(0).locator('img').evaluate(img => img.naturalWidth)).toBe(56)
    await expect(rows.nth(2).locator('img')).toBeHidden()
    const [p, d, a, m] = await Promise.all([practice.boundingBox(), discussion.boundingBox(), action.boundingBox(), more.boundingBox()])
    expect(a.height).toBeGreaterThanOrEqual(44)
    expect(m.height).toBeGreaterThanOrEqual(44)
    if (desktop) {
      expect(Math.abs(p.y - d.y)).toBeLessThan(1)
      expect(d.x - p.x - p.width).toBeCloseTo(16, 0)
      expect(p.height).toBeLessThan(d.height)
    } else {
      expect(Math.abs(p.x - d.x)).toBeLessThan(1)
      expect(d.y - p.y - p.height).toBeCloseTo(12, 0)
      expect(d.x).toBeGreaterThanOrEqual(16)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const longTitle = await rows.nth(1).locator('strong').boundingBox()
    expect(longTitle.height).toBeLessThan(46)
    const board = practice.locator('.practice-board')
    await expect(board).toHaveCSS('transition-duration', '0s')
    if (desktop) {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await rows.first().hover()
      await expect(rows.first().locator('strong')).toHaveCSS('text-decoration-line', 'underline')
      await action.hover()
      await expect(board).not.toHaveCSS('transform', 'none')
    }
    await action.focus()
    await expect(action).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(more).toBeFocused()
    await expect(more).toHaveCSS('outline-style', 'solid')
    await more.press('Enter')
    await expect(page).toHaveURL(/\/community$/)
    expect(writes).toEqual([])
    expect(pageErrors).toEqual([])
  })
}

test('home discussion has a useful empty state without filling it with pretend posts', async ({ page }) => {
  await setup(page, { width: 390, mode: 'dark', posts: [] })
  await page.goto('/')
  const discussion = page.getByRole('region', { name: '板友在聊' })
  await expect(discussion.getByText('还没有帖子。')).toBeVisible()
  await expect(discussion.locator('.digest-row')).toHaveCount(0)
  await expect(discussion.getByRole('link', { name: '分享一次练习' })).toHaveAttribute('href', '/community/publish')
  await expect(page.getByRole('link', { name: '练习脚刹' })).toBeVisible()
})
