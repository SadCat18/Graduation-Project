import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { bulletinQuery } from './bulletinDisplay'
import { pickCommunityQuery } from './communityNavigation.mjs'

export function useEditorialBack(kind) {
  const router = useRouter()
  const { query } = useRoute()
  const news = kind === 'news'
  const community = news && query.source === 'community'
  const search = query.source === 'home-search'
  const home = !community && (news || search || query.source === 'home')
  let fallback = { path: '/bulletins', query: bulletinQuery(query) }
  let label = '返回快讯列表'
  if (community) {
    fallback = { path: '/community', query: pickCommunityQuery(query) }
    label = '返回帖子列表'
  } else if (home) {
    fallback = { path: '/', hash: search ? '#home-search' : news ? '#skate-news' : '#home-bulletins' }
    label = search ? '返回搜索' : news ? '返回滑板资讯' : '返回首页快讯'
  }

  function goBack() {
    // Only use history when it points at the expected list. This also restores
    // Vue Router's saved scroll position; direct/shared links get a safe fallback.
    const previous = window.history.state?.back
    if (typeof previous === 'string' && previous.split(/[?#]/)[0] === fallback.path) {
      router.back()
    } else {
      router.replace(fallback)
    }
  }
  return { label, goBack }
}

export function useEditorialDetail(fetchDetail, titleFor) {
  const route = useRoute()
  // The application keys RouterView by path. Ignore a late response during a
  // transition, including a return from a failed request.
  const { path, params } = route
  const detail = ref(null)
  const loading = ref(true)
  const failed = ref(false)

  async function load() {
    loading.value = true
    failed.value = false
    try {
      const item = await fetchDetail(params.id)
      if (route.path !== path) return
      detail.value = item
      if (item) document.title = titleFor(item) + '｜滑板知识网站'
    } catch {
      failed.value = true
    } finally {
      loading.value = false
    }
  }

  onMounted(load)
  return { detail, loading, failed, load }
}
