<script setup>
import { inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import { cancelPageFocus } from '../utils/pageFocus'
import { groupResults, resultLocation, searchExcerpt } from '../utils/searchResults'
import { getAuthChangedEventName } from '../utils/auth'
import AppIcon from './AppIcon.vue'
import ContentSkeleton from './ContentSkeleton.vue'

const router = useRouter()
const route = useRoute()
const query = inject('searchKeyword')
const dialog = ref(null)
const input = ref(null)
const results = ref([])
const state = ref('idle')
const error = ref('')
const expanded = ref([])
let requestId = 0
let lastVisit = null

function resetResults() {
  requestId++
  results.value = []
  expanded.value = []
  error.value = ''
  state.value = 'idle'
}
watch(query, resetResults, { flush: 'sync' })

function clearSearch() {
  query.value = ''
  input.value?.focus()
}

async function search() {
  const keyword = query.value.trim()
  if (!keyword) return clearSearch()
  const request = ++requestId
  state.value = 'loading'
  error.value = ''
  results.value = []
  expanded.value = []
  input.value.focus()
  try {
    const rows = await api.publicSearch({ keyword, limit: 12 })
    if (request !== requestId) return
    if (!Array.isArray(rows)) throw new Error('搜索结果暂时不可用，请重试。')
    results.value = groupResults(rows).map(item => ({
      ...item,
      excerpt: searchExcerpt(item.summary, keyword),
      related: item.related.map(related => ({ ...related, excerpt: searchExcerpt(related.summary, keyword) }))
    }))
    state.value = 'ready'
  } catch (e) {
    if (request !== requestId) return
    error.value = e.message || '搜索失败，请重试。'
    state.value = 'error'
  }
}

function open(run = false) {
  cancelPageFocus()
  if (!dialog.value.open) dialog.value.showModal()
  input.value.focus()
  if (run) search()
}
defineExpose({ open, resetSearch: forget })

function toggleMore(path) {
  expanded.value = expanded.value.includes(path) ? expanded.value.filter(item => item !== path) : [...expanded.value, path]
}

function close() {
  if (state.value === 'loading') resetResults()
  dialog.value.close()
  if (route.path === '/' && route.hash === '#home-search') router.replace('/')
}

function forget() {
  lastVisit = null
  query.value = ''
  resetResults()
  if (dialog.value?.open) dialog.value.close()
}

// Keep transient search state in memory, never in localStorage or a shared URL.
// Returning immediately from a result reopens the same list at the visited link.
const stop = router.afterEach(async (to, from, failure) => {
  if (failure || !dialog.value) return
  if (dialog.value.open) {
    const result = [...dialog.value.querySelectorAll('a')].find(a => a.getAttribute('href') === to.fullPath)
    lastVisit = result ? { origin: from.fullPath, destination: to.fullPath } : null
    dialog.value.close()
    return
  }
  const returning = lastVisit && from.fullPath === lastVisit.destination && to.fullPath === lastVisit.origin
  if (!returning && !(to.path === '/' && to.hash === '#home-search')) return
  lastVisit = null
  await nextTick()
  if (!dialog.value || route.fullPath !== to.fullPath) return
  open()
  if (returning) {
    const visited = [...dialog.value.querySelectorAll('a')].find(a => a.getAttribute('href') === from.fullPath)
    visited?.focus()
  }
})
onMounted(() => {
  if (route.path === '/' && route.hash === '#home-search') open()
  window.addEventListener(getAuthChangedEventName(), forget)
})
onBeforeUnmount(() => {
  stop()
  requestId++
  window.removeEventListener(getAuthChangedEventName(), forget)
})
</script>

<template>
  <dialog id="global-search" ref="dialog" aria-labelledby="search-title" @cancel.prevent="close"
    @click.self="close">
    <div class="search-body">
      <div class="search-head">
        <h2 id="search-title">全站搜索</h2>
        <button type="button" aria-label="关闭搜索" @click="close"><AppIcon name="x" /></button>
      </div>
      <form role="search" class="search-form" @submit.prevent="search">
        <input ref="input" v-model="query" aria-label="搜索关键词" maxlength="50" placeholder="搜动作、帖子或场地" autocomplete="off" />
        <button type="submit" :disabled="state === 'loading' || !query.trim()">搜索</button>
      </form>
      <div class="search-meta">
        <span role="status">
          <template v-if="state === 'loading'">正在搜索…</template>
          <template v-else-if="state === 'ready' && !results.length">没有匹配结果，换个关键词试试。</template>
          <template v-else-if="state === 'ready'">“{{ query.trim() }}” 的搜索结果</template>
          <template v-else-if="state === 'idle'">试试下面的关键词</template>
        </span>
        <button v-if="query" type="button" class="clear-search" @click="clearSearch">清空搜索</button>
      </div>
      <div v-if="error" class="error" role="alert">{{ error }} <button type="button" @click="search">重试</button></div>
      <div v-if="state === 'idle' || (state === 'ready' && !results.length)" class="suggestions">
        <button v-for="word in ['脚刹', '护具', '同城活动']" :key="word" type="button"
          @click="query = word; search()">{{ word }}</button>
      </div>
      <ContentSkeleton v-if="state === 'loading'" label="正在搜索" :announce="false" />
      <div v-if="results.length" class="unified-search-results">
        <div v-for="item in results" :key="item.path" class="search-group">
          <RouterLink class="search-result-card" :to="resultLocation(router, item.path)">
            <span class="search-result-meta">{{ item.label }} <time v-if="item.time">{{ item.time }}</time></span>
            <strong>{{ item.title }}</strong>
            <span v-if="item.summary" class="summary">{{ item.excerpt.before }}<mark v-if="item.excerpt.match">{{ item.excerpt.match }}</mark>{{ item.excerpt.after }}</span>
          </RouterLink>
          <template v-if="item.related.length">
            <button type="button" :aria-expanded="expanded.includes(item.path)" @click="toggleMore(item.path)">
              {{ expanded.includes(item.path) ? '收起' : '展开' }}另外 {{ item.related.length }} 条同标题资讯
            </button>
            <template v-if="expanded.includes(item.path)">
              <RouterLink v-for="more in item.related" :key="more.path" class="search-result-card related"
                :to="resultLocation(router, more.path)">
                <span class="search-result-meta">{{ more.label }} <time v-if="more.time">{{ more.time }}</time></span>
                <strong>{{ more.title }}</strong>
                <span v-if="more.summary" class="summary">{{ more.excerpt.before }}<mark v-if="more.excerpt.match">{{ more.excerpt.match }}</mark>{{ more.excerpt.after }}</span>
              </RouterLink>
            </template>
          </template>
        </div>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
#global-search {
  width: min(680px, 100% - 32px);
  max-width: none;
  max-height: min(80dvh, 820px);
  margin: min(12dvh, 110px) auto auto;
  padding: 0;
  border: 1px solid var(--lg-border);
  border-radius: 24px;
  box-shadow: 0 24px 70px #06191033;
  background: var(--lg-surface);
  color: var(--lg-text);
  overscroll-behavior: contain;
}
#global-search::backdrop { background: #0c1e1980; }
.search-body { padding: clamp(18px, 3vw, 28px); }
.search-head, .search-form, .search-meta, .suggestions { display: flex; align-items: center; gap: 12px; }
.search-head, .search-meta { justify-content: space-between; }
.search-head h2 { margin: 0; font-size: 25px; line-height: 32px; }
.search-body button {
  display: inline-grid;
  place-items: center;
  flex: none;
  min-width: 44px;
  min-height: 44px;
  border-radius: 12px;
  border: 0;
  box-shadow: none;
  color: var(--lg-text);
  font-size: 14px;
  font-weight: 650;
  background: var(--lg-soft);
}
.search-body button:hover { background: var(--lg-tone); }
.search-body .search-form { margin-top: 18px; }
.search-form input { min-width: 0; min-height: 48px; border-color: var(--lg-input-border); }
.search-form button { background: var(--lg-primary); color: var(--lg-on-primary); padding-inline: 19px; min-height: 48px; }
.search-meta { min-height: 52px; color: var(--lg-muted); font-size: 14px; overflow-wrap: anywhere; }
.search-meta .clear-search, .search-group button { color: var(--lg-accent); background: transparent; }
.suggestions { gap: 8px; flex-wrap: wrap; }
.search-group { border-top: 1px solid var(--lg-border); }
.search-result-card { display: grid; gap: 3px; padding: 14px 4px; overflow-wrap: anywhere; border-radius: 8px; }
.search-result-card:hover { color: var(--lg-accent); text-decoration: underline; }
.search-result-meta { display: flex; gap: 14px; color: var(--lg-muted); font-size: 13px; line-height: 20px; }
.summary {
  font-size: 15px; color: var(--lg-muted);
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
}
.summary mark { color: var(--lg-text); background: var(--lg-tone); border-radius: 3px; padding: 0 1px; }
@media (prefers-reduced-motion: no-preference) {
  #global-search[open] { animation: search-open 180ms cubic-bezier(.2,.8,.3,1); }
  @keyframes search-open { from { opacity: .25; transform: translateY(-6px) scale(.99); } }
}
.related { padding-left: 20px; }
#global-search :where(a,button,input) { scroll-margin-top: 14px; scroll-margin-bottom: 14px; }
</style>
