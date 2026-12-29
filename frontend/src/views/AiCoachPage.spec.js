import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setAuth } from '../utils/auth'
import AiCoachPage from './AiCoachPage.vue'

const api = vi.hoisted(() => ({
  aiCoachChat: vi.fn(),
  aiCoachRelatedContent: vi.fn(),
  aiCoachSessions: vi.fn(),
  aiCoachSessionMessages: vi.fn(),
  trackProductEvent: vi.fn()
}))
vi.mock('../api', () => ({ api }))
vi.mock('vue-router', () => ({ useRouter: () => ({}), useRoute: () => ({ query: {} }) }))
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const question = '脚刹总是站不稳，怎么练？'
const newDraft = 'skate_coach_draft:QA:new'
let view

async function start() {
  view = mount(AiCoachPage, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  return view.get('textarea')
}
const send = async text => {
  await view.get('textarea').setValue(text)
  await view.get('.send-btn').trigger('click')
  await flushPromises()
}
beforeEach(() => {
  vi.resetAllMocks()
  sessionStorage.clear()
  localStorage.clear()
  setAuth('local-fixture', 'USER', 'QA')
  api.aiCoachSessions.mockResolvedValue([])
  api.aiCoachRelatedContent.mockResolvedValue({})
  api.trackProductEvent.mockResolvedValue({})
})
afterEach(() => {
  view?.unmount()
  vi.useRealTimers()
  sessionStorage.clear()
  localStorage.clear()
})

it('keeps a recoverable draft but shows a single question and one honest wait state', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const pending = deferred()
  api.aiCoachChat.mockReturnValue(pending.promise)
  const input = await start()
  await send(question)
  await input.trigger('keydown.enter')
  expect(api.aiCoachChat).toHaveBeenCalledTimes(1)
  expect(view.findAll('.message-user')).toHaveLength(1)
  expect(input.element.value).toBe('')
  expect(input.element.disabled).toBe(true)
  expect(view.text()).not.toMatch(/草稿|没有历史会话|开始第一段对话/)
  expect(sessionStorage.getItem(newDraft)).toBe(question)
  expect(view.get('.coach-wait[role="status"]').text()).toContain('正在准备回答')
  expect(view.get('.wait-track').attributes('aria-hidden')).toBe('true')
  await vi.advanceTimersByTimeAsync(8100)
  expect(view.get('.coach-wait').text()).toContain('问题已保留')
  const index = deferred()
  api.aiCoachSessions.mockReturnValueOnce(index.promise)
  pending.resolve({ sessionId: 'A', reply: '先在平地练。' })
  await flushPromises()
  expect(view.find('.coach-wait').exists()).toBe(false)
  expect(view.text()).toContain('先在平地练。')
  expect(sessionStorage.getItem(newDraft)).toBeNull()
  expect(input.element.disabled).toBe(false)
  await input.setValue('还要注意什么？')
  expect(view.get('.send-btn').element.disabled).toBe(false)
  index.resolve([{ sessionId: 'A', title: '低速脚刹' }])
  await flushPromises()
  expect(input.element.value).toBe('还要注意什么？')
  expect(view.get('.chat-head').text()).toContain('低速脚刹')
})

it('keeps the question after a timeout, checks history without resending and retries only on demand', async () => {
  api.aiCoachChat.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ sessionId: 'A', reply: '先练平衡。' })
  const input = await start()
  await send(question)
  expect(input.element.value).toBe(question)
  expect(view.get('.coach-recovery [role="alert"]').text()).toContain('问题已保留')
  expect(view.find('.coach-wait').exists()).toBe(false)
  expect(view.find('.message-user').exists()).toBe(false)
  await view.get('.coach-recovery button').trigger('click')
  await flushPromises()
  expect(api.aiCoachSessions).toHaveBeenCalledTimes(2)
  expect(api.aiCoachChat).toHaveBeenCalledTimes(1)
  await view.get('.send-btn').trigger('click')
  await flushPromises()
  expect(view.findAll('.message-user')).toHaveLength(1)
  expect(view.find('.coach-recovery').exists()).toBe(false)
  expect(view.text()).toContain('先练平衡。')
  expect(api.aiCoachChat).toHaveBeenCalledTimes(2)
})

it('never restores a stale answer, wait label or related content after changing accounts', async () => {
  const pending = deferred()
  api.aiCoachChat.mockReturnValueOnce(pending.promise)
  await start()
  await send(question)
  setAuth('other-local-fixture', 'USER', 'other')
  pending.resolve({ sessionId: 'A', reply: '旧账户的回答' })
  await flushPromises()
  expect(view.find('.coach-wait').exists()).toBe(false)
  expect(view.text()).not.toContain('旧账户的回答')
  expect(view.text()).not.toContain(question)
  expect(view.get('textarea').element.value).toBe('')
  expect(api.aiCoachRelatedContent).not.toHaveBeenCalled()
  expect(sessionStorage.getItem('skate_coach_draft:other:new')).toBeNull()
})

it('allows a follow-up while refreshing history, ignores stale titles, and keeps the exact training intervals', async () => {
  const refresh = deferred()
  await start()
  api.aiCoachSessions.mockReturnValueOnce(refresh.promise).mockResolvedValueOnce([{sessionId:'A',title:'最新标题'}])
  api.aiCoachChat.mockResolvedValueOnce({sessionId:'A',reply:'0–2分钟｜前脚承重。\n2–5分钟｜后脚轻触。'})
    .mockResolvedValueOnce({sessionId:'A',reply:'等滑稳再练。'})
  await send(question)
  expect(view.findAll('.is-interval .answer-index').map(b => b.text())).toEqual(['0–2分钟','2–5分钟'])
  await send('要练到什么程度？')
  expect(api.aiCoachChat).toHaveBeenLastCalledWith({sessionId:'A',message:'要练到什么程度？'})
  refresh.resolve([{sessionId:'A',title:'较早标题'}])
  await flushPromises()
  expect(view.get('.chat-head').text()).toContain('最新标题')
  expect(view.text()).not.toContain('较早标题')
  expect(view.findAll('.message-user')).toHaveLength(2)
  expect(view.find('.coach-wait').exists()).toBe(false)
})

it('prioritizes one precise training task and folds supporting references and prompts', async () => {
  api.aiCoachChat.mockResolvedValueOnce({
    reply:'先在低速练习。', sessionId:'A',
    references:[
      {sourceType:'VIDEO', sourceId:4, title:'脚刹文字课', routePath:'/videos/4'},
      {sourceType:'TRICK', sourceId:21, title:'Foot Brake', routePath:'/skate?tab=tricks&trickId=21'},
      {sourceType:'TRAINING_TASK', sourceId:22, title:'低速脚刹', routePath:'/skate?tab=training&planId=7&taskId=22'}
    ],
    suggestions:['如何检查站姿？']
  })
  await start()
  await send(question)
  expect(view.findAll('.coach-practice')).toHaveLength(1)
  expect(view.get('.coach-practice').text()).toBe('去练习：低速脚刹')
  expect(view.get('details.coach-references').element.open).toBe(false)
  expect(view.get('details.suggestion-wrap').element.open).toBe(false)
  expect(view.findAll('.coach-reference-card')).toHaveLength(2)
})

it('does not reuse the previous references or related links when a follow-up fails', async () => {
  const references = [
    { sourceType:'TRICK', sourceId:1, title:'旧动作', routePath:'/skate?tab=tricks&trickId=1' },
    { sourceType:'VIDEO', sourceId:2, title:'旧课程', routePath:'/videos/2' }
  ]
  api.aiCoachChat.mockResolvedValueOnce({sessionId:'A', reply:'第一次回答', references})
    .mockRejectedValueOnce(new Error('unavailable'))
  const input = await start()
  await send(question)
  expect(view.find('.coach-practice').exists()).toBe(true)
  await send('这次没有回复')
  expect(input.element.value).toBe('这次没有回复')
  expect(view.text()).toContain('第一次回答')
  expect(view.find('[data-latest-answer="true"],.coach-practice,.coach-references,.related-card').exists()).toBe(false)
})

it('ignores late session messages and clears failed history before retry', async () => {
  const late = deferred()
  api.aiCoachSessions.mockResolvedValueOnce([{sessionId:'A'},{sessionId:'B'}])
  api.aiCoachSessionMessages.mockReturnValueOnce(late.promise)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({messages:[{role:'USER',content:'当前问题'},{role:'ASSISTANT',content:'当前回答'}]})
  sessionStorage.setItem(newDraft, '保留草稿，先打开会话列表')
  await start()
  await view.findAll('.session-item-main')[0].trigger('click')
  await view.findAll('.session-item-main')[1].trigger('click')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('历史消息加载失败')
  await view.get('.chat-body button').trigger('click')
  await flushPromises()
  late.resolve({messages:[{role:'ASSISTANT',content:'旧回答',references:[{sourceType:'VIDEO',sourceId:2,title:'旧课程',routePath:'/videos/2'}]}]})
  await flushPromises()
  expect(view.text()).toContain('当前回答')
  expect(view.text()).not.toContain('旧回答')
  expect(view.find('.coach-references').exists()).toBe(false)
})

it('keeps a stale video reference inert when its saved path disagrees with the source', async () => {
  api.aiCoachChat.mockResolvedValueOnce({ sessionId:'A', reply:'查看资料。', references:[
    { sourceType:'VIDEO', sourceId:2, title:'已失效课程', routePath:'/videos/3' }
  ] })
  await start()
  await send(question)
  expect(view.get('span.coach-reference-card').text()).toContain('已失效课程')
  expect(view.find('button.coach-reference-card').exists()).toBe(false)
})
