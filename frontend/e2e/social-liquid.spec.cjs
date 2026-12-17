const { test, expect } = require('@playwright/test')
const path = require('node:path')

const categories = ['技巧交流', '装备讨论'].map(key => ({ key, label: key }))
const title = '装备的真实标题'
const post = { postId: 36, title, category: '装备讨论', content: '用一段足够长的合成文字测试阅读布局。', images: '/fixture-social-image.svg', createTime: '2026-12-17T10:00:00', likeCount: 4, commentCount: 0, collectCount: 2 }

async function screenshot(page, name) {
  if (!process.env.SKATE_SOCIAL_SCREENSHOTS) return
  try {
    await page.screenshot({ path: path.join(process.env.SKATE_SOCIAL_SCREENSHOTS, `social-${name}.png`), animations: 'disabled', timeout: 4000 })
  } catch (e) {
    if (e.name !== 'TimeoutError') throw e
    console.warn(`可选截图超时：${name}`)
  }
}

async function setup(page, opts = {}) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  if (opts.auth) await page.addInitScript(dark => {
    localStorage.setItem('skate_token', 'SYNTHETIC_ONLY')
    localStorage.setItem('skate_role', 'USER')
    localStorage.setItem('skate_name', '滑手测试')
    if (dark) localStorage.setItem('skatehub.color-mode', 'dark')
  }, Boolean(opts.dark))
  const calls = { lists: [], writes: [], readAll: 0 }
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.hostname !== '127.0.0.1') return route.abort()
    if (url.pathname === '/fixture-social-image.svg') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="810"><rect width="1200" height="810" fill="#94b789"/></svg>' })
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const method = route.request().method()
    if (method !== 'GET' && !['/api/ai/post-polish', '/api/user/messages/read-all', '/api/user/events'].includes(url.pathname)) calls.writes.push(url.pathname)
    let data = []
    switch (url.pathname) {
      case '/api/public/posts/categories':
        data = { filterOptions: categories, createOptions: categories, aliasMap: {}, legacyFilterOptions: [] }; break
      case '/api/public/posts':
        calls.lists.push(Object.fromEntries(url.searchParams))
        data = { list: [{ ...post, title: `${title} · 第${url.searchParams.get('page')}页` }], total: 12 }; break
      case '/api/public/posts/36':
        data = post; break
      case '/api/user/dashboard':
        data = { unreadMsgCount: calls.readAll ? 0 : (opts.unreadCount ?? 0), postCount: 0, activityCount: 0 }; break
      case '/api/user/messages/read-all':
        calls.readAll++; data = null; break
      case '/api/user/profile': case '/api/public/users/7':
        data = { userId: 7, username: '滑手测试', postCount: 0 }; break
      case '/api/public/users/7/posts':
        data = { list: [], total: 0 }; break
      case '/api/user/my-content':
        data = { myWatchLater: [{ ...post, watchLaterTime: '2026-12-17T10:00:00' }], myCollections: [] }; break
      case '/api/messages/conversations':
        data = opts.conversations
          ? { list: [{ conversationId: 3, otherUserId: 9, otherUsername: '合成会话', unreadCount: 3 }], total: 1 }
          : { list: [], total: 0 }; break
      case '/api/ai/post-polish':
        await opts.polishGate?.();
        data = { title: '润色标题', content: '这是 AI 建议，并非手写新稿', category: '技巧交流', summary: '摘要', riskTips: [] }; break
    }
    return route.fulfill({ json: { code: 200, data } })
  })
  return calls
}

test('sorting never submits the editing keyword, submitting and reloading retains applied filters', async ({ page }) => {
  const calls = await setup(page)
  await page.goto('/community')
  const input = page.getByRole('textbox', { name: '搜索帖子', exact: true })
  await input.fill('之前提交')
  await input.press('Enter')
  await expect(page).toHaveURL(/keyword=/)
  await input.fill('还在编辑')
  await page.getByRole('button', { name: '热评', exact: true }).click()
  await expect(page).toHaveURL(/sort=comments/)
  expect(new URL(page.url()).searchParams.get('keyword')).toBe('之前提交')
  await expect.poll(() => calls.lists.at(-1)?.keyword).toBe('之前提交')
  await expect(input).toHaveValue('还在编辑')
  await page.reload()
  await expect(input).toHaveValue('之前提交')
  await expect(page.getByRole('button', { name: '热评', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await screenshot(page, 'community')
})

test('Enter on pagination focuses the results heading and the next Tab enters the new post', async ({ page }) => {
  await setup(page)
  await page.goto('/community')
  const next = page.getByRole('button', { name: '下一页' })
  await expect(next).toBeEnabled()
  await next.press('Enter')
  await expect(page).toHaveURL(/page=2/)
  await expect(page.getByRole('heading', { name: '帖子结果' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: `${title} · 第2页` })).toBeFocused()
  await expect(page.getByRole('button', { name: '下一页' })).toBeDisabled()
})

test('fresh composer inherits category, but saved same-tab draft is never overwritten by the source', async ({ page }) => {
  await setup(page, { auth: true })
  await page.goto('/community?category=' + encodeURIComponent('装备讨论'))
  await page.getByRole('button', { name: '发布新帖子' }).click()
  await expect(page.getByLabel('分类', { exact: false })).toHaveValue('装备讨论')
  await page.locator('#post-title').fill('各自的未提交草稿')
  await page.locator('#post-category').fill('技巧交流')
  await page.getByRole('button', { name: /返回社区/ }).click()
  await page.getByRole('button', { name: '发布新帖子' }).click()
  await expect(page.locator('#post-title')).toHaveValue('各自的未提交草稿')
  await expect(page.locator('#post-category')).toHaveValue('技巧交流')
  await expect(page.getByText(/已恢复此标签页/)).toBeVisible()
  await screenshot(page, 'editor')
})

test('polish dialog is modal, adopted text can be undone, and old suggestions cannot override edited draft', async ({ page }) => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const calls = await setup(page, { auth: true, polishGate: () => gate })
  await page.goto('/community/publish')
  await page.locator('#post-title').fill('原稿标题')
  await page.locator('#post-content').fill('原始脚刹经验')
  await page.getByRole('button', { name: 'AI 润色' }).click()
  const dialog = page.getByRole('dialog', { name: 'AI 正在润色帖子' })
  await expect(dialog).toBeVisible()
  await expect(page.locator('.compose-work')).toHaveAttribute('inert', '')
  await expect(page.locator('.publish-btn')).toBeDisabled()
  await page.keyboard.press('Tab')
  expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
  release()
  await expect(dialog).toBeHidden()
  const result = page.getByRole('heading', { name: 'AI 润色建议' })
  await expect(result).toBeFocused()
  await page.getByRole('button', { name: '应用 AI 标题' }).click()
  await expect(page.locator('#post-title')).toHaveValue('润色标题')
  await page.getByRole('button', { name: '撤销上次采用' }).click()
  await expect(page.locator('#post-title')).toHaveValue('原稿标题')
  await page.locator('#post-content').fill('这是后写的拍摄经验')
  await expect(page.getByText(/这批建议已过期/)).toBeVisible()
  await expect(page.getByRole('button', { name: '应用全部结果' })).toBeDisabled()
  await expect(page.locator('#post-content')).toHaveValue('这是后写的拍摄经验')
  expect(calls.writes).not.toContain('/api/posts')
})

test('Escape stops waiting without applying a late AI reply or losing the draft', async ({ page }) => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  await setup(page, { auth: true, polishGate: () => gate })
  await page.goto('/community/publish')
  await page.locator('#post-title').fill('原稿标题')
  const ai = page.getByRole('button', { name: 'AI 润色' })
  await ai.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(ai).toBeFocused()
  release()
  await expect(page.getByText(/已停止等待/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'AI 润色建议' })).toHaveCount(0)
  await expect(page.locator('#post-title')).toHaveValue('原稿标题')
})

test('watch-later readback, same-tab uncropped image modal and explicit report cancellation', async ({ page }) => {
  const calls = await setup(page, { auth: true })
  await page.goto('/profile?tab=content&view=watchLater')
  await page.getByRole('button', { name: '查看帖子详情' }).click()
  await expect(page).toHaveURL(/source=profile-watch-later/)
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeFocused()
  await expect(page.getByRole('button', { name: '已加入稍后再看' })).toHaveAttribute('aria-pressed', 'true')
  const image = page.getByRole('button', { name: '放大第 1 张帖子配图' })
  await expect.poll(async () => image.locator('img').evaluate(el => el.naturalWidth && (Math.abs(el.width / el.height - 1200 / 810) < .02))).toBe(true)
  await image.click()
  await expect(page.getByRole('dialog', { name: '帖子配图 1 / 1' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(image).toBeFocused()
  const report = page.getByRole('button', { name: '举报帖子' })
  await report.click()
  await expect(page.getByRole('dialog', { name: '举报内容' })).toContainText(title)
  await expect(page.getByRole('button', { name: '提交举报' })).toBeDisabled()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(report).toBeFocused()
  expect(calls.writes).not.toContain('/api/reports')
  await screenshot(page, 'post')
  await page.getByRole('button', { name: '返回稍后再看' }).click()
  await expect(page).toHaveURL(/\/profile\?tab=content&view=watchLater/)
})

function contrastRatio({ color, bg }) {
  const lum = value => value.match(/[\d.]+/g).slice(0, 3).map(x => Number(x) / 255)
    .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0)
  return (Math.max(lum(color), lum(bg)) + .05) / (Math.min(lum(color), lum(bg)) + .05)
}

test('dark profile selected controls stay legible, zero unread disabled, and self empty state points to publishing', async ({ page }) => {
  const calls = await setup(page, { auth: true, dark: true })
  await page.goto('/profile?tab=content&view=watchLater')
  const selected = page.getByRole('button', { name: '稍后再看', exact: true })
  await expect(selected).toHaveAttribute('aria-pressed', 'true')
  const contrast = async () => contrastRatio(await selected.evaluate(el => ({ color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor })))
  await expect.poll(contrast).toBeGreaterThanOrEqual(4.5)
  await selected.hover()
  await expect.poll(contrast).toBeGreaterThanOrEqual(4.5)
  await selected.focus()
  await expect.poll(contrast).toBeGreaterThanOrEqual(4.5)
  await screenshot(page, 'profile-dark')
  await page.getByRole('button', { name: '通知中心', exact: true }).click()
  await expect(page.getByLabel('阅读状态')).toBeVisible()
  await expect(page.getByLabel('通知类型')).toBeVisible()
  await expect(page.getByRole('button', { name: '全部标为已读' })).toBeDisabled()
  expect(calls.readAll).toBe(0)
  await page.getByRole('link', { name: /查看公开主页/ }).click()
  await expect(page.getByText('你还没有公开帖子。')).toBeVisible()
  await expect(page.getByRole('link', { name: '写第一篇' })).toHaveAttribute('href', '/community/publish')
  await expect(page.getByRole('button', { name: '复制主页链接' })).toHaveCount(1)
})

test('inbox distinguishes first visit from two filters with no matching conversations', async ({ page }) => {
  await setup(page, { auth: true })
  await page.goto('/messages')
  await expect(page.getByText('还没有私信', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '去社区找滑友' })).toHaveAttribute('href', '/community')
  await expect(page.getByText('选择一个会话', { exact: true })).toHaveCount(0)
  await screenshot(page, 'inbox')
  await page.getByRole('searchbox', { name: '搜索私信会话' }).fill('无匹配滑友')
  await expect(page.getByText('找不到匹配会话')).toBeVisible()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await page.getByRole('checkbox', { name: '未读' }).check()
  await expect(page.getByText('没有未读会话')).toBeVisible()
})

test('dark inbox unread badge uses paired solid contrast colors', async ({ page }) => {
  await setup(page, { auth: true, dark: true, conversations: true })
  await page.goto('/messages')
  const badge = page.locator('.unread-dot')
  await expect(badge).toHaveText('3')
  const contrast = async () => contrastRatio(await badge.evaluate(el => ({
    color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor
  })))
  await expect.poll(contrast).toBeGreaterThanOrEqual(4.5)
})
