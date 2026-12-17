import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Community from './CommunityPage.vue'
import Detail from './PostDetailPage.vue'
import Publish from './PostPublishPage.vue'
import { setAuth } from '../utils/auth'

const m = vi.hoisted(() => ({
  api: Object.fromEntries([
    'posts', 'postCategories', 'notices', 'news', 'skateEquipmentDetail', 'recommendations', 'postDetail', 'skateEquipments',
    'comments', 'myContent', 'profile', 'replyComment', 'createComment', 'createPost', 'updatePost', 'trackProductEvent'
  ].map(key => [key, vi.fn()])),
  push: vi.fn(), replace: vi.fn()
}))

vi.mock('../api', () => ({ api: m.api }))
vi.mock('../utils/requestCache', () => ({ loadCachedPublic: (_key, callback) => callback() }))
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  m.route = reactive({ path: '', fullPath: '', query: {}, params: {}, hash: '' })
  return {
    useRoute: () => m.route,
    useRouter: () => ({ push: m.push, replace: m.replace, options: {}, resolve: route => ({ fullPath: route.path }) })
  }
})

let wrapper
const post = {
  postId: 11, userId: 8, title: '学习刷街的体验与问题', content: '今天在较粗糙的路面试了几次，想知道软轮的差别。',
  category: '装备讨论', equipmentId: 41, equipmentName: '蓝色练习轮'
}
const gear = (id, name) => ({ equipmentId: id, equipmentName: name, category: '轮子' })
const replies = [{
  commentId: 10, parentId: 0, userId: 8, username: '甲', content: '第一次试软轮。', replies: [
    { commentId: 12, parentId: 10, userId: 9, username: '乙', content: '水泥地可以试试。', replyToUsername: '甲' }
  ]
}]

function page(component, path, options = {}) {
  Object.assign(m.route, { path, fullPath: path, query: {}, params: {}, hash: '', ...options })
  wrapper = mount(component, { attachTo: document.body, global: { stubs: { RouterLink: RouterLinkStub, AppIcon: true } } })
  return wrapper
}
const button = text => wrapper.findAll('button').find(item => item.text() === text)
const links = () => wrapper.findAllComponents(RouterLinkStub).map(link => [link.text(), link.props('to')])

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  setAuth('LOCAL_ONLY_TEST_ACCOUNT', 'USER', '合成滑手')
  m.api.postCategories.mockResolvedValue({
    filterOptions: [{ key: '装备讨论', label: '装备讨论' }],
    createOptions: [{ key: '装备讨论', label: '装备讨论' }], aliasMap: {}
  })
  m.api.posts.mockResolvedValue({ list: [post], total: 1 })
  m.api.notices.mockResolvedValue([])
  m.api.news.mockResolvedValue([])
  m.api.profile.mockResolvedValue({ userId: 8 })
  m.api.myContent.mockResolvedValue({})
  m.api.postDetail.mockResolvedValue(post)
  m.api.skateEquipmentDetail.mockImplementation(async id => ({ equipment: gear(id, id === 41 ? '蓝色练习轮' : '其它滑板装备') }))
  m.api.skateEquipments.mockResolvedValue({ list: [], total: 0 })
  m.api.comments.mockResolvedValue(replies)
  m.api.replyComment.mockResolvedValue({ commentId: 13 })
  m.api.createPost.mockResolvedValue({ postId: 13 })
  m.api.updatePost.mockResolvedValue({ postId: 11 })
  m.api.trackProductEvent.mockResolvedValue({})
})

afterEach(() => { wrapper?.unmount(); wrapper = null })

it('loads only the explicit equipment ID and keeps it in back and compose links', async () => {
  page(Community, '/community', { query: { equipmentId: '41', sort: 'recommended' } })
  await flushPromises()
  expect(m.api.posts).toHaveBeenLastCalledWith(expect.objectContaining({ equipmentId: 41, sort: 'latest' }))
  expect(m.api.recommendations).not.toHaveBeenCalled()
  expect(wrapper.get('.equipment-filter').text()).toContain('蓝色练习轮')
  expect(links()).toContainEqual(['学习刷街的体验与问题', {
    path: '/community/post/11', query: { sort: 'latest', page: '1', equipmentId: '41' }
  }])
  await button('发布新帖子').trigger('click')
  expect(m.push).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/community/publish', query: expect.objectContaining({ equipmentId: '41' }) }))
  await button('清除筛选').trigger('click')
  await flushPromises()
  expect(m.api.posts.mock.lastCall[0]).not.toHaveProperty('equipmentId')
})

it('selects the exact nested reply and preserves unsuccessful drafts without embedding a mention', async () => {
  m.api.replyComment.mockRejectedValueOnce(new Error('暂未发送'))
  page(Detail, '/community/post/11', { params: { id: '11' }, hash: '#comment-12' })
  await flushPromises()
  expect(wrapper.get('#comment-12').classes()).toContain('comment-target')
  expect(wrapper.get('#comment-10').classes()).not.toContain('comment-target')
  expect(links()).toContainEqual(['同款讨论', { path: '/community', query: { equipmentId: '41' } }])
  await wrapper.get('#reply-action-12').trigger('click')
  expect(wrapper.get('.reply-form label').text()).toBe('回复 @乙')
  expect(wrapper.get('#reply-to-10').element.value).toBe('')
  expect(wrapper.get('#reply-to-10').attributes('maxlength')).toBe('500')
  await wrapper.get('#reply-to-10').setValue('想问问怎么选硬度')
  await wrapper.get('.reply-form').trigger('submit')
  await flushPromises()
  expect(m.api.replyComment).toHaveBeenCalledWith(10, { replyToCommentId: 12, content: '想问问怎么选硬度' })
  expect(wrapper.get('.reply-form').text()).toContain('暂未发送')
  expect(wrapper.get('#reply-to-10').element.value).toBe('想问问怎么选硬度')
  await wrapper.get('#reply-action-10').trigger('click')
  expect(wrapper.get('#reply-to-10').element.value).toBe('')
  await wrapper.get('#reply-action-12').trigger('click')
  expect(wrapper.get('#reply-to-10').element.value).toBe('想问问怎么选硬度')
  await wrapper.get('.reply-form').trigger('submit')
  await flushPromises()
  expect(m.api.replyComment).toHaveBeenCalledTimes(2)
  expect(wrapper.find('.reply-form').exists()).toBe(false)
})

it('keeps old threads and gear discussions readable when the target is unavailable', async () => {
  m.api.postDetail.mockResolvedValue({ ...post, equipmentName: null })
  page(Detail, '/community/post/11', { params: { id: '11' }, hash: '#comment-99' })
  await flushPromises()
  expect(wrapper.text()).toContain('这条评论已不可见')
  expect(wrapper.text()).toContain('这件装备已下架')
  expect(links().some(([label]) => label === '查看装备')).toBe(false)
  expect(links()).toContainEqual(['同款讨论', { path: '/community', query: { equipmentId: '41' } }])
})

it('preselects a verified gear from the discussion link, previews and publishes only its stable ID', async () => {
  page(Publish, '/community/publish', { query: { equipmentId: '41' } })
  await flushPromises()
  expect(m.api.skateEquipmentDetail).toHaveBeenCalledWith(41)
  expect(wrapper.get('#post-category').element.value).toBe('装备讨论')
  await wrapper.get('#post-title').setValue('换了刷街练习轮之后')
  await wrapper.get('#post-content').setValue('这次换了刷街练习轮，拐弯时感觉更有把握了。')
  await button('预览帖子').trigger('click')
  expect(wrapper.get('.preview-gear').text()).toContain('蓝色练习轮')
  await wrapper.get('.compose-grid').trigger('submit')
  await flushPromises()
  expect(m.api.createPost).toHaveBeenCalledWith({
    title: '换了刷街练习轮之后', content: '这次换了刷街练习轮，拐弯时感觉更有把握了。', category: '装备讨论',
    equipmentId: 41, images: ''
  })
})

it('requires an unavailable draft attachment to be removed or changed rather than guessed', async () => {
  m.api.skateEquipmentDetail.mockRejectedValueOnce(new Error('暂未取得资料'))
  page(Publish, '/community/publish', { query: { equipmentId: '41' } })
  await flushPromises()
  await wrapper.get('#post-title').setValue('换了刷街练习轮之后')
  await wrapper.get('#post-content').setValue('这次换了刷街练习轮，拐弯时感觉更有把握了。')
  await wrapper.get('.compose-grid').trigger('submit')
  await flushPromises()
  expect(m.api.createPost).not.toHaveBeenCalled()
  expect(wrapper.text()).toContain('还未能确认关联的装备')
  await button('移除关联').trigger('click')
  await wrapper.get('.compose-grid').trigger('submit')
  await flushPromises()
  expect(m.api.createPost.mock.lastCall[0]).not.toHaveProperty('equipmentId')
})

it('explicitly removes a saved attachment during edit; unchanged text is not required to change', async () => {
  page(Publish, '/community/post/11/edit', { params: { id: '11' }, query: { equipmentId: '42' } })
  await flushPromises()
  expect(wrapper.get('.compose-gear strong').text()).toBe('蓝色练习轮')
  expect(m.api.skateEquipmentDetail).not.toHaveBeenCalled()
  await button('移除关联').trigger('click')
  await wrapper.get('.compose-grid').trigger('submit')
  await flushPromises()
  expect(m.api.updatePost).toHaveBeenCalledWith(11, expect.objectContaining({ title: post.title, content: post.content, equipmentId: null }))
})

it('can look beyond the first gear-picker page without confusing a search with a local text match', async () => {
  m.api.skateEquipments.mockImplementation(async ({ page: number, keyword }) => ({
    list: [{ equipment: gear(number === 2 ? 55 : 43, keyword ? '找到细软轮' : '其它装备') }], total: 9
  }))
  page(Publish, '/community/publish')
  await flushPromises()
  await button('选择装备').trigger('click')
  await flushPromises()
  await wrapper.get('input[aria-label="搜索装备名称或品牌"]').setValue('软轮')
  await wrapper.get('.equipment-picker-search').trigger('submit')
  await flushPromises()
  await button('下一页').trigger('click')
  await flushPromises()
  expect(m.api.skateEquipments).toHaveBeenLastCalledWith({ page: 2, size: 8, keyword: '软轮' })
  await wrapper.get('.equipment-picker-list button').trigger('click')
  expect(wrapper.get('.compose-gear strong').text()).toBe('找到细软轮')
})
