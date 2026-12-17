const sorts = new Set(['latest', 'hot', 'recommended', 'likes', 'comments'])
export const communityQueryText = (value, max = 80) =>
  typeof value === 'string' && value.length <= max && !/[\u0000-\u001f<>]/.test(value) ? value : ''
export const communityKeyword = value => communityQueryText(value, 50).trim()
const validPage = value => typeof value === 'string' && /^\d{1,6}$/.test(value) && Number(value) > 0
export const communityQueryPage = value => validPage(value) ? Number(value) : 1
export const communityQuerySort = value => sorts.has(value) ? value : 'latest'
export const communityEquipmentId = value => {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value
  return typeof text === 'string' && /^[1-9]\d{0,15}$/.test(text) && Number.isSafeInteger(Number(text)) ? text : ''
}
export const equipmentKnowledgeLocation = value => {
  const id = communityEquipmentId(value)
  return id ? { path: '/skate', query: { tab: 'equipment', equipmentId: id } } : null
}

export function pickCommunityQuery(query = {}) {
  const category = communityQueryText(query.category)
  const sort = communityQuerySort(query.sort)
  const page = communityQueryPage(query.page)
  const keyword = communityKeyword(query.keyword)
  const equipmentId = communityEquipmentId(query.equipmentId)
  return {
    ...(category ? { category } : {}),
    ...(sorts.has(query.sort) ? { sort } : {}),
    ...(validPage(query.page) ? { page: String(page) } : {}),
    ...(keyword ? { keyword } : {}),
    ...(equipmentId ? { equipmentId } : {})
  }
}

export function communityPostLocation(postId, query) {
  const id = typeof postId === 'number' && Number.isSafeInteger(postId) ? String(postId) : postId
  if (typeof id !== 'string' || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return null
  return { path: `/community/post/${id}`, query: pickCommunityQuery(query) }
}

// A successful publish invalidates the cached list, without polluting shared URLs.
let refreshVersion = 0
export const communityRefreshVersion = () => refreshVersion
export const markCommunityListStale = () => { refreshVersion++ }

const postSources = new Set(['profile-overview', 'profile-posts', 'profile-collections', 'profile-watch-later', 'public-user', 'home-search'])
const positiveId = value => typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))

export function pickPostContext(query = {}) {
  const source = typeof query.source === 'string' && postSources.has(query.source) ? query.source : ''
  if (!source) return pickCommunityQuery(query)
  if (source === 'public-user') return positiveId(query.user) ? { source, user: query.user } : pickCommunityQuery(query)
  return { source }
}

export function postEditorLocation(postId, query) {
  const post = communityPostLocation(postId)
  return post && { path: `${post.path}/edit`, query: pickPostContext(query) }
}

export function postFromProfile(postId, tab, view) {
  const link = communityPostLocation(postId)
  if (!link) return null
  const source = tab !== 'content' ? 'profile-overview' : {
    posts: 'profile-posts', collections: 'profile-collections', watchLater: 'profile-watch-later'
  }[view] || 'profile-posts'
  return { ...link, query: { source } }
}

export function postFromUser(postId, userId) {
  const link = communityPostLocation(postId)
  const id = String(userId || '')
  if (!link) return null
  return positiveId(id) ? { ...link, query: { source: 'public-user', user: id } } : link
}

export function postReturnDestination(query = {}) {
  const source = typeof query.source === 'string' && postSources.has(query.source) ? query.source : ''
  if (source === 'profile-overview') return { label: '返回个人中心', to: { path: '/profile' } }
  const profileViews = {
    'profile-posts': ['我的帖子', 'posts'],
    'profile-collections': ['我的收藏', 'collections'],
    'profile-watch-later': ['稍后再看', 'watchLater']
  }
  if (profileViews[source]) {
    const [label, view] = profileViews[source]
    return { label: `返回${label}`, to: { path: '/profile', query: { tab: 'content', view } } }
  }
  if (source === 'public-user' && positiveId(query.user)) {
    return { label: '返回板友主页', to: { path: `/users/${query.user}` } }
  }
  if (source === 'home-search') {
    return { label: '返回全站搜索', to: { path: '/', hash: '#home-search' } }
  }
  return { label: '返回帖子列表', to: { path: '/community', query: pickCommunityQuery(query) } }
}
