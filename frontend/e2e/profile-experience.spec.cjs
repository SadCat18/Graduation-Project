const { test, expect } = require('@playwright/test')

const sample = { userId: 42, username: '练板的阿青', skateStyle: '街式滑板', bio: '在平地练 Ollie，也喜欢记录路线。', level: 3, exp: 235, nextLevelNeedExp: 350, remainToNextLevel: 115 }
async function fixtures(page, fail = false) {
  await page.addInitScript(() => {
    localStorage.setItem('skate_token', 'SYNTHETIC_PROFILE_TEST')
    localStorage.setItem('skate_role', 'USER')
    localStorage.setItem('skate_name', '练板的阿青')
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (!['localhost','127.0.0.1'].includes(url.hostname)) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>' })
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const p = url.pathname
    if (fail && p === '/api/user/dashboard') return route.fulfill({ status: 503, json: { code: 503, message: 'synthetic unavailable' } })
    const data = ({
      '/api/user/profile': sample,
      '/api/public/users/42': { ...sample, postCount: 2, followerCount: 7, followingCount: 3 },
      '/api/public/users/43': { userId: 43, username: '练习者', level: 1, postCount: 0, followerCount: 0, followingCount: 0 },
      '/api/public/users/42/posts': { list: [{ postId: 81, title: '第一次落稳了', category: '技巧交流' }], total: 1 },
      '/api/public/users/43/posts': { list: [], total: 0 },
      '/api/user/dashboard': { postCount: 2, activityCount: 1, unreadMsgCount: 3 },
      '/api/user/notifications': [
        { msgId: 4, msgTypeLabel: '活动通知', content: '已确认你的周末练习报名。', isRead: '0' },
        { msgId: 5, msgTypeLabel: '社区提醒', content: '有人回复了你的练习笔记。', isRead: '0' }
      ],
      '/api/user/my-content': { myPosts: [], myWatchLater: [{ postId: 81, title: '复习 Ollie 脚位', watchLaterTime: '2026-12-13T10:00:00' }], myCollections: [] },
      '/api/activities/signed/me': [{ activityId: 12, title: '周末平地练习', signStatus: '1', activityTime: '2026-12-16T15:00:00', isCheckin: '0' }]
    })[p] ?? []
    return route.fulfill({ json: { code: 200, data } })
  })
}
async function noOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test('personal overview consolidates level and opens editable settings, saved content and public profile', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await fixtures(page)
  await page.goto('/profile')
  await expect(page.getByRole('heading', { name: sample.username, level: 1 })).toBeVisible()
  await expect(page.locator('.identity-level')).toContainText('距下一级 115 XP')
  await expect(page.getByRole('button', { name: /未读通知.*3/ })).toBeVisible()
  await expect(page.getByText('周末平地练习', { exact: true })).toBeVisible()
  await expect(page.getByText('已确认你的周末练习报名。')).toBeVisible()
  await expect(page.getByRole('link', { name: '我的选板方案' })).toHaveAttribute('href', '/profile/board-plans')
  await noOverflow(page)
  await page.screenshot({ path: info.outputPath('private-profile-light.png'), animations: 'disabled' })
  await page.getByRole('button', { name: '稍后再看', exact: true }).click()
  await expect(page).toHaveURL(/tab=content&view=watchLater/)
  await expect(page.getByText('复习 Ollie 脚位')).toBeVisible()
  await page.reload()
  await expect(page.getByText('复习 Ollie 脚位')).toBeVisible()
  await page.getByRole('button', { name: '编辑资料' }).click()
  await expect(page).toHaveURL(/tab=settings/)
  await expect(page.getByRole('heading', { name: '个人资料', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '查看公开主页' }).click()
  await expect(page).toHaveURL(/\/users\/42$/)
  await expect(page.getByRole('link', { name: '编辑资料' })).toHaveAttribute('href', '/profile?tab=settings')
  await expect(page.getByRole('link', { name: '第一次落稳了' })).toHaveAttribute('href','/community/post/81')
  await expect(page.getByLabel('在线')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('public-profile-light.png'), animations: 'disabled' })
})

test('dark mode shows real loading failures rather than zeros, and profile fits a phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await fixtures(page, true)
  await page.goto('/profile')
  await expect(page.getByRole('status')).toContainText('活动或统计暂时没加载成功')
  await expect(page.getByRole('button', { name: '未读通知 —' })).toBeVisible()
  await page.getByRole('button', { name: '深色模式' }).click()
  await expect(page.locator('.identity-card')).toHaveCSS('color', 'rgb(238, 243, 250)')
  await noOverflow(page)
  await page.goto('/users/43')
  await expect(page.getByRole('heading', { name: '练习者' })).toBeVisible()
  await expect(page.getByText('TA 还没有发布帖子。')).toBeVisible()
  await expect(page.getByText('街式滑板', { exact: true })).toHaveCount(0)
  await noOverflow(page)
  await page.screenshot({ path: info.outputPath('public-profile-dark-mobile.png'), animations: 'disabled' })
  await page.goto('/users/not-a-user')
  await expect(page.getByRole('heading', { name: '暂时无法打开主页' })).toBeVisible()
})

for (const width of [390, 1440]) test('avatar preview survives a failed save at ' + width, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 })
  await fixtures(page)
  let uploads = 0
  const updates = []
  const avatar = '/upload/images/20261215/updated.png'
  const original = { ...sample, avatar: '/upload/broken.png', phone: '13800000000', gender: 0 }
  await page.route('**/upload/broken.png', route => route.fulfill({ status: 404 }))
  await page.route('**' + avatar, route => route.fulfill({ path: require('node:path').join(__dirname, '../public/stickers/skateboard.png') }))
  await page.route('**/api/user/profile', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { code: 200, data: original } })
    updates.push(route.request().postDataJSON())
    return route.fulfill({ json: updates.length === 1 ? { code: 400, message: '暂时保存失败' } : { code: 200 } })
  })
  await page.route('**/api/files/upload/image', route => {
    uploads++
    expect(route.request().postDataBuffer().toString('latin1')).toContain('name="file"; filename="avatar.png"\r\nContent-Type: image/png')
    return route.fulfill({ json: { code: 200, data: avatar } })
  })
  await page.goto('/profile')
  const photo = page.locator('.identity-avatar img')
  await expect(photo).toHaveAttribute('src', '/fallback/avatar.svg')
  const choose = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '更换头像' }).click()
  const chooser = await choose
  await chooser.setFiles({ name: 'bad.png', mimeType: 'image/jpeg', buffer: Buffer.from('bad') })
  await expect(page.getByText(/头像仅支持/)).toBeVisible()
  await expect(page.getByText(/头像仅支持/)).toBeHidden()
  expect(uploads).toBe(0)
  await page.locator('.identity-card input[type=file]').evaluate(async input => {
    const bytes = await (await fetch('/stickers/skateboard.png')).arrayBuffer()
    const files = new DataTransfer()
    files.items.add(new File([bytes], 'avatar.png'))
    input.files = files.files
    input.dispatchEvent(new Event('change'))
  })
  const save = page.getByRole('button', { name: '保存头像' })
  await expect(save).toBeInViewport({ ratio: 1 })
  await expect(photo).toHaveAttribute('src', /^blob:/)
  await photo.evaluate(el => el.decode())
  const preview = await photo.getAttribute('src')
  await save.click()
  await expect(page.getByText('暂时保存失败')).toBeVisible()
  await expect(photo).toHaveAttribute('src', preview)
  await page.screenshot({ path: info.outputPath('retry.png'), animations: 'disabled' })
  await save.click()
  await expect(photo).toHaveAttribute('src', avatar)
  await photo.evaluate(el => el.decode())
  expect(uploads).toBe(1)
  expect(updates).toEqual(Array(2).fill({ avatar, gender: '0', phone: original.phone, bio: original.bio, skateStyle: original.skateStyle }))
  await expect(save).toHaveCount(0)
  await noOverflow(page)
  await expect(page.getByText('头像已保存')).toBeHidden()
  await page.screenshot({ path: info.outputPath('saved.png') })
  await page.getByRole('button', { name: '编辑资料' }).click()
  await page.getByRole('button', { name: '保存资料' }).click()
  await expect.poll(() => updates.length).toBe(3)
  expect(updates[2]).toEqual(updates[1])
})

test('avatar upload cannot save into a switched account', async ({ page }) => {
  await fixtures(page)
  let release
  const pending = new Promise(resolve => { release = resolve })
  let writes = 0
  await page.route('**/api/user/profile', route => {
    if (route.request().method() === 'PUT') writes++
    return route.fulfill({ json: { code: 200, data: sample } })
  })
  await page.route('**/api/files/upload/image', async route => {
    await pending
    await route.fulfill({ json: { code: 200, data: '/upload/images/late.png' } })
  })
  await page.goto('/profile')
  await expect(page.locator('.identity-avatar')).toBeEnabled()
  await page.locator('.identity-card input[type=file]').setInputFiles(require('node:path').join(__dirname, '../public/stickers/skateboard.png'))
  const started = page.waitForRequest('**/api/files/upload/image')
  await page.getByRole('button', { name: '保存头像' }).click()
  await started
  const finished = page.waitForResponse('**/api/files/upload/image')
  await page.evaluate(() => {
    localStorage.setItem('skate_token', 'replacement-fixture')
    window.dispatchEvent(new StorageEvent('storage', { key: 'skate_token' }))
  })
  release()
  await finished
  await expect(page.locator('.identity-avatar')).toHaveCount(0)
  expect(writes).toBe(0)
})
