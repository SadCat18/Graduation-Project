const { test, expect } = require('@playwright/test')

const sample = { userId: 42, username: '练板的阿青', skateStyle: '街式滑板', bio: '在平地练 Ollie，也喜欢记录路线。', level: 3, exp: 235, nextLevelNeedExp: 350, remainToNextLevel: 115 }
async function fixtures(page, fail = false, role = 'USER') {
  await page.addInitScript(role => {
    localStorage.setItem('skate_token', 'SYNTHETIC_PROFILE_TEST')
    localStorage.setItem('skate_role', role)
    localStorage.setItem('skate_name', '练板的阿青')
  }, role)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.protocol === 'blob:') return route.continue()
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
      '/api/public/posts/81': { postId: 81, title: '第一次落稳了', content: '第一次平稳落板的记录。', category: '技巧交流' },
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
  const publicPost = page.getByRole('link', { name: '第一次落稳了' })
  await expect(publicPost).toHaveAttribute('href', '/community/post/81?source=public-user&user=42')
  await expect(page.getByLabel('在线')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('public-profile-light.png'), animations: 'disabled' })
  await publicPost.click()
  await expect(page.getByRole('heading', { name: '第一次落稳了', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: '返回板友主页' }).click()
  await expect(page).toHaveURL(/\/users\/42$/)
  await expect(publicPost).toBeVisible()
})

test('dark mode shows real loading failures rather than zeros, and profile fits a phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await fixtures(page, true)
  await page.goto('/profile')
  await expect(page.getByRole('status')).toContainText('活动或统计暂时没加载成功')
  await expect(page.getByRole('button', { name: '未读通知 —' })).toBeVisible()
  await page.getByRole('button', { name: '深色模式' }).click()
  await expect(page.locator('.app-shell')).toHaveAttribute('data-color-mode', 'dark')
  const contrast = await page.locator('.identity-card').evaluate(el => {
    const css = getComputedStyle(el)
    const luminance = value => value.match(/\d+(?:\.\d+)?/g).slice(0, 3).reduce((sum, channel, i) => {
      const v = Number(channel) / 255
      return sum + (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][i]
    }, 0)
    const fg = luminance(css.color)
    const bg = luminance(css.backgroundColor)
    return { ratio: (fg + .05) / (bg + .05), opaque: css.backgroundColor.startsWith('rgb(') }
  })
  expect(contrast.opaque).toBe(true)
  expect(contrast.ratio).toBeGreaterThanOrEqual(4.5)
  await noOverflow(page)
  await page.goto('/users/43')
  await expect(page.getByRole('heading', { name: '练习者' })).toBeVisible()
  await expect(page.getByText('这位滑友还没有发布帖子。')).toBeVisible()
  await expect(page.getByRole('link', { name: '去帖子广场' })).toHaveAttribute('href', '/community')
  await expect(page.getByText('街式滑板', { exact: true })).toHaveCount(0)
  await noOverflow(page)
  await page.screenshot({ path: info.outputPath('public-profile-dark-mobile.png'), animations: 'disabled' })
  await page.goto('/users/not-a-user')
  await expect(page.getByRole('heading', { name: '暂时无法打开主页' })).toBeVisible()
})

for (const width of [390, 1440]) test('avatar auto-save retries a failed PUT at ' + width, async ({ page }, info) => {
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
  const retry = page.getByRole('button', { name: '重试头像上传' })
  await expect(page.getByText('暂时保存失败')).toBeVisible()
  await expect(photo).toHaveAttribute('src', '/fallback/avatar.svg')
  await expect(retry).toBeInViewport()
  await page.screenshot({ path: info.outputPath('retry.png'), animations: 'disabled' })
  await retry.click()
  await expect(photo).toHaveAttribute('src', avatar)
  await photo.evaluate(el => el.decode())
  expect(uploads).toBe(1)
  expect(updates).toEqual(Array(2).fill({ avatar, gender: '0', phone: original.phone, bio: original.bio, skateStyle: original.skateStyle }))
  await expect(retry).toHaveCount(0)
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
  const started = page.waitForRequest('**/api/files/upload/image')
  await page.locator('.identity-card input[type=file]').setInputFiles(require('node:path').join(__dirname, '../public/stickers/skateboard.png'))
  await started
  await expect(page.locator('.identity-avatar')).toBeDisabled()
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

for (const width of [1440, 390]) test('admin edits own profile and retries avatar save at ' + width, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(dark => {
    localStorage.setItem('skate_token', 'synthetic-admin')
    localStorage.setItem('skate_role', 'ADMIN')
    localStorage.setItem('skatehub.color-mode', dark ? 'dark' : 'light')
  }, width === 1440)
  const photo = '/upload/images/20261215/' + 'a'.repeat(32) + '.png'
  const image = require('node:path').join(__dirname, '../public/stickers/skateboard.png')
  const requests = []
  let reads = 0, uploads = 0
  const writes = []
  let admin = { adminId: 7, account: 'skate_admin', realName: null, phone: null, avatar: null }
  await page.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.hostname !== '127.0.0.1') return route.abort()
    const path = url.pathname
    if (path === photo) return route.fulfill({ path: image })
    if (!path.startsWith('/api/')) return route.continue()
    requests.push(path)
    expect(request.headers().authorization).toBe('Bearer synthetic-admin')
    const success = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/messages/unread-count') return success({ unreadCount: 0 })
    if (path === '/api/files/upload/image') {
      uploads++
      expect(request.postDataBuffer().includes(Buffer.from('name="file"'))).toBe(true)
      if (uploads === 1) return route.fulfill({ json: { code: 400, message: '图片上传失败' } })
      return success(photo)
    }
    if (path !== '/api/admin/profile') return route.fulfill({ status: 403 })
    if (request.method() === 'GET') {
      if (++reads === 1) return route.fulfill({ status: 503 })
      return success(admin)
    }
    expect(request.method()).toBe('PUT')
    writes.push(request.postDataJSON())
    if (writes.length === 1) return route.fulfill({ status: 400, json: { message: '稍后再试' } })
    admin = { ...admin, ...writes.at(-1) }
    return success(admin)
  })
  await page.goto('/admin/account')
  const panel = page.locator('.admin-profile')
  await expect(panel.getByRole('alert')).toContainText('加载失败')
  await expect(panel.locator('input')).toHaveCount(0)
  await panel.getByText('重新加载').click()
  await expect(panel.getByRole('heading')).toHaveText('skate_admin')
  await expect(panel.getByText('管理员', { exact: true })).toBeVisible()
  const img = panel.locator('img')
  await expect(img).toHaveAttribute('src', '/fallback/avatar.svg')
  await expect(panel.getByRole('link', { name: '后台管理' })).toHaveAttribute('href', '/admin')
  await expect(panel.getByRole('link', { name: '私信' })).toHaveAttribute('href', '/messages')
  const save = panel.getByRole('button', { name: '保存资料' })
  const name = panel.getByLabel('姓名')
  const phone = panel.getByLabel('手机号')
  await name.fill('林晓')
  await phone.fill('123')
  await save.click()
  await expect(page.getByText(/手机号格式不正确/)).toBeVisible()
  expect(writes).toHaveLength(0)
  const chooser = page.waitForEvent('filechooser')
  await panel.getByRole('button', { name: '更换头像' }).click()
  await (await chooser).setFiles(image)
  const retry = panel.getByRole('button', { name: '重试头像上传' })
  await expect(page.getByText('图片上传失败')).toBeVisible()
  await expect(img).toHaveAttribute('src', '/fallback/avatar.svg')
  expect(writes).toHaveLength(0)
  await retry.click()
  await expect(page.getByText('稍后再试')).toBeVisible()
  await expect(img).toHaveAttribute('src', '/fallback/avatar.svg')
  await expect(name).toHaveValue('林晓')
  await expect(phone).toHaveValue('123')
  await phone.fill('13800000000')
  await save.click()
  await expect.poll(() => writes.at(-1)).toEqual({ phone: '13800000000', realName: '林晓', avatar: null })
  await expect(save).toBeEnabled()
  await phone.fill('123')
  await name.fill('另一份草稿')
  await retry.click()
  await expect(img).toHaveAttribute('src', photo)
  expect(uploads).toBe(2)
  expect(writes).toEqual([
    { phone: null, realName: null, avatar: photo },
    { phone: '13800000000', realName: '林晓', avatar: null },
    { phone: '13800000000', realName: '林晓', avatar: photo }
  ])
  await expect(name).toHaveValue('另一份草稿')
  await expect(phone).toHaveValue('123')
  await expect(save).toBeEnabled()
  await page.reload()
  await expect(name).toHaveValue('林晓')
  await expect(phone).toHaveValue('13800000000')
  await expect(img).toHaveAttribute('src', photo)
  await img.evaluate(el => el.decode())
  await expect(save).toBeInViewport({ ratio: 1 })
  await expect(panel.getByRole('navigation')).toBeInViewport({ ratio: 1 })
  await noOverflow(page)
  await page.screenshot({ path: info.outputPath('admin.png') })
  await name.clear()
  await phone.clear()
  await save.click()
  await expect.poll(() => writes.at(-1)).toEqual({ realName: null, phone: null, avatar: photo })
  expect(requests.filter(path => path.startsWith('/api/user/'))).toEqual([])
})

for (const admin of [false, true]) for (const wide of [false, true]) {
  test.describe('iPad avatar ' + (admin ? 'admin' : 'user') + (wide ? ' landscape' : ' portrait'), () => {
    test.use({
      hasTouch: true, isMobile: true,
      viewport: wide ? { width: 1024, height: 768 } : { width: 768, height: 1024 },
      userAgent: wide ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Safari/605.1.15'
        : 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/605.1.15'
    })
    test('selects from album or files and saves', async ({ page }, info) => {
      await fixtures(page, false, admin ? 'ADMIN' : 'USER')
      await page.addInitScript(wide => {
        Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
        localStorage.setItem('skatehub.color-mode', wide ? 'dark' : 'light')

        // WebKit omits file bytes from intercepted multipart requests.
        const append = FormData.prototype.append
        FormData.prototype.append = function (...args) {
          if (args[0] === 'file') window.avatarUpload = args[1]
          return append.apply(this, args)
        }
      }, wide)
      const photo = '/upload/images/20261215/' + 'b'.repeat(32) + (wide ? '.jpg' : '.png')
      const png = require('node:path').join(__dirname, '../public/stickers/skateboard.png')
      const profile = admin ? { adminId: 7, account: 'skate_admin' } : { ...sample }
      let upload
      await page.route('**/api/' + (admin ? 'admin' : 'user') + '/profile', route => {
        if (route.request().method() === 'PUT') Object.assign(profile, route.request().postDataJSON())
        return route.fulfill({ json: { code: 200, data: profile } })
      })
      await page.route('**/api/files/upload/image', route => {
        upload = route.request().postDataBuffer()
        return route.fulfill({ json: { code: 200, data: photo } })
      })
      await page.route('**' + photo, route => route.fulfill({ path: png }))
      const settings = !admin && !wide
      await page.goto(admin ? '/admin/account' : settings ? '/profile?tab=settings' : '/profile')
      const open = page.getByRole('button', { name: settings ? '选择本地头像' : '更换头像' })
      const bio = page.getByRole('textbox', { name: '个人简介（公开）', exact: true })
      const picker = page.getByRole('dialog', { name: '更换头像' })
      const choose = async (album, files) => {
        if (!await picker.isVisible()) await open.tap()
        const input = picker.getByLabel(album ? '从相册选' : '从文件选')
        expect(await input.getAttribute('accept')).toBe(album ? 'image/*' : null)
        expect(await input.getAttribute('capture')).toBeNull()
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), input.tap()])
        await chooser.setFiles(files)
      }
      if (settings) await bio.fill('尚未提交')
      await open.tap()
      await expect(picker).toBeVisible()
      await page.screenshot({ path: info.outputPath('picker.png') })
      await picker.getByRole('button', { name: '取消' }).tap()
      await expect(picker).toBeHidden()
      await choose(true, [])
      const bad = { name: 'photo.heic', mimeType: 'image/heic', buffer: Buffer.from('000000186674797068656963', 'hex') }
      await choose(true, bad)
      await expect(page.getByText(/JPEG.*PNG.*从文件选/)).toBeVisible()
      await choose(true, bad)
      await expect(page.getByText(/JPEG.*PNG.*从文件选/)).toHaveCount(2)
      if (wide) {
        const data = await page.evaluate(() => {
          const canvas = document.createElement('canvas')
          canvas.width = 1600
          canvas.height = 900
          canvas.getContext('2d').fillRect(0, 0, 800, 900)
          return canvas.toDataURL('image/jpeg').split(',')[1]
        })
        await choose(true, { ...bad, buffer: Buffer.from(data, 'base64') })
      } else {
        await choose(false, png)
      }
      await expect(page.getByRole('button', { name: /保存头像|取消选择/ })).toHaveCount(0)
      await expect.poll(() => profile.avatar).toBe(photo)
      const bytes = Buffer.from(await page.evaluate(async () => Array.from(new Uint8Array(await window.avatarUpload.arrayBuffer()))))
      if (wide) {
        expect(upload.toString('latin1')).toContain('filename="avatar.jpg"')
        expect(await page.evaluate(async () => {
          const img = new Image()
          img.src = URL.createObjectURL(window.avatarUpload)
          await img.decode()
          URL.revokeObjectURL(img.src)
          return img.naturalWidth
        })).toBe(1024)
        expect(bytes.subarray(0, 3).toString('hex')).toBe('ffd8ff')
      } else expect(bytes.equals(require('node:fs').readFileSync(png))).toBe(true)
      await expect(page.locator('.identity-avatar img')).toHaveAttribute('src', photo)
      if (settings) {
        expect(profile.bio).toBe(sample.bio)
        await expect(bio).toHaveValue('尚未提交')
      }
      await expect(page.getByText(/JPEG.*PNG.*从文件选/)).toHaveCount(0)
      await noOverflow(page)
      await page.screenshot({ path: info.outputPath('saved.png') })
      await page.reload()
      await expect(page.locator('.identity-avatar img')).toHaveAttribute('src', photo)
    })
  })
}

test('management password uses the separate account endpoint and asks the administrator to sign in again', async ({page}) => {
  await fixtures(page, false, 'ADMIN')
  // Do not reapply a fixture token after the successful password change.
  await page.route('**/api/admin/profile', route => route.fulfill({
    json: { code: 200, data: { adminId: 7, account: 'skate_admin' } }
  }))
  let passwordUpdate
  await page.route('**/api/admin/profile/password', route => {
    passwordUpdate = { method: route.request().method(), body: route.request().postDataJSON() }
    return route.fulfill({ json: { code: 200, data: null } })
  })
  await page.goto('/admin/account')
  await page.getByText('修改管理账号密码', { exact: true }).click()
  await page.getByLabel('旧密码', { exact: true }).fill('Old-Password77')
  await page.getByLabel('新密码', { exact: true }).fill('New-Password77')
  await page.getByRole('button', {name:'更新密码'}).click()
  await expect(page).toHaveURL(/\/login\?returnTo=/)
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe('/admin/account')
  expect(passwordUpdate).toEqual({ method:'PUT', body:{oldPassword:'Old-Password77', newPassword:'New-Password77'} })
  expect(await page.evaluate(() => localStorage.getItem('skate_token'))).toBeNull()
})
