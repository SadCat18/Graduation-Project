import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MessagesPage from './MessagesPage.vue'
import { isGroupedWithPrevious, suggestStickersByText, FALLBACK_PACKS } from '../utils/messageRich'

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
    listenPrivateVoice: vi.fn(),
    sendPrivateMessage: vi.fn(),
    privateMessageContext: vi.fn(),
    privateQuickReplies: vi.fn(),
    privateProfileCard: vi.fn(),
    privateConversationSpark: vi.fn(),
    privateConversationSparkDetail: vi.fn(),
    starPrivateMessage: vi.fn(),
    updatePrivateSettings: vi.fn()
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

function conversationPage() {
  return { list: [conversation], total: 1, totalPages: 1 }
}

function messagePage(overrides = {}) {
  return {
    list: [initialMessage],
    nextBeforeMessageId: null,
    hasMore: false,
    ...overrides
  }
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

async function submitMessage(wrapper, content) {
  await wrapper.get('textarea').setValue(content)
  await wrapper.get('form.composer').trigger('submit')
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
    return this.classList.contains('message-scroll') || this.classList.contains('message-row')
      ? { top: 20, bottom: 220 } : { top: 0, bottom: 0 }
  })
  for (const fn of Object.values(api)) fn.mockReset()
  route.params.conversationId = '1'
  api.profile.mockResolvedValue({ userId: 7 })
  api.privateConversations.mockImplementation(async () => conversationPage())
  api.privateMessages.mockImplementation(async () => messagePage())
  api.readPrivateConversation.mockResolvedValue({})
  api.sendPrivateMessage.mockResolvedValue({
    messageId: 11,
    conversationId: 1,
    senderId: 7,
    receiverId: 9,
    content: '收到，七点见',
    createTime: '2026-07-15T12:01:00'
  })
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) if (wrapper.exists()) wrapper.unmount()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('Round 2 PM regression & Spark tests (adapted from Codex independent checks)', () => {
  it('late context must stay in source conversation', async () => {
    const w = await mountPage()
    let done
    api.privateMessageContext.mockImplementation(() => new Promise(r => { done = r }))
    const result = w.vm.jumpToMessage(4)
    await w.vm.selectConversation(2)
    done([{ ...initialMessage, messageId: 4, content: 'A_PRIVATE' }])
    await result
    expect(w.text()).not.toContain('A_PRIVATE')
  })

  it('batch retry must not send to another conversation', async () => {
    const w = await mountPage()
    api.sendPrivateMessage.mockRejectedValue(new Error('offline'))
    await submitMessage(w, 'a1')
    await flushPromises()
    await submitMessage(w, 'a2')
    await flushPromises()
    expect(w.findAll('.retry-link')).toHaveLength(2)
    let done
    api.sendPrivateMessage.mockImplementationOnce(() => new Promise(r => { done = r }))
    const retry = w.vm.retryAllFailed()
    await w.vm.selectConversation(2)
    done({ ...initialMessage, messageId: 17 })
    await retry
    expect(api.sendPrivateMessage.mock.calls.some(([id]) => id === 2)).toBe(false)
  })

  it('refresh retains text draft per account and conversation', async () => {
    localStorage.setItem('skate_token', 'tok-a')
    const w = await mountPage()
    await w.get('textarea').setValue('pending')
    w.unmount()
    const n = await mountPage()
    expect(n.get('textarea').element.value).toBe('pending')

    // Different account must NOT see tok-a's draft
    n.unmount()
    localStorage.setItem('skate_token', 'tok-b')
    const b = await mountPage()
    expect(b.get('textarea').element.value).toBe('')
  })

  it('same numeric id across roles is not grouped', () => {
    expect(isGroupedWithPrevious({ ...initialMessage, mine: true }, { ...initialMessage, mine: false })).toBe(false)
    expect(isGroupedWithPrevious({ ...initialMessage, senderRole: 'USER' }, { ...initialMessage, senderRole: 'ADMIN' })).toBe(false)
  })

  it('gap during offline then SSE must backfill without crossing gap for read receipt', async () => {
    const w = await mountPage()
    const arr = Array.from({ length: 32 }, (_, i) => ({ ...initialMessage, messageId: i + 11, content: 'new' + i }))
    api.privateMessages.mockImplementation(async (_, q) =>
      q.beforeMessageId
        ? messagePage({ list: [initialMessage, ...arr.slice(0, 2)] })
        : messagePage({ list: arr.slice(2), hasMore: true, nextBeforeMessageId: 13 })
    )
    api.readPrivateConversation.mockClear()
    w.vm.handleSseEvent({ detail: { name: 'message.created', payload: { conversationId: 1, message: arr.at(-1) } } })
    await flushPromises()
    // Before backfill completes, must NOT submit false read receipt at 42
    expect(api.readPrivateConversation).not.toHaveBeenCalled()

    await w.vm.pollForUpdates(false)
    await flushPromises()
    expect(w.vm.messages).toHaveLength(33)
    expect(api.readPrivateConversation).toHaveBeenCalledWith(1, { lastReadMessageId: 42 })
  })

  it('late profile card must not replace another contact', async () => {
    const w = await mountPage()
    let done
    api.privateProfileCard.mockImplementationOnce(() => new Promise(r => { done = r })).mockResolvedValue({ remark: 'B' })
    const pending = w.vm.openProfileDrawer()
    await w.vm.selectConversation(2)
    await w.vm.openProfileDrawer()
    done({ remark: 'A' })
    await pending
    expect(w.vm.profileCard.remark).toBe('B')
  })

  it('quick replies are isolated across login switch', async () => {
    localStorage.setItem('skate_token', 'first-user')
    api.privateQuickReplies.mockResolvedValueOnce([{ content: 'A_ONLY' }]).mockResolvedValue([])
    const w = await mountPage()
    expect(JSON.stringify(w.vm.quickReplies)).toContain('A_ONLY')
    localStorage.setItem('skate_token', 'switched')
    window.dispatchEvent(new StorageEvent('storage', { key: 'skate_token' }))
    await flushPromises()
    expect(JSON.stringify(w.vm.quickReplies)).not.toContain('A_ONLY')
  })

  it('converges keyword sticker suggestions to at most 3 and renders upgraded Spark detail', async () => {
    expect(suggestStickersByText('滑', FALLBACK_PACKS).length).toBeLessThanOrEqual(3)

    localStorage.setItem('skate_token', 'spark-user')
    api.privateConversationSpark.mockResolvedValue({ days: 7, todayState: 'THEIRS', throughDate: '2026-12-28', capped: false })
    api.privateConversationSparkDetail.mockResolvedValue({
      days: 7,
      todayState: 'THEIRS',
      throughDate: '2026-12-28',
      capped: false,
      tier: 'STREET_FLAME',
      tierName: '刷街烈焰',
      tierIcon: '⚡',
      tierColor: '#f97316',
      nextMilestoneDays: 14,
      daysToNextMilestone: 7,
      progressPercent: 50,
      longestStreak: 12,
      totalActiveDays: 18,
      hoursRemainingToday: 5,
      last7Days: Array.from({ length: 7 }, (_, i) => ({
        date: `2026-12-2${i + 2}`, weekday: '周' + (i + 1), lit: i < 6, mine: i < 6, theirs: true, today: i === 6
      })),
      quickIgnitePrompts: ['🔥 今日续火花！']
    })
    const w = await mountPage()
    await w.get('.thread-spark').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('刷街烈焰')
    expect(w.text()).toContain('距离今日火花熄灭约剩')
    expect(w.text()).toContain('历史最长：12 天')
    expect(w.text()).toContain('一键续火花')
  })
})
