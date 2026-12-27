import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearAuth, getToken, setAuth } from '../utils/auth'
import MessageVideo from './MessageVideo.vue'

const path = '/api/messages/conversations/2/messages/9/video'
const grant = { url: path, downloadUrl: path + '?download=true', expiresInSeconds: 300 }
const ok = (data = grant) => ({ ok: true, json: async () => ({ code: 200, data }) })
let wrapper, request
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  setAuth('fixture', 'USER', 'test')
  request = vi.fn().mockResolvedValue(ok())
  vi.stubGlobal('fetch', request)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  wrapper = mount(MessageVideo, { props: { message: { conversationId: 2, messageId: 9, attachment: { fileName: 'test.mp4' } } } })
  const dialog = wrapper.get('dialog').element
  dialog.showModal = () => { dialog.open = true }
  dialog.close = () => { dialog.open = false }
})
afterEach(async () => {
  wrapper.unmount()
  await flushPromises()
  clearAuth()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
async function open() {
  await wrapper.get('.video-open').trigger('click')
  await flushPromises()
}

it('renews only during playback, keeps the source and clears it immediately on logout', async () => {
  await open()
  const video = wrapper.get('video')
  expect(video.attributes('src')).toBe(path)
  expect(localStorage.getItem('pm_video_context')).toMatch(/^[0-9a-f]{32}$/)
  await vi.advanceTimersByTimeAsync(250000)
  expect(request).toHaveBeenCalledTimes(1)
  Object.defineProperty(video.element, 'paused', { value: false })
  await video.trigger('play')
  await vi.advanceTimersByTimeAsync(0)
  await flushPromises()
  expect(request).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(240000)
  await flushPromises()
  expect(request).toHaveBeenCalledTimes(3)
  expect(video.attributes('src')).toBe(path)
  clearAuth()
  expect(video.element.hasAttribute('src')).toBe(false)
  expect(localStorage.getItem('pm_video_context')).toBeNull()
  await flushPromises()
  expect(request.mock.calls.at(-1)[1].method).toBe('DELETE')
})

it('ignores a late grant after switching credentials', async () => {
  let finish
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await open()
  setAuth('replacement', 'USER', 'test')
  expect(request.mock.calls[0][1].signal.aborted).toBe(true)
  finish(ok())
  await flushPromises()
  expect(wrapper.find('video').exists()).toBe(false)
  expect(getToken()).toBe('replacement')
  expect(localStorage.getItem('pm_video_context')).toBeNull()
})

it('rejects a different origin even when the response is marked successful', async () => {
  request.mockResolvedValueOnce(ok({ ...grant, downloadUrl: 'https://example.invalid/test.mp4' }))
  await open()
  expect(wrapper.find('video, a').exists()).toBe(false)
  expect(wrapper.get('[role=alert]').text()).toContain('视频加载失败')
  expect(getToken()).toBe('fixture')
})
