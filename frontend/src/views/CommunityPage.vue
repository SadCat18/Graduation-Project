<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import SkateboardSketch from '../components/SkateboardSketch.vue'
import { api } from '../api'
import { categoryGroup, categoryMatches, usePublicCategories } from '../utils/publicCategories'
import { getAuthChangedEventName, getRole, getToken } from '../utils/auth'
import { loadCachedPublic } from '../utils/requestCache'
import { parseImages } from '../utils/url'
import { focusContent } from '../utils/pageFocus'
import {
  communityPostLocation, communityQueryPage as queryPage, communityQuerySort as querySort,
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
const commentMap = reactive({})
const postUiState = reactive({})
const keyword = ref(normalizeKeyword(route.query.keyword))
const keywordDraft = ref(keyword.value)
const resultsHeading = ref(null)
const enabledFilters = computed(() => Boolean(selectedCategory.value || keyword.value || selectedSort.value !== 'latest'))
const selectedCategory = ref(queryText(route.query.category))
const selectedSort = ref(querySort(route.query.sort))
const { options: categoryOptions, metadata: categoryMetadata, legacyOptions, loading: categoriesLoading, error: categoriesError, load: fetchCategories } = usePublicCategories('filter')
const categoryNotice=ref('')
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
  { label: '最新', value: 'latest' },
  { label: '热门', value: 'hot' },
  { label: '仅看推荐', value: 'recommended' },
  { label: '高赞', value: 'likes' },
  { label: '热评', value: 'comments' }
]
const isLoggedIn = authPresent
const totalPages = computed(() => Math.max(1, Math.ceil((total.value || 0) / pageSize)))
const listSummary = computed(() => {
  const categoryText = selectedCategory.value === '' ? '全部分类' : knownCategory(selectedCategory.value) ? selectedCategory.value : '正在核对筛选标签'
  const sortText = sortOptions.find(item => item.value === selectedSort.value)?.label || '最新'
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
    keyword: keyword.value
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

async function selectCategory(category) {
  if (selectedCategory.value === category) return
  selectedCategory.value = category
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
  const context = Object.freeze({ category: selectedCategory.value, sort: selectedSort.value, keyword: keyword.value.trim(), page: page.value, token: getToken(), role: getRole() })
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
      const res = await api.posts({ page: context.page, size: pageSize, keyword: context.keyword, category: context.category, sort: context.sort === 'recommended' ? 'hot' : context.sort })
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
  const sameFilters = route.path === '/community' && ['category', 'sort', 'keyword'].every(key => current[key] === context[key])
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
  keywordDraft.value = keyword.value = ''
  page.value = 1
  syncingQuery = false
  categoryNotice.value = ''
  syncUrl()
  await loadPosts()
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
  if (!commentInputs[postId]) return
  try {
    await api.createComment(postId, { content: commentInputs[postId], parentId: 0 })
    commentInputs[postId] = ''
    await loadComments(postId)
    updatePostLocally(postId, (item) => ({
      ...item,
      commentCount: Number(item.commentCount || 0) + 1
    }))
  } catch (e) {
    showActionError(e, '评论发送失败，请稍后重试')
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
  const requested=queryText(route.query.category),category=categoryMetadata.value && !knownCategory(requested) ? '' : requested,sort=querySort(route.query.sort),nextPage=queryPage(route.query.page),kw=normalizeKeyword(route.query.keyword)
  const refreshNeeded = seenRefresh !== communityRefreshVersion()
  seenRefresh = communityRefreshVersion()
  if (!refreshNeeded && category===selectedCategory.value && sort===selectedSort.value && nextPage===page.value && kw===keyword.value) return
  syncingQuery=true;selectedCategory.value=category;selectedSort.value=sort;page.value=nextPage;keyword.value=kw;keywordDraft.value=kw;syncingQuery=false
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
  <div class="page-grid community-page" :class="{ 'no-side-content': !notices.length && !newsList.length }">
    <section>
      <div class="community-scene">
        <div class="section-head community-heading">
          <div>
            <p class="community-kicker">社区 / 滑手交流</p>
            <h1>帖子广场</h1>
            <p class="muted">聊动作、装备、路线，分享这次练板的收获。</p>
          </div>
          <div class="community-heading-actions">
            <button class="btn-soft" @click="loadPosts">刷新</button>
            <button class="btn-primary" @click="goPublish()">
              <AppIcon name="plus" :size="15" />
              发布新帖子
            </button>
          </div>
        </div>

        <div class="feed-toolbar">
          <form class="search-line" role="search" @submit.prevent="applyKeywordSearch">
            <input
              v-model="keywordDraft"
              aria-label="搜索帖子"
              maxlength="50"
              placeholder="搜索标题、正文、路线或装备..."
            />
            <button class="btn-primary" type="submit">
              <AppIcon name="search" :size="15" />
              搜索
            </button>
          </form>
          <p v-if="categoriesLoading" role="status">分类加载中…</p>
          <p v-if="categoryNotice" role="status">{{ categoryNotice }}</p>
          <p v-if="categoriesError" role="alert">分类加载失败：{{ categoriesError }} <button type="button" @click="loadCategories">重试分类</button></p>
          <div class="chip-row" role="group" aria-label="帖子分类">
            <button type="button" :class="['filter-chip', { active: selectedCategory === '' }]" :aria-pressed="selectedCategory === ''" @click="selectCategory('')">全部</button>
            <button
              v-for="c in categoryOptions"
              :key="c.key"
              type="button"
              :class="['filter-chip', { active: (categoryMetadata?.aliasMap?.[selectedCategory] || selectedCategory) === c.key }]"
              :aria-pressed="(categoryMetadata?.aliasMap?.[selectedCategory] || selectedCategory) === c.key"
              @click="selectCategory(c.key)"
            >
              {{ c.label }}
            </button>
          </div>
          <details v-if="legacyOptions.length"><summary>更多标签{{ legacyOptions.some(c=>c.key===selectedCategory) ? ` · ${selectedCategory}` : '' }}</summary><div class="chip-row"><button v-for="c in legacyOptions" :key="c.key" type="button" :aria-pressed="selectedCategory === c.key" @click="selectCategory(c.key)">{{ c.label }}</button></div></details>
          <div class="sort-row" role="group" aria-label="排序方式">
            <button
              v-for="s in sortOptions"
              :key="s.value"
              type="button"
              :class="['sort-chip', { active: selectedSort === s.value }]"
              :aria-pressed="selectedSort === s.value"
              @click="selectedSort = s.value"
            >
              {{ s.label }}
            </button>
          </div>
          <button v-if="enabledFilters" type="button" class="btn-soft clear-filters" @click="clearFilters">清除筛选</button>
        </div>

        <div class="results-bar">
          <h2 ref="resultsHeading" class="results-heading" tabindex="-1">帖子结果</h2>
          <p class="muted" role="status">{{ loading ? '正在加载结果…' : listSummary }}<template v-if="keyword && !loading"> · 「{{ keyword }}」</template></p>
        </div>
        <p v-if="selectedSort === 'recommended'" class="muted recommend-note">{{ isLoggedIn ? '仅显示推荐帖子。' : '登录后可看个性化推荐，当前显示热门帖子。' }}</p>
        <div v-if="loading" class="skate-loading-state">
          <div class="skate-loading-board"><SkateboardSketch class="skate-loading-sketch" /></div>
          <p>正在滑向最新帖子...</p>
        </div>
        <p v-if="error" class="error" role="alert">{{ error }} <button type="button" @click="loadPosts">重试</button></p>
        <div v-if="!loading && !error && !posts.length" class="empty-state">
          <p>{{ enabledFilters ? '没有符合条件的帖子。' : '还没有帖子，分享你的第一条练板记录。' }}</p>
        </div>

        <div v-if="!loading && posts.length" class="motion-list post-motion-list">
          <template v-for="(item, index) in posts" :key="item.postId">
          <p v-if="item.isTop === '1' && posts[index - 1]?.isTop !== '1'" class="item-section-label">置顶 · 不按当前排序</p>
          <p v-else-if="index > 0 && item.isTop !== '1' && posts[index - 1]?.isTop === '1'" class="item-section-label">其他帖子</p>
          <article :class="['post-item', 'post-card-item', { 'has-images': postImages(item).length }]">
            <div v-if="postImages(item).length" class="post-cover-strip">
              <img :src="postImages(item)[0]" alt="" loading="lazy" decoding="async" />
              <span v-if="postImages(item).length > 1" class="image-count">{{ postImages(item).length }} 张</span>
            </div>
            <div class="post-main">
              <div class="post-body">
                <div class="post-header">
                  <div class="post-title-block">
                    <div class="post-tags">
                      <span v-if="item.isTop === '1'" class="tag hot-tag">置顶</span>
                      <span class="tag">主题：{{ item.categoryGroup || categoryGroup(item.category,categoryMetadata) }}</span><span v-if="item.category && item.category !== (item.categoryGroup || categoryGroup(item.category,categoryMetadata))" class="tag">原标签：{{ item.category }}</span>
                    </div>
                    <h3 class="clickable-title"><RouterLink :to="postLocation(item.postId)">{{ item.title }}</RouterLink></h3>
                  </div>
                </div>
                <p class="post-meta">
                  {{ item.authorName || '匿名滑手' }} · Lv{{ item.authorLevel || 1 }} · {{ item.createTime?.replace('T', ' ').slice(0, 16) }}
                </p>
                <p class="post-content">{{ item.content }}</p>
              </div>

              <div class="post-engagement">
                <div class="inline actions-row">
                  <button class="btn-soft" :class="{ 'success-action': postState(item.postId).liked }" :aria-pressed="postState(item.postId).liked" @click="toggleLike(item.postId)">
                    <AppIcon name="like" :size="14" />
                    {{ postState(item.postId).liked ? '已赞' : '点赞' }} {{ item.likeCount || 0 }}
                  </button>
                  <button class="btn-soft" :class="{ 'success-action': postState(item.postId).collected }" :aria-pressed="postState(item.postId).collected" @click="toggleCollect(item.postId)">
                    <AppIcon name="collect" :size="14" />
                    {{ postState(item.postId).collected ? '已收藏' : '收藏' }} {{ item.collectCount || 0 }}
                  </button>
                  <button class="btn-soft" :class="{ 'success-action': postState(item.postId).watchedLater }" :aria-pressed="postState(item.postId).watchedLater" @click="toggleWatchLater(item.postId)">
                    {{ postState(item.postId).watchedLater ? '已稍后看' : '稍后再看' }}
                  </button>
                  <button class="btn-soft" :aria-expanded="Boolean(commentMap[item.postId])" @click="toggleComments(item.postId)">
                    <AppIcon name="comment" :size="14" />
                    {{ commentMap[item.postId] ? '收起评论' : '评论' }} {{ item.commentCount || 0 }}
                  </button>
                </div>
              </div>

              <div v-if="commentMap[item.postId]" class="comment-panel">
                <div class="comment-block">
                  <div v-if="!commentMap[item.postId].length" class="comment-empty">还没有评论，来抢第一条。</div>
                  <div v-for="c in commentMap[item.postId]" :key="c.commentId" class="comment-item">
                    <strong>{{ c.username }}：</strong>{{ c.content }}
                  </div>
                </div>

                <div v-if="isLoggedIn" class="inline comment-input-row">
                  <input v-model="commentInputs[item.postId]" placeholder="写评论..." />
                  <button class="btn-primary" @click="sendComment(item.postId)">发送</button>
                </div>
                <div v-else class="login-comment-row">
                  <button @click="$router.push('/login')">登录后评论</button>
                </div>
              </div>
            </div>
          </article>
          </template>
        </div>

        <div class="pagination-bar" role="navigation" aria-label="帖子结果页码">
          <button class="btn-soft" :disabled="page <= 1 || loading" @click="changePage(page - 1)">上一页</button>
          <span class="muted">第 {{ page }} / {{ totalPages }} 页（共 {{ total }} 条）</span>
          <button class="btn-soft" :disabled="page >= totalPages || loading" @click="changePage(page + 1)">下一页</button>
        </div>
      </div>
    </section>

    <aside v-if="notices.length || newsList.length">
      <div v-if="notices.length" class="card">
        <div class="section-head"><h2>平台公告</h2></div>
        <div class="motion-list side-motion-list">
          <div
            v-for="(n, index) in notices.slice(0, 6)"
            :key="n.noticeId"
            class="list-item motion-card"
            :style="{ '--motion-index': index }"
          >
            <strong>{{ n.title }}</strong>
            <p class="muted">{{ n.content }}</p>
          </div>
        </div>
      </div>
      <div v-if="newsList.length" class="card">
        <div class="section-head"><h2>滑板资讯</h2></div>
        <div class="motion-list side-motion-list">
          <RouterLink
            v-for="n in newsList.slice(0, 6)"
            :key="n.newsId"
            :to="{ path: `/news/${n.newsId}`, query: { ...listQuery(), source: 'community' } }"
            class="list-item clickable-news-item"
          >
            <strong>{{ n.title }}</strong>
            <p class="muted">{{ n.category || '未分类' }}</p>
          </RouterLink>
        </div>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.community-page.page-grid { max-width: 1240px; margin-inline: auto; grid-template-columns: minmax(0, 1fr) 282px; align-items: start; gap: 24px; }
.community-page.no-side-content { grid-template-columns: minmax(0, 1fr); max-width: 980px; }
.community-page > section, .community-page > aside { min-width: 0; }
.community-scene { padding: 28px; background: var(--lg-surface, var(--surface)); color: var(--lg-text, var(--text)); border: 1px solid var(--lg-border, var(--line)); border-radius: 24px; }
.community-heading { align-items: end; gap: 16px; margin-bottom: 24px; }
.community-kicker { margin: 0 0 8px; color: var(--lg-accent, var(--accent)); font-size: 13px; line-height: 20px; font-weight: 700; }
.community-heading h1 { margin: 0; font-size: clamp(28px, 3.4vw, 42px); line-height: 1.16; }
.community-heading .muted { margin: 8px 0 0; line-height: 1.55; }
.community-heading-actions, .chip-row, .sort-row, .actions-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.feed-toolbar { display: grid; gap: 9px; padding: 14px; border-radius: 16px; background: var(--lg-soft, var(--surface-muted)); }
.feed-toolbar p { margin: 0; }
.search-line { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
.search-line input { min-width: 0; min-height: 46px; }
.community-heading-actions button, .results-bar button, .pagination-bar button, .search-line button { min-height: 44px; }
.chip-row button, .sort-row button, .actions-row button { min-height: 36px; padding: 5px 10px; font-size: 13px; }
.feed-toolbar summary { width: fit-content; cursor: pointer; padding: 5px 0; font-size: 13px; }
.feed-toolbar details .chip-row { padding-block: 4px; }
.community-page :is(.filter-chip, .sort-chip, .chip-row button)[aria-pressed=true] { border-color: var(--lg-primary, var(--primary)); color: var(--lg-on-primary, #fff); background: var(--lg-primary, var(--primary)); }
.results-bar { display: flex; align-items: center; gap: 8px 12px; flex-wrap: wrap; margin: 24px 0 2px; }
.results-heading { margin: 0; font-size: 18px; line-height: 26px; }
.results-bar p, .recommend-note { margin: 0; font-size: 13px; color: var(--lg-muted, var(--text-muted)); }
.clear-filters { justify-self: start; min-height: 32px; font-size: 13px; }
.item-section-label { margin: 12px 0 0; padding-block: 4px; font-size: 13px; color: var(--lg-accent, var(--accent)); font-weight: 700; }
.community-page .post-card-item { display: grid; grid-template-columns: 1fr; gap: 16px; margin: 0; padding: 18px 0; border: 0; border-bottom: 1px solid var(--lg-border, var(--line)); border-radius: 0; box-shadow: none; background: none; align-items: start; }
.community-page .post-card-item.has-images { grid-template-columns: minmax(112px, 164px) minmax(0, 1fr); }
.post-cover-strip { position: relative; min-width: 0; }
.post-cover-strip img { display: block; width: 100%; aspect-ratio: 8 / 5; object-fit: cover; border-radius: 12px; background: var(--lg-soft, var(--surface-muted)); }
.image-count { position: absolute; right: 6px; bottom: 6px; border-radius: 7px; padding: 2px 5px; font-size: 12px; color: white; background: #16201c; }
.post-main, .post-body, .post-title-block { min-width: 0; display: grid; gap: 7px; }
.post-tags { display: flex; flex-wrap: wrap; gap: 5px; }
.hot-tag { color: var(--lg-on-primary, #fff); background: var(--lg-primary, var(--primary)); }
.clickable-title { margin: 0; font-size: 20px; line-height: 28px; overflow-wrap: anywhere; }
.clickable-title a, .clickable-news-item { display: block; color: inherit; text-decoration: none; }
.clickable-title a:hover, .clickable-news-item:hover strong { text-decoration: underline; }
.post-content { margin: 0; color: var(--lg-muted, var(--text-soft)); font-size: 15px; line-height: 23px; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.post-meta { margin: 0; color: var(--lg-muted, var(--text-muted)); font-size: 13px; line-height: 20px; font-variant-numeric: tabular-nums; }
.actions-row { gap: 6px; margin-top: 5px; }
.actions-row button { display: inline-flex; align-items: center; gap: 5px; }
.comment-panel { display: grid; gap: 8px; margin-top: 8px; }
.comment-block { background: var(--lg-soft, var(--surface-muted)); border-radius: 12px; padding: 10px 12px; }
.comment-item { overflow-wrap: anywhere; padding: 6px 0; }
.comment-input-row input { flex: 1; min-width: 100px; }
.pagination-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 20px; text-align: center; }
.pagination-bar span { font-size: 13px; }
.community-page aside { display: grid; gap: 16px; }
.community-page aside > .card { padding: 17px; border-radius: 20px; background: var(--lg-surface, var(--surface)); box-shadow: none; }
.community-page aside h2 { margin: 0; font-size: 18px; }
.community-page aside .list-item { line-height: 1.5; overflow-wrap: anywhere; padding-block: 9px; }
.community-page aside .list-item p { margin: 3px 0 0; font-size: 13px; }
@media (max-width: 1000px) { .community-page.page-grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 620px) {
  .community-scene { padding: 16px; border-radius: 18px; }
  .community-heading { align-items: start; }
  .community-page .post-card-item.has-images { grid-template-columns: minmax(0, 1fr); }
  .post-cover-strip { max-width: 240px; }
}
</style>
