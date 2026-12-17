const { test, expect } = require('@playwright/test')

test('an old event has one truthful recap entry and a way back', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('skate_token', 'RECAP_FIXTURE_ONLY')
    localStorage.setItem('skate_role', 'USER')
    localStorage.setItem('skate_name', '回顾测试')
  })
  const writes = []
  await page.route('**/api/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() !== 'GET' && path !== '/api/product-events') writes.push(path)
    const category = { key: '活动讨论', label: '活动讨论' }
    let data = []
    if (/^\/api\/(?:public\/)?activities\/44$/.test(path)) {
      data = {
        activityId: 44, title: '公园平地练习', city: '成都市', place: '本地夹具',
        activityTime: '2026-01-01T09:00:00', activityStatus: 'ENDED',
        postEventActions: [{ key: 'SHARE_MEDIA' }, { key: 'WRITE_RECAP_POST' }]
      }
    }
    if (path === '/api/public/posts/categories') data = { createOptions: [category], aliasMap: {} }
    return route.fulfill({ json: { code: 200, data } })
  })
  await page.goto('/activities/44?expiry=expired', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: '写图文回顾' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: '分享照片或视频' })).toHaveCount(0)
  await page.getByRole('button', { name: '写图文回顾' }).click()
  await expect(page.getByRole('heading', { name: '写图文回顾' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: /分类/ })).toHaveValue('活动讨论')
  await page.getByRole('button', { name: '返回活动' }).click()
  await expect(page).toHaveURL(/activities\/44\?expiry=expired$/)
  await expect(page.getByRole('heading', { name: '公园平地练习' })).toBeVisible()
  expect(writes).toEqual([])
})
