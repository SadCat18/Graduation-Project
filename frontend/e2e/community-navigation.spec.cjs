const { test, expect } = require('@playwright/test')

const category = '技巧交流'
const oldPost = { postId: 10, title: 'Ollie 练习记录', category, content: '合成测试数据' }
const newPost = { postId: 41, title: 'Ollie 发布验证', category, content: '合成发布测试：记录一次平地练习。' }
const filters = { category, sort: 'hot', page: '2', keyword: 'Ollie' }
const listUrl = '/community?' + new URLSearchParams(filters)

async function setup(page, authenticated = false) {
  if (authenticated) await page.addInitScript(() => {
    localStorage.setItem('skate_token', 'SYNTHETIC_ONLY')
    localStorage.setItem('skate_role', 'USER')
  })
  const calls = { lists: [], submits: 0 }
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    let data = []
    if (url.pathname === '/api/public/posts/categories') {
      const options = [{ key: category, label: category }]
      data = { filterOptions: options, createOptions: options, aliasMap: {} }
    }
    if (url.pathname === '/api/public/posts') {
      calls.lists.push(Object.fromEntries(url.searchParams))
      data = { list: calls.submits ? [newPost] : [oldPost], total: 12 }
    }
    if (url.pathname === '/api/public/posts/10') data = oldPost
    if (url.pathname === '/api/public/posts/41') data = newPost
    if (url.pathname === '/api/posts' && route.request().method() === 'POST') {
      calls.submits++
      data = newPost
    }
    return route.fulfill({ json: { code: 200, data } })
  })
  return calls
}

function currentQuery(page) {
  return Object.fromEntries(new URL(page.url()).searchParams)
}

test('detail and explicit back preserve the desktop list filters and page', async ({ page }) => {
  await setup(page)
  await page.goto(listUrl + '&unknown=discard')
  await page.getByRole('link', { name: oldPost.title, exact: true }).click()
  await expect(page).toHaveURL(/\/community\/post\/10\?/)
  expect(currentQuery(page)).toEqual(filters)
  await page.getByRole('button', { name: '返回帖子列表' }).click()
  await expect(page).toHaveURL(/\/community\?/)
  expect(currentQuery(page)).toEqual(filters)
  await expect(page.locator('.post-card-item')).toContainText(oldPost.title)
})

for (const role of ['ADMIN', 'USER']) {
  test(role + ' can read a post without losing the session to a restricted member request', async ({ page }) => {
    await setup(page)
    const personal = []
    await page.addInitScript(role => {
      if (location.pathname !== '/community') return
      localStorage.setItem('skate_token', 'LOCAL_TEST_ONLY')
      localStorage.setItem('skate_role', role)
    }, role)
    await page.route(/\/api\/user\/(?:my-content|profile)$/, async route => {
      const path = new URL(route.request().url()).pathname
      personal.push(path)
      return route.fulfill({ status: 403, json: { code: 403, message: '无权访问' } })
    })
    await page.goto(listUrl)
    await page.getByRole('link', { name: oldPost.title, exact: true }).click()
    await expect(page.getByRole('heading', { name: oldPost.title, exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: oldPost.title, exact: true })).toBeVisible()
    await expect(page).toHaveURL(/\/community\/post\/10\?/)
    expect(await page.evaluate(() => localStorage.getItem('skate_token'))).toBe('LOCAL_TEST_ONLY')
    expect(personal.sort()).toEqual(role === 'ADMIN' ? [] : [
      '/api/user/my-content', '/api/user/my-content', '/api/user/profile', '/api/user/profile'
    ])
  })
}

test('successful publish opens returned post, then refreshes unchanged list filters', async ({ page }) => {
  const calls = await setup(page, true)
  await page.goto(listUrl)
  await expect(page.locator('.post-card-item')).toContainText(oldPost.title)
  await page.getByRole('button', { name: '发布新帖子' }).click()
  await page.getByPlaceholder(/帖子标题/).fill(newPost.title)
  await page.getByPlaceholder(/写下你的滑板内容/).fill(newPost.content)
  await page.getByRole('button', { name: '确认发布帖子' }).click()
  await expect(page).toHaveURL(/\/community\/post\/41\?/)
  await page.getByRole('button', { name: '返回帖子列表' }).click()
  await expect(page.locator('.post-card-item')).toContainText(newPost.title)
  expect(calls.submits).toBe(1)
  expect(calls.lists).toHaveLength(2)
  expect(calls.lists[1]).toMatchObject(filters)
})
