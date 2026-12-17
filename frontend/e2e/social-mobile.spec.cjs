const { test, expect } = require('@playwright/test')
const path = require('node:path')

const categories = ['技巧交流', '装备讨论'].map(key => ({ key, label: key }))
const original = {
  postId: 36, title: '窄屏回归：平地滑行记录', category: '技巧交流',
  content: `${'这是用来检查窄屏长帖行为的合成内容。'.repeat(30)}\n\n${'long-url-segment'.repeat(30)}`,
  images: '/fixture-mobile-post.svg', createTime: '2026-12-17T10:00:00', userId: 9
}
const own = { userId: 7, username: '触摸测试滑手', bio: '账户资料原文', level: 5 }
const incoming = { messageId: 1, conversationId: 3, senderId: 9, receiverId: 7, content: '可以看到合成来信', createTime: '2026-12-17T10:00:00+08:00' }

async function setup(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    localStorage.setItem('skate_token', 'SYNTHETIC_TOUCH_ONLY')
    localStorage.setItem('skate_role', 'USER')
    localStorage.setItem('skate_name', '触摸测试滑手')
  })
  const account = { ...own }
  const calls = { posts: [], attachments: 0, sent: [], queries: [], readAll: 0, profileSaves: [] }
  await page.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.hostname !== '127.0.0.1') {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"/>' })
    }
    if (url.pathname === '/fixture-mobile-post.svg') {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1500"><rect width="600" height="1500" fill="#81a493"/></svg>' })
    }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data = []
    switch (url.pathname) {
      case '/api/public/posts/categories':
        data = { filterOptions: categories, createOptions: categories, aliasMap: {} }; break
      case '/api/public/posts':
        calls.queries.push(Object.fromEntries(url.searchParams))
        data = { list: [{ ...original, title: `${original.title} 第${url.searchParams.get('page')}页` }], total: 12 }; break
      case '/api/public/posts/36': data = original; break
      case '/api/public/posts/48': data = { ...original, ...calls.posts[0], postId: 48, images: '' }; break
      case '/api/files/upload/image': calls.attachments++; data = '/fixture-mobile-post.svg'; break
      case '/api/posts': calls.posts.push(req.postDataJSON()); data = { postId: 48 }; break
      case '/api/user/dashboard': data = { unreadMsgCount: calls.readAll ? 0 : 2, postCount: 0, activityCount: 0 }; break
      case '/api/user/notifications':
        if (url.searchParams.get('msgType') !== 'LIKE') data = [{ msgId: 3, msgTypeLabel: '系统通知', content: '合成通知可以打开', isRead: calls.readAll ? '1' : '0' }]; break
      case '/api/user/messages/read-all': calls.readAll++; data = null; break
      case '/api/user/profile':
        if (req.method() === 'PUT') {
          calls.profileSaves.push(req.postDataJSON())
          Object.assign(account, calls.profileSaves.at(-1))
        }
        data = account; break
      case '/api/public/users/7': data = account; break
      case '/api/public/users/7/posts': data = { list: [], total: 0 }; break
      case '/api/user/my-content': data = { myWatchLater: [], myCollections: [] }; break
      case '/api/messages/unread-count': data = { unreadCount: 1 }; break
      case '/api/messages/conversations':
        if (!url.searchParams.get('keyword')) data = { list: [{ conversationId: 3, otherUserId: 9, otherUsername: '合成滑友', unreadCount: 1 }], total: 1 }
        else data = { list: [], total: 0 }
        break
      case '/api/messages/conversations/3/messages': data = { list: [incoming, ...calls.sent], hasMore: false }; break
      case '/api/messages/conversations/3/send':
        calls.sent.push({ ...incoming, messageId: 2, senderId: 7, receiverId: 9, mine: true, content: req.postDataJSON().content }); data = { message: calls.sent.at(-1) }; break
    }
    return route.fulfill({ json: { code: 200, data } })
  })
  return calls
}

async function noOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
}

for (const width of [320, 390]) test.describe(`touch ${width}px`, () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width, height: width === 320 ? 640 : 844 } })

  test('community touch filters, page selection and exact return context', async ({ page }) => {
    const calls = await setup(page)
    await page.goto('/community')
    const input = page.getByRole('textbox', { name: '搜索帖子', exact: true })
    await input.tap()
    await input.fill('练板计划')
    await page.getByRole('search').getByRole('button', { name: '搜索', exact: true }).tap()
    await page.getByLabel('帖子分类').selectOption('装备讨论')
    await page.getByLabel('排序方式').selectOption('likes')
    await page.getByRole('button', { name: '下一页' }).tap()
    await expect.poll(() => calls.queries.at(-1)).toMatchObject({ category: '装备讨论', sort: 'likes', page: '2', keyword: '练板计划' })
    await noOverflow(page)
    const url = page.url()
    await page.getByRole('link', { name: `${original.title} 第2页` }).tap()
    await expect(page.getByRole('heading', { name: original.title, level: 1 })).toBeVisible()
    await page.getByRole('button', { name: '返回帖子列表' }).tap()
    await expect(page).toHaveURL(url)
    await expect(input).toHaveValue('练板计划')
  })

  test('long read and portrait image can be opened, fitted and closed by touch', async ({ page }) => {
    await setup(page)
    await page.goto('/community/post/36')
    await expect(page.getByRole('heading', { name: original.title, level: 1 })).toBeVisible()
    await noOverflow(page)
    expect(await page.locator('.post-content').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    const trigger = page.getByRole('button', { name: '放大第 1 张帖子配图' })
    await trigger.tap()
    const dialog = page.getByRole('dialog', { name: '帖子配图 1 / 1' })
    await expect(dialog).toBeVisible()
    const image = dialog.locator('img')
    await expect.poll(() => image.evaluate(el => el.naturalWidth)).toBe(600)
    await expect(image).toBeInViewport({ ratio: .98 })
    const close = dialog.getByRole('button', { name: '关闭对话框' })
    await expect(close).toBeInViewport({ ratio: 1 })
    await close.tap()
    await expect(dialog).toBeHidden()
    await noOverflow(page)
  })

  test('composer restores typed content, then uploads and publishes the selected sample once', async ({ page }) => {
    const calls = await setup(page)
    await page.goto('/community/publish')
    const title = page.locator('#post-title')
    await title.tap()
    await title.fill('手机触摸验证发布')
    await page.locator('#post-content').fill('合成草稿正文，未写入外部服务。')
    await page.reload()
    await expect(title).toHaveValue('手机触摸验证发布')
    await expect(page.locator('#post-content')).toHaveValue('合成草稿正文，未写入外部服务。')
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: '选择本地图片' }).tap()
    ])
    await chooser.setFiles(path.join(__dirname, '../public/stickers/skateboard.png'))
    await expect(page.getByRole('img', { name: '待发布的第 1 张图片' })).toBeVisible()
    expect(calls.attachments).toBe(0)
    await noOverflow(page)
    await page.getByRole('button', { name: '确认发布帖子' }).tap()
    await expect(page).toHaveURL(/\/community\/post\/48/)
    expect(calls.attachments).toBe(1)
    expect(calls.posts).toEqual([{ title: '手机触摸验证发布', category: '技巧交流', content: '合成草稿正文，未写入外部服务。', images: '/fixture-mobile-post.svg' }])
  })

  test('profile touch navigation, notification clear and public link remain reachable', async ({ page }) => {
    const calls = await setup(page)
    await page.goto('/profile')
    const nav = page.getByRole('navigation', { name: '个人中心栏目' })
    const more = nav.getByRole('button', { name: /^更多栏目/ })
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await more.tap()
    await nav.getByRole('button', { name: '通知中心' }).tap()
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await expect(more).toHaveAccessibleName('更多栏目，当前通知中心')
    await expect(page).toHaveURL(/tab=notifications/)
    const type = page.getByLabel('通知类型')
    await type.selectOption('LIKE')
    await expect(page.getByText('没有符合当前筛选的通知。')).toBeVisible()
    await page.getByRole('button', { name: '清除筛选' }).tap()
    await expect(page.getByText('合成通知可以打开')).toBeVisible()
    await page.getByRole('button', { name: '全部 2 条标为已读' }).tap()
    await expect(page.getByRole('button', { name: '全部标为已读' })).toBeDisabled()
    expect(calls.readAll).toBe(1)
    await noOverflow(page)
    await page.getByRole('link', { name: '查看公开主页' }).tap()
    await expect(page).toHaveURL(/\/users\/7$/)
    await expect(page.getByRole('link', { name: '编辑资料' })).toBeVisible()
    await noOverflow(page)
  })

  test('inbox touch opens a thread and composer stays usable in a reduced visual viewport', async ({ page }) => {
    const calls = await setup(page)
    await page.goto('/messages')
    const search = page.getByRole('searchbox', { name: '搜索私信会话' })
    await search.tap()
    await search.fill('不存在')
    await expect(page.getByText('找不到匹配会话')).toBeVisible()
    await page.getByRole('button', { name: '清除筛选' }).tap()
    await page.getByRole('button', { name: /合成滑友.*条未读/ }).tap()
    await expect(page.getByText('可以看到合成来信')).toBeVisible()
    const field = page.getByRole('textbox', { name: '撰写私信' })
    await field.tap()
    // Simulate visual-viewport occlusion without resizing the layout viewport or claiming a native keyboard.
    await page.evaluate(() => {
      const viewport = window.visualViewport
      Object.defineProperties(viewport, { height: { configurable: true, value: 385 }, offsetTop: { configurable: true, value: 24 } })
      viewport.dispatchEvent(new Event('resize'))
    })
    await field.fill('这里只发送给浏览器里的合成会话')
    const composer = page.locator('.composer')
    await expect(composer).toBeInViewport({ ratio: .98 })
    const box = await composer.boundingBox()
    expect(box.y).toBeGreaterThanOrEqual(24)
    expect(box.y + box.height).toBeLessThanOrEqual(410)
    const send = page.getByRole('button', { name: '发送', exact: true })
    await expect(send).toBeInViewport({ ratio: 1 })
    await noOverflow(page)
    await send.tap()
    await expect(page.getByText('这里只发送给浏览器里的合成会话')).toBeVisible()
    expect(calls.sent).toHaveLength(1)
    await page.evaluate(() => {
      const viewport = window.visualViewport
      delete viewport.height
      delete viewport.offsetTop
      viewport.dispatchEvent(new Event('resize'))
    })
    await page.getByRole('button', { name: '返回会话列表' }).tap()
    await expect(search).toBeVisible()
  })

  test('touch avatar picker saves once without publishing the separate profile draft', async ({ page }) => {
    const calls = await setup(page)
    await page.goto('/users/7')
    await page.getByRole('link', { name: '编辑资料' }).tap()
    const bio = page.getByRole('textbox', { name: '个人简介（公开）' })
    await bio.tap()
    await bio.fill('这段资料先不提交')
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: '选择本地头像' }).tap()
    ])
    await chooser.setFiles(path.join(__dirname, '../public/stickers/skateboard.png'))
    const avatar = page.getByRole('img', { name: '当前头像', exact: true })
    await expect(avatar).toHaveAttribute('src', '/fixture-mobile-post.svg')
    await expect(bio).toHaveValue('这段资料先不提交')
    await expect(page.getByRole('textbox', { name: '手机号（不在公开主页显示）' })).toBeVisible()
    expect(calls.attachments).toBe(1)
    expect(calls.profileSaves).toHaveLength(1)
    expect(calls.profileSaves[0]).toMatchObject({ avatar: '/fixture-mobile-post.svg', bio: own.bio })
    await noOverflow(page)
    await page.reload()
    await expect(avatar).toHaveAttribute('src', '/fixture-mobile-post.svg')
    await expect(bio).toHaveValue(own.bio)
  })
})
