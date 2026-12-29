import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { voiceFile, useMessageVoice } from '../utils/messageVoice'
import MessagesPage from './MessagesPage.vue'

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
    sendPrivateMessage: vi.fn()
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
    global: {
      stubs: {
        AppIcon: true
      }
    }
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
  // jsdom has no layout. Chromium separately checks actual row geometry at XHR dispatch.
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

describe('MessagesPage runtime behavior', () => {
  it('applies the recipient read cursor only to earlier outgoing messages without another read request', async () => {
    const own = { ...initialMessage, messageId: 11, senderId: 7, receiverId: 9, content: '我的消息', readStatus: '0' }
    const older = { ...own, messageId: 9, content: '更早的消息' }
    const newer = { ...own, messageId: 12, content: '尚未阅读' }
    const received = { ...initialMessage, messageId: 13, readStatus: '1' }
    api.privateMessages.mockResolvedValueOnce(messagePage({ list: [older, own, newer, received] }))
    const wrapper = await mountPage()
    const receipts = () => wrapper.findAll('.message-row.mine .message-meta em').map(item => item.text())
    expect(receipts()).toEqual(['已发送', '已发送', '已发送'])
    api.privateMessages.mockResolvedValue(messagePage({ list: [{ ...own, readStatus: '1' }, newer, received] }))
    await wrapper.vm.pollForUpdates()
    await flushPromises()
    expect(receipts()).toEqual(['已读', '已读', '已发送'])
    expect(wrapper.find('.message-row:not(.mine) .message-meta em').exists()).toBe(false)
    expect(api.readPrivateConversation).toHaveBeenCalledTimes(1)
  })

  it('loads the selected conversation and marks the latest visible message read', async () => {
    const wrapper = await mountPage()

    expect(api.profile).toHaveBeenCalledOnce()
    expect(api.privateConversations).toHaveBeenCalledWith({
      page: 1,
      size: 20,
      keyword: '',
      unreadOnly: false
    })
    expect(api.privateMessages).toHaveBeenCalledWith(1, { size: 30 })
    expect(api.readPrivateConversation).toHaveBeenCalledWith(1, { lastReadMessageId: 10 })
    expect(wrapper.text()).toContain('今晚去刷街吗？')

    wrapper.unmount()
  })

  it('prepends older messages using the server cursor', async () => {
    api.privateMessages.mockImplementation(async (_conversationId, params) => {
      if (params.beforeMessageId === 10) {
        return messagePage({
          list: [{ ...initialMessage, messageId: 5, content: '这是更早的消息' }],
          nextBeforeMessageId: null,
          hasMore: false
        })
      }
      return messagePage({ nextBeforeMessageId: 10, hasMore: true })
    })
    const wrapper = await mountPage()

    await wrapper.get('button.load-older').trigger('click')
    await flushPromises()

    expect(api.privateMessages).toHaveBeenCalledWith(1, { beforeMessageId: 10, size: 30 })
    expect(wrapper.findAll('.message-bubble p').map(node => node.text())).toEqual([
      '这是更早的消息',
      '今晚去刷街吗？'
    ])

    wrapper.unmount()
  })

  it('renders an optimistic message before the send request completes', async () => {
    let resolveSend
    api.sendPrivateMessage.mockReturnValue(new Promise(resolve => {
      resolveSend = resolve
    }))
    const wrapper = await mountPage()

    await submitMessage(wrapper, '收到，七点见')

    expect(wrapper.text()).toContain('收到，七点见')
    expect(wrapper.text()).toContain('发送中')
    const pending = wrapper.get('.message-row.mine')
    expect(pending.classes()).not.toContain('highlighted')
    expect(pending.find('.reaction-picker').exists()).toBe(false)
    await pending.get('.message-bubble').trigger('contextmenu')
    expect(document.body.querySelector('.bubble-context-menu')).toBeNull()
    expect(api.sendPrivateMessage).toHaveBeenCalledWith(1, { content: '收到，七点见' })

    resolveSend({
      messageId: 11,
      conversationId: 1,
      senderId: 7,
      receiverId: 9,
      content: '收到，七点见',
      createTime: '2026-07-15T12:01:00'
    })
    await flushPromises()

    expect(wrapper.text()).not.toContain('发送中')
    wrapper.unmount()
  })

  it('shows a failed delivery and retries the same optimistic message', async () => {
    api.sendPrivateMessage
      .mockRejectedValueOnce(new Error('网络暂不可用'))
      .mockResolvedValueOnce({
        messageId: 12,
        conversationId: 1,
        senderId: 7,
        receiverId: 9,
        content: '再试一次',
        createTime: '2026-07-15T12:02:00'
      })
    const wrapper = await mountPage()

    await submitMessage(wrapper, '再试一次')
    await flushPromises()

    expect(wrapper.text()).toContain('发送失败')
    expect(wrapper.text()).toContain('网络暂不可用')

    await wrapper.get('button.retry-link').trigger('click')
    await flushPromises()

    expect(api.sendPrivateMessage).toHaveBeenCalledTimes(2)
    expect(wrapper.find('button.retry-link').exists()).toBe(false)
    expect(wrapper.findAll('.message-bubble p').filter(node => node.text() === '再试一次')).toHaveLength(1)

    wrapper.unmount()
  })

  it('stops polling while the page is hidden and restarts when visible', async () => {
    vi.useFakeTimers()
    const wrapper = await mountPage()
    expect(vi.getTimerCount()).toBe(1)

    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(vi.getTimerCount()).toBe(0)

    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(vi.getTimerCount()).toBe(1)

    wrapper.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

function deferred() {
  let resolve, reject
  const promise = new Promise((yes,no) => { resolve=yes; reject=no })
  return {promise,resolve,reject}
}
const secondConversation = {...conversation,conversationId:2,otherUserId:8,otherUsername:'小周'}
const secondMessage = {...initialMessage,messageId:20,conversationId:2,senderId:8,content:'B新线程'}
function twoConversations() { return {list:[conversation,secondConversation],total:2,totalPages:1} }
async function selectB(wrapper) { await wrapper.findAll('button.conversation-item')[1].trigger('click'); await flushPromises() }
function bPage() { return messagePage({list:[secondMessage],nextBeforeMessageId:20,hasMore:true}) }

describe('SYNTHETIC messages remediation; mocked APIs do not prove server acceptance', () => {
  it('retries failed page 2, commits success before page 3, and deduplicates overlap', async () => {
    route.params.conversationId = undefined
    const pages=[]; let attempts=0
    api.privateConversations.mockImplementation(async ({page}) => {
      pages.push(page)
      if(page===2 && ++attempts===1) throw new Error('第二页暂不可用')
      return {list:page===1?[conversation]:page===2?[conversation,secondConversation]:[{...conversation,conversationId:3,otherUsername:'第三页'}],total:3,totalPages:3}
    })
    const wrapper=await mountPage()
    await wrapper.get('button.load-more').trigger('click'); await flushPromises()
    expect(wrapper.text()).toContain('第二页暂不可用'); expect(wrapper.get('button.load-more').attributes('disabled')).toBeUndefined()
    await wrapper.get('button.load-more').trigger('click'); await flushPromises()
    expect(wrapper.findAll('.conversation-item')).toHaveLength(2)
    await wrapper.get('button.load-more').trigger('click'); await flushPromises()
    expect(pages).toEqual([1,2,2,3]); expect(wrapper.findAll('.conversation-item')).toHaveLength(3)
  })

  it('late A success cannot replace B messages/cursor, mark A read, or refresh B list', async () => {
    const a=deferred(); api.privateConversations.mockResolvedValue(twoConversations())
    api.privateMessages.mockImplementation(id=>id===1?a.promise:Promise.resolve(bPage()))
    const wrapper=await mountPage(); await selectB(wrapper)
    const calls=api.privateConversations.mock.calls.length
    a.resolve(messagePage({nextBeforeMessageId:10,hasMore:true})); await flushPromises()
    expect(wrapper.get('.thread-identity h2').text()).toBe('小周')
    expect(wrapper.text()).toContain('B新线程'); expect(wrapper.text()).not.toContain(initialMessage.content)
    expect(wrapper.vm.nextBeforeMessageId).toBe(20)
    expect(api.privateConversations).toHaveBeenCalledTimes(calls)
    expect(api.readPrivateConversation.mock.calls).toEqual([[2,{lastReadMessageId:20}]])
  })

  it('late A failure/finally cannot set B error or clear B loading', async () => {
    const a=deferred(), b=deferred(); api.privateConversations.mockResolvedValue(twoConversations())
    api.privateMessages.mockImplementation(id=>id===1?a.promise:b.promise)
    const wrapper=await mountPage(); await selectB(wrapper)
    a.reject(new Error('过期A失败')); await flushPromises()
    expect(wrapper.vm.loadingMessages).toBe(true); expect(wrapper.text()).not.toContain('过期A失败')
    b.resolve(bPage()); await flushPromises()
    expect(wrapper.text()).toContain('B新线程'); expect(wrapper.vm.loadingMessages).toBe(false)
  })

  it('a read receipt already dispatched for A cannot trigger a later refresh/scroll against B', async () => {
    const readA=deferred(); api.privateConversations.mockResolvedValue(twoConversations())
    api.privateMessages.mockImplementation(async id=>id===1?messagePage():bPage())
    api.readPrivateConversation.mockImplementation(id=>id===1?readA.promise:Promise.resolve({}))
    const wrapper=await mountPage(); await selectB(wrapper)
    const calls=api.privateConversations.mock.calls.length
    readA.resolve({}); await flushPromises()
    expect(api.privateConversations).toHaveBeenCalledTimes(calls)
    expect(wrapper.get('.thread-identity h2').text()).toBe('小周'); expect(wrapper.vm.nextBeforeMessageId).toBe(20)
    expect(api.readPrivateConversation.mock.calls).toEqual([[1,{lastReadMessageId:10}],[2,{lastReadMessageId:20}]])
  })

  it('late A list refresh is discarded after B is selected', async () => {
    const listA=deferred(); let count=0
    api.privateConversations.mockImplementation(()=>++count===2?listA.promise:Promise.resolve(twoConversations()))
    api.privateMessages.mockImplementation(async id=>id===1?messagePage():bPage())
    const wrapper=await mountPage(); await selectB(wrapper)
    listA.resolve({list:[conversation],total:1,totalPages:1}); await flushPromises()
    expect(wrapper.get('.thread-identity h2').text()).toBe('小周')
    expect(wrapper.findAll('.conversation-item')).toHaveLength(2); expect(wrapper.text()).toContain('B新线程')
  })

  it.each(['resolve','reject'])('late older A %s cannot merge into B or clear B older lock', async outcome => {
    const oldA=deferred(), oldB=deferred(); api.privateConversations.mockResolvedValue(twoConversations())
    api.privateMessages.mockImplementation((id,params)=>params.beforeMessageId
      ? (id===1?oldA.promise:oldB.promise)
      : Promise.resolve(id===1?messagePage({nextBeforeMessageId:10,hasMore:true}):bPage()))
    const wrapper=await mountPage(); await wrapper.get('button.load-older').trigger('click')
    await selectB(wrapper); await wrapper.get('button.load-older').trigger('click')
    oldA[outcome](outcome==='resolve'?messagePage({list:[{...initialMessage,content:'过期A旧消息'}]}):new Error('过期A旧消息失败'))
    await flushPromises()
    expect(wrapper.vm.loadingMoreMessages).toBe(true); expect(wrapper.vm.nextBeforeMessageId).toBe(20)
    expect(wrapper.text()).not.toContain('过期A')
    oldB.resolve(messagePage({list:[{...secondMessage,messageId:15,content:'B更早消息'}]})); await flushPromises()
    expect(wrapper.text()).toContain('B更早消息'); expect(wrapper.vm.loadingMoreMessages).toBe(false)
  })

  it.each(['resolve','reject'])('late send A %s cannot alter B sending/error or refresh its list', async outcome => {
    const sendA=deferred(), sendB=deferred(); api.privateConversations.mockResolvedValue(twoConversations())
    api.privateMessages.mockImplementation(async id=>id===1?messagePage():bPage())
    api.sendPrivateMessage.mockImplementation(id=>id===1?sendA.promise:sendB.promise)
    const wrapper=await mountPage(); await submitMessage(wrapper,'A待发送')
    await selectB(wrapper); await submitMessage(wrapper,'B待发送')
    const calls=api.privateConversations.mock.calls.length
    sendA[outcome](outcome==='resolve'?{...initialMessage,messageId:30,content:'A待发送'}:new Error('过期A发送失败'))
    await flushPromises()
    expect(wrapper.vm.sendingMessage).toBe(true); expect(wrapper.text()).not.toContain('A待发送'); expect(wrapper.text()).not.toContain('过期A发送失败')
    expect(api.privateConversations).toHaveBeenCalledTimes(calls)
    sendB.resolve({...secondMessage,messageId:31,content:'B待发送'}); await flushPromises()
    expect(wrapper.vm.sendingMessage).toBe(false); expect(wrapper.text()).toContain('B待发送')
  })

  it.each(['resolve','reject'])('late poll A %s cannot merge/mark B or emit stale warnings', async outcome => {
    const pollA=deferred(); api.privateConversations.mockResolvedValue(twoConversations())
    api.privateMessages.mockImplementation(async id=>id===1?messagePage():bPage())
    const wrapper=await mountPage(), warn=vi.spyOn(console,'warn').mockImplementation(()=>{})
    api.privateMessages.mockImplementation(id=>id===1?pollA.promise:Promise.resolve(bPage()))
    const pending=wrapper.vm.pollForUpdates(); await flushPromises(); await selectB(wrapper)
    const reads=api.readPrivateConversation.mock.calls.length, lists=api.privateConversations.mock.calls.length
    pollA[outcome](outcome==='resolve'?messagePage({list:[{...initialMessage,messageId:99,content:'过期A轮询'}]}):new Error('过期A轮询失败'))
    await pending; await flushPromises()
    expect(wrapper.text()).not.toContain('过期A'); expect(wrapper.text()).toContain('B新线程')
    expect(api.readPrivateConversation).toHaveBeenCalledTimes(reads); expect(api.privateConversations).toHaveBeenCalledTimes(lists)
    expect(warn).not.toHaveBeenCalled()
  })

  it('warns once per continuous polling failure and resets after recovery; manual refresh still reports errors', async () => {
    const wrapper=await mountPage(), warn=vi.spyOn(console,'warn').mockImplementation(()=>{})
    api.privateConversations.mockRejectedValue(new Error('SECRET_TOKEN PRIVATE_MESSAGE USER_DETAILS'))
    await wrapper.vm.pollForUpdates(); await wrapper.vm.pollForUpdates(); await wrapper.vm.pollForUpdates()
    expect(warn.mock.calls).toEqual([['[Messages] 轮询失败，将在下一周期重试。']])
    expect(wrapper.text()).not.toContain('SECRET_TOKEN')
    api.privateConversations.mockResolvedValue(conversationPage()); await wrapper.vm.pollForUpdates()
    api.privateConversations.mockRejectedValue(new Error('SECRET_TOKEN')); await wrapper.vm.pollForUpdates()
    expect(warn).toHaveBeenCalledTimes(2)
    api.privateMessages.mockRejectedValue(new Error('手动刷新失败'))
    await wrapper.get('[aria-label="刷新当前对话"]').trigger('click'); await flushPromises()
    expect(wrapper.text()).toContain('手动刷新失败'); expect(warn).toHaveBeenCalledTimes(2)
  })

  it('unmount invalidates a pending initial thread and never starts a late polling timer', async () => {
    vi.useFakeTimers(); const a=deferred(); api.privateMessages.mockReturnValue(a.promise)
    const wrapper=await mountPage(); wrapper.unmount()
    a.resolve(messagePage()); await flushPromises()
    expect(api.readPrivateConversation).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0)
  })
})

describe('private conversation continuity with controlled API responses', () => {
  const received = id => ({ ...initialMessage, messageId: id, content: '消息 ' + id, readStatus: '0' })
  const mine = (id, readStatus = '0') => ({ ...received(id), senderId: 7, receiverId: 9, readStatus, content: '相同内容' })
  const ids = wrapper => wrapper.vm.messages.map(item => item.messageId)
  const reads = () => api.readPrivateConversation.mock.calls.map(([id, body]) => [id, body.lastReadMessageId])
  const range = (start, count) => Array.from({ length: count }, (_, i) => received((i + start) * 7))
  function pageFrom(history, { beforeMessageId, size }) {
    const available = history.filter(m => !beforeMessageId || m.messageId < beforeMessageId)
    const list = available.slice(-size).map(m => ({ ...m }))
    const hasMore = available.length > size
    return messagePage({ list, hasMore, nextBeforeMessageId: hasMore ? list[0].messageId : null })
  }
  function fixture(history) {
    api.privateMessages.mockImplementation(async (_, params) => pageFrom(history, params))
  }
  function scrollModel(wrapper) {
    const el = wrapper.get('.message-scroll').element
    Object.defineProperties(el, { clientHeight: { value: 300 }, scrollHeight: { value: 1000 } })
    el.scrollTop = 700
    return el
  }
  it.each([30, 31, 61])('bridges %i new messages using exclusive cursors despite non-contiguous IDs', async count => {
    const history = range(1, 60)
    fixture(history)
    const wrapper = await mountPage()
    history.push(...range(61, count))
    await wrapper.vm.pollForUpdates()
    await wrapper.vm.pollForUpdates()
    expect(ids(wrapper)).toEqual(history.slice(30).map(m => m.messageId))
    expect(wrapper.vm.nextBeforeMessageId).toBe(31 * 7)
    expect(reads()).toEqual([[1, 420], [1, (60 + count) * 7]])
    await wrapper.get('.load-older').trigger('click')
    await flushPromises()
    expect(ids(wrapper)).toEqual(history.map(m => m.messageId))
  })

  it('does not commit a partial burst or skip the gap after a local send', async () => {
    const history = range(1, 30)
    fixture(history)
    const wrapper = await mountPage()
    history.push(...range(31, 31), mine(500))
    api.sendPrivateMessage.mockResolvedValueOnce({ message: mine(500) })
    await submitMessage(wrapper, '相同内容')
    await flushPromises()
    api.privateMessages.mockResolvedValueOnce(pageFrom(history, { size: 30 })).mockRejectedValueOnce(new Error('补页失败'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await wrapper.vm.pollForUpdates()
    expect(ids(wrapper)).toEqual([...history.slice(0, 30).map(m => m.messageId), 500])
    expect(reads()).toEqual([[1, 210]])
    await wrapper.vm.pollForUpdates()
    expect(ids(wrapper)).toEqual(history.map(m => m.messageId))
    expect(reads()).toEqual([[1, 210], [1, 500]])
  })

  it('discards a pending gap page after changing conversations', async () => {
    const history = range(1, 30), gap = deferred()
    fixture(history)
    api.privateConversations.mockResolvedValue(twoConversations())
    const wrapper = await mountPage()
    history.push(...range(31, 61))
    api.privateMessages.mockImplementation((id, params) => id === 2 ? Promise.resolve(bPage())
      : params.beforeMessageId ? gap.promise : Promise.resolve(pageFrom(history, params)))
    const pending = wrapper.vm.pollForUpdates()
    await flushPromises()
    expect(api.privateMessages).toHaveBeenLastCalledWith(1, { beforeMessageId: 62 * 7, size: 30 })
    await selectB(wrapper)
    gap.resolve(pageFrom(history, { beforeMessageId: 62 * 7, size: 30 }))
    await pending
    expect(ids(wrapper)).toEqual([20])
    expect(reads()).toEqual([[1, 210], [2, 20]])
  })

  it.each(['button', 'scroll'])('acknowledges once after returning via %s, never while reading older rows', async mode => {
    const wrapper = await mountPage(), delayed = deferred()
    const el = scrollModel(wrapper)
    api.privateMessages.mockReturnValueOnce(delayed.promise)
    const polling = wrapper.vm.pollForUpdates()
    await flushPromises()
    el.scrollTop = 0
    const next = messagePage({ list: [initialMessage, received(35)] })
    api.privateMessages.mockResolvedValue(next)
    delayed.resolve(next)
    await polling
    expect(el.scrollTop).toBe(0)
    expect(reads()).toEqual([[1, 10]])
    expect(wrapper.get('.new-message-tip').exists()).toBe(true)
    if (mode === 'button') await wrapper.get('.new-message-tip').trigger('click')
    else { el.scrollTop = 700; await wrapper.get('.message-scroll').trigger('scroll') }
    await flushPromises()
    await wrapper.vm.pollForUpdates()
    await wrapper.vm.pollForUpdates()
    expect(reads()).toEqual([[1, 10], [1, 35]])
  })

  it('retries a failed read without hiding messages and stops after success', async () => {
    api.readPrivateConversation.mockRejectedValueOnce(new Error('回执失败'))
    const wrapper = await mountPage()
    expect(wrapper.findAll('.message-row')).toHaveLength(1)
    await wrapper.vm.pollForUpdates()
    await wrapper.vm.pollForUpdates()
    expect(reads()).toEqual([[1, 10], [1, 10]])
  })

  it.each(['initial', 'poll'])('defers an in-flight %s read while hidden until visibility returns', async phase => {
    const delayed = deferred()
    if (phase === 'initial') api.privateMessages.mockReturnValueOnce(delayed.promise)
    const wrapper = await mountPage()
    if (phase === 'poll') api.privateMessages.mockReturnValueOnce(delayed.promise)
    const pending = phase === 'poll' ? wrapper.vm.pollForUpdates() : Promise.resolve()
    await flushPromises()
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    const next = messagePage({ list: [initialMessage, received(31)] })
    api.privateMessages.mockResolvedValue(next)
    delayed.resolve(next)
    await pending
    await flushPromises()
    expect(reads()).toEqual(phase === 'poll' ? [[1, 10]] : [])
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(reads().at(-1)).toEqual([1, 31])
  })

  it.each(['0', '1'])('checks one older outgoing boundary per poll using server status %s', async status => {
    const history = [mine(3), mine(4), ...range(1, 29)]
    fixture(history)
    const wrapper = await mountPage()
    await wrapper.get('.load-older').trigger('click')
    await flushPromises()
    history[1].readStatus = status
    history.push(...range(30, 1))
    api.privateMessages.mockClear()
    await wrapper.vm.pollForUpdates()
    expect(api.privateMessages.mock.calls.map(([, p]) => p.beforeMessageId)).toEqual([undefined, 7])
    expect(wrapper.findAll('.mine em').map(x => x.text())).toEqual(status === '1' ? ['已读', '已读'] : ['已发送', '已发送'])
    await wrapper.vm.pollForUpdates()
    expect(api.privateMessages).toHaveBeenCalledTimes(status === '1' ? 3 : 4)
    await wrapper.vm.loadMessages(1)
    await wrapper.vm.loadOlderMessages()
    expect(wrapper.findAll('.mine em').at(-1).text()).toBe(status === '1' ? '已读' : '已发送')
  })

  it.each(['poll', 'send'])('keeps exactly one confirmed row when %s finishes first, even for identical text', async first => {
    const wrapper = await mountPage(), send = deferred()
    api.sendPrivateMessage.mockReturnValueOnce(send.promise)
    const history = wrapper.get('.message-row').element
    await submitMessage(wrapper, '相同内容')
    const optimistic = wrapper.get('.mine').element
    api.privateMessages.mockResolvedValue(messagePage({ list: [initialMessage, mine(31, '1')] }))
    if (first === 'poll') await wrapper.vm.pollForUpdates()
    expect(wrapper.findAll('.mine')).toHaveLength(1)
    send.resolve({ message: mine(31) })
    await flushPromises()
    await wrapper.vm.pollForUpdates()
    expect(wrapper.get('.mine').element).toBe(optimistic)
    expect(wrapper.get('.message-row').element).toBe(history)
    api.sendPrivateMessage.mockResolvedValueOnce({ message: mine(32) })
    await submitMessage(wrapper, '相同内容')
    await flushPromises()
    expect(ids(wrapper)).toEqual([10, 31, 32])
    expect(wrapper.findAll('.mine em').map(x => x.text())).toEqual(['已读', '已发送'])
  })

  it('keeps a successful load and a successful send visible if list refresh fails', async () => {
    const wrapper = await mountPage()
    api.privateConversations.mockRejectedValue(new Error('摘要加载失败'))
    await wrapper.vm.loadMessages(1)
    expect(wrapper.findAll('.message-row')).toHaveLength(1)
    await submitMessage(wrapper, '收到，七点见')
    await flushPromises()
    expect(wrapper.get('.conversation-list .inline-error').text()).toBe('摘要加载失败')
    expect(wrapper.get('.mine em').text()).toBe('已发送')
    expect(wrapper.find('.composer-error, .retry-link').exists()).toBe(false)
    expect(wrapper.get('textarea').attributes('disabled')).toBeUndefined()
  })

  it('preserves the visible rows and history cursor across a failed earlier page and retry', async () => {
    const history = range(1, 60)
    fixture(history)
    const wrapper = await mountPage()
    api.privateMessages.mockRejectedValueOnce(new Error('历史暂不可用'))
    await wrapper.vm.loadOlderMessages()
    expect(wrapper.findAll('.message-row')).toHaveLength(30)
    expect(wrapper.get('.message-scroll .inline-error').text()).toBe('历史暂不可用')
    await wrapper.get('.load-older').trigger('click')
    await flushPromises()
    expect(api.privateMessages.mock.calls.slice(-2).map(([, p]) => p.beforeMessageId)).toEqual([217, 217])
    expect(wrapper.findAll('.message-row')).toHaveLength(60)
    expect(wrapper.find('.message-scroll .inline-error, .load-older').exists()).toBe(false)
  })
})

async function choose(wrapper, file) {
  const input = wrapper.get('input[type=file]')
  Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
  await input.trigger('change')
}

describe('private attachments and Shanghai dates', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = vi.fn(() => 'blob:local')
      static revokeObjectURL = vi.fn()
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('validates dropped video MIME and size before staging and never changes conflicting MIME', async () => {
    const wrapper = await mountPage()
    for (const [name, type, size, error] of [
      ['bad.mp4', 'video/webm', 10, '不匹配'], ['bad.mov', 'application/octet-stream', 10, '不匹配'],
      ['photo.heic', 'image/heic', 10, 'HEIC'], ['big.webm', 'video/webm', 2 ** 31 + 1, '2 GiB'],
      ['big.png', 'image/png', 10 * 1024 ** 2 + 1, '10 MiB'], ['big.pdf', 'application/pdf', 20 * 1024 ** 2 + 1, '20 MiB']
    ]) {
      const file = new File(['a'], name, { type })
      Object.defineProperty(file, 'size', { value: size })
      await wrapper.get('.thread-header').trigger('drop', { dataTransfer: { files: [file] } })
      expect(wrapper.get('.composer-error').text()).toContain(error)
      expect(wrapper.find('.chosen-file').exists()).toBe(false)
    }
  })

  it.each([50 * 1024 ** 2 + 1, 2 ** 31])('stages a %i byte private video', async size => {
    const wrapper = await mountPage()
    const file = new File(['a'], 'edge.m4v', { type: 'video/x-m4v' })
    Object.defineProperty(file, 'size', { value: size })
    await wrapper.get('.thread-header').trigger('drop', { dataTransfer: { files: [file] } })
    expect(wrapper.get('.chosen-file').text()).toContain('edge.m4v')
    await wrapper.vm.selectConversation(2)
    expect(wrapper.find('.chosen-file').exists()).toBe(false)
  })

  it.each([['mp4', 'video/mp4'], ['MOV', 'video/quicktime'], ['m4v', 'video/mp4'], ['webm', 'video/webm']])(
    'fills missing MIME on %s and keeps a failed video for retry', async (ext, type) => {
      const wrapper = await mountPage()
      await choose(wrapper, new File(['sample'], 'test.' + ext))
      expect(api.sendPrivateAttachment).not.toHaveBeenCalled()
      api.sendPrivateAttachment.mockRejectedValue(new Error('上传失败'))
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      const sent = api.sendPrivateAttachment.mock.calls[0][1]
      expect(sent.type).toBe(type)
      expect(wrapper.get('.mine .video-open').text()).toContain('test.' + ext)
      await wrapper.get('.retry-link').trigger('click')
      expect(api.sendPrivateAttachment.mock.calls[1][1]).toBe(sent)
    })

  it('keeps original video and reports speed, ETA and pending confirmation without declaring success', async () => {
    const wrapper = await mountPage()
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' })
    await choose(wrapper, file)
    await wrapper.get('.original-option input').setValue(true)
    let finish
    api.sendPrivateAttachment.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const [, payload, , , options] = api.sendPrivateAttachment.mock.calls[0]
    expect(payload).toBe(file)
    options.onUploadProgress({ loaded: 25, total: 100, rate: 1048576, estimated: 4.1 })
    await flushPromises()
    expect(wrapper.get('.mine .message-meta em').text()).toBe('25% · 1.0 MB/s · 约5秒')
    options.onUploadProgress({ loaded: 100, total: 100 })
    await flushPromises()
    expect(wrapper.get('.mine .message-meta em').text()).toBe('等待确认')
    await wrapper.vm.selectConversation(2)
    expect(options.signal.aborted).toBe(true)
    finish({ message: { ...initialMessage, messageId: 81 } })
    await flushPromises()
    expect(wrapper.find('[data-message-id="81"]').exists()).toBe(false)
  })

  it('keeps a single pending paste, rejects replacement, isolates drafts and releases previews', async () => {
    const wrapper = await mountPage()
    const input = wrapper.get('textarea')
    const shot = new File(['png'], 'image.png', { type: 'image/png' })
    const doc = new File(['abc'], 'a.txt')
    await input.setValue('未发文字')
    await wrapper.get('.thread-header').trigger('drop', { dataTransfer: { files: [doc, shot] } })
    expect(wrapper.get('.composer-error').text()).toContain('一个附件')
    await input.trigger('paste', { clipboardData: { files: [shot] } })
    expect(wrapper.get('.chosen-file img').attributes('src')).toBe('blob:local')
    await choose(wrapper, doc)
    await wrapper.get('.message-scroll').trigger('drop', { dataTransfer: { files: [doc] } })
    expect(wrapper.get('.composer-error').text()).toContain('移除')
    expect(wrapper.get('.chosen-file').text()).toContain('image.png')
    expect(api.sendPrivateAttachment).not.toHaveBeenCalled()
    await wrapper.vm.selectConversation(2)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local')
    expect(wrapper.get('textarea').element.value).toBe('')
    expect(wrapper.find('.chosen-file').exists()).toBe(false)
    await wrapper.vm.selectConversation(1)
    expect(wrapper.get('textarea').element.value).toBe('未发文字')
    await wrapper.get('textarea').trigger('paste', { clipboardData: { files: [shot] } })
    wrapper.unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
  })

  it('does not submit during composition, repeat, legacy IME or Shift+Enter', async () => {
    const wrapper = await mountPage()
    const input = wrapper.get('textarea')
    await input.setValue('选词')
    for (const options of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }, { shiftKey: true }]) {
      input.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ...options }))
    }
    await input.trigger('compositionstart')
    await input.trigger('keydown', { key: 'Enter' })
    await input.trigger('compositionend')
    expect(api.sendPrivateMessage).not.toHaveBeenCalled()
    expect(input.element.value).toBe('选词')
    await input.trigger('keydown', { key: 'Enter', metaKey: true })
    expect(api.sendPrivateMessage).toHaveBeenCalledWith(1, { content: '选词' })
  })

  it.each(['jpg', 'jpeg', 'png', 'pdf', 'docx', 'xlsx', 'pptx', 'zip', 'txt', 'md'])('accepts .%s up to its limit and rejects one extra byte', async ext => {
    const wrapper = await mountPage()
    const file = new File(['a'], '文档.' + ext.toUpperCase())
    const size = (['jpg', 'jpeg', 'png'].includes(ext) ? 10 : 20) * 1048576
    Object.defineProperty(file, 'size', { configurable: true, value: size })
    await choose(wrapper, file)
    expect(wrapper.get('.chosen-file').text()).toContain(file.name)
    await wrapper.get('.chosen-file button').trigger('click')
    Object.defineProperty(file, 'size', { value: size + 1 })
    await choose(wrapper, file)
    expect(wrapper.get('.composer-error').text()).toMatch(/DOCX.*ZIP/)
    expect(wrapper.find('.chosen-file').exists()).toBe(false)
  })

  it('rejects empty, invalid and unsupported files and clears pending files on switch', async () => {
    const wrapper = await mountPage()
    for (const file of [new File([], '空.txt'), new File(['a'], '../a.md'), new File(['a'], 'test.exe')]) {
      await choose(wrapper, file)
      expect(wrapper.find('.composer-error').exists()).toBe(true)
      expect(wrapper.get('.btn-primary').element.disabled).toBe(true)
    }
    await choose(wrapper, new File(['a'], 'test.zip'))
    await wrapper.vm.selectConversation(2)
    expect(wrapper.find('.chosen-file').exists()).toBe(false)
  })

  it('retries the same File, keeps text draft and reconciles poll before confirmation across midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T15:59:00Z'))
    const wrapper = await mountPage()
    const file = new File(['abc'], '练习.docx')
    await wrapper.get('textarea').setValue('草稿')
    await choose(wrapper, file)
    api.sendPrivateAttachment.mockRejectedValueOnce(new Error('上传失败'))
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('.mine .message-meta').text()).toContain('23:59')
    expect(wrapper.get('textarea').element.value).toBe('草稿')
    await wrapper.get('.thread-refresh').trigger('click')
    await flushPromises()
    let confirm
    api.sendPrivateAttachment.mockReturnValueOnce(new Promise(resolve => { confirm = resolve }))
    await wrapper.get('.retry-link').trigger('click')
    expect(api.sendPrivateAttachment.mock.calls[1][1]).toBe(file)
    const message = { ...initialMessage, messageId: 12, messageType: 'file', senderId: 7, readStatus: '1',
      attachment: { fileName: file.name, size: file.size }, createTime: '2027-01-01T00:01:00+08:00' }
    api.privateMessages.mockResolvedValue(messagePage({ list: [initialMessage, message] }))
    await wrapper.vm.pollForUpdates()
    confirm({ message: { ...message, readStatus: '0' } })
    await flushPromises()
    expect(wrapper.findAll('.mine')).toHaveLength(1)
    expect(wrapper.get('.mine .message-meta').text()).toMatch(/00:01.*已读/)
    expect(wrapper.findAll('.date-divider').at(-1).text()).toBe('2027-01-01')
    expect(api.sendPrivateMessage).not.toHaveBeenCalled()
  })

  it('cancels an in-flight download on switch and ignores its stale blob', async () => {
    const message = { ...initialMessage, messageType: 'file', attachment: { fileName: 'abc.zip', size: 3 } }
    api.privateMessages.mockResolvedValueOnce(messagePage({ list: [message] }))
    let finish
    api.privateAttachment.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click')
    const wrapper = await mountPage()
    await wrapper.get('.document button').trigger('click')
    await wrapper.vm.selectConversation(2)
    expect(api.privateAttachment.mock.calls[0][1].aborted).toBe(true)
    finish(new Blob(['abc']))
    await flushPromises()
    expect(click).not.toHaveBeenCalled()
    expect(wrapper.find('.document').exists()).toBe(false)
  })
})

it('uses server ownership for equal IDs and keeps the admin retry on the outgoing side', async () => {
  localStorage.setItem('skate_role', 'ADMIN')
  try {
    const incoming = { ...initialMessage, senderId: 7, receiverId: 7, mine: false, senderRole: 'USER' }
    const outgoing = { ...incoming, messageId: 11, mine: true, senderRole: 'ADMIN', readStatus: '0' }
    api.privateMessages.mockResolvedValue(messagePage({ list: [incoming] }))
    api.sendPrivateMessage.mockRejectedValueOnce(new Error('发送失败')).mockResolvedValueOnce({ message: outgoing })
    const wrapper = await mountPage()
    expect(api.profile).not.toHaveBeenCalled()
    expect(wrapper.find('.mine').exists()).toBe(false)
    expect(api.readPrivateConversation).toHaveBeenCalledWith(1, { lastReadMessageId: 10 })
    await submitMessage(wrapper, '回复')
    await flushPromises()
    expect(wrapper.get('.mine.failed').text()).toContain('回复')
    await wrapper.get('.retry-link').trigger('click')
    await flushPromises()
    expect(wrapper.get('.mine em').text()).toBe('已发送')
    api.privateMessages.mockResolvedValue(messagePage({ list: [incoming, { ...outgoing, readStatus: '1' }] }))
    await wrapper.vm.pollForUpdates()
    expect(wrapper.get('.mine em').text()).toBe('已读')
    expect(api.readPrivateConversation).toHaveBeenCalledTimes(1)
  } finally {
    localStorage.removeItem('skate_role')
  }
})

async function quoteFromMenu(wrapper) {
  await wrapper.get('[data-message-id="10"] .message-bubble').trigger('contextmenu')
  const items = document.body.querySelectorAll('.bubble-context-menu [role="menuitem"]')
  const quote = Array.from(items).find(item => item.getAttribute('aria-label') === '引用回复')
  expect(quote).toBeDefined()
  quote.click()
  await flushPromises()
  expect(document.body.querySelector('.bubble-context-menu')).toBeNull()
}

describe('private replies', () => {
  it('keeps actions off the row and opens reactions only via the long-press menu', async () => {
    const wrapper = await mountPage()
    const row = wrapper.get('[data-message-id="10"]')
    const bubble = row.get('.message-bubble')
    expect(row.find('.message-action, .reaction-picker').exists()).toBe(false)
    expect(document.body.querySelector('.bubble-context-menu')).toBeNull()
    vi.useFakeTimers()
    await bubble.trigger('pointerdown', { pointerType: 'touch', clientX: 100, clientY: 100 })
    await vi.advanceTimersByTimeAsync(600)
    await bubble.trigger('pointerup', { pointerType: 'touch' })
    const menu = document.body.querySelector('.bubble-context-menu')
    expect(menu).not.toBeNull()
    const items = Array.from(menu.querySelectorAll('[role="menuitem"]'))
    expect(items.map(item => item.getAttribute('aria-label'))).toEqual(expect.arrayContaining([
      '引用回复', '复制内容', '快捷表态', '收藏消息', '多选转发', '问 AI 教练', '举报消息'
    ]))
    items.find(item => item.getAttribute('aria-label') === '快捷表态').click()
    await wrapper.vm.$nextTick()
    expect(row.find('.reaction-picker').exists()).toBe(true)
    expect(document.body.querySelector('.bubble-context-menu')).toBeNull()
  })

  it('uses mine rather than numeric IDs, quotes only one level and honors a revoked preview on poll', async () => {
    const original = { ...initialMessage, mine: false, senderId: 7, content: '🛹'.repeat(81),
      replyTo: { available: true, mine: true, preview: '<img src=x>' } }
    api.privateMessages.mockResolvedValueOnce(messagePage({ list: [original] }))
    const wrapper = await mountPage()
    expect(wrapper.get('blockquote').text()).toBe('我：<img src=x>')
    expect(wrapper.find('blockquote img').exists()).toBe(false)
    await quoteFromMenu(wrapper)
    expect(wrapper.get('.pending-quote span').text()).toBe('小林：' + '🛹'.repeat(80) + '…')
    await submitMessage(wrapper, '确认')
    expect(api.sendPrivateMessage).toHaveBeenCalledWith(1, { content: '确认', replyToMessageId: 10 })
    await flushPromises()
    api.privateMessages.mockResolvedValueOnce(messagePage({ list: [{ ...original, replyTo: { available: false } }] }))
    await wrapper.vm.pollForUpdates()
    await flushPromises()
    expect(wrapper.get('blockquote').text()).toBe('原消息不可用')
  })

  it('keeps a rejected text draft and lets the user cancel the invalid reference', async () => {
    const wrapper = await mountPage()
    api.sendPrivateMessage.mockRejectedValueOnce(new Error('引用的消息不可用'))
    await quoteFromMenu(wrapper)
    await submitMessage(wrapper, '保留')
    await flushPromises()
    expect(wrapper.get('textarea').element.value).toBe('保留')
    expect(wrapper.get('.pending-quote').text()).toContain('原消息不可用')
    await wrapper.get('.pending-quote button').trigger('click')
    await wrapper.get('form').trigger('submit')
    expect(api.sendPrivateMessage).toHaveBeenLastCalledWith(1, { content: '保留' })
  })

  it('retries a file with the original reference, restores invalid attachment and keeps a separate draft', async () => {
    const wrapper = await mountPage()
    const file = new File(['a'], '样例.txt')
    await wrapper.get('textarea').setValue('未发送文字')
    await quoteFromMenu(wrapper)
    await choose(wrapper, file)
    api.sendPrivateAttachment.mockRejectedValueOnce(new Error('断线')).mockRejectedValueOnce(new Error('引用的消息不可用'))
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('.retry-link').trigger('click')
    await flushPromises()
    expect(api.sendPrivateAttachment.mock.calls).toEqual([[1, file, 10], [1, file, 10]])
    expect(wrapper.get('.chosen-file').text()).toContain('样例.txt')
    expect(wrapper.get('textarea').element.value).toBe('未发送文字')
    await wrapper.get('.pending-quote button').trigger('click')
    await wrapper.get('form').trigger('submit')
    expect(api.sendPrivateAttachment.mock.calls.at(-1)).toEqual([1, file, undefined])
  })

  it('clears quote and picker on switch and renders paged and polled summaries', async () => {
    const other = { ...initialMessage, messageId: 12, replyTo: { available: true, mine: false, preview: '[图片]' } }
    api.privateMessages.mockResolvedValueOnce(messagePage({ hasMore: true, nextBeforeMessageId: 10 }))
      .mockResolvedValueOnce(messagePage({ list: [{ ...other, messageId: 8 }] }))
      .mockResolvedValueOnce(messagePage({ list: [initialMessage, other] }))
    const wrapper = await mountPage()
    await wrapper.vm.loadOlderMessages()
    await wrapper.vm.pollForUpdates()
    await flushPromises()
    expect(wrapper.findAll('blockquote').map(el => el.text())).toEqual(['小林：[图片]', '小林：[图片]'])
    await quoteFromMenu(wrapper)
    await wrapper.get('.sticker-toggle').trigger('click')
    await wrapper.vm.selectConversation(2)
    expect(wrapper.find('.pending-quote, .stickers').exists()).toBe(false)
    await submitMessage(wrapper, '新会话')
    expect(api.sendPrivateMessage).toHaveBeenCalledWith(2, { content: '新会话' })
  })
})

it('bounds recorded PCM by sample count and keeps manual WAV uploads disabled', async () => {
  expect(() => voiceFile(new Float32Array(15999))).toThrow('1 秒')
  expect(voiceFile(new Float32Array(16000)).size).toBe(32044)
  expect(voiceFile(new Float32Array(960001)).size).toBe(1920044)
  const wrapper = await mountPage()
  expect(wrapper.get('input[type=file]').attributes('accept')).not.toContain('.wav')
})

it('closes a late microphone stream after cancelling permission', async () => {
  let allow
  const stop = vi.fn()
  const wrapper = await mountPage()
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => new Promise(resolve => { allow = resolve }) } })
  try {
    await wrapper.get('[aria-label="录制语音"]').trigger('click')
    await wrapper.get('.voice-controls button').trigger('click')
    allow({ getTracks: () => [{ stop }] })
    await flushPromises()
    expect(stop).toHaveBeenCalledOnce()
    expect(wrapper.find('.voice-controls').exists()).toBe(false)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('stops the microphone at 60 seconds without sending', async () => {
  const wrapper = await mountPage()
  const stop = vi.fn()
  const end = vi.fn()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getAudioTracks: () => [], getTracks: () => [{ stop }] }) } })
  vi.stubGlobal('MediaRecorder', class {
    start() { this.state = 'recording' }
    stop() { end() }
  })
  try {
    await wrapper.get('[aria-label="录制语音"]').trigger('click')
    vi.advanceTimersByTime(59999)
    expect(stop).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(end).toHaveBeenCalledOnce()
    expect(stop).toHaveBeenCalledOnce()
    expect(api.sendPrivateAttachment).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('marks only playing incoming audio and chains later unheard messages until paused', async () => {
  const rows = [1, 2, 3, 4].map(messageId => ({ ...initialMessage, messageId, messageType: 'voice',
    mine: messageId === 2, voiceListened: false, attachment: { durationMs: 2000 } }))
  const sounds = []
  vi.stubGlobal('Audio', class {
    constructor() { sounds.push(this) }
    play() {}
    pause() {}
  })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:test'
    static revokeObjectURL = vi.fn()
  })
  const voice = useMessageVoice({}, {}, { value: rows })
  try {
    await voice.playVoice(rows[0])
    expect(api.listenPrivateVoice).not.toHaveBeenCalled()
    await sounds[0].onplaying()
    await sounds[0].onplaying()
    expect(api.listenPrivateVoice).toHaveBeenCalledTimes(1)
    expect(rows[0].voiceListened).toBe(true)
    sounds[0].onended()
    await flushPromises()
    expect(api.privateAttachment.mock.calls[1][0]).toBe(rows[2])
    await voice.playVoice(rows[2])
    sounds[1].onended()
    expect(sounds).toHaveLength(2)
    expect(rows[2].voiceListened).toBe(false)
    api.listenPrivateVoice.mockRejectedValueOnce(new Error('断线'))
    await voice.playVoice(rows[2])
    await sounds[1].onplaying()
    expect(rows[2].voiceListened).toBe(false)
    await voice.playVoice(rows[3])
    sounds[1].onended()
    expect(voice.playing.value).toBe(4)
    await sounds[2].onplaying()
    expect(rows[3].voiceListened).toBe(true)
  } finally {
    voice.cancelVoice()
    vi.unstubAllGlobals()
  }
})

it('shows the unheard dot only for explicit incoming false and merges a listened poll', async () => {
  const list = [false, true, undefined, false].map((voiceListened, i) => ({ ...initialMessage, messageId: i + 1,
    messageType: 'voice', mine: i === 3, voiceListened, attachment: { durationMs: 3000 } }))
  api.privateMessages.mockResolvedValue(messagePage({ list }))
  const wrapper = await mountPage()
  expect(wrapper.findAll('.unheard')).toHaveLength(1)
  api.privateMessages.mockResolvedValue(messagePage({ list: list.map(row => ({ ...row, voiceListened: true })) }))
  await wrapper.vm.pollForUpdates()
  expect(wrapper.findAll('.unheard')).toHaveLength(0)
  expect(api.listenPrivateVoice).not.toHaveBeenCalled()
})

it('sends once at 60 seconds, never sends on timeout in cancel zone, capture loss or recorder interruption', async () => {
  const send = vi.fn()
  const voice = useMessageVoice({}, {}, { value: [] }, send)
  const down = { currentTarget: { setPointerCapture: vi.fn() }, pointerId: 1, clientY: 200, isPrimary: true, button: 0 }
  const stop = vi.fn()
  let recorder
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getAudioTracks: () => [], getTracks: () => [{ stop }] }) } })
  vi.stubGlobal('AudioContext', class {
    async resume() {}
    async close() {}
    createAnalyser() { return { getFloatTimeDomainData() {} } }
    createMediaStreamSource() { return { connect() {} } }
  })
  vi.stubGlobal('MediaRecorder', class {
    start() { this.state = 'recording'; recorder = this }
    stop() { this.onstop() }
  })
  vi.stubGlobal('Blob', class { async arrayBuffer() { return new ArrayBuffer(0) } })
  vi.stubGlobal('OfflineAudioContext', class {
    async decodeAudioData() { return { getChannelData: () => new Float32Array(960001) } }
  })
  try {
    for (const abort of ['slide', 'lost', 'interrupted', 'timeout']) {
      voice.beginHold(down)
      await flushPromises()
      expect(voice.recording.value).toBe('录音中')
      vi.advanceTimersByTime(59999)
      if (abort === 'slide') voice.moveHold({ ...down, clientY: 100 })
      if (abort === 'lost') voice.lostHold(down)
      if (abort === 'interrupted') recorder.onstop()
      expect(send).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      voice.endHold(down)
      await flushPromises()
      expect(send).toHaveBeenCalledTimes(abort === 'timeout' ? 1 : 0)
      expect(voice.recording.value).toBe('')
    }
    expect(stop).toHaveBeenCalledTimes(4)
  } finally {
    voice.cancelVoice()
    vi.unstubAllGlobals()
  }
})

it('polls active messages more often than summaries and stops both when hidden', async () => {
  vi.useFakeTimers()
  const wrapper = await mountPage()
  api.privateConversations.mockClear()
  api.privateMessages.mockClear()
  await vi.advanceTimersByTimeAsync(7500)
  expect(api.privateMessages).toHaveBeenCalledTimes(3)
  expect(api.privateConversations).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(2500)
  expect(api.privateConversations).toHaveBeenCalledOnce()
  expect(api.profile).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(50000)
  api.privateMessages.mockClear()
  api.privateConversations.mockClear()
  await vi.advanceTimersByTimeAsync(7500)
  expect(api.privateMessages).not.toHaveBeenCalled()
  await wrapper.get('textarea').trigger('keydown', { key: 'a' })
  await vi.advanceTimersByTimeAsync(5000)
  expect(api.privateMessages).toHaveBeenCalledTimes(2)
  wrapper.vm.changeThread(null)
  await vi.advanceTimersByTimeAsync(5000)
  expect(api.privateMessages).toHaveBeenCalledTimes(2)
  Object.defineProperty(document, 'hidden', { configurable: true, value: true })
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(10000)
  expect(api.privateConversations).toHaveBeenCalledOnce()
})

it('rejects a late profile avatar after an account change and never loads a user profile for admin', async () => {
  const original = localStorage.getItem('skate_role')
  const token = localStorage.getItem('skate_token')
  try {
    localStorage.setItem('skate_token', 'avatar-test')
    localStorage.setItem('skate_role', 'USER')
    const late = deferred()
    api.profile.mockReturnValueOnce(late.promise)
    const wrapper = await mountPage()
    api.adminProfile.mockResolvedValueOnce({ adminId: 7, avatar: '/upload/admin.png' })
    localStorage.setItem('skate_token', 'another-test')
    localStorage.setItem('skate_role', 'ADMIN')
    window.dispatchEvent(new Event('auth-changed'))
    late.resolve({ userId: 7, avatar: '/upload/old.png' })
    await flushPromises()
    expect(api.adminProfile).toHaveBeenCalledOnce()
    expect(wrapper.vm.myAvatar).toBe('/upload/admin.png')
    expect(wrapper.vm.currentUserId).toBeNull()
    expect(api.profile).toHaveBeenCalledOnce()
  } finally {
    if (token === null) localStorage.removeItem('skate_token')
    else localStorage.setItem('skate_token', token)
    if (original === null) localStorage.removeItem('skate_role')
    else localStorage.setItem('skate_role', original)
  }
})
