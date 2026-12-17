const { test, expect } = require('@playwright/test')

const name = '耐磨练习轮'
const gear = { equipmentId: 41, equipmentName: name, category: '轮子', brand: '合成品牌' }
const category = { key: '装备讨论', label: '装备讨论' }
const body = '这周试了在粗糙路面使用滑板轮，想分享练习时的体验。'
const post = { postId: 31, userId: 8, title: '刷街装备记录', content: body, category: category.key, equipmentId: 41, equipmentName: name }

async function setup(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    localStorage.setItem('skate_token', 'LOCAL_COMMUNITY_FIXTURE')
    localStorage.setItem('skate_role', 'USER')
    localStorage.setItem('skate_name', '第三位滑友')
  })
  const calls = { replies: [], posts: [], filters: [] }
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.hostname !== '127.0.0.1') return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data = []
    switch (url.pathname) {
      case '/api/public/posts/categories':
        data = { createOptions: [category], filterOptions: [category], aliasMap: {} }; break
      case '/api/public/posts':
        calls.filters.push(Object.fromEntries(url.searchParams))
        data = { total: 1, list: [post] }; break
      case '/api/skate/equipments/41':
        data = { equipment: gear }; break
      case '/api/posts':
        calls.posts.push(request.postDataJSON())
        data = { postId: 31 }; break
      case '/api/public/posts/31':
        data = post; break
      case '/api/public/posts/31/comments':
        data = [
          { commentId: 10, userId: 8, username: '第一位滑友', parentId: 0, content: '开个楼。', replies: [
            { commentId: 12, userId: 9, username: '第二位滑友', parentId: 10, content: '我在水泥地试过。' }
          ] }
        ]; break
      case '/api/comments/10/replies':
        calls.replies.push(request.postDataJSON())
        data = { commentId: 13 }; break
      case '/api/user/profile':
        data = { userId: 7, username: '第三位滑友' }; break
      case '/api/user/dashboard':
        data = { unreadMsgCount: 0 }; break
      case '/api/user/my-content':
        data = { myPosts: [], myCollections: [], myWatchLater: [] }; break
      case '/api/user/notifications':
        data = [{ msgId: 3, msgType: 'COMMENT', msgTypeLabel: '评论', content: '你的评论收到回复', jumpPath: '/community/post/31#comment-12', isRead: '1' }]
    }
    return route.fulfill({ json: { code: 200, data } })
  })
  return calls
}

for (const width of [390, 1440]) {
  test(`notification focuses the exact reply, and a third boarder replies to that comment at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const calls = await setup(page)
    await page.goto('/profile?tab=notifications')
    await page.getByRole('button', { name: '查看相关内容' }).click()
    await expect(page).toHaveURL(/\/community\/post\/31#comment-12$/)
    const selected = page.locator('#comment-12')
    await expect(selected).toBeFocused()
    await selected.getByRole('button', { name: '回复', exact: true }).click()
    const input = page.getByLabel('回复 @第二位滑友')
    await expect(input).toBeFocused()
    await input.fill('我也想试这套滑板轮')
    await input.press('Enter')
    await expect.poll(() => calls.replies).toEqual([{ content: '我也想试这套滑板轮', replyToCommentId: 12 }])
    await expect(input).toHaveCount(0)
  })

  test(`same-gear discussion passes the exact equipment ID through compose, preview and publish at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const calls = await setup(page)
    await page.goto('/community?equipmentId=41')
    await expect(page.locator('.equipment-filter')).toContainText(name)
    await expect.poll(() => calls.filters.at(-1)?.equipmentId).toBe('41')
    await page.getByRole('button', { name: '发布新帖子' }).click()
    await expect(page.locator('#post-category')).toHaveValue('装备讨论')
    await expect(page.locator('.compose-gear')).toContainText(name)
    await page.locator('#post-title').fill(post.title)
    await page.locator('#post-content').fill(body)
    await page.getByRole('button', { name: '预览帖子' }).click()
    await expect(page.getByRole('dialog', { name: '帖子预览' })).toContainText(name)
    await page.getByRole('button', { name: '关闭对话框' }).click()
    await page.getByRole('button', { name: '确认发布帖子' }).click()
    await expect(page.locator('.attached-equipment')).toContainText(name)
    expect(calls.posts).toEqual([{ title: post.title, content: body, category: '装备讨论', images: '', equipmentId: 41 }])
    await expect(page.getByRole('link', { name: '查看装备', exact: true })).toHaveAttribute('href', '/skate?tab=equipment&equipmentId=41')
    await expect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}
