const { test, expect } = require('@playwright/test')

test.use({ reducedMotion: 'reduce' })

// Browser-only contracts. Every API request, including reports and uploads,
// is served here; never send a moderation or publication request to a server.
async function setup(page) {
  const docs = Array.from({ length: 12 }, (_, i) => ({
    bulletinId: i + 1, bulletinType: '官方公告', title: '线路提醒 ' + (i + 1),
    publisherName: '本地测试', content: '请注意开放时间。', createTime: '2026-12-16T' + (20 - i).toString().padStart(2, '0') + ':00:00'
  }))
  docs.push({ ...docs[0], bulletinId: 13, title: '本周六练习', bulletinType: '活动通知', createTime: '2026-05-01T09:00:00' })
  const news = {
    newsId: 52, title: '公园夜场', category: '装备动态', sourceName: 'KickerClub',
    sourceUrl: 'https://example.invalid/skate?utm_source=test', createTime: '2026-07-02T09:43:54.594563',
    content: '<p>第一段。</p><p>第二段。</p>'
  }
  const writes = []
  await page.clock.setFixedTime(new Date('2026-12-17T02:00:00Z'))
  await page.addInitScript(() => {
    localStorage.setItem('skate_token', 'OFFLINE_UI_ONLY')
    localStorage.setItem('skate_name', '本地测试')
    localStorage.setItem('skate_role', 'USER')
    localStorage.setItem('skatehub.color-mode', 'dark')
  })
  await page.route('**/*', async route => {
    const req = route.request()
    const { hostname, pathname } = new URL(req.url())
    if (!['127.0.0.1', 'localhost'].includes(hostname)) return route.abort()
    if (pathname === '/upload/test.png') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' })
    if (!pathname.startsWith('/api/')) return route.continue()
    if (req.method() !== 'GET') {
      writes.push({ pathname, data: req.headers()['content-type']?.includes('json') ? req.postDataJSON() : null })
    }
    const routes = {
      '/api/public/bulletins/all': docs,
      '/api/public/news/52': news,
      '/api/public/news/53': { ...news, sourceUrl: 'javascript:alert(1)' },
      '/api/files/upload/image': '/upload/test.png',
      '/api/messages/unread-count': { unreadCount: 0 }
    }
    const data = routes[pathname] || docs.find(item => pathname === '/api/public/bulletins/' + item.bulletinId) || []
    return route.fulfill({ json: { code: 200, data } })
  })
  return writes
}

test('bulletin filters survive reload; keyboard can enter the headline and return to the same page', async ({ page }) => {
  const writes = await setup(page)
  await page.goto('/bulletins?sort=city&page=999')
  const sort = page.getByLabel('快讯排序')
  await expect(sort).toHaveValue('latest')
  await expect(sort.locator('option[value="city"]')).toBeDisabled()
  await expect(page).toHaveURL(/\/bulletins\?page=2$/)
  await page.getByRole('button', { name: '官方公告', exact: true }).click()
  await sort.selectOption('hot')
  await expect(page).toHaveURL(/sort=hot/)
  await page.reload()
  await expect(page.getByRole('button', { name: '官方公告', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(sort).toHaveValue('hot')
  await sort.focus()
  await page.keyboard.press('Tab')
  const lead = page.getByRole('link', { name: /读完整快讯/ })
  await expect(lead).toBeFocused()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: '返回快讯列表' }).click()
  await expect(lead).toBeFocused()
  expect(writes).toEqual([])
})

test('bulletin pagination survives direct reload and returns to the chosen row', async ({ page }) => {
  const writes = await setup(page)
  await page.goto('/bulletins?sort=hot')
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page).toHaveURL(/page=2/)
  await page.reload()
  const row = page.locator('.digest-row').first()
  const title = await row.locator('h3').innerText()
  await row.click()
  await expect(page.locator('main h1')).toHaveText(title)
  await page.getByRole('button', { name: '返回快讯列表' }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(row).toBeFocused()
  await expect(row.locator('h3')).toHaveText(title)
  expect(writes).toEqual([])
})

test('bulletin return restores a low row after a short detail page', async ({ page }) => {
  const writes = await setup(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/bulletins')
  const row = page.locator('.digest-row[href="/bulletins/8"]')
  await row.evaluate(link => link.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const offset = await page.evaluate(() => window.scrollY)
  expect(offset).toBeGreaterThan(200)
  await row.press('Enter')
  await page.getByRole('button', { name: '返回快讯列表' }).click()
  await expect(row).toBeFocused()
  await expect(row).toBeInViewport()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(offset)
  expect(writes).toEqual([])
})

test('bulletin report can be cancelled with Escape and requires an explicit reason', async ({ page }) => {
  const writes = await setup(page)
  await page.goto('/bulletins/13')
  await expect(page.locator('.ed-meta')).toContainText('2026-05-01 · 历史活动通知')
  const trigger = page.getByRole('button', { name: '举报快讯' })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: '举报快讯' })
  await expect(dialog).toContainText('本周六练习')
  await expect(dialog.getByRole('button', { name: '提交举报' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
  expect(writes).toEqual([])
  await trigger.click()
  await dialog.getByLabel('举报原因').selectOption('虚假信息')
  await dialog.getByLabel('补充说明').fill(' 仅测试 ')
  await dialog.getByRole('button', { name: '提交举报' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: '举报已提交' })).toBeVisible()
  expect(writes).toEqual([{ pathname: '/api/user/reports', data: {
    targetType: 'BULLETIN', targetId: 13, reason: '虚假信息', detail: '仅测试'
  } }])
})

test('bulletin draft, first invalid field, event times, image and exact submission body', async ({ page }) => {
  const writes = await setup(page)
  await page.goto('/bulletins/publish?sort=hot')
  const submit = page.getByRole('button', { name: '提交审核' })
  await submit.click()
  const title = page.getByLabel('标题', { exact: true })
  await expect(title).toBeFocused()
  await expect(title).toHaveAccessibleDescription('请填写标题。')
  await expect(page.getByLabel('图片链接（多个用英文逗号分隔）')).toBeHidden()
  await title.fill('活动试填')
  await page.getByLabel('地区', { exact: true }).fill('成都')
  await page.getByLabel('开始时间').fill('2027-01-01T13:00')
  await page.getByLabel('结束时间').fill('2027-01-01T11:00')
  await page.getByLabel('快讯内容').fill('自带护具。')
  await submit.click()
  await expect(page.getByLabel('结束时间')).toBeFocused()
  await page.getByLabel('结束时间').fill('2027-01-01T16:00')
  expect(writes).toEqual([])
  await page.reload()
  await expect(title).toHaveValue('活动试填')
  await expect(page.getByLabel('开始时间')).toHaveValue('2027-01-01T13:00')
  await page.locator('input[type=file]').setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from('mock only') })
  await expect(page.getByAltText('图片预览 1')).toBeVisible()
  await submit.click()
  await expect(page).toHaveURL(/\/bulletins\?sort=hot$/)
  expect(writes).toEqual([
    { pathname: '/api/files/upload/image', data: null },
    { pathname: '/api/bulletins', data: {
      title: '活动试填', bulletinType: '活动通知', imageUrls: '/upload/test.png',
      content: '地区：成都\n开始时间：2027-01-01 13:00\n结束时间：2027-01-01 16:00\n\n自带护具。'
    } }
  ])
})

test('news has one date, one valid external link and a readable dark-mode article without a placeholder', async ({ page }) => {
  const writes = await setup(page)
  await page.goto('/news/52')
  const article = page.locator('main article')
  await expect(article).toContainText('2026-07-02')
  await expect(article).not.toContainText('594563')
  await expect(article).not.toContainText('utm_source')
  await expect(article.locator('img')).toHaveCount(0)
  await expect(article.locator('a')).toHaveCount(1)
  await expect(article.locator('a')).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(article.locator('.ed-body p')).toHaveText(['第一段。', '第二段。'])
  const contrasts = await article.evaluate(el => {
    function luminance(css) {
      const linear = css.match(/\d+/g).slice(0, 3).map(value => Number(value) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
      return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2]
    }
    const bg = luminance(getComputedStyle(el).backgroundColor)
    return [...el.querySelectorAll('.ed-kicker,.ed-meta,.source-link')].map(node => {
      const fg = luminance(getComputedStyle(node).color)
      return (Math.max(bg, fg) + .05) / (Math.min(bg, fg) + .05)
    })
  })
  expect(contrasts).toHaveLength(3)
  expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(4.5)
  await page.goto('/news/53')
  await expect(article.locator('h1')).toHaveText('公园夜场')
  await expect(article.locator('a')).toHaveCount(0)
  await page.getByRole('button', { name: '返回滑板资讯' }).click()
  await expect(page).toHaveURL(/\/#skate-news$/)
  expect(writes).toEqual([])
})
