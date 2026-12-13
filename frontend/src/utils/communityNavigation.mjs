const sorts = new Set(['latest', 'hot', 'recommended', 'likes', 'comments'])
export const communityQueryText = (value, max = 80) =>
  typeof value === 'string' && value.length <= max && !/[\u0000-\u001f<>]/.test(value) ? value : ''
const validPage = value => typeof value === 'string' && /^\d{1,6}$/.test(value) && Number(value) > 0
export const communityQueryPage = value => validPage(value) ? Number(value) : 1
export const communityQuerySort = value => sorts.has(value) ? value : 'latest'

export function pickCommunityQuery(query = {}) {
  const category = communityQueryText(query.category)
  const sort = communityQuerySort(query.sort)
  const page = communityQueryPage(query.page)
  const keyword = communityQueryText(query.keyword, 200).trim()
  return {
    ...(category ? { category } : {}),
    ...(sorts.has(query.sort) ? { sort } : {}),
    ...(validPage(query.page) ? { page: String(page) } : {}),
    ...(keyword ? { keyword } : {})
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
