const { test, expect } = require('@playwright/test')

test('home delays, failure, retry and a true empty feed remain distinct', async ({ page }) => {
  const sample = { postId: 517, title: '街式练板记录', content: '第一次练习', category: '技巧交流' }
  let resolvePosts, resolveActivities
  const postsGate = new Promise(resolve => { resolvePosts = resolve })
  const activityGate = new Promise(resolve => { resolveActivities = resolve })
  let attempt = 0
  await page.route('**/api/**', async route => {
    const { pathname } = new URL(route.request().url())
    let data = []
    if (pathname === '/api/public/posts') {
      if (++attempt === 1) {
        await postsGate
        return route.fulfill({ json: { code: 500, message: 'Fixture failure' } })
      }
      data = { list: [sample], total: 1 }
    }
    if (pathname === '/api/public/activities') { await activityGate; data = { list: [], total: 0 } }
    return route.fulfill({ json: { code: 200, data } })
  })
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const posts = page.getByRole('region', { name: '今天，想练什么？' })
    const activities = page.getByRole('region', { name: '同城约板' })
    const skeleton = posts.locator('.content-skeleton .skeleton-title').first()
    await expect(skeleton).toBeVisible()
    await expect(skeleton).toHaveCSS('animation-duration', '1.55s')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(skeleton).toHaveCSS('animation-name', 'none')
    await expect(posts.getByRole('status')).toHaveText('正在加载社区帖子')
    resolvePosts()
    await expect(posts.getByRole('alert')).toContainText('暂时无法加载帖子')
    await expect(activities.locator('.content-skeleton')).toBeVisible()
    await posts.getByRole('button', { name: '重试' }).click()
    await expect(posts.getByRole('link', { name: /街式练板记录/ })).toBeVisible()
    resolveActivities()
    await expect(activities.getByText('还没有约板活动。')).toBeVisible()
    await expect(activities.locator('.content-skeleton')).toHaveCount(0)
  } finally {
    resolvePosts()
    resolveActivities()
  }
})

test('community search keeps a visual loading state and recovers from no matches', async ({ page }) => {
  const sample = { postId: 517, title: '街式练板记录', content: '第一次练习', category: '技巧交流' }
  let resolveSearch
  const gate = new Promise(resolve => { resolveSearch = resolve })
  await page.route('**/api/**', async route => {
    const u = new URL(route.request().url())
    let data = []
    if (u.pathname === '/api/public/posts') {
      if ([...u.searchParams.values()].includes('查无此板')) { await gate; data = { list: [], total: 0 } }
      else data = { list: [sample], total: 1 }
    }
    return route.fulfill({ json: { code: 200, data } })
  })
  try {
    await page.goto('/community', { waitUntil: 'domcontentloaded' })
    const results = page.getByRole('region', { name: '帖子结果' })
    await expect(results.getByRole('link', { name: sample.title })).toBeVisible()
    await page.getByRole('textbox', { name: '搜索帖子' }).fill('查无此板')
    await page.getByRole('textbox', { name: '搜索帖子' }).press('Enter')
    await expect(results.locator('.content-skeleton .skeleton-thumb').first()).toBeVisible()
    resolveSearch()
    await expect(results.getByText('没有符合条件的帖子。')).toBeVisible()
    await results.getByRole('button', { name: '清除筛选并查看全部帖子' }).click()
    await expect(results.getByRole('link', { name: sample.title })).toBeVisible()
  } finally { resolveSearch() }
})
