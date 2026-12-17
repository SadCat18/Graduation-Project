<script setup>
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import ContentSkeleton from '../components/ContentSkeleton.vue'
import { api } from '../api'
import { categoryGroup, categoryMatches, usePublicCategories } from '../utils/publicCategories'
import { getAuthChangedEventName, getRole, getToken } from '../utils/auth'
import { loadCachedPublic } from '../utils/requestCache'
import { parseImages } from '../utils/url'
import { focusContent } from '../utils/pageFocus'
import { absoluteDate } from '../utils/publicDisplay'
import { COMMENT_CONTENT_LIMIT } from '../utils/communityComments'
import './editorial.css'
import {
  communityEquipmentId, equipmentKnowledgeLocation, communityPostLocation, communityQueryPage as queryPage, communityQuerySort as querySort,
  communityQueryText as queryText, communityKeyword as normalizeKeyword, communityRefreshVersion, pickCommunityQuery
} from '../utils/communityNavigation.mjs'

defineOptions({ name: 'CommunityPage' })

const router = useRouter()
const route = useRoute()
let syncingQuery = false
let seenRefresh = communityRefreshVersion()

const posts = ref([])
const page = ref(queryPage(route.query.page))
const pageSize = 6
const total = ref(0)
const notices = ref([])
const newsList = ref([])
const loading = ref(false)
const authPresent = ref(Boolean(getToken()))
const error = ref('')
let postsSequence = 0, disposed = false
function invalidatePostsRead() { postsSequence++; loading.value = false; authPresent.value = Boolean(getToken()) }
window.addEventListener(getAuthChangedEventName(), invalidatePostsRead)
onBeforeUnmount(() => {
  disposed = true
  invalidatePostsRead()
  window.removeEventListener(getAuthChangedEventName(), invalidatePostsRead)
})
const commentInputs = reactive({})
const commentPending = reactive({})
const commentErrors = reactive({})
const commentMap = reactive({})
const postUiState = reactive({})
const keyword = ref(normalizeKeyword(route.query.keyword))
const keywordDraft = ref(keyword.value)
const resultsHeading = ref(null)
const selectedEquipmentId = ref(communityEquipmentId(route.query.equipmentId))
const equipmentTitle = ref('')
const equipmentStatus = ref('')
let equipmentRequest = 0
const enabledFilters = computed(() => Boolean(selectedEquipmentId.value || selectedCategory.value || keyword.value || selectedSort.value !== 'latest'))
const selectedCategory = ref(queryText(route.query.category))
const selectedSort = ref(effectiveSort(route.query.sort, selectedEquipmentId.value))
const { options: categoryOptions, metadata: categoryMetadata, legacyOptions, loading: categoriesLoading, error: categoriesError, load: fetchCategories } = usePublicCategories('filter')
const categoryNotice = ref('')
const visibleCategory = computed(() => categoryMetadata.value?.aliasMap?.[selectedCategory.value] || selectedCategory.value)
const groupedCategory = item => item.categoryGroup || categoryGroup(item.category, categoryMetadata.value)
let listReturn

function effectiveSort(sort, equipmentId) {
  return equipmentId && querySort(sort) === 'recommended' ? 'latest' : querySort(sort)
}

watch(selectedEquipmentId, async id => {
  const request = ++equipmentRequest
  equipmentTitle.value = ''
  equipmentStatus.value = id ? 'loading' : ''
  if (!id) return
  try {
    const { equipment } = await api.skateEquipmentDetail(Number(id))
    if (communityEquipmentId(equipment?.equipmentId) !== id || !equipment.equipmentName) throw new Error()
    if (!disposed && request === equipmentRequest) {
      equipmentTitle.value = equipment.equipmentName
      equipmentStatus.value = 'ready'
    }
  } catch {
    if (!disposed && request === equipmentRequest) equipmentStatus.value = 'unavailable'
  }
}, { immediate: true })

function rememberLink(event) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  listReturn = { path: route.fullPath, top: window.scrollY, link: event.currentTarget }
}
onActivated(async () => {
  const saved = listReturn
  listReturn = null
  if (!saved) return
  await nextTick()
  if (route.fullPath !== saved.path || !saved.link.isConnected) return
  saved.link.focus({ preventScroll: true })
  window.scrollTo({ top: saved.top, behavior: 'instant' })
})
function knownCategory(value) { return !value || [...categoryOptions.value,...legacyOptions.value].some(c=>c.key===value) || Object.hasOwn(categoryMetadata.value?.aliasMap || {},value) }
async function loadCategories() {
  await fetchCategories()
  if (categoryMetadata.value && !knownCategory(selectedCategory.value)) { categoryNotice.value='该筛选标签暂不可用，已显示全部帖子。';selectedCategory.value='' }
}
function syncUrl() {
  if (route.path !== '/community') return
  router.push({ path: '/community', query: listQuery() })
}
const sortOptions = [
  { label: '最新发布', value: 'latest' },
  { label: '热门', value: 'hot' },
  { label: '仅看推荐', value: 'recommended' },
  { label: '高赞', value: 'likes' },
  { label: '热评', value: 'comments' }
]
const visibleSortOptions = computed(() => selectedEquipmentId.value ? sortOptions.filter(item => item.value !== 'recommended') : sortOptions)
const isLoggedIn = authPresent
const totalPages = computed(() => Math.max(1, Math.ceil((total.value || 0) / pageSize)))
const listSummary = computed(() => {
  const categoryText = selectedCategory.value === '' ? '全部分类' : knownCategory(selectedCategory.value) ? selectedCategory.value : '正在核对筛选标签'
  const sortText = selectedSort.value === 'latest' ? '最新' : sortOptions.find(item => item.value === selectedSort.value)?.label || '最新'
  return `${categoryText} · ${sortText}${selectedSort.value === 'recommended' ? '' : '排序'} · 共 ${total.value || 0} 条`
})

function goLogin(message = '请先登录后再进行互动操作') {
  alert(message)
  router.push('/login')
}

function showActionError(e, fallback = '操作失败，请稍后重试') {
  alert(e?.message || fallback)
}


function listQuery() {
  return pickCommunityQuery({
    category: selectedCategory.value,
    sort: selectedSort.value,
    page: String(page.value),
    keyword: keyword.value,
    equipmentId: selectedEquipmentId.value
  })
}

function postLocation(postId) {
  return communityPostLocation(postId, listQuery()) || { path: '/community', query: listQuery() }
}

function goPublish() {
  router.push({ path: '/community/publish', query: listQuery() })
}



function postState(postId) {
  if (!postUiState[postId]) postUiState[postId] = { liked: false, collected: false, watchedLater: false }
  return postUiState[postId]
}

function postImages(item) {
  return parseImages(item?.images).slice(0, 3)
}


function syncPostUiState(list) {
  ;(list || []).forEach((item) => {
    postState(item.postId)
  })
}

function updatePostLocally(postId, updater) {
  posts.value = posts.value.map((item) => {
    if (item.postId !== postId) return item
    return updater(item)
  })
}

async function loadPosts() {
  if (disposed) return
  const sequence = ++postsSequence
  const context = Object.freeze({ category: selectedCategory.value, sort: selectedSort.value, keyword: keyword.value.trim(), equipmentId: selectedEquipmentId.value, page: page.value, token: getToken(), role: getRole() })
  const current = () => !disposed && sequence === postsSequence && context.token === getToken() && context.role === getRole()
  loading.value = true
  error.value = ''
  try {
    let nextPosts, nextTotal
    if (context.sort === 'recommended' && context.token) {
      if (!categoryMetadata.value) await loadCategories()
      if (!current()) return
      if (!categoryMetadata.value) throw new Error('主题资料暂不可用，请重试分类后再筛选推荐')
      const rec = await api.recommendations()
      if (!current()) return
      let list = rec?.posts || []
      if (context.keyword) {
        const kw = context.keyword.toLowerCase()
        list = list.filter(item => String(item.title || '').toLowerCase().includes(kw) || String(item.content || '').toLowerCase().includes(kw))
      }
      list = [...new Map(list.map(item=>[item.postId,item])).values()].filter(item=>categoryMatches(item.category,context.category,categoryMetadata.value))
      nextTotal = list.length
      const start = (context.page - 1) * pageSize
      nextPosts = list.slice(start, start + pageSize)
    } else {
      const res = await api.posts({
        page: context.page, size: pageSize, keyword: context.keyword, category: context.category,
        sort: context.sort === 'recommended' ? 'hot' : context.sort,
        ...(context.equipmentId ? { equipmentId: Number(context.equipmentId) } : {})
      })
      if (!current()) return
      nextTotal = Number(res.total || 0)
      nextPosts = res.list || []
    }
    if (!current()) return
    total.value = nextTotal
    posts.value = nextPosts
    syncPostUiState(nextPosts)
    if (context.page > totalPages.value) {
      page.value = totalPages.value
      syncUrl()
      await loadPosts()
    }
  } catch (e) {
    if (current()) error.value = e?.message || '帖子加载失败'
  } finally {
    if (current()) loading.value = false
  }
}

async function applyKeywordSearch() {
  keywordDraft.value = normalizeKeyword(keywordDraft.value)
  keyword.value = keywordDraft.value
  page.value = 1
  syncUrl()
  await loadPosts()
}

async function changePage(nextPage) {
  if (nextPage < 1 || nextPage > totalPages.value || nextPage === page.value) return
  const context = listQuery()
  page.value = nextPage
  syncUrl()
  const request = loadPosts()
  const sequence = postsSequence
  await request
  await nextTick()
  const current = listQuery()
  const sameFilters = route.path === '/community' && ['category', 'sort', 'keyword', 'equipmentId'].every(key => current[key] === context[key])
  if (!disposed && sameFilters && !loading.value &&
      (postsSequence === sequence || (postsSequence === sequence + 1 && page.value === totalPages.value))) {
    focusContent(resultsHeading.value, false)
    resultsHeading.value?.scrollIntoView?.({ block: 'start', behavior: 'instant' })
  }
}

async function clearFilters() {
  syncingQuery = true
  selectedCategory.value = ''
  selectedSort.value = 'latest'
  selectedEquipmentId.value = ''
  keywordDraft.value = keyword.value = ''
  page.value = 1
  syncingQuery = false
  categoryNotice.value = ''
  syncUrl()
  await loadPosts()
  await nextTick()
  if (route.path === '/community' && !enabledFilters.value) focusContent(resultsHeading.value, false)
}

async function loadSideData() {
  const [noticeResult, newsResult] = await Promise.allSettled([
    loadCachedPublic('public:notices', () => api.notices()),
    loadCachedPublic('public:news', () => api.news())
  ])
  notices.value = noticeResult.status === 'fulfilled' ? (noticeResult.value || []) : []
  newsList.value = newsResult.status === 'fulfilled' ? (newsResult.value || []) : []
}

async function deletePost(postId) {
  if (!getToken()) return goLogin()
  try {
    await api.deletePost(postId)
    posts.value = posts.value.filter(item => item.postId !== postId)
    total.value = Math.max(0, total.value - 1)
  } catch (e) {
    showActionError(e, '删除失败，请稍后重试')
  }
}

async function toggleLike(postId) {
  if (!getToken()) return goLogin()
  try {
    const result = await api.likePost(postId)
    postState(postId).liked = !!result?.active
    updatePostLocally(postId, (item) => ({
      ...item,
      likeCount: Number(result?.likeCount ?? item.likeCount ?? 0)
    }))
  } catch (e) {
    showActionError(e, '点赞失败，请稍后重试')
  }
}

async function toggleCollect(postId) {
  if (!getToken()) return goLogin()
  try {
    const result = await api.collectPost(postId)
    postState(postId).collected = !!result?.active
    updatePostLocally(postId, (item) => ({
      ...item,
      collectCount: Number(result?.collectCount ?? item.collectCount ?? 0)
    }))
  } catch (e) {
    showActionError(e, '操作失败，请稍后重试')
  }
}

async function toggleWatchLater(postId) {
  if (!getToken()) return goLogin()
  try {
    const result = await api.watchLaterPost(postId)
    postState(postId).watchedLater = !!result?.active
  } catch (e) {
    showActionError(e, '操作失败，请稍后重试')
  }
}

async function loadComments(postId) {
  try {
    commentMap[postId] = await api.comments(postId)
  } catch (e) {
    showActionError(e, '评论加载失败，请稍后重试')
  }
}

async function toggleComments(postId) {
  if (commentMap[postId]) {
    delete commentMap[postId]
    return
  }
  await loadComments(postId)
}

async function sendComment(postId) {
  if (!getToken()) return goLogin()
  const content = String(commentInputs[postId] || '').trim()
  if (commentPending[postId] || !content || content.length > COMMENT_CONTENT_LIMIT) return
  commentPending[postId] = true
  commentErrors[postId] = ''
  try {
    await api.createComment(postId, { content, parentId: 0 })
    commentInputs[postId] = ''
    await loadComments(postId)
    updatePostLocally(postId, (item) => ({
      ...item,
      commentCount: Number(item.commentCount || 0) + 1
    }))
  } catch (e) {
    commentErrors[postId] = e?.message || '评论发送失败，请稍后重试。'
  } finally {
    commentPending[postId] = false
  }
}

watch([selectedCategory, selectedSort], async () => {
  if (syncingQuery) return
  page.value = 1
  syncUrl()
  await loadPosts()
}, { flush: 'sync' })
watch(() => [route.path,route.query], () => {
  if (route.path !== '/community') return
  const gear = communityEquipmentId(route.query.equipmentId)
  const requested=queryText(route.query.category),category=categoryMetadata.value && !knownCategory(requested) ? '' : requested,sort=effectiveSort(route.query.sort, gear),nextPage=queryPage(route.query.page),kw=normalizeKeyword(route.query.keyword)
  const refreshNeeded = seenRefresh !== communityRefreshVersion()
  seenRefresh = communityRefreshVersion()
  if (!refreshNeeded && category===selectedCategory.value && sort===selectedSort.value && nextPage===page.value && kw===keyword.value && gear===selectedEquipmentId.value) return
  syncingQuery=true;selectedCategory.value=category;selectedSort.value=sort;selectedEquipmentId.value=gear;page.value=nextPage;keyword.value=kw;keywordDraft.value=kw;syncingQuery=false
  loadPosts()
})

onMounted(async () => {
  await Promise.allSettled([
    loadPosts(),
    loadCategories(),
    loadSideData()
  ])
})
</script>

<template>
  <div class="editorial community-page" :class="{ 'no-side-content': !notices.length && !newsList.length }">
    <header class="ed-page-head community-heading">
      <h1>帖子广场</h1>
      <button type="button" class="ed-btn ed-primary" @click="goPublish">
        <AppIcon name="plus" :size="16" />发布新帖子
      </button>
    </header>

    <div v-if="selectedEquipmentId" class="equipment-filter ed-surface">
      <AppIcon name="box" :size="20" />
      <div>
        <p class="ed-meta">同款装备讨论</p>
        <strong>{{ equipmentTitle || '已筛选关联这件装备的帖子' }}</strong>
        <p v-if="equipmentStatus === 'unavailable'" class="ed-meta">装备资料暂不可用，已有讨论仍可阅读。</p>
      </div>
      <RouterLink v-if="equipmentTitle" class="ed-btn ed-quiet" :to="equipmentKnowledgeLocation(selectedEquipmentId)">查看装备</RouterLink>
    </div>
    <div class="feed-toolbar" aria-label="筛选帖子">
      <form class="search-line" role="search" @submit.prevent="applyKeywordSearch">
        <input v-model="keywordDraft" class="ed-field" aria-label="搜索帖子" maxlength="50" placeholder="搜标题或正文" />
        <button class="ed-btn" type="submit" aria-label="搜索"><AppIcon name="search" :size="17" />搜索</button>
      </form>
      <select class="ed-field" aria-label="帖子分类" :value="visibleCategory" @change="selectedCategory = $event.target.value">
        <option value="">全部分类</option>
        <option v-if="visibleCategory && !knownCategory(visibleCategory)" :value="visibleCategory">{{ visibleCategory }}</option>
        <option v-for="item in categoryOptions" :key="item.key" :value="item.key">{{ item.label }}</option>
        <optgroup v-if="legacyOptions.length" label="历史标签">
          <option v-for="item in legacyOptions" :key="item.key" :value="item.key">{{ item.label }}</option>
        </optgroup>
      </select>
      <select v-model="selectedSort" class="ed-field" aria-label="排序方式">
        <option v-for="item in visibleSortOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
      </select>
      <p v-if="categoriesLoading" class="ed-meta" role="status">分类加载中…</p>
      <p v-if="categoryNotice" class="ed-meta" role="status">{{ categoryNotice }}</p>
      <p v-if="categoriesError" class="ed-error" role="alert">
        分类加载失败：{{ categoriesError }} <button type="button" class="ed-btn" @click="loadCategories">重试分类</button>
      </p>
    </div>

    <div class="community-columns">
      <section class="ed-surface community-scene" aria-labelledby="community-results">
        <header class="results-bar">
          <!-- After pagination, focus moves to the heading and the next Tab enters the new posts. -->
          <div class="result-actions">
            <button v-if="enabledFilters" type="button" class="ed-btn ed-quiet" @click="clearFilters">清除筛选</button>
            <button type="button" class="ed-btn ed-quiet" :disabled="loading" @click="loadPosts">{{ error ? '重试' : '刷新' }}</button>
          </div>
          <div class="result-title">
            <h2 id="community-results" ref="resultsHeading" class="results-heading" tabindex="-1">帖子结果</h2>
            <span v-if="!loading && !error" class="ed-meta result-count" aria-hidden="true">{{ total }} 条</span>
          </div>
          <p class="visually-hidden" role="status">{{ loading ? '正在加载结果…' : error ? '未能加载帖子' : listSummary }}<template v-if="keyword && !loading && !error"> · 「{{ keyword }}」</template></p>
        </header>
        <p v-if="keyword && keywordDraft !== keyword" class="ed-meta recommend-note">当前搜索：「{{ keyword }}」</p>
        <p v-if="selectedSort === 'recommended' && !isLoggedIn" class="ed-meta recommend-note">登录后可看个性化推荐，当前显示热门帖子。</p>
        <ContentSkeleton v-if="loading" label="正在加载结果" variant="card" :announce="false" />
        <p v-else-if="error" class="ed-error loading-results" role="alert">{{ error }}</p>
        <div v-else-if="!posts.length" class="empty-state">
          <p>{{ selectedEquipmentId && !selectedCategory && !keyword ? '还没有板友聊过这件装备。' : enabledFilters ? '没有符合条件的帖子。' : '还没有帖子，分享你的第一条练板记录。' }}</p>
          <button v-if="selectedEquipmentId && equipmentTitle && !selectedCategory && !keyword" type="button" class="ed-btn ed-primary" @click="goPublish">聊聊这件装备</button>
          <button v-if="enabledFilters" type="button" class="ed-btn ed-quiet" @click="clearFilters">清除筛选并查看全部帖子</button>
        </div>

        <div v-if="!loading && posts.length" class="post-motion-list">
          <article v-for="item in posts" :key="item.postId" :class="['post-item', 'post-card-item', { 'has-images': postImages(item).length }]">
            <h3 class="clickable-title"><RouterLink :to="postLocation(item.postId)" @click="rememberLink">{{ item.title }}</RouterLink></h3>
            <div v-if="postImages(item).length" class="post-cover-strip">
              <img :src="postImages(item)[0]" alt="" loading="lazy" decoding="async" />
              <span v-if="postImages(item).length > 1" class="image-count">{{ postImages(item).length }} 张</span>
            </div>
            <div class="post-copy">
              <p class="post-meta">
                <span v-if="item.isTop === '1'" class="pinned">置顶 · 不按排序</span>
                <span>{{ groupedCategory(item) }}<span v-if="item.category && item.category !== groupedCategory(item)"> / {{ item.category }}</span></span>
                <span>{{ item.authorName || '匿名滑手' }} · Lv{{ item.authorLevel || 1 }}</span>
                <time v-if="item.createTime" :datetime="item.createTime" :title="item.createTime.replace('T', ' ').slice(0, 16)">{{ absoluteDate(item.createTime) }}</time>
              </p>
              <RouterLink v-if="item.equipmentName && equipmentKnowledgeLocation(item.equipmentId)" class="post-gear-link" :to="equipmentKnowledgeLocation(item.equipmentId)"><AppIcon name="box" :size="14" />{{ item.equipmentName }}</RouterLink>
              <p class="post-content">{{ item.content }}</p>
            </div>

            <div class="actions-row" :aria-label="item.title + '互动'" role="group">
              <button class="ed-btn ed-quiet" :aria-pressed="postState(item.postId).liked" @click="toggleLike(item.postId)">
                <AppIcon name="like" :size="15" />{{ postState(item.postId).liked ? '已赞' : '点赞' }} {{ item.likeCount || 0 }}
              </button>
              <button class="ed-btn ed-quiet" :aria-pressed="postState(item.postId).collected" @click="toggleCollect(item.postId)">
                <AppIcon name="collect" :size="15" />{{ postState(item.postId).collected ? '已收藏' : '收藏' }} {{ item.collectCount || 0 }}
              </button>
              <button class="ed-btn ed-quiet" :aria-pressed="postState(item.postId).watchedLater" @click="toggleWatchLater(item.postId)">
                {{ postState(item.postId).watchedLater ? '已稍后看' : '稍后再看' }}
              </button>
              <button class="ed-btn ed-quiet" :aria-expanded="Boolean(commentMap[item.postId])" @click="toggleComments(item.postId)">
                <AppIcon name="comment" :size="15" />{{ commentMap[item.postId] ? '收起评论' : '评论' }} {{ item.commentCount || 0 }}
              </button>
            </div>

            <div v-if="commentMap[item.postId]" class="comment-panel">
              <div class="comment-block">
                <div v-if="!commentMap[item.postId].length" class="ed-meta">还没有评论，来写第一条。</div>
                <div v-for="c in commentMap[item.postId]" :key="c.commentId" class="comment-item">
                  <strong>{{ c.username }}：</strong>{{ c.content }}
                </div>
              </div>
              <form v-if="isLoggedIn" class="comment-input-row" @submit.prevent="sendComment(item.postId)">
                <input v-model="commentInputs[item.postId]" class="ed-field" aria-label="写评论" placeholder="写评论…" :maxlength="COMMENT_CONTENT_LIMIT" :disabled="commentPending[item.postId]" />
                <button type="submit" class="ed-btn ed-primary" :disabled="commentPending[item.postId] || !String(commentInputs[item.postId] || '').trim()">{{ commentPending[item.postId] ? '发送中…' : '发送' }}</button>
              </form>
              <RouterLink v-else class="ed-link" to="/login">登录后评论</RouterLink>
              <p v-if="commentErrors[item.postId]" class="ed-error" role="alert">{{ commentErrors[item.postId] }}</p>
            </div>
          </article>
        </div>

        <nav class="pagination-bar" aria-label="帖子结果页码" :class="{ 'single-page': !loading && totalPages <= 1 }">
          <button type="button" class="ed-btn" :disabled="page <= 1 || loading" @click="changePage(page - 1)">上一页</button>
          <span class="ed-meta">第 {{ page }} / {{ totalPages }} 页</span>
          <button type="button" class="ed-btn" :disabled="page >= totalPages || loading" @click="changePage(page + 1)">下一页</button>
        </nav>
      </section>

      <aside v-if="notices.length || newsList.length" class="ed-surface community-rail" aria-label="社区动态">
        <section v-if="notices.length">
          <div class="rail-head"><h2>平台公告</h2><RouterLink class="ed-link" to="/#site-notices">全部</RouterLink></div>
          <template v-for="notice in notices.slice(0, 6)" :key="notice.noticeId">
            <details v-if="notice.content?.length > 130 || notice.content?.split('\n').length > 3" class="rail-item">
              <summary>{{ notice.title }}</summary>
              <p class="ed-hint notice-copy">{{ notice.content }}</p>
            </details>
            <div v-else class="rail-item">
              <strong>{{ notice.title }}</strong>
              <p class="ed-hint notice-copy">{{ notice.content }}</p>
            </div>
          </template>
        </section>
        <section v-if="newsList.length">
          <div class="rail-head"><h2>滑板资讯</h2><RouterLink class="ed-link" to="/#skate-news">全部</RouterLink></div>
          <RouterLink v-for="item in newsList.slice(0, 6)" :key="item.newsId"
            :to="{ path: '/news/' + item.newsId, query: { ...listQuery(), source: 'community' } }"
            class="rail-item rail-link" @click="rememberLink">
            <strong>{{ item.title }}</strong>
            <time v-if="item.createTime" class="ed-meta" :datetime="item.createTime">{{ absoluteDate(item.createTime) }}</time>
          </RouterLink>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.equipment-filter { display: flex; align-items: center; flex-wrap: wrap; gap: 9px 12px; margin-bottom: 14px; padding: 12px 16px; border-radius: 16px; }
.equipment-filter div { flex: 1 1 140px; min-width: 0; overflow-wrap: anywhere; }
.equipment-filter p { margin: 0; }
.post-gear-link { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-height: 34px; padding: 3px 7px; border-radius: 7px; background: var(--lg-soft, var(--surface-muted)); color: var(--lg-accent, var(--accent)); font-size: 13px; font-weight: 650; overflow-wrap: anywhere; }
.community-page { max-width: 1280px; margin-inline: auto; }
.community-columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(230px, 23%); align-items: start; gap: 20px; }
.no-side-content .community-columns { grid-template-columns: minmax(0, 1fr); }
.feed-toolbar { display: grid; grid-template-columns: minmax(0, 1fr) minmax(144px, 16%) minmax(144px, 16%); gap: 8px; margin-bottom: 14px; }
.feed-toolbar p { grid-column: 1 / -1; }
.feed-toolbar select { padding-right: 8px; }
.search-line, .comment-input-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 7px; }
.search-line button { border-radius: 12px; }
.community-scene { padding-block: 4px; }
.results-bar, .result-title, .result-actions { display: flex; align-items: center; min-width: 0; gap: 6px 10px; }
.results-bar { justify-content: space-between; flex-wrap: wrap; min-height: 52px; border-bottom: 1px solid var(--ed-line); }
.results-heading, .rail-head h2 { font-size: 16px; line-height: 24px; }
.result-title { order: -1; }
.result-count { white-space: nowrap; }
.result-actions { gap: 2px; }
.editorial .ed-quiet {
  color: var(--ed-accent);
  background: transparent;
  border-color: transparent;
  border-radius: 9px;
  font-size: 13px;
  padding-inline: 8px;
}
.editorial .ed-quiet:hover:not(:disabled) { background: var(--ed-soft); }
.recommend-note, .loading-results { padding-block: 9px; }
.visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.community-page .post-card-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: 'title' 'copy' 'actions' 'comments';
  align-items: start;
  gap: 4px 16px;
  margin: 0;
  padding: 15px 0 8px;
  border: 0;
  border-bottom: 1px solid var(--ed-line);
  border-radius: 0;
  box-shadow: none;
  background: transparent;
}
.community-page .post-card-item.has-images {
  grid-template-columns: minmax(0, 1fr) minmax(100px, 15%);
  grid-template-areas: 'title cover' 'copy cover' 'actions actions' 'comments comments';
}
.clickable-title { grid-area: title; font-size: 19px; line-height: 27px; letter-spacing: -.02em; }
.clickable-title a { display: inline; color: inherit; text-decoration: none; }
.clickable-title a:hover, .rail-link:hover strong { text-decoration: underline; text-underline-offset: 3px; }
.post-copy { grid-area: copy; min-width: 0; }
.post-cover-strip { grid-area: cover; position: relative; min-width: 0; }
.post-cover-strip img { display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 10px; background: var(--ed-soft); }
.image-count { position: absolute; right: 5px; bottom: 5px; border-radius: 6px; padding: 2px 5px; font-size: 11px; color: white; background: #172420; }
.post-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0 9px; font-size: 13px; line-height: 20px; color: var(--ed-muted); }
.post-meta time { white-space: nowrap; }
.pinned { color: var(--ed-accent); font-weight: 740; }
.post-content { margin-top: 5px; color: var(--ed-muted); font-size: 15px; line-height: 23px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.actions-row { grid-area: actions; display: flex; align-items: center; flex-wrap: wrap; gap: 2px; }
.actions-row button[aria-pressed=true] { background: var(--lg-primary, #cce785); color: var(--lg-on-primary, #142319); }
.actions-row button[aria-pressed=true]:hover:not(:disabled) { background: var(--lg-primary, #cce785); }
.editorial .actions-row button { padding-inline: 6px; gap: 4px; }
.comment-panel { grid-area: comments; display: grid; gap: 8px; padding-block: 6px; }
.comment-block { background: var(--ed-soft); border-radius: 12px; padding: 10px 12px; font-size: 14px; }
.comment-item { padding-block: 5px; }
.pagination-bar { display: flex; justify-content: center; align-items: center; gap: 12px; padding-block: 12px; }
.pagination-bar.single-page { display: none; }
.community-scene .empty-state { padding: 15px; margin-top: 12px; margin-bottom: 12px; background: var(--ed-soft); border-color: var(--ed-line); }
.community-rail { display: grid; gap: 15px; }
.community-rail section + section { border-top: 1px solid var(--ed-line); padding-top: 10px; }
.rail-head { display: flex; justify-content: space-between; align-items: center; gap: 9px; min-height: 44px; }
.rail-head a { font-size: 13px; line-height: 20px; padding: 9px 0; }
.rail-item { display: grid; gap: 2px; padding: 9px 0; border-top: 1px solid var(--ed-line); font-size: 14px; line-height: 21px; }
.rail-item summary { cursor: pointer; font-weight: 680; }
.rail-item:not([open]) .notice-copy { white-space: pre-wrap; }
.rail-item[open] .notice-copy { margin-top: 5px; white-space: pre-wrap; }
@media (max-width: 360px) {
  .editorial .actions-row button { padding-inline: 5px; }
  .actions-row svg { display: none; }
}
@media (max-width: 950px) {
  .community-columns { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .feed-toolbar { grid-template-columns: repeat(2, minmax(0, 1fr)); margin-bottom: 10px; }
  .search-line { grid-column: 1 / -1; }
  .community-scene, .community-rail { padding-inline: 12px; }
  .community-page .post-card-item { gap: 3px 10px; padding-top: 12px; }
  .community-page .post-card-item.has-images { grid-template-columns: minmax(0, 1fr) 74px; }
  .clickable-title { font-size: 17px; line-height: 23px; }
  .post-content { font-size: 14px; line-height: 21px; }
  .results-bar { gap: 4px; }
  .result-title { flex-wrap: wrap; gap: 0 6px; }
}
</style>
