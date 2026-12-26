import { expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import VideoWatchPage from './VideoWatchPage.vue'
const api = vi.hoisted(() => ({videos:vi.fn(),videoDetail:vi.fn()}))
vi.mock('../api', () => ({api}))
vi.mock('vue-router', () => ({
  useRoute: () => ({params:{id:4},query:{}}),
  useRouter: () => ({}),
  RouterLink: {props:['to'], template:'<a><slot /></a>'}
}))

it('renders a text-only lesson as instruction, not a broken player', async () => {
  api.videos.mockResolvedValue([])
  api.videoDetail.mockResolvedValue({videoId:4,title:'脚刹和低速控板',intro:'脚刹基础。'})
  const view = mount(VideoWatchPage)
  await flushPromises()
  expect(view.text()).toContain('文字课')
  expect(view.text()).toContain('先这样练')
  expect(view.text()).not.toContain('视频暂不可播放')
  expect(view.find('video').exists()).toBe(false)
  expect(view.get('.lesson-practice').text()).toBe('去学习路径练习')
  view.unmount()
})
