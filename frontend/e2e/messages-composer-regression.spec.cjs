const { test, expect } = require('@playwright/test')

async function chooseMessageAction(page, row, name) {
  const bubble = row.locator('.message-bubble')
  await bubble.scrollIntoViewIfNeeded()
  await bubble.click({ button: 'right' })
  const menu = page.locator('.bubble-context-menu')
  await menu.getByRole('menuitem', { name, exact: true }).click()
  await expect(menu).toHaveCount(0)
}

// Synthetic sender only. The intercepted server changes readStatus independently of /read.
async function mockThread(page, viewport) {
  await page.setViewportSize(viewport)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    window.receiptChecks = []
    const send = XMLHttpRequest.prototype.send
    XMLHttpRequest.prototype.send = function (body) {
      if (typeof body === 'string' && body.includes('"lastReadMessageId"')) {
        const box = document.querySelector('.message-scroll').getBoundingClientRect()
        const rows = document.querySelectorAll('.message-row:not(.mine)')
        const row = rows[rows.length - 1]?.getBoundingClientRect()
        window.receiptChecks.push({
          id: JSON.parse(body).lastReadMessageId, rows: rows.length, hidden: document.hidden,
          visible: !!row && row.bottom > Math.max(box.top, 0) && row.top < Math.min(box.bottom, innerHeight),
          rowTop: row?.top, rowBottom: row?.bottom, scrollTop: box.top, scrollBottom: box.bottom
        })
      }
      return send.call(this, body)
    }
    localStorage.setItem('skate_token', 'mock-token')
    localStorage.setItem('skate_role', 'USER')
    localStorage.setItem('skate_name', '测试滑手')
  })
  const thread = '/api/messages/conversations/1'
  const history = Array.from({ length: 60 }, (_, i) => ({
    conversationId: 1, messageId: i + 1, senderId: i % 2 ? 7 : 9, receiverId: i % 2 ? 9 : 7,
    content: `历史消息 ${i + 1}`, readStatus: '0', createTime: '2026-12-11T10:00:00'
  }))
  const reads = []
  const unexpected = []
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
      if (request.resourceType() === 'image') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' })
      return route.abort()
    }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data
    if (url.pathname === '/api/user/profile') data = { userId: 7 }
    else if (url.pathname === '/api/messages/conversations') data = { list: [{ conversationId: 1, otherUserId: 9, otherRole: 'USER', otherUsername: '测试会话', lastMessageTime: history.at(-1).createTime, lastMessageContent: history.at(-1).content }], total: 1, totalPages: 1 }
    else if (url.pathname === thread + '/messages') {
      const before = Number(url.searchParams.get('beforeMessageId')) || Infinity
      const list = history.filter(item => item.messageId < before).slice(-30)
      data = { list, hasMore: list[0].messageId > 1, nextBeforeMessageId: list[0].messageId }
    } else if (url.pathname === thread + '/send' && request.method() === 'POST') {
      const message = { ...history[59], messageId: history.length + 1, content: request.postDataJSON().content, readStatus: '0' }
      history.push(message)
      data = { message }
    } else if (url.pathname === thread + '/spark' && request.method() === 'GET') data = {days:0,todayState:'NONE',throughDate:null,capped:false}
    else if (url.pathname === '/api/messages/unread-count') data = { unreadCount: 0 }
    else if (url.pathname === thread + '/read' && request.method() === 'POST') {
      reads.push(request.postDataJSON().lastReadMessageId)
      data = {}
    } else unexpected.push(request.method() + ' ' + url.pathname)
    await route.fulfill({ json: { code: 200, data } })
  })

  return { history, thread, reads, unexpected }
}

async function mockMediaThread(page, viewport) {
  const thread = await mockThread(page, viewport)
  const ok = data => route => route.fulfill({ json: { code: 200, data } })
  await page.route('**/api/messages/settings', ok({}))
  await page.route('**/api/messages/quick-replies', ok([]))
  await page.route('**/api/messages/stream', route => route.abort())
  await page.route('**' + thread.thread + '/spark/detail', ok({}))
  await page.route('**' + thread.thread + '/typing', ok(null))
  // These scenarios start at the newest attachment, not the first unread divider.
  for (const message of thread.history) message.readStatus = '1'
  return thread
}

async function expectVisibleReceipt(page, id) {
  const checks = await page.evaluate(() => window.receiptChecks)
  expect(checks.at(-1)).toMatchObject({ id, hidden: false, visible: true })
  expect(checks.at(-1).rows).toBeGreaterThan(0)
  console.log('read geometry', checks.at(-1))
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`long conversation keeps the composer usable and polls receipts at ${viewport.width}px`, async ({ page }, info) => {
    test.setTimeout(45000)
    const { history, thread, reads, unexpected } = await mockThread(page, viewport)
    await page.goto('/messages/1')
    const rows = page.locator('.message-row')
    const input = page.getByPlaceholder('输入消息...')
    const send = page.getByRole('button', { name: '发送', exact: true })
    const scroller = page.locator('.message-scroll')
    const composer = page.locator('.composer')
    const receipt = page.locator('.message-row.mine').filter({ hasText: '连续发送 3' }).locator('.message-meta em')
    await expect(rows).toHaveCount(30)
    await expect.poll(() => reads).toEqual([60])
    await expectVisibleReceipt(page, 60)
    await page.getByRole('button', { name: '加载更早消息' }).click()
    await expect(rows).toHaveCount(60)
    expect(await scroller.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollTop > 0)).toBe(true)

    for (let n = 1; n <= 3; n++) {
      await expect(input).toBeEditable()
      await expect(composer).toBeInViewport({ ratio: 1 })
      await input.fill(`连续发送 ${n}`)
      await send.click()
      await expect(rows).toHaveCount(60 + n)
      await expect(rows.last().locator('.message-meta em')).toHaveText('已发送')
      await expect(input).toBeEditable()
      await expect(composer).toBeInViewport({ ratio: 1 })
    }
    await expect(page.getByRole('button', { name: '选择图片或文件' })).toBeInViewport({ ratio: 1 })
    await input.fill('继续输入')
    const poll = () => page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === thread + '/messages' && !url.searchParams.has('beforeMessageId') && response.ok()
    }, { timeout: 16000 })
    await poll()
    await expect(receipt).toHaveText('已发送')
    for (const item of history) if (item.senderId === 7) item.readStatus = '1'
    await poll()
    await expect(receipt).toHaveText('已读')
    await expect(input).toHaveValue('继续输入')
    await expect(rows).toHaveCount(63)
    expect(reads).toEqual([60])
    await page.screenshot({ path: info.outputPath(`messages-${viewport.width}.png`) })

    await page.reload()
    await expect(receipt).toHaveText('已读')
    await expect(rows).toHaveCount(30)
    await expect(input).toBeEditable()
    await expect.poll(() => reads).toEqual([60, 63])
    await expectVisibleReceipt(page, 63)
    expect(unexpected).toEqual([])
  })
}

test('fills the gap before read, respects scrolling during GET and retries on returning to bottom', async ({page}, info) => {
  const { history, thread, reads, unexpected } = await mockThread(page, { width: 1440, height: 900 })
  await page.clock.install()
  await page.goto('/messages/1')
  const rows = page.locator('.message-row')
  const scroller = page.locator('.message-scroll')
  await expect.poll(() => reads).toEqual([60])
  await expectVisibleReceipt(page, 60)
  const append = count => {
    for (let i = 0; i < count; i++) {
      const messageId = history.at(-1).messageId + 7
      history.push({ ...history[58], messageId, content: '新收 ' + messageId })
    }
  }
  append(31)
  await page.clock.fastForward(10000)
  await expect(rows).toHaveCount(61)
  await expect.poll(() => reads).toEqual([60, 277])
  await expectVisibleReceipt(page, 277)
  expect(await rows.locator('.message-bubble p').allTextContents()).toEqual(history.slice(30).map(m => m.content))
  await page.screenshot({ path: info.outputPath('burst-31.png') })

  let notifyPending, resumeRequest
  const pending = new Promise(resolve => { notifyPending = resolve })
  const release = new Promise(resolve => { resumeRequest = resolve })
  await page.route('**' + thread + '/messages?size=30', async route => {
    notifyPending()
    await release
    await route.fallback()
  }, { times: 1 })
  append(1)
  await page.clock.fastForward(10000)
  await pending
  await scroller.evaluate(el => { el.scrollTop = 0 })
  resumeRequest()
  await expect(rows).toHaveCount(62)
  await expect(page.getByRole('button', { name: '有新消息' })).toBeVisible()
  expect(await scroller.evaluate(el => el.scrollTop)).toBe(0)
  expect(reads).toEqual([60, 277])
  await page.getByRole('button', { name: '有新消息' }).click()
  await page.clock.fastForward(10000)
  await expect.poll(() => reads).toEqual([60, 277, 284])
  await expectVisibleReceipt(page, 284)
  expect(unexpected).toEqual([])
})

test('a failed history page leaves the thread visible and a retry preserves the reading position', async ({ page }) => {
  const { thread, reads, history } = await mockThread(page, { width: 1440, height: 900 })
  for (const item of history.slice(0, 20)) item.createTime = '2026-12-10T15:59:00Z'
  await page.goto('/messages/1')
  await expect.poll(() => reads).toEqual([60])
  const older = page.getByRole('button', { name: '加载更早消息' })
  const rows = page.locator('.message-row')
  await page.route('**' + thread + '/messages?beforeMessageId=31&size=30', route =>
    route.fulfill({ json: { code: 503, message: '历史请求暂时失败' } }), { times: 1 })
  await older.click()
  await expect(page.getByText('历史请求暂时失败')).toBeVisible()
  await expect(rows).toHaveCount(30)
  const previousFirst = page.locator('[data-message-id="31"]')
  // Measure after the browser scrolls the retry button into view, before the response.
  let top
  await page.route('**' + thread + '/messages?beforeMessageId=31&size=30', async route => {
    top = (await previousFirst.boundingBox()).y
    await route.fallback()
  }, { times: 1 })
  await older.click()
  await expect(rows).toHaveCount(60)
  await expect(page.getByText('历史请求暂时失败')).toHaveCount(0)
  await expect(page.locator('.date-divider')).toHaveCount(2)
  const after = (await previousFirst.boundingBox()).y
  console.log('history anchor', { top, after })
  expect(Math.abs(after - top)).toBeLessThan(2)
  expect(reads).toEqual([60])
})

test.describe('private media', () => {
  test.use({ timezoneId: 'America/Los_Angeles' })

  for (const width of [390, 1440]) test(`Shanghai midnight and authenticated attachments at ${width}px`, async ({ page }, info) => {
    const { history, thread, unexpected } = await mockThread(page, { width, height: 844 })
    await page.clock.setFixedTime(new Date('2026-12-31T16:01:00Z'))
    for (const item of history) item.createTime = '2026-12-31 23:59:00'
    history[59].createTime = '2026-12-31T16:00:00Z'
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    const zip = Buffer.from('PK-synthetic-zip')
    const uploads = []
    const downloads = []
    const auth = request => {
      expect(request.headers().authorization).toBe('Bearer mock-token')
      expect(new URL(request.url()).search).toBe('')
    }
    await page.route('**' + thread + '/send', route => {
      const request = route.request()
      auth(request)
      expect(request.headers()['content-type']).toContain('multipart/form-data; boundary=')
      const body = request.postDataBuffer()
      const image = body.includes(png)
      if (image) expect(body.includes(Buffer.from('name="thumbnail"'))).toBe(false)
      const fileName = image ? '练习.png' : '资料.zip'
      expect(body.includes(Buffer.from(`name="file"; filename="${fileName}"`))).toBe(true)
      if (!image) expect(body.includes(zip)).toBe(true)
      uploads.push(fileName)
      if (uploads.length === 1) return route.fulfill({ json: { code: 400, message: '上传中断' } })
      const message = { ...history[59], messageId: history.length + 1, messageType: image ? 'image' : 'file',
        content: image ? '[图片]' : '[文件] ' + fileName,
        attachment: { fileName, contentType: image ? 'image/png' : 'application/zip', size: image ? png.length : zip.length },
        createTime: '2027-01-01T00:02:00+08:00' }
      history.push(message)
      return route.fulfill({ json: { code: 200, data: { message } } })
    })
    await page.route('**' + thread + '/messages/*/attachment', route => {
      auth(route.request())
      const image = route.request().url().endsWith('/61/attachment')
      if (!image && !downloads.length) {
        downloads.push('json')
        return route.fulfill({ json: { code: 400 } })
      }
      return route.fulfill({ contentType: image ? 'image/png' : 'application/octet-stream', body: image ? png : zip })
    })
    page.on('download', item => downloads.push(item.suggestedFilename()))
    await page.goto('/messages/1')
    await expect(page.locator('.date-divider')).toHaveText(['2026-12-31', '今天'])
    await expect(page.locator('.message-meta').first()).toContainText('23:59')
    await expect(page.locator('.conversation-topline small')).toHaveText('00:00')
    await expect(page.locator('.thread-header')).toContainText('最近消息 00:00')
    const send = async (name, mimeType, buffer) => {
      if (width === 390 && await editor.inputValue()) await page.getByRole('button', { name: '录制语音' }).click()
      const attach = page.getByRole('button', { name: '选择图片或文件' })
      await expect(attach).toBeInViewport({ ratio: 1 })
      const chooser = page.waitForEvent('filechooser')
      await attach.click()
      if (width === 390) await page.getByRole('button', { name: '文件', exact: true }).click()
      await (await chooser).setFiles({ name, mimeType, buffer })
      await expect(page.locator('.chosen-file')).toContainText(name)
      await page.locator('.composer .btn-primary').click()
    }
    const editor = page.locator('.composer textarea')
    await editor.fill('保留草稿')
    await editor.evaluate((el, bytes) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], '练习.png', { type: 'image/png' }))
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, [...png])
    await expect.poll(() => page.locator('.chosen-file img').evaluate(el => el.naturalWidth)).toBe(1)
    await expect(editor).toHaveValue('保留草稿')
    await expect(page.locator('.composer')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.message-row').last()).toBeInViewport({ ratio: 1 })
    expect(uploads).toEqual([])
    await page.getByRole('button', { name: '移除附件' }).click()
    await expect(editor).toBeFocused()
    await send('练习.png', 'image/png', png)
    await expect(page.locator('.composer-error')).toHaveText('上传中断')
    await page.locator('.retry-link').click()
    const img = page.getByAltText('练习.png')
    await expect(img).toHaveAttribute('src', /^blob:/)
    await expect.poll(() => img.evaluate(el => el.naturalWidth)).toBe(1)
    await expect(page.locator('.message-meta').last()).toContainText('00:02')
    await expect(editor).toHaveValue('保留草稿')
    await page.locator('.message-scroll').evaluate((el, bytes) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], '资料.zip', { type: 'application/zip' }))
      for (const type of ['dragover', 'drop']) {
        const event = new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true })
        if (el.dispatchEvent(event)) throw new Error('File event was not handled')
      }
    }, [...zip])
    await expect(page.locator('.chosen-file')).toContainText('资料.zip')
    await expect(editor).toBeFocused()
    expect(uploads).toHaveLength(2)
    await editor.press('Enter')
    await expect(editor).toHaveValue('保留草稿')
    await expect(editor).toBeFocused()
    await expect(page.locator('.document')).toContainText('16 B')
    await expect(page.locator('.conversation-preview')).toHaveText('[文件] 资料.zip')
    await page.getByText('下载', { exact: true }).click()
    await expect(page.getByText('下载失败，重试')).toBeVisible()
    expect(downloads).toEqual(['json'])
    const download = page.waitForEvent('download')
    await page.getByText('下载失败，重试').click()
    const item = await download
    expect(item.suggestedFilename()).toBe('资料.zip')
    expect(await require('node:fs/promises').readFile(await item.path())).toEqual(zip)
    expect(uploads).toEqual(['练习.png', '练习.png', '资料.zip'])
    await expect(page.locator('.message-row')).toHaveCount(32)
    await expect(page.locator('.composer')).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: info.outputPath(`media-${width}.png`) })
    expect(unexpected).toEqual([])
  })
})

for (const width of [1440, 390]) test(`admin and user sharing ID 7 exchange private messages at ${width}px`, async ({ page }, info) => {
  const adminAvatar = '/stickers/skateboard.png'
  const userAvatar = '/stickers/thumbs_up.png'
  async function checkAvatars(mine, other) {
    const own = page.locator('.mine .message-avatar')
    const received = page.locator('.message-row:not(.mine) .message-avatar')
    await expect(own).toHaveAttribute('src', mine)
    await expect(received).toHaveAttribute('src', other)
    await expect(page.locator('.thread-avatar')).toHaveAttribute('src', other)
    await expect(page.locator('.conversation-avatar')).toHaveAttribute('src', other)
    await Promise.all([own, received].map(el => el.evaluate(img => img.decode())))
    await expect(page.locator('.messages-page')).not.toContainText('管理员私有姓名')
  }
  await page.setViewportSize({ width, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('initialized')) {
      localStorage.setItem('skate_role', 'ADMIN')
      localStorage.setItem('skate_token', 'ADMIN-fixture')
      sessionStorage.setItem('initialized', 'yes')
    }
  })
  const paths = []
  const reads = []
  const messages = []
  const thread = '/api/messages/conversations/12'
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.hostname !== '127.0.0.1') return route.abort()
    const path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    const admin = request.headers().authorization === 'Bearer ADMIN-fixture'
    const role = admin ? 'ADMIN' : 'USER'
    const otherRole = admin ? 'USER' : 'ADMIN'
    paths.push(role + path)
    const view = message => ({ ...message, mine: message.senderRole === role })
    let data = []
    if (path === '/api/admin/stats' || path === '/api/admin/analytics') data = {}
    if (path === '/api/admin/activities') data = { list: [], total: 0 }
    if (path === '/api/messages/unread-count') data = { unreadCount: 2 }
    if (path === '/api/admin/profile') {
      if (!admin) return route.fulfill({ status: 403 })
      data = { adminId: 7, account: 'private_admin', realName: '管理员私有姓名', avatar: adminAvatar }
    }
    if (path === '/api/user/profile') data = admin
      ? { userId: 61, username: '管理员的公开滑手身份', avatar: null }
      : { userId: 7, avatar: userAvatar }
    if (path === '/api/users/7/follow-status') data = { following: false, mutual: false }
    if (path === '/api/public/users/7') data = { userId: 7, username: '滑手七' }
    if (path === '/api/public/users/7/posts') {
      data = { list: Array.from({ length: 15 }, (_, i) => ({ postId: i + 1, title: '动态 ' + i })) }
    }
    if (path === '/api/messages/conversations') {
      if (request.method() === 'POST') {
        expect(admin).toBe(true)
        expect(request.postDataJSON()).toEqual({ targetUserId: 7 })
        data = { conversationId: 12 }
      } else {
        data = { list: [{ conversationId: 12, otherUserId: 7, otherRole, otherAvatar: admin ? userAvatar : adminAvatar, otherUsername: admin ? '滑手七' : '管理员' }], total: 1 }
      }
    }
    if (path === thread + '/messages') data = { list: messages.map(view), hasMore: false }
    if (path === thread + '/send') {
      const message = { conversationId: 12, messageId: messages.length + 1, senderId: 7, receiverId: 7,
        senderRole: role, receiverRole: otherRole, content: request.postDataJSON().content,
        createTime: '2026-12-13T12:00:00+08:00', readStatus: '0' }
      messages.push(message)
      data = { message: view(message) }
    }
    if (path === thread + '/read') {
      const id = request.postDataJSON().lastReadMessageId
      reads.push([role, id])
      for (const row of messages) if (row.receiverRole === role && row.messageId <= id) row.readStatus = '1'
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  const send = async content => {
    await page.locator('.composer textarea').fill(content)
    await page.locator('.composer .btn-primary').click()
    await expect(page.locator('.mine .message-meta em').last()).toHaveText('已发送')
    await expect(page.locator('.mine .message-bubble').last()).toHaveText(content)
  }
  const switchRole = role => page.evaluate(value => {
    localStorage.setItem('skate_role', value)
    localStorage.setItem('skate_token', value + '-fixture')
  }, role)
  await page.goto('/admin')
  await expect.poll(() => paths).toContain('ADMIN/api/admin/stats')
  await expect(page.locator('h1').first()).toBeVisible()
  const nav = page.getByRole('link', { name: '私信，2 条未读', exact: true })
  await expect(nav).toHaveAttribute('href', '/messages')
  await expect(nav.getByText('2', { exact: true })).toBeVisible()
  await nav.click()
  await expect(page.locator('.conversation-item')).toContainText('滑手七')
  await page.goto('/users/7')
  await expect(page.locator('.profile-actions .message-button')).toHaveText('私信')
  await expect(page.locator('.profile-actions .message-button')).toBeInViewport({ ratio: 1 })
  if (width === 390) {
    await expect(page.locator('.post-item')).toHaveCount(15)
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.locator('.mobile-profile-actions .message-button').click()
  } else {
    await page.locator('.profile-actions .message-button').click()
  }
  await expect(page).toHaveURL(/messages\/12$/)
  await send('管理员来信')
  await switchRole('USER')
  await page.goto('/messages')
  const card = page.getByRole('dialog', { name: '头像资料' })
  await page.locator('.conversation-avatar').click()
  await expect(card.getByRole('heading')).toHaveText('管理员')
  await expect(card.locator('a')).toHaveCount(0)
  await expect(card.locator('img')).toHaveAttribute('src', adminAvatar)
  await card.getByLabel('放大头像').click()
  await card.getByLabel('返回资料').click()
  await card.getByLabel('关闭资料').click()
  await expect(page).toHaveURL(/messages$/)
  expect(reads).toEqual([])
  await page.locator('.conversation-item').click()
  await expect(page.locator('.thread-identity h2')).toHaveText('管理员')
  await expect(page.locator('.message-row:not(.mine)')).toContainText('管理员来信')
  await expect.poll(() => reads).toEqual([['USER', 1]])
  await send('用户回复')
  await checkAvatars(userAvatar, adminAvatar)
  await page.locator('.mine .message-avatar').click()
  await expect(card.getByRole('link')).toHaveAttribute('href', '/profile')
  await expect(card.locator('img')).toHaveAttribute('src', userAvatar)
  await card.getByLabel('放大头像').click()
  await expect(card.getByLabel('缩小头像')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('.message-row:not(.mine) .message-avatar').click()
  await expect(card.getByRole('heading')).toHaveText('管理员')
  await expect(card.locator('a')).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(paths).not.toContain('USER/api/public/users/7')
  await switchRole('ADMIN')
  await page.goto('/messages/12')
  await expect(page.locator('.mine .message-meta em')).toHaveText('已读')
  await expect(page.locator('.message-row:not(.mine)')).toContainText('用户回复')
  await expect.poll(() => reads).toEqual([['USER', 1], ['ADMIN', 2]])
  await checkAvatars(adminAvatar, userAvatar)
  await page.screenshot({ path: info.outputPath('admin-chat.png') })
  expect(paths).toContain('ADMIN/api/admin/profile')
  expect(paths).not.toContain('USER/api/admin/profile')
  expect(paths).toContain('ADMIN/api/user/profile')
  expect(paths).toContain('ADMIN/api/users/7/follow-status')
  expect(await page.evaluate(() => localStorage.getItem('skate_token'))).toBe('ADMIN-fixture')
})

test('Enter sends once, Shift+Enter inserts a line and Ctrl+Enter keeps the composer focused', async ({ page }) => {
  const { history } = await mockThread(page, { width: 1440, height: 900 })
  await page.goto('/messages/1')
  const input = page.locator('.composer textarea')
  await expect(page.locator('.message-row')).toHaveCount(30)
  await input.fill('第一行')
  await input.press('Shift+Enter')
  await page.keyboard.insertText('第二行')
  await expect(input).toHaveValue('第一行\n第二行')
  await input.press('Enter')
  await expect.poll(() => history.length).toBe(61)
  expect(history.at(-1).content).toBe('第一行\n第二行')
  const bubble = page.locator('[data-message-id="61"] .message-bubble p')
  await expect(bubble).toBeVisible()
  expect(await bubble.innerText()).toBe('第一行\n第二行')
  expect(await bubble.evaluate(el => Math.round(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)))).toBe(2)
  await expect(input).toBeFocused()
  await page.keyboard.insertText('继续输入')
  await expect(page.locator('.composer .btn-primary')).toBeEnabled()
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => history.length).toBe(62)
  expect(history.at(-1).content).toBe('继续输入')
  await expect(input).toBeFocused()
})

test.describe('received image preview', () => {
  test.use({ hasTouch: true })
  for (const width of [390, 1440]) test(`fits and scrolls a private screenshot at ${width}px`, async ({ page }, info) => {
    const { history, thread, unexpected } = await mockThread(page, { width, height: 844 })
    const png = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 800
      canvas.height = 2400
      const ctx = canvas.getContext('2d')
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = i % 2 ? '#e7f2ef' : '#fafafa'
        ctx.fillRect(0, i * 200, 800, 200)
        ctx.fillStyle = '#087a6d'
        ctx.font = '48px sans-serif'
        ctx.fillText('Skate log  ' + (i + 1), 42, i * 200 + 120)
      }
      return canvas.toDataURL().split(',')[1]
    }), 'base64')
    Object.assign(history[59], {
      senderId: 9, receiverId: 7, mine: false, messageType: 'image', content: '[图片]',
      attachment: { fileName: '长截图.png', contentType: 'image/png', size: png.length }
    })
    let requests = 0
    await page.route('**' + thread + '/messages/60/attachment', route => {
      expect(route.request().headers().authorization).toBe('Bearer mock-token')
      if (++requests === 1) return route.fulfill({ json: { code: 404 } })
      return route.fulfill({ contentType: 'image/png', body: png })
    })
    await page.goto('/messages')
    await page.locator('.conversation-item').click()
    await page.getByText('图片加载失败，重试').click()
    const thumb = page.getByRole('button', { name: '放大图片' })
    const dialog = page.getByRole('dialog', { name: '图片预览' })
    const image = dialog.locator('img')
    const chat = page.locator('.message-scroll')
    const top = await chat.evaluate(el => el.scrollTop)
    const src = await thumb.locator('img').getAttribute('src')
    expect(src).toMatch(/^blob:/)
    if (width === 390) await thumb.tap()
    else await thumb.click()
    await expect(image).toHaveAttribute('src', src)
    await expect(image).toBeInViewport({ ratio: 1 })
    expect((await image.boundingBox()).height).toBeGreaterThan(500)
    await page.screenshot({ path: info.outputPath('fit.png') })
    await dialog.getByText('原始尺寸').click()
    await expect.poll(() => image.evaluate(el => [el.clientWidth, el.clientHeight])).toEqual([800, 2400])
    const scroll = dialog.locator('.image-scroll')
    await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
    expect(await scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(1000)
    await page.screenshot({ path: info.outputPath('original.png') })
    await dialog.getByText('适应屏幕').click()
    await expect(image).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Escape')
    await expect(thumb).toBeFocused()
    expect(await chat.evaluate(el => el.scrollTop)).toBe(top)
    await thumb.press('Enter')
    await dialog.click({ position: { x: 10, y: 200 } })
    await expect(dialog).toHaveCount(0)
    await thumb.click()
    await dialog.getByText('关闭').click()
    await expect(thumb).toBeFocused()
    await thumb.click()
    await chat.evaluate(el => { el.scrollTop = 0 })
    await expect(page.locator('.thumbnail img')).not.toBeInViewport()
    await expect(image).toBeVisible()
    expect(await page.evaluate(async url => (await fetch(url)).ok, src)).toBe(true)
    await page.goBack()
    await expect(page.locator('.conversation-item')).toBeVisible()
    await expect(page.locator('dialog[aria-label="图片预览"]')).toHaveCount(0)
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    expect(await page.evaluate(url => fetch(url).then(() => true, () => false), src)).toBe(false)
    expect(requests).toBe(2)
    expect(unexpected).toEqual([])
  })
})

for (const width of [390, 1440]) test(`quoted replies and private stickers at ${width}px`, async ({ page }, info) => {
  const { thread, history, unexpected } = await mockMediaThread(page, { width, height: 844 })
  if (width === 390) await page.addInitScript(() => localStorage.setItem('skatehub.color-mode', 'dark'))
  const read = name => require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/stickers', name + '.png'))
  const png = read('skateboard')
  const local = read('red_heart')
  const files = new Map([[60, png]])
  const attachment = bytes => ({ fileName: '滑板.png', contentType: 'image/png', size: bytes.length })
  Object.assign(history[59], { senderId: 9, receiverId: 7, mine: false, messageType: 'image',
    content: '[图片]', attachment: attachment(png) })
  const stickers = []
  let denied = true
  const saved = new Map()
  const auth = request => {
    expect(request.headers().authorization).toBe('Bearer mock-token')
    expect(new URL(request.url()).search).toBe('')
  }
  const ok = (route, data) => route.fulfill({ json: { code: 200, data } })
  const add = (route, stickerId, bytes) => {
    if (saved.has(stickerId)) return route.fulfill({ json: { code: 400, message: '该表情已添加' } })
    const item = { stickerId, contentType: 'image/png', size: bytes.length }
    stickers.unshift(item)
    saved.set(stickerId, bytes)
    return ok(route, item)
  }
  await page.route('**' + thread + '/messages/*/attachment', route => {
    auth(route.request())
    const id = Number(route.request().url().split('/').at(-2))
    return route.fulfill({ contentType: 'image/png', body: files.get(id) })
  })
  await page.route('**' + thread + '/messages/60/sticker', route => {
    auth(route.request())
    expect(route.request().postData()).toBeNull()
    return add(route, 1, png)
  })
  await page.route('**/api/messages/stickers**', route => {
    const req = route.request()
    auth(req)
    const path = new URL(req.url()).pathname
    if (req.method() === 'POST') {
      expect(req.postDataBuffer().includes(local)).toBe(true)
      return add(route, 2, local)
    }
    if (req.method() === 'DELETE') {
      expect(path).toBe('/api/messages/stickers/2')
      saved.delete(2)
      stickers.shift()
      return ok(route, null)
    }
    if (path.endsWith('/image')) {
      if (denied) {
        denied = false
        return route.fulfill({ status: 404 })
      }
      return route.fulfill({ contentType: 'image/png', body: saved.get(Number(path.split('/').at(-2))) })
    }
    return ok(route, { limit: 32, list: stickers })
  })
  await page.route('**' + thread + '/send', route => {
    const req = route.request()
    auth(req)
    const messageId = history.length + 1
    const message = { ...history[57], messageId, mine: true, senderId: 7, receiverId: 9 }
    if (req.headers()['content-type'].startsWith('multipart')) {
      const body = req.postDataBuffer()
      const bytes = messageId === 61 ? read('thumbs_up') : png
      expect(body.includes(bytes)).toBe(true)
      expect(body.toString('latin1')).toContain('name="replyToMessageId"\r\n\r\n60\r\n')
      files.set(messageId, bytes)
      Object.assign(message, { content: '[图片]', attachment: attachment(bytes), messageType: 'image',
        replyTo: { available: true, messageId: 60, mine: false, preview: '[图片]' } })
    } else if (req.postDataJSON().messageType === 'sticker') {
      const payload = messageId === 64
        ? { source: 'builtin', pack: 'fluent-3d', key: 'thumbs_up', label: '赞' }
        : { source: 'personal', stickerId: 1 }
      expect(req.postDataJSON()).toEqual({ messageType: 'sticker', payload, replyToMessageId: 60 })
      if (payload.source === 'personal') {
        files.set(messageId, png)
        message.attachment = attachment(png)
      }
      Object.assign(message, { messageType: 'sticker', payload, content: '[表情]',
        replyTo: { available: true, messageId: 60, mine: false, preview: '[图片]' } })
    } else {
      expect(req.postDataJSON()).toEqual({ content: '文字草稿', replyToMessageId: 61 })
      message.content = '文字草稿'
      message.replyTo = { available: true, messageId: 61, mine: true, preview: '[图片]' }
    }
    history.push(message)
    return ok(route, { message })
  })
  await page.goto('/messages/1')
  const button = name => page.getByRole('button', { name, exact: true })
  const row = id => page.locator(`[data-message-id="${id}"]`)
  const input = page.locator('.composer textarea')
  await row(60).locator('.thumbnail').click()
  await button('关闭').click()
  await input.fill('文字草稿')
  await chooseMessageAction(page, row(60), '收藏表情')
  await expect(page.getByText('已添加到我的表情')).toBeVisible()
  await chooseMessageAction(page, row(60), '收藏表情')
  await expect(page.getByText('该表情已添加')).toBeVisible()
  await chooseMessageAction(page, row(60), '引用回复')
  await button('表情包').click()
  const classic = page.getByRole('tab', { name: '经典立体' })
  await classic.click()
  await expect(page.locator('.tiles img')).toHaveCount(32)
  await expect(page.locator('.tiles img:not([src*="/fluent-3d/"])')).toHaveCount(20)
  await expect.poll(() => page.locator('.tiles img').evaluateAll(images => images.every(img => img.naturalWidth > 0))).toBe(true)
  await expect(page.locator('.stickers')).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath('builtins.png') })
  await button('关闭表情包').click()
  // Rich stickers now send by ID. Keep the multipart preview and byte checks as separate actions.
  const chooseImage = buffer => page.locator('.composer input[type=file][accept^=".jpg"]').setInputFiles({
    name: 'image.png', mimeType: 'image/png', buffer
  })
  await expect(input).toHaveValue('文字草稿')
  await input.clear()
  await chooseImage(read('thumbs_up'))
  await expect(page.locator('.chosen-file img')).toBeVisible()
  await expect(page.locator('.pending-quote')).toContainText('测试会话：[图片]')
  expect(history).toHaveLength(60)
  await button('发附件').click()
  await expect(row(61).locator('blockquote')).toHaveText('测试会话：[图片]')
  await input.fill('文字草稿')
  await chooseMessageAction(page, row(61), '引用回复')
  await input.press('Enter')
  await expect(row(62).locator('blockquote')).toHaveText('我：[图片]')
  await page.reload()
  await expect(row(62).locator('blockquote')).toHaveText('我：[图片]')
  await chooseMessageAction(page, row(60), '引用回复')
  await button('表情包').click()
  await page.getByRole('tab', { name: '我的' }).click()
  await button('重新加载表情1').click()
  await expect(page.locator('.tiles img')).toHaveCount(1)
  await page.locator('.stickers input[type=file]').setInputFiles({ name: '爱心.png', mimeType: 'image/png', buffer: local })
  await expect(page.locator('.tiles img')).toHaveCount(2)
  await page.screenshot({ path: info.outputPath('personal.png') })
  const url = await page.locator('.tiles img').first().getAttribute('src')
  await button('管理').click()
  page.once('dialog', dialog => dialog.accept())
  await page.locator('.saved-tile').first().getByTitle('删除').click()
  await expect(page.locator('.tiles img')).toHaveCount(1)
  expect(await page.evaluate(src => fetch(src).then(() => true, () => false), url)).toBe(false)
  await button('完成').click()
  await button('关闭表情包').click()
  await chooseImage(png)
  await button('发附件').click()
  await expect(row(63).locator('blockquote')).toHaveText('测试会话：[图片]')
  await expect(row(63).locator('.thumbnail img')).toBeVisible()
  await input.fill('文字草稿')
  for (const id of [64, 65]) {
    await chooseMessageAction(page, row(60), '引用回复')
    await button('表情包').click()
    if (id === 64) {
      await classic.click()
      await page.locator('.pack-tile[title="赞"]').click()
    } else {
      await page.getByRole('tab', { name: '我的' }).click()
      await button('选择表情1').click()
    }
    await expect(row(id).locator('blockquote')).toHaveText('测试会话：[图片]')
    await expect(row(id).locator('.sticker-img')).toBeVisible()
    await expect(input).toHaveValue('文字草稿')
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('sent.png') })
  expect(unexpected).toEqual([])
})

for (const width of [320, 390, 430, 1440]) test('voice chat at ' + width, async ({ page }, info) => {
  const { history, thread } = await mockMediaThread(page, { width, height: 800 })
  if (width === 390) await page.addInitScript(() => localStorage.setItem('skatehub.color-mode', 'dark'))
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      if (!window.allowMic) throw new DOMException('denied', 'NotAllowedError')
      const ctx = new AudioContext()
      const output = ctx.createMediaStreamDestination()
      const tone = ctx.createOscillator()
      const gain = ctx.createGain()
      gain.gain.setValueCurveAtTime([0.03, 0.45, 0.1, 0.9, 0.2, 0.03, 0.8, 0.1, 0.75, 0.2, 0.4], ctx.currentTime, 1.4)
      tone.connect(gain).connect(output)
      tone.start()
      window.track = output.stream.getAudioTracks()[0]
      return output.stream
    }
  })
  let wav, loads = 0, sends = 0
  await page.route('**' + thread + '/send', route => {
    const body = route.request().postDataBuffer()
    expect(body.toString('latin1')).toContain('name="replyToMessageId"\r\n\r\n59\r\n')
    expect(body.toString('latin1')).toContain('filename="voice.wav"\r\nContent-Type: audio/wav')
    const offset = body.indexOf('RIFF')
    const bytes = body.subarray(offset, offset + body.readUInt32LE(offset + 4) + 8)
    expect(bytes.toString('ascii', 8, 16)).toBe('WAVEfmt ')
    expect([16, 20, 22, 24, 28, 32, 34].map(i => [16, 24, 28].includes(i) ? bytes.readUInt32LE(i) : bytes.readUInt16LE(i)))
      .toEqual([16, 1, 1, 16000, 32000, 2, 16])
    expect(bytes.readUInt32LE(40)).toBe(bytes.length - 44)
    expect(bytes.length).toBeGreaterThanOrEqual(32044)
    if (!sends++) {
      wav = bytes
      return route.fulfill({ json: { code: 400, message: '稍后重试' } })
    }
    expect(bytes.equals(wav)).toBe(true)
    const message = { ...history[59], messageId: 61, messageType: 'voice', content: '[语音]',
      replyTo: { available: true, mine: false, preview: '历史消息 59' },
      attachment: { contentType: 'audio/wav', size: wav.length, durationMs: Math.ceil((wav.length - 44) / 32) } }
    history.push(message)
    return route.fulfill({ json: { code: 200, data: { message } } })
  })
  await page.route('**' + thread + '/messages/61/attachment', route => {
    expect(route.request().headers().authorization).toBe('Bearer mock-token')
    loads++
    return route.fulfill({ contentType: 'audio/wav', body: wav })
  })
  await page.goto('/messages/1')
  const btn = name => page.getByRole('button', { name, exact: true })
  const mic = btn('录制语音')
  const shell = page.locator('.topbar, .site-footer, .site-navigation-mobile')
  await expect(mic).toBeVisible()
  if (width < 760) await expect(shell.filter({ visible: true })).toHaveCount(0)
  await expect(page.locator('.thread-header')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.message-avatar').last()).toBeInViewport({ ratio: 1 })
  const input = page.locator('.composer textarea')
  if (width < 760) await expect(input).toHaveCSS('font-size', '16px')
  await input.fill('保留草稿')
  const hold = page.locator('.hold-button')
  const press = async () => {
    await hold.hover()
    await page.mouse.down()
  }
  await mic.click()
  if (width < 760) await press()
  await expect(page.locator('.composer-error')).toContainText('麦克风权限')
  if (width < 760) await page.mouse.up()
  await page.evaluate(() => { window.allowMic = true })
  await chooseMessageAction(page, page.locator('[data-message-id="59"]'), '引用回复')
  if (width < 760) {
    await press()
    await expect(page.locator('.hold-meter i')).toHaveCount(21)
    await page.mouse.up()
    await expect(page.locator('.composer-error')).toContainText('1 秒')
    await press()
    const box = await hold.boundingBox()
    const x = box.x + box.width / 2
    await page.mouse.move(x, box.y - 90)
    await expect(page.locator('.hold-meter.cancelling')).toBeVisible()
    if (width === 390) await page.screenshot({ path: info.outputPath('cancel.png') })
    await page.mouse.up()
    expect(sends).toBe(0)
    await press()
    await page.mouse.move(x, box.y - 90)
    await page.mouse.move(x, box.y + 10)
    await expect(page.locator('.hold-meter:not(.cancelling)')).toContainText('59 秒')
    await expect.poll(() => page.locator('.hold-meter i').evaluateAll(bars => bars.some(bar => bar.offsetHeight > 4))).toBe(true)
    await page.screenshot({ path: info.outputPath('holding.png') })
    await page.mouse.up()
    await btn('切换键盘').click()
  } else {
    await mic.click()
    await expect(btn('停止')).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.track.readyState)).toBe('live')
    await expect(page.locator('.voice-controls')).toContainText('1s /')
    await btn('停止').click()
    const preview = page.locator('.chosen-file .voice-play')
    await expect(preview).toContainText('试听')
    await preview.click()
    await expect(preview).toContainText('暂停')
    expect(sends).toBe(0)
    await btn('发语音').click()
  }
  expect(await page.evaluate(() => window.track.readyState)).toBe('ended')
  await page.locator('.retry-link').click()
  const row = page.locator('[data-message-id="61"]')
  await expect(row.locator('blockquote')).toContainText('历史消息 59')
  await expect(input).toHaveValue('保留草稿')
  expect(loads).toBe(0)
  await page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      HTMLMediaElement.prototype.play = play
      return Promise.reject(new DOMException('gesture', 'NotAllowedError'))
    }
  })
  const voice = row.locator('.voice-play')
  await voice.click()
  await expect(page.locator('.composer-error')).toContainText('再次点按')
  await voice.click()
  await expect(voice).toContainText('暂停')
  await voice.click()
  await expect(voice).toContainText('播放语音')
  expect(loads).toBe(1)
  await chooseMessageAction(page, row, '引用回复')
  await expect(page.locator('.pending-quote')).toContainText('[语音]')
  if (width === 1440) {
    const listened = []
    for (const id of [62, 63]) {
      history.push({ ...history[60], messageId: id, mine: false, voiceListened: false, senderId: 9, receiverId: 7 })
      await page.route('**' + thread + '/messages/' + id + '/attachment', route =>
        route.fulfill({ contentType: 'audio/wav', body: wav }))
      await page.route('**' + thread + '/messages/' + id + '/listened', route => {
        expect(route.request().method()).toBe('POST')
        expect(route.request().postData()).toBeNull()
        listened.push(id)
        return route.fulfill({ json: { code: 200, data: null } })
      })
    }
    await page.reload()
    await expect(page.locator('.unheard')).toHaveCount(2)
    expect(listened).toEqual([])
    await page.locator('[data-message-id="62"] .voice-play').click()
    await expect(page.locator('[data-message-id="62"] .sounding')).toBeVisible()
    await expect(page.locator('.unheard')).toHaveCount(1)
    await expect.poll(() => page.locator('.unheard').evaluate(dot => {
      const rect = dot.getBoundingClientRect()
      return document.elementFromPoint(rect.x + 4, rect.y + 4) === dot
    })).toBe(true)
    await page.screenshot({ path: info.outputPath('listening.png') })
    await expect.poll(() => listened).toEqual([62, 63])
    await expect(page.locator('.unheard')).toHaveCount(0)
    return
  }
  for (const height of [800, 410]) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => page.locator('.composer').evaluate(el => el.getBoundingClientRect().bottom)).toBe(height)
    await expect(page.locator('.thread-header')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.composer')).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.querySelector('.message-scroll').scrollWidth <= document.querySelector('.message-scroll').clientWidth)).toBe(true)
    await expect(row).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: info.outputPath('chat-' + height + '.png') })
  }
  const scroll = page.locator('.message-scroll')
  await scroll.evaluate(el => { el.scrollTop = 180 })
  await page.setViewportSize({ width, height: 520 })
  await expect.poll(() => page.locator('.composer').evaluate(el => el.getBoundingClientRect().bottom)).toBe(520)
  expect(await scroll.evaluate(el => el.scrollTop)).toBe(180)
  await mic.click()
  await press()
  await expect(page.locator('.hold-meter i')).toHaveCount(21)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.mouse.up()
  expect(sends).toBe(2)
  await btn('返回会话列表').click()
  await expect(page.getByRole('searchbox', { name: '搜索私信会话' })).toBeVisible()
  expect(await page.evaluate(() => window.track.readyState)).toBe('ended')
  await expect(page.locator('.topbar')).toBeVisible()
  await expect(page.locator('.site-footer')).toBeVisible()
  await expect(page.locator('.site-navigation-mobile')).toBeVisible()
})

for (const width of [390, 1440]) test('private video capture and playback at ' + width, async ({ page }, info) => {
  const { history, thread } = await mockMediaThread(page, { width, height: 844 })
  if (width === 390) await page.addInitScript(() => localStorage.setItem('skatehub.color-mode', 'dark'))
  const button = name => page.getByRole('button', { name, exact: true })
  const bytes = Buffer.from(await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const stream = canvas.captureStream(15)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
    const data = new Promise(resolve => { recorder.ondataavailable = event => resolve(event.data) })
    recorder.start()
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = '#087a6d'
      ctx.fillRect(i * 12, 40, 60, 60)
      await new Promise(requestAnimationFrame)
    }
    recorder.stop()
    const blob = await data
    stream.getTracks().forEach(track => track.stop())
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  }))
  let sends = 0, loads = 0
  let jpeg, releaseOlder
  const waitForOlder = new Promise(resolve => { releaseOlder = resolve })
  await page.route('**' + thread + '/messages/*/thumbnail', route => {
    expect(route.request().headers().authorization).toBe('Bearer mock-token')
    if (route.request().url().includes('/messages/42/')) {
      return waitForOlder.then(() => route.fulfill({ contentType: 'image/jpeg', body: jpeg }))
    }
    return route.fulfill({ contentType: 'image/jpeg', body: jpeg })
  })
  const attachment = { fileName: 'clip.webm', contentType: 'video/webm', size: bytes.length }
  Object.assign(history[58], { messageType: 'video', content: '[视频]', attachment })
  const path = thread + '/messages/59/video'
  let grants = 0, closes = 0, corrupt = false
  await page.route('**' + path + '*', async route => {
    const req = route.request()
    const headers = await req.allHeaders()
    if (req.method() !== 'GET') {
      expect(headers.authorization).toBe('Bearer mock-token')
      if (req.method() === 'DELETE') {
        closes++
        return route.fulfill({ json: { code: 200 } })
      }
      expect(headers.cookie).toMatch(/pm_video_context=[a-f0-9]{32}/)
      if (++grants === 1) return route.fulfill({ status: 401 })
      return route.fulfill({ json: { code: 200, data: { url: path, downloadUrl: path + '?download=true', expiresInSeconds: 300 } } })
    }
    expect(headers.authorization).toBeUndefined()
    const url = new URL(req.url())
    if (url.search) {
      expect(url.search).toBe('?download=true')
      return route.fulfill({ contentType: 'video/webm', headers: { 'Content-Disposition': 'attachment; filename="clip.webm"' }, body: bytes })
    }
    expect(headers.range).toMatch(/^bytes=\d+-/)
    const from = parseInt(headers.range.slice(6), 10)
    loads++
    return route.fulfill({ status: 206, contentType: 'video/webm',
      headers: { 'Content-Range': `bytes ${from}-${bytes.length - 1}/${bytes.length}`, 'Accept-Ranges': 'bytes' },
      body: (corrupt ? Buffer.alloc(bytes.length) : bytes).subarray(from) })
  })
  await page.route('**' + thread + '/send', route => {
    sends++
    const body = route.request().postDataBuffer()
    expect(body.includes(bytes)).toBe(true)
    expect(body.toString('latin1')).toContain('name="thumbnail"; filename="thumbnail.jpg"')
    const start = body.indexOf('Content-Type: image/jpeg\r\n\r\n') + 28
    jpeg = body.subarray(start, body.indexOf('\r\n--', start))
    expect(jpeg.length).toBeLessThanOrEqual(262144)
    expect(jpeg.readUInt16BE(0)).toBe(0xffd8)
    expect(body.toString('latin1')).toContain('name="replyToMessageId"\r\n\r\n59\r\n')
    const message = { ...history[59], messageId: 61, content: '[视频]', messageType: 'video', attachment, hasThumbnail: true,
      replyTo: { available: true, mine: false, preview: '[视频]' } }
    history.push(message)
    return route.fulfill({ json: { code: 200, data: { message } } })
  })
  await page.goto('/messages/1')
  const received = page.locator('[data-message-id="59"]')
  const input = page.locator('.composer textarea')
  await input.fill('保留文字草稿')
  await chooseMessageAction(page, received, '引用回复')
  await expect(page.locator('.pending-quote')).toContainText('[视频]')
  if (width === 390) await button('录制语音').click()
  const attach = button('选择图片或文件')
  const choose = async source => {
    const chooser = page.waitForEvent('filechooser')
    await attach.click()
    if (width === 390) await button(source).click()
    return chooser
  }
  if (width === 390) {
    await attach.click()
    await page.screenshot({ path: info.outputPath('sources.png') })
    await button('取消').click()
    for (const [source, accept] of [['拍照', 'image/*'], ['录像', 'video/*'], ['相册', 'image/*,video/*']]) {
      const chooser = await choose(source)
      expect(await chooser.element().getAttribute('capture')).toBe(source === '相册' ? null : 'environment')
      expect(await chooser.element().getAttribute('accept')).toBe(accept)
      await chooser.setFiles([])
    }
  }
  const file = { name: 'clip.webm', mimeType: 'video/webm', buffer: bytes }
  await (await choose('录像')).setFiles(file)
  await expect(button('录制语音')).toBeDisabled()
  await page.locator('.chosen-file .video-open').click()
  const player = page.locator('dialog[open] video')
  await expect(player).toHaveAttribute('playsinline', '')
  await expect(player).toHaveAttribute('controls', '')
  await player.evaluate(el => el.play())
  await button('关闭').click()
  await button('移除附件').click()
  await expect(button('录制语音')).toBeEnabled()
  expect(sends).toBe(0)
  if (width === 390) await button('录制语音').click()
  await (await choose('文件')).setFiles(file)
  await expect(button('发视频')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.chosen-file .video-open img')).toBeVisible()
  await page.screenshot({ path: info.outputPath('preview.png') })
  await button('发视频').click()
  await expect(page.locator('[data-message-id="61"] blockquote')).toContainText('[视频]')
  await expect(input).toHaveValue('保留文字草稿')
  expect(sends).toBe(1)
  expect(loads).toBe(0)
  const sentCover = page.locator('[data-message-id="61"] .video-open img')
  await expect.poll(() => sentCover.evaluate(img => Math.max(img.naturalWidth, img.naturalHeight))).toBeGreaterThan(0)
  expect(await sentCover.evaluate(img => Math.max(img.naturalWidth, img.naturalHeight))).toBeLessThanOrEqual(480)
  await expect(sentCover).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath('covers.png') })
  history[58].hasThumbnail = true
  Object.assign(history[41], { messageType: 'video', content: '[视频]', attachment, hasThumbnail: true })
  await page.reload()
  await expect(received.locator('.video-open img')).toBeVisible()
  await expect(sentCover).toBeInViewport({ ratio: 1 })
  expect(loads).toBe(0)
  await page.screenshot({ path: info.outputPath('received.png') })
  const older = page.locator('[data-message-id="42"] .video-open')
  const scroll = page.locator('.message-scroll')
  await older.evaluate(el => el.scrollIntoView({ block: 'center' }))
  const top = await scroll.evaluate(el => el.scrollTop)
  releaseOlder()
  await expect(older.locator('img')).toBeVisible()
  expect(await scroll.evaluate(el => el.scrollTop)).toBe(top)
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  const open = received.locator('.video-open')
  await open.click()
  await expect(page.getByText('视频加载失败', { exact: false })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('skate_token'))).toBe('mock-token')
  await expect(page.locator('dialog[open] a')).toHaveCount(0)
  await button('关闭').click()
  await open.click()
  await player.evaluate(el => el.play())
  await expect.poll(() => player.evaluate(el => el.currentTime)).toBeGreaterThan(0)
  const running = await player.elementHandle()
  expect(await player.getAttribute('src')).toBe(path)
  expect(loads).toBeGreaterThan(0)
  await page.screenshot({ path: info.outputPath('playing.png') })
  await button('关闭').click()
  await expect.poll(() => closes).toBe(2)
  expect(await running.evaluate(el => el.paused && !el.hasAttribute('src'))).toBe(true)
  corrupt = true
  await open.click()
  await expect(page.getByText('浏览器无法播放此视频，可下载后查看')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByText('下载视频').click()
  expect((await download).suggestedFilename()).toBe('clip.webm')
  expect((await download).url()).toBe(new URL(path + '?download=true', page.url()).href)
  expect(grants).toBe(4)
  await expect(page.locator('dialog[open] a')).toHaveAttribute('href', path + '?download=true')
  await page.evaluate(() => {
    localStorage.setItem('skate_token', 'other-fixture')
    window.dispatchEvent(new StorageEvent('storage', { key: 'skate_token' }))
  })
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect.poll(() => closes).toBe(3)
})

test('a late read receipt never fades already-visible messages or drops the composer', async ({ page }) => {
  const { thread } = await mockThread(page, { width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route('**' + thread + '/read', async route => {
    await gate
    return route.fulfill({ json: { code: 200, data: {} } })
  })
  const read = page.waitForRequest(request => request.url().endsWith(thread + '/read'))
  await page.goto('/messages/1')
  await read
  await expect(page.getByText('历史消息 60', { exact: true }).last()).toBeVisible()
  const composer = page.getByRole('textbox', { name: '撰写私信' })
  await composer.fill('等待回执时仍然可以输入')
  await page.evaluate(() => {
    const surfaces = [...document.querySelectorAll('.message-thread, .message-scroll, .composer')]
    window.chatFades = []
    const observer = new MutationObserver(() => {
      for (const el of surfaces) if (Number(getComputedStyle(el).opacity) < .99) window.chatFades.push(el.className)
    })
    for (const el of surfaces) observer.observe(el, { attributes: true, attributeFilter: ['style'] })
  })
  const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/messages/conversations')
  release()
  await refreshed
  await expect(composer).toBeFocused()
  await expect(composer).toHaveValue('等待回执时仍然可以输入')
  expect(await page.evaluate(() => window.chatFades)).toEqual([])
})

test('two active chats preserve decoded avatars, rows, draft and scroll without flashing', async ({ page, browser }, info) => {
  const phone = await browser.newPage()
  const clients = [page, phone]
  const photos = ['/stickers/skateboard.png', '/stickers/thumbs_up.png']
  const profiles = [0, 0]
  const histories = []
  const row = (client, id) => client.locator('[data-message-id="' + id + '"]')
  const editor = client => client.locator('.composer textarea')
  let release
  const firstPoll = new Promise(resolve => { release = resolve })
  let next = 60
  for (const [i, client] of clients.entries()) {
    const { history, thread } = await mockThread(client, { width: i ? 390 : 1440, height: 844 })
    histories.push(history)
    await client.emulateMedia({ reducedMotion: 'no-preference' })
    if (i) await client.addInitScript(() => localStorage.setItem('skatehub.color-mode', 'dark'))
    const ok = (route, data) => route.fulfill({ json: { code: 200, data } })
    await client.route('**/api/user/profile', route => {
      profiles[i]++
      return ok(route, { userId: 7, avatar: photos[i] })
    })
    await client.route('**/api/messages/conversations?*', route => ok(route, { list: [{
      conversationId: 1, otherUserId: 9, otherUsername: i ? '阿青' : '小林', otherAvatar: photos[1 - i],
      lastMessageTime: history.at(-1).createTime, lastMessageContent: history.at(-1).content
    }], total: 1, totalPages: 1 }))
    await client.route('**' + thread + '/send', async route => {
      const messageId = ++next
      const content = route.request().postDataJSON().content
      for (const [k, list] of histories.entries()) list.push({
        ...list[59], messageId, mine: i === k, senderId: k === i ? 7 : 9, receiverId: k === i ? 9 : 7, content
      })
      const message = history.at(-1)
      if (messageId === 61) await firstPoll
      return ok(route, { message })
    })
    await client.goto(i ? page.url() : '/messages/1')
    await expect(row(client, 60)).toBeVisible()
    await expect.poll(() => client.locator('.message-scroll').evaluate(el => getComputedStyle(el).opacity)).toBe('1')
    await client.evaluate(() => {
      window.chatRoot = document.querySelector('.messages-page')
      window.oldRows = [...document.querySelectorAll('.message-row')].slice(-8)
      window.flashes = 0
      const inspect = () => {
        if (window.oldRows.some(node => !node.isConnected || getComputedStyle(node).opacity !== '1')) window.flashes++
        requestAnimationFrame(inspect)
      }
      inspect()
    })
  }
  const polled = page.waitForResponse(r => r.url().includes('/1/messages?') && next === 61)
  await editor(page).fill('周末去练板吗？')
  await editor(page).press('Enter')
  await page.evaluate(() => { window.pending = document.querySelector('.message-row:last-child') })
  await editor(page).fill('先留着这段草稿')
  await polled
  await expect(row(phone, 61)).toContainText('周末去练板吗？')
  await expect(page.getByText('周末去练板吗？', { exact: true }).and(page.locator('.message-bubble p'))).toHaveCount(1)
  release()
  await expect(row(page, 61)).toBeVisible()
  expect(await row(page, 61).evaluate(el => el === window.pending)).toBe(true)
  await editor(phone).fill('好，老地方见！')
  await phone.getByRole('button', { name: '发送', exact: true }).click()
  await expect(row(page, 62)).toContainText('好，老地方见！')
  await expect(editor(page)).toHaveValue('先留着这段草稿')
  for (const [i, client] of clients.entries()) {
    await expect(editor(client)).toBeFocused()
    for (const id of [61, 62]) {
      const photo = row(client, id).locator('.message-avatar')
      await expect(photo).toHaveAttribute('src', photos[id - 61])
      await photo.evaluate(img => img.decode())
      await expect(photo).toBeInViewport({ ratio: 1 })
      expect(await row(client, id).evaluate(el => {
        const avatar = el.querySelector('img').getBoundingClientRect()
        const bubble = el.querySelector('.message-bubble').getBoundingClientRect()
        return el.classList.contains('mine') ? avatar.left >= bubble.right : avatar.right <= bubble.left
      })).toBe(true)
    }
    await client.screenshot({ path: info.outputPath(i ? 'phone.png' : 'desktop.png') })
  }
  const scroll = page.locator('.message-scroll')
  await scroll.evaluate(el => { el.scrollTop = 240 })
  const top = await scroll.evaluate(el => el.scrollTop)
  photos[1] = '/stickers/red_heart.png'
  await editor(phone).fill('下午两点')
  await editor(phone).press('Enter')
  await expect(row(page, 63)).toContainText('下午两点')
  expect(await scroll.evaluate(el => el.scrollTop)).toBe(top)
  await expect(editor(page)).toHaveValue('先留着这段草稿')
  await expect(row(page, 62).locator('img')).toHaveAttribute('src', photos[1], { timeout: 11000 })
  for (const client of clients) {
    expect(await client.evaluate(() => window.chatRoot === document.querySelector('.messages-page') &&
      window.flashes === 0 && document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  expect(profiles).toEqual([1, 1])
  await phone.close()
})

test.describe('chat avatar card', () => {
  test.use({ hasTouch: true })
  for (const width of [390, 1440]) test('public profile and zoom at ' + width, async ({ page }, info) => {
    const { unexpected } = await mockThread(page, { width, height: 844 })
    await page.addInitScript(dark => localStorage.setItem('skatehub.color-mode', dark ? 'dark' : 'light'), width > 400)
    const avatar = '/stickers/skateboard.png'
    let requests = 0
    let release
    const pending = new Promise(resolve => { release = resolve })
    await page.route('**/api/public/users/9', async route => {
      const attempt = ++requests
      if (attempt === 1) await pending
      if (attempt === 2) return route.fulfill({ json: { code: 400, message: '失败' } })
      return route.fulfill({ json: { code: 200, data: {
        userId: 9, username: attempt === 1 ? '过期' : '林小满', skateStyle: '街式滑板',
        bio: '周末在江边练习，最近在学尖翻。', phone: '不应出现', avatar
      } } })
    })
    await page.goto('/messages/1')
    const editor = page.locator('.composer textarea')
    await expect(page.locator('.message-row')).toHaveCount(30)
    await editor.fill('未发送的草稿')
    const scroll = page.locator('.message-scroll')
    const top = await scroll.evaluate(el => (el.scrollTop = 430))
    const trigger = page.locator('.thread-header .avatar-wrap')
    const card = page.getByRole('dialog', { name: '头像资料' })
    expect(requests).toBe(0)
    await trigger.tap()
    await expect(card).toContainText('正在加载')
    await expect.poll(() => requests).toBe(1)
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await trigger.press('Enter')
    await expect(card).toContainText('暂时无法加载')
    await expect(card.locator('img')).toHaveAttribute('src', '/fallback/avatar.svg')
    const response = page.waitForResponse('**/api/public/users/9')
    release()
    await response
    await expect(card).not.toContainText('过期')
    await card.getByLabel('关闭资料').click()
    await trigger.tap()
    await expect(card).toContainText('林小满')
    await expect(card).toContainText('街式滑板')
    await expect(card).not.toContainText('不应出现')
    await expect(card.getByRole('link')).toHaveAttribute('href', '/users/9')
    await expect(card.getByRole('link')).toHaveAttribute('target', '_blank')
    await card.locator('img').evaluate(img => img.decode())
    await page.screenshot({ path: info.outputPath('contact.png') })
    await card.getByLabel('放大头像').tap()
    const zoom = card.getByLabel('缩小头像')
    await expect(zoom).toBeVisible()
    expect(await zoom.evaluate(button => {
      const box = button.getBoundingClientRect()
      const dialog = button.closest('dialog').getBoundingClientRect()
      return box.width > 250 && box.left >= Math.max(0, dialog.left) && box.right <= Math.min(innerWidth, dialog.right)
        && box.top >= Math.max(0, dialog.top) && box.bottom <= Math.min(innerHeight, dialog.bottom)
    })).toBe(true)
    await page.screenshot({ path: info.outputPath('zoom.png') })
    await page.keyboard.press('Escape')
    await expect(card.getByLabel('放大头像')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await expect(editor).toHaveValue('未发送的草稿')
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(top)
    expect(unexpected).toEqual([])
    await trigger.tap()
    await expect(card).toBeVisible()
    await page.evaluate(() => {
      localStorage.setItem('skate_token', 'other-fixture')
      window.dispatchEvent(new StorageEvent('storage', { key: 'skate_token' }))
    })
    await expect(card).toHaveCount(0)
  })
})

test('private photo sends smaller JPEG or exact original with a bounded thumbnail', async ({ page }, info) => {
  const { thread, history, unexpected } = await mockThread(page, { width: 390, height: 844 })
  const jpeg = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 3072
    canvas.height = 2048
    const ctx = canvas.getContext('2d')
    let seed = 42
    for (let y = 0; y < canvas.height; y += 5) {
      for (let x = 0; x < canvas.width; x += 5) {
        seed = (1664525 * seed + 1013904223) >>> 0
        ctx.fillStyle = '#' + (seed & 0xffffff).toString(16).padStart(6, '0')
        ctx.fillRect(x, y, 5, 5)
      }
    }
    return canvas.toDataURL('image/jpeg', 0.97).split(',')[1]
  }), 'base64')
  const uploads = []
  let confirm
  const pending = new Promise(resolve => { confirm = resolve })
  await page.route('**' + thread + '/send', async route => {
    const req = route.request()
    const data = await new Response(req.postDataBuffer(), { headers: {
      'Content-Type': req.headers()['content-type']
    } }).formData()
    const file = Buffer.from(await data.get('file').arrayBuffer())
    const thumb = data.has('thumbnail') && Buffer.from(await data.get('thumbnail').arrayBuffer())
    uploads.push({ file, thumb })
    if (uploads.length === 1) await pending
    const message = { ...history[59], messageId: 60 + uploads.length, messageType: 'image', hasThumbnail: !!thumb,
      attachment: { fileName: 'photo.jpg', contentType: 'image/jpeg', size: file.length } }
    history.push(message)
    return route.fulfill({ json: { code: 200, data: { message } } })
  })
  let thumbs = 0, originals = 0
  await page.route('**' + thread + '/messages/*/{thumbnail,attachment}', route => {
    expect(route.request().headers().authorization).toBe('Bearer mock-token')
    const [, id, type] = route.request().url().match(/messages\/(\d+)\/(thumbnail|attachment)$/)
    const small = type === 'thumbnail'
    if (small) thumbs++
    else originals++
    return route.fulfill({ contentType: 'image/jpeg', body: uploads[id - 61][small ? 'thumb' : 'file'] })
  })
  await page.goto('/messages')
  await page.locator('.conversation-item').click()
  const chat = page.locator('.message-scroll')
  const pic = page.locator('.thumbnail img').first()
  const send = async original => {
    await page.locator('.composer input[accept*=".jpg"]').setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: jpeg })
    const local = page.getByAltText('待发送图片')
    await expect(local).toBeVisible()
    const toggle = page.getByRole('checkbox', { name: '原图' })
    await expect(toggle).not.toBeChecked()
    if (original) await toggle.check()
    await expect(toggle).toBeInViewport({ ratio: 1 })
    if (original) await page.screenshot({ path: info.outputPath('original-option.png') })
    const src = await local.getAttribute('src')
    await page.locator('.composer .btn-primary').click()
    return src
  }
  // Fulfilling a Playwright route bypasses Chromium's network upload events.
  await page.evaluate(() => {
    const send = XMLHttpRequest.prototype.send
    XMLHttpRequest.prototype.send = function (body) {
      const result = send.call(this, body)
      if (body instanceof FormData) {
        this.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: 100, total: 100 }))
      }
      return result
    }
  })
  const src = await send(false)
  await expect.poll(() => uploads.length).toBe(1)
  await expect(page.getByAltText('本地图片')).toHaveAttribute('src', src)
  await expect(page.locator('.message-meta').last()).toContainText('发送中 99%')
  await page.screenshot({ path: info.outputPath('progress.png') })
  confirm()
  const width = el => el.naturalWidth
  await expect.poll(() => pic.evaluate(width)).toBe(480)
  expect(originals).toBe(0)
  await chat.evaluate(el => { el.scrollTop = 0 })
  await expect(pic).toHaveCount(0)
  await chat.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect.poll(() => pic.evaluate(width)).toBe(480)
  expect(thumbs).toBe(1)
  await pic.click()
  const viewer = page.getByRole('dialog', { name: '图片预览' })
  await expect.poll(() => viewer.locator('img').evaluate(width)).toBe(2048)
  expect(originals).toBe(1)
  await viewer.getByText('关闭').click()
  await send(true)
  await expect.poll(() => uploads.length).toBe(2)
  await expect(page.locator('.thumbnail img')).toHaveCount(2)
  expect(uploads[0].file.length).toBeLessThan(jpeg.length)
  expect(uploads[1].file.equals(jpeg)).toBe(true)
  for (const { file, thumb } of uploads) {
    expect(thumb.subarray(0, 3).toString('hex')).toBe('ffd8ff')
    expect(thumb.length).toBeLessThanOrEqual(262144)
    expect(thumb.length).toBeLessThan(file.length)
  }
  console.log('JPEG bytes', { original: jpeg.length, sent: uploads[0].file.length, thumbnail: uploads[0].thumb.length })
  const old = await pic.getAttribute('src')
  await page.goBack()
  await expect(page.locator('.conversation-item')).toBeVisible()
  expect(await page.evaluate(async url => fetch(url).then(() => false, () => true), old)).toBe(true)
  await page.locator('.conversation-item').click()
  await expect.poll(() => thumbs).toBe(4)
  await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = callback => callback(null) })
  await send(false)
  await expect.poll(() => uploads.length).toBe(3)
  expect(uploads[2].file.equals(jpeg)).toBe(true)
  expect(uploads[2].thumb).toBe(false)
  await expect.poll(() => originals).toBe(2)
  expect(unexpected).toEqual([])
})
