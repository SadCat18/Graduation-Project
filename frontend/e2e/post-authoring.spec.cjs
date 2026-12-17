const { test, expect } = require('@playwright/test')
const path = require('node:path')

const options = ['技巧交流', '装备讨论', '安全经验'].map(key => ({ key, label: key }))
const ownPost = {
  postId: 36, userId: 7, title: '已发布的练习记录', content: '原本的正文。', category: '旧/板场',
  images: '/author-image-1.svg, /author-image-2.svg', authorName: '合成滑手', createTime: '2026-12-17T10:05:00'
}

async function fixture(page, opt = {}) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    localStorage.setItem('skate_token', 'SYNTHETIC_POST_AUTHOR_ONLY')
    localStorage.setItem('skate_role', 'USER')
    localStorage.setItem('skate_name', '合成滑手')
  })
  const calls = { ai: [], creates: [], updates: [], uploaded: 0 }
  let post = { ...ownPost }
  let failedComments = false
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    const req = route.request()
    if (url.hostname !== '127.0.0.1' || url.pathname.startsWith('/author-image-')) {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="130"><rect width="180" height="130" fill="#7a9377"/></svg>' })
    }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data = []
    switch (url.pathname) {
      case '/api/public/posts/categories': data = { filterOptions: options, createOptions: options }; break
      case '/api/user/profile': data = { userId: opt.viewer || 7, username: '合成滑手' }; break
      case '/api/public/posts/36': data = post; break
      case '/api/public/posts/48': data = { ...ownPost, ...calls.creates.at(-1), postId: 48, postOwnedByFixture: true }; break
      case '/api/public/posts/36/comments':
        if (opt.failComments && !failedComments) {
          failedComments = true
          return route.fulfill({ json: { code: 503, message: 'fixture only' } })
        }
        break
      case '/api/ai/post-polish': calls.ai.push(req.postDataJSON()); data = opt.ai || {}; break
      case '/api/files/upload/image': calls.uploaded++; data = '/author-image-3.svg'; break
      case '/api/posts': calls.creates.push(req.postDataJSON()); data = { postId: 48 }; break
      case '/api/posts/36':
        calls.updates.push(req.postDataJSON())
        if (opt.failEdit && calls.updates.length === 1) return route.fulfill({ json: { code: 400, message: '暂时无法保存，请重试。' } })
        post = { ...post, ...calls.updates.at(-1) }; data = post; break
    }
    return route.fulfill({ json: { code: 200, data } })
  })
  return calls
}

const titleField = page => page.locator('#post-title')
const bodyField = page => page.locator('#post-content')
const categoryField = page => page.locator('#post-category')

async function noOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
}

test('title-only polish neither fills missing body nor declares editorial advice a publish field', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const calls = await fixture(page, { ai: { title: '清晰的练习标题', content: 'AI 编造的场地和成绩。', category: '无来源位置', summary: '编辑参考内容', riskTips: ['仅稿件提醒'] } })
  await page.goto('/community/publish')
  const polish = page.getByRole('button', { name: 'AI 润色', exact: true })
  await polish.click()
  await expect(page.getByText('请先填写标题或正文，再使用 AI 润色。')).toBeVisible()
  expect(calls.ai).toHaveLength(0)
  await titleField(page).fill('练习标题原稿')
  await categoryField(page).fill('装备讨论')
  await polish.click()
  await expect(page.getByRole('heading', { name: 'AI 润色建议' })).toBeFocused()
  expect(calls.ai).toEqual([{ title: '练习标题原稿', content: '', category: '装备讨论' }])
  await expect(page.getByText('AI 编造的场地和成绩。')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '采用推荐分类' })).toHaveCount(0)
  await expect(page.locator('.compare-grid')).toContainText('练习标题原稿')
  await expect(page.locator('.compare-grid')).toContainText('清晰的练习标题')
  await expect(titleField(page)).toHaveValue('练习标题原稿')
  await page.getByText('摘要和提醒（仅供编辑参考，不会发布）', { exact: true }).click()
  await expect(page.getByText('仅稿件提醒')).toBeVisible()
  await page.screenshot({ path: info.outputPath('desktop-authoring.png'), fullPage: true, animations: 'disabled' })
  await page.getByRole('button', { name: '应用全部结果' }).click()
  await expect(titleField(page)).toHaveValue('清晰的练习标题')
  await expect(bodyField(page)).toHaveValue('')
  await expect(categoryField(page)).toHaveValue('装备讨论')
  await page.getByRole('button', { name: '预览帖子' }).click()
  const preview = page.getByRole('dialog', { name: '帖子预览' })
  await expect(preview).toContainText('清晰的练习标题')
  await expect(preview).not.toContainText(/仅稿件提醒|编辑参考内容/)
  await preview.getByRole('button', { name: '关闭对话框' }).click()
  await page.getByRole('button', { name: '确认发布帖子' }).click()
  await expect(page.getByText('正文至少需要 8 个非空白字符。AI 润色不会代你补写。')).toBeVisible()
  expect(calls.creates).toHaveLength(0)
  await bodyField(page).fill('这是我实际记录的练习过程。')
  await page.getByRole('button', { name: '确认发布帖子' }).click()
  await expect(page).toHaveURL(/\/community\/post\/48$/)
  expect(calls.creates).toEqual([{ title: '清晰的练习标题', content: '这是我实际记录的练习过程。', category: '装备讨论', images: '' }])
  await page.reload()
  await expect(page.getByRole('heading', { name: '清晰的练习标题', level: 1 })).toBeVisible()
  await expect(page.getByText('这是我实际记录的练习过程。')).toBeVisible()
  await expect(page.getByText('仅稿件提醒')).toHaveCount(0)
})

test.describe('narrow touch authoring', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 660 } })

  test('body-only mobile comparison never supplies a title and keeps category opt-in', async ({ page }, info) => {
    const calls = await fixture(page, { ai: { title: '不应生成的标题', content: '在平地慢速练习脚刹。', category: '安全经验' } })
    await page.goto('/community/publish')
    await bodyField(page).tap()
    await bodyField(page).fill('我在平地练习脚刹。')
    await page.getByRole('button', { name: 'AI 润色', exact: true }).tap()
    await expect(page.getByRole('heading', { name: 'AI 润色建议' })).toBeVisible()
    expect(calls.ai).toEqual([{ title: '', content: '我在平地练习脚刹。', category: '技巧交流' }])
    await expect(page.getByText('不应生成的标题')).toHaveCount(0)
    await noOverflow(page)
    await page.getByRole('button', { name: '应用 AI 正文' }).tap()
    await expect(bodyField(page)).toHaveValue('在平地慢速练习脚刹。')
    await expect(categoryField(page)).toHaveValue('技巧交流')
    await page.getByRole('button', { name: '采用推荐分类' }).tap()
    await expect(categoryField(page)).toHaveValue('安全经验')
    await expect(titleField(page)).toHaveValue('')
    await page.screenshot({ path: info.outputPath('mobile-authoring.png'), fullPage: true, animations: 'disabled' })
    await page.getByRole('button', { name: '确认发布帖子' }).tap()
    expect(calls.creates).toHaveLength(0)
  })

  test('owner edit restores its own draft after reload and keeps a failed edit and legacy fields intact', async ({ page }) => {
    const calls = await fixture(page, { failEdit: true })
    await page.goto('/community/post/36?source=public-user&user=7')
    await page.getByRole('link', { name: '编辑帖子' }).tap()
    await expect(page).toHaveURL(/\/community\/post\/36\/edit\?source=public-user&user=7$/)
    await expect(categoryField(page)).toHaveValue('旧/板场')
    await expect(page.getByRole('img', { name: '已发布的第 2 张图片' })).toBeVisible()
    await titleField(page).fill('编辑后标题')
    await page.reload()
    await expect(titleField(page)).toHaveValue('编辑后标题')
    await expect(categoryField(page)).toHaveValue('旧/板场')
    await page.getByRole('button', { name: '保存修改' }).tap()
    await expect(page.getByText('暂时无法保存，请重试。')).toBeVisible()
    await expect(titleField(page)).toHaveValue('编辑后标题')
    await page.reload()
    await expect(titleField(page)).toHaveValue('编辑后标题')
    await page.getByRole('button', { name: '保存修改' }).tap()
    await expect(page).toHaveURL(/\/community\/post\/36\?source=public-user&user=7$/)
    await expect(page.getByRole('heading', { name: '编辑后标题', level: 1 })).toBeVisible()
    const payload = { title: '编辑后标题', category: '旧/板场', content: '原本的正文。', images: ownPost.images }
    expect(calls.updates).toEqual([payload, payload])
    expect(calls.uploaded).toBe(0)
    await page.getByRole('link', { name: '编辑帖子' }).tap()
    await expect(titleField(page)).toHaveValue('编辑后标题')
    await expect(page.getByRole('button', { name: '保存修改' })).toBeDisabled()
    await noOverflow(page)
  })
})

test('removing one existing photo and adding one local photo changes only explicit media', async ({ page }) => {
  const calls = await fixture(page)
  await page.goto('/community/post/36/edit')
  await expect(titleField(page)).toHaveValue(ownPost.title)
  await page.getByRole('button', { name: '移除第 1 张图片' }).click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: '选择本地图片' }).click()])
  await chooser.setFiles(path.join(__dirname, '../public/stickers/skateboard.png'))
  await expect(page.getByRole('img', { name: '待发布的第 2 张图片' })).toBeVisible()
  expect(calls.uploaded).toBe(0)
  await page.getByRole('button', { name: '保存修改' }).click()
  await expect(page).toHaveURL(/\/community\/post\/36$/)
  expect(calls.uploaded).toBe(1)
  expect(calls.updates).toEqual([{ title: ownPost.title, category: ownPost.category, content: ownPost.content, images: '/author-image-2.svg,/author-image-3.svg' }])
  await expect(page.getByRole('button', { name: /放大第.*张帖子配图/ })).toHaveCount(2)
})

test('non-owner cannot edit; a bad comments response does not hide the post', async ({ page }, info) => {
  const calls = await fixture(page, { viewer: 9, failComments: true })
  await page.goto('/community/post/36')
  await expect(page.getByRole('heading', { name: ownPost.title, level: 1 })).toBeVisible()
  await expect(page.getByText('原本的正文。')).toBeVisible()
  await expect(page.getByText('评论暂时无法加载，正文仍可阅读。')).toBeVisible()
  await expect(page.getByRole('link', { name: '编辑帖子' })).toHaveCount(0)
  await page.getByRole('button', { name: '重试评论' }).click()
  await expect(page.getByText('还没有评论。分享一下你的经验或问题。')).toBeVisible()
  await page.screenshot({ path: info.outputPath('desktop-post-detail.png'), fullPage: true, animations: 'disabled' })
  await page.goto('/community/post/36/edit')
  await expect(page.getByText('只能编辑自己发布的帖子。')).toBeVisible()
  await expect(titleField(page)).toHaveCount(0)
  await page.getByRole('button', { name: '返回帖子' }).click()
  await expect(page).toHaveURL(/\/community\/post\/36$/)
  expect(calls.updates).toHaveLength(0)
})
