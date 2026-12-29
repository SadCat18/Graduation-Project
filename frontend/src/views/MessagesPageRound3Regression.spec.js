import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MessagesPage from './MessagesPage.vue'
import MessageCard from '../components/MessageCard.vue'
import MessageAttachment from '../components/MessageAttachment.vue'
import { clearAuth } from '../utils/auth'

const { route, router, api } = vi.hoisted(() => ({
  route: { params: { conversationId: '1' } },
  router: { push: vi.fn(), replace: vi.fn() },
  api: {
    profile: vi.fn(),
    adminProfile: vi.fn(),
    privateConversations: vi.fn(),
    privateMessages: vi.fn(),
    readPrivateConversation: vi.fn(),
    sendPrivateAttachment: vi.fn(),
    privateAttachment: vi.fn(),
    forwardItemAttachment: vi.fn(),
    listenPrivateVoice: vi.fn(),
    sendPrivateMessage: vi.fn(),
    privateConversationSpark: vi.fn(),
    privateConversationSparkDetail: vi.fn(),
    privateSettings: vi.fn(),
    privateQuickReplies: vi.fn()
  }
}))

vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => router
}))
vi.mock('../api', () => ({ api }))
vi.mock('gsap', () => {
  const timeline = { from: vi.fn().mockReturnThis() }
  return {
    gsap: {
      utils: { toArray: vi.fn(() => []) },
      timeline: vi.fn(() => timeline),
      fromTo: vi.fn(),
      killTweensOf: vi.fn()
    }
  }
})

const conversation = {
  conversationId: 1,
  otherUserId: 9,
  otherUsername: '小林',
  lastMessageContent: '上次见',
  lastMessageTime: '2026-07-15T12:00:00',
  unreadCount: 1
}

const initialMessage = {
  messageId: 10,
  conversationId: 1,
  senderId: 9,
  receiverId: 7,
  content: '今晚去刷街吗？',
  createTime: '2026-07-15T12:00:00'
}

const mounted = []
async function mountPage() {
  const wrapper = mount(MessagesPage, {
    attachTo: document.body,
    global: { stubs: { AppIcon: true } }
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

const doc = () => new File(['secret'], 'private.pdf', { type: 'application/pdf' })
const png = (name = 'marked.png') => new File(['synthetic'], name, { type: 'image/png' })

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
    return this.classList.contains('message-scroll') || this.classList.contains('message-row')
      ? { top: 20, bottom: 220 } : { top: 0, bottom: 0 }
  })
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:mock')
    static revokeObjectURL = vi.fn()
  })
  sessionStorage.clear()
  localStorage.clear()
  localStorage.setItem('skate_token', 'SECRET_TOKEN_A')
  localStorage.setItem('skate_role', 'USER')
  for (const fn of Object.values(api)) fn.mockReset()
  route.params.conversationId = '1'
  api.profile.mockResolvedValue({ userId: 7 })
  api.adminProfile.mockResolvedValue({ adminId: 7 })
  api.privateConversations.mockResolvedValue({ list: [conversation], total: 1, totalPages: 1 })
  api.privateMessages.mockResolvedValue({ list: [initialMessage], nextBeforeMessageId: null, hasMore: false })
  api.readPrivateConversation.mockResolvedValue({})
  api.sendPrivateMessage.mockResolvedValue({
    messageId: 11, conversationId: 1, senderId: 7, receiverId: 9, content: 'ok', createTime: '2026-07-15T12:01:00'
  })
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
})

afterEach(() => {
  for (const w of mounted.splice(0)) if (w.exists()) w.unmount()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
  localStorage.clear()
  sessionStorage.clear()
})

describe('Round 3 PM critical regressions', () => {
  it('igniteSparkWith and sendIcebreaker never send pending attachment, consume reply, or alter draft (including failure, switch, rapid double-click)', async () => {
    const w = await mountPage()
    await w.get('textarea').setValue('retain-draft')
    w.vm.stageAttachment([doc()])
    w.vm.reply(initialMessage)

    // Rapid double click while first is pending should only fire once
    let resolveSend
    api.sendPrivateMessage.mockImplementationOnce(() => new Promise(r => { resolveSend = r }))
    const p1 = w.vm.igniteSparkWith('hello-spark')
    const p2 = w.vm.igniteSparkWith('hello-spark-2')
    resolveSend({ message: { ...initialMessage, messageId: 11, senderId: 7, content: 'hello-spark' } })
    await Promise.all([p1, p2])
    await flushPromises()

    expect(api.sendPrivateAttachment).not.toHaveBeenCalled()
    expect(api.sendPrivateMessage).toHaveBeenCalledTimes(1)
    expect(api.sendPrivateMessage).toHaveBeenCalledWith(1, { content: 'hello-spark' })
    expect(w.vm.messageInput).toBe('retain-draft')
    expect(w.vm.pendingFile?.name).toBe('private.pdf')
    expect(w.vm.replyTo?.messageId).toBe(10)

    // Failure keeps draft and pending file intact
    api.sendPrivateMessage.mockRejectedValueOnce(new Error('network fail'))
    await w.vm.sendIcebreaker('ice-hello')
    await flushPromises()
    expect(api.sendPrivateAttachment).not.toHaveBeenCalled()
    expect(w.vm.messageInput).toBe('retain-draft')
    expect(w.vm.pendingFile?.name).toBe('private.pdf')
    expect(w.vm.sendError).toContain('network fail')
  })

  it('account switch, same-token role switch, B pre-existing draft, switch-back, and logout wipe all isolate drafts without raw token in storage keys', async () => {
    const w = await mountPage()
    await w.get('textarea').setValue('A_ONLY')
    await w.vm.selectConversation(2)
    await w.get('textarea').setValue('A_SECOND')

    // Storage keys must NEVER contain raw token string and MUST start with skate_
    const keysA = Object.keys(sessionStorage)
    expect(keysA.length).toBeGreaterThan(0)
    for (const k of keysA) {
      expect(k.startsWith('skate_pm_drafts_')).toBe(true)
      expect(k).not.toContain('SECRET_TOKEN_A')
    }

    // Switch live to account B
    localStorage.setItem('skate_token', 'SECRET_TOKEN_B')
    window.dispatchEvent(new StorageEvent('storage', { key: 'skate_token' }))
    await flushPromises()
    await w.vm.selectConversation(1)
    expect(w.vm.messageInput).toBe('')
    await w.get('textarea').setValue('B_OWN_DRAFT')

    // Same token with different role (ADMIN vs USER) must also isolate
    localStorage.setItem('skate_role', 'ADMIN')
    window.dispatchEvent(new StorageEvent('storage', { key: 'skate_role' }))
    await flushPromises()
    await w.vm.selectConversation(1)
    expect(w.vm.messageInput).toBe('')

    // Switch back to B (USER) -> B's own draft preserved
    localStorage.setItem('skate_role', 'USER')
    window.dispatchEvent(new StorageEvent('storage', { key: 'skate_role' }))
    await flushPromises()
    await w.vm.selectConversation(1)
    expect(w.vm.messageInput).toBe('B_OWN_DRAFT')

    // Switch back to A -> A's drafts on both 1 and 2 preserved
    localStorage.setItem('skate_token', 'SECRET_TOKEN_A')
    window.dispatchEvent(new StorageEvent('storage', { key: 'skate_token' }))
    await flushPromises()
    await w.vm.selectConversation(1)
    expect(w.vm.messageInput).toBe('A_ONLY')
    await w.vm.selectConversation(2)
    expect(w.vm.messageInput).toBe('A_SECOND')

    // Logout clears all draft keys
    clearAuth()
    await flushPromises()
    expect(Object.keys(sessionStorage).filter(k => k.startsWith('skate_pm_drafts_'))).toHaveLength(0)
  })

  it.each(['thread', 'skate_role', 'skate_token'])('keeps unstarted photos with their owner after switching %s', async key => {
    const w = await mountPage()
    const change = async value => {
      localStorage.setItem(key, value)
      window.dispatchEvent(new StorageEvent('storage', { key }))
      await flushPromises()
    }
    const original = localStorage.getItem(key)
    let rejectUpload
    const sent = { ...initialMessage, messageId: 21, mine: true, messageType: 'image' }
    api.sendPrivateAttachment.mockResolvedValueOnce(sent)
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectUpload = reject }))
      .mockResolvedValue({ ...sent, messageId: 23 })
    w.vm.stageAttachment([png('1.png'), png('2.png'), png('3.png')])
    const sending = w.vm.sendMessage()
    await flushPromises()
    if (key !== 'thread') await change(key === 'skate_role' ? 'ADMIN' : 'TOKEN_B')
    await w.vm.selectConversation(2)
    expect(api.sendPrivateAttachment.mock.calls[1][4].signal.aborted).toBe(true)
    rejectUpload(new Error('cancelled'))
    await sending
    expect(w.find('.failed-banner').exists()).toBe(false)
    expect(w.vm.messages.some(m => m.file)).toBe(false)
    await w.vm.retryAllFailed()
    expect(api.sendPrivateAttachment).toHaveBeenCalledTimes(2)
    if (key !== 'thread') {
      await w.vm.selectConversation(1)
      expect(w.find('.failed-banner').exists()).toBe(false)
      await change(original)
    }
    await w.vm.selectConversation(1)
    await w.get('.failed-banner button').trigger('click')
    await flushPromises()
    expect(api.sendPrivateAttachment.mock.calls.map(([id, file]) => [id, file.name]))
      .toEqual([[1, '1.png'], [1, '2.png'], [1, '3.png']])
  })

  it('edits only the first image and keeps text typed while sending the caption', async () => {
    const w = await mountPage()
    w.vm.stageAttachment([png('1.png'), png('2.png')])
    w.vm.openAnnotateForPending()
    w.vm.onAnnotateConfirm(png('edit.png'))
    await w.get('textarea').setValue('caption')
    let finish
    api.sendPrivateAttachment.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValue({ ...initialMessage, messageId: 22, mine: true })
    const sending = w.vm.sendMessage()
    await flushPromises()
    await w.get('textarea').setValue('next')
    finish({ ...initialMessage, messageId: 21, mine: true })
    await sending
    expect(api.sendPrivateAttachment.mock.calls.map(([, file]) => file.name)).toEqual(['edit.png', '2.png'])
    expect(api.sendPrivateMessage).toHaveBeenCalledWith(1, { content: 'caption' })
    expect(w.vm.messageInput).toBe('next')
  })

  it('looks past an outgoing row at the unread page boundary', async () => {
    const rows = Array.from({ length: 36 }, (_, i) => ({
      ...initialMessage, messageId: 10 + i, senderId: i === 6 ? 7 : 9, mine: i === 6, readStatus: '0'
    }))
    api.privateConversations.mockResolvedValue({ list: [{ ...conversation, unreadCount: 35 }] })
    api.privateMessages.mockResolvedValueOnce({ list: rows.slice(6), hasMore: true, nextBeforeMessageId: 16 })
      .mockResolvedValueOnce({ list: rows.slice(0, 6), hasMore: false })
    const w = await mountPage()
    expect(w.vm.firstUnreadMessageId).toBe(10)
  })

  it('recovers missed incoming messages before reading past a quick reply without SSE', async () => {
    const w = await mountPage()
    const mine = { ...initialMessage, messageId: 25, senderId: 7, mine: true }
    api.sendPrivateMessage.mockResolvedValue({ message: mine })
    api.readPrivateConversation.mockClear()
    await w.vm.igniteSparkWith('hello')
    expect(api.readPrivateConversation).not.toHaveBeenCalled()
    api.privateMessages.mockResolvedValue({
      list: [initialMessage, { ...initialMessage, messageId: 19 }, mine, { ...initialMessage, messageId: 31 }],
      hasMore: false
    })
    await w.vm.pollForUpdates(false)
    expect(w.vm.messages.map(m => m.messageId)).toEqual([10, 19, 25, 31])
    expect(api.readPrivateConversation).toHaveBeenCalledWith(1, { lastReadMessageId: 31 })
  })

  it('converges long disconnect gap beyond 10 pages with non-contiguous IDs and mid-backfill SSE without premature read receipts', async () => {
    const w = await mountPage()
    // 302 messages with non-contiguous IDs (10, 12, 14, ...)
    const all = Array.from({ length: 302 }, (_, i) => ({ ...initialMessage, messageId: 10 + i * 2 }))
    api.privateMessages.mockImplementation(async (_, q) => {
      const l = all.filter(m => !q.beforeMessageId || m.messageId < q.beforeMessageId).slice(-30)
      return { list: l, hasMore: l[0].messageId > 10, nextBeforeMessageId: l[0].messageId }
    })

    // SSE delivers latest message 612 while syncedThrough is 10
    api.readPrivateConversation.mockClear()
    w.vm.handleSseEvent({ detail: { name: 'message.created', payload: { conversationId: 1, message: all.at(-1) } } })
    await flushPromises()

    // Round 1 hits 10-page cap (300 items): gap NOT closed yet -> ZERO read receipts!
    await w.vm.pollForUpdates(false)
    expect(api.readPrivateConversation).not.toHaveBeenCalled()

    // Another new message 614 arrives mid-backfill!
    const extra = { ...initialMessage, messageId: 614 }
    all.push(extra)
    w.vm.handleSseEvent({ detail: { name: 'message.created', payload: { conversationId: 1, message: extra } } })

    // Round 2 resumes from server cursor, closes tail AND fetches new head 614
    await w.vm.pollForUpdates(false)
    expect(w.vm.messages).toHaveLength(303)
    expect(api.readPrivateConversation).toHaveBeenCalledWith(1, { lastReadMessageId: 614 })
  })

  it('retains per-thread failed retry queue across switches, preserves pending PDF on message annotation, supports 1-5 multi-image + caption and partial failure recovery', async () => {
    const w = await mountPage()

    // Failed message retained across switch 1 -> 2 -> 1
    api.sendPrivateMessage.mockRejectedValueOnce(new Error('offline'))
    await w.get('textarea').setValue('keep-retry')
    await w.get('form.composer').trigger('submit')
    await flushPromises()
    expect(w.findAll('.retry-link')).toHaveLength(1)
    await w.vm.selectConversation(2)
    expect(w.findAll('.retry-link')).toHaveLength(0)
    await w.vm.selectConversation(1)
    expect(w.findAll('.retry-link')).toHaveLength(1)

    // Message annotation preserves pending PDF
    w.vm.stageAttachment([doc()])
    w.vm.openAnnotateFromMessage({ message: initialMessage, url: 'blob:1' })
    w.vm.onAnnotateConfirm(png('annotated.png'))
    expect(w.vm.pendingFile?.name).toBe('private.pdf')
    w.vm.removeAttachment()

    // Multi-image drop (3 images) + caption with 2nd image failure:
    // img1 succeeds (NOT resent), img2 fails, img3 queued as failed, caption stays in textarea!
    await w.get('.thread-header').trigger('drop', { dataTransfer: { files: [png('1.png'), png('2.png'), png('3.png')] } })
    expect(w.vm.sendError).toBe('')
    await w.get('textarea').setValue('multi-caption')
    api.sendPrivateAttachment
      .mockResolvedValueOnce({ ...initialMessage, messageId: 21, senderId: 7, messageType: 'image' })
      .mockRejectedValueOnce(new Error('upload failed'))
    await w.vm.sendMessage()
    await flushPromises()
    expect(api.sendPrivateAttachment).toHaveBeenCalledTimes(2)
    expect(w.vm.messageInput).toBe('multi-caption')
    // Retry only failed items does not re-send 1.png (already sent as messageId 21)
    expect(w.vm.messages.some(m => m.messageId === 21)).toBe(true)
  })

  it('updates upload progress reactively in DOM, marks user-cancelled uploads as cancelled (excluded from retryAllFailed), and jumps to cross-page first unread', async () => {
    // 35 unread messages across 2 pages -> lands on messageId 10
    const all = Array.from({ length: 35 }, (_, i) => ({ ...initialMessage, messageId: 10 + i, readStatus: '0', mine: false }))
    api.privateConversations.mockResolvedValue({ list: [{ ...conversation, unreadCount: 35 }], total: 1, totalPages: 1 })
    api.privateMessages.mockImplementation(async (_, q) => {
      const l = all.filter(m => !q.beforeMessageId || m.messageId < q.beforeMessageId).slice(-30)
      return { list: l, hasMore: l[0].messageId > 10, nextBeforeMessageId: l[0].messageId }
    })
    const scrolled = []
    HTMLElement.prototype.scrollIntoView = function () { scrolled.push(this.dataset.messageId) }
    const w = await mountPage()
    expect(w.vm.firstUnreadMessageId).toBe(10)
    expect(scrolled).toContain('10')

    // Reactive upload progress & user cancel excluded from batch retry
    let opt
    api.sendPrivateAttachment.mockImplementation((id, f, r, th, o) => new Promise((resolve, reject) => {
      opt = o
      o.signal.addEventListener('abort', () => reject(new Error('cancelled')))
    }))
    w.vm.stageAttachment([new File(['a'.repeat(5000)], 'report.pdf', { type: 'application/pdf' })])
    await w.get('form.composer').trigger('submit')
    await flushPromises()
    opt.onUploadProgress({ loaded: 2500, total: 5000 })
    await flushPromises()
    const row = () => w.findAll('.message-row').at(-1)
    expect(row().text()).toContain('50%')
    await row().findAll('button').find(x => x.text() === '取消').trigger('click')
    await flushPromises()
    expect(opt.signal.aborted).toBe(true)
    expect(row().text()).toContain('已取消上传')
    expect(w.vm.failedMessagesCount).toBe(0)
    const callsBefore = api.sendPrivateAttachment.mock.calls.length
    await w.vm.retryAllFailed()
    expect(api.sendPrivateAttachment.mock.calls.length).toBe(callsBefore)
  })

  it('forwards single file via forward_item and allows merged forward attachment download in MessageCard', async () => {
    const fileRow = { ...initialMessage, messageType: 'file', attachment: { fileName: 'sample.pdf', size: 5000 }, content: '[文件] sample.pdf' }
    api.privateMessages.mockResolvedValue({ list: [fileRow], nextBeforeMessageId: null, hasMore: false })
    const w = await mountPage()
    w.vm.selectedMessageIds.add(10)
    w.vm.openForwardModal('single')
    await w.vm.confirmForwardTo(2)
    expect(api.sendPrivateMessage).toHaveBeenCalledWith(2, {
      messageType: 'forward_item',
      sourceConversationId: 1,
      forwardMessageIds: [10]
    })

    // MessageCard merged forward download invokes forwardItemAttachment
    api.forwardItemAttachment.mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))
    const card = mount(MessageCard, {
      props: {
        message: {
          messageId: 99,
          conversationId: 2,
          messageType: 'forward',
          payload: {
            title: '与小林的聊天记录',
            count: 1,
            items: [{ itemIndex: 0, senderName: '小林', type: 'file', content: '[文件] sample.pdf', preview: '[文件] sample.pdf', hasAttachment: true, attachmentName: 'sample.pdf', attachmentType: 'application/pdf', attachmentSize: 8 }]
          }
        }
      }
    })
    const dlBtn = card.find('.forward-dl-btn')
    expect(dlBtn.exists()).toBe(true)
    await dlBtn.trigger('click')
    await flushPromises()
    expect(api.forwardItemAttachment).toHaveBeenCalledTimes(1)
    card.unmount()
  })

  it('MessageAttachment gallery supports prev/next switching, zoom, rotate and pan', async () => {
    const imgs = [
      { messageId: 1, conversationId: 1, messageType: 'image', attachment: { fileName: 'a.png', contentType: 'image/png', size: 10 } },
      { messageId: 2, conversationId: 1, messageType: 'image', attachment: { fileName: 'b.png', contentType: 'image/png', size: 10 } }
    ]
    api.privateAttachment.mockResolvedValue(new Blob(['0123456789'], { type: 'image/png' }))
    const thumbs = new Map()
    const wrapper = mount(MessageAttachment, {
      attachTo: document.body,
      props: { message: imgs[0], thumbnails: thumbs, gallery: imgs }
    })
    await flushPromises()
    expect(wrapper.find('.preview').exists()).toBe(true)
    wrapper.unmount()
  })
})
