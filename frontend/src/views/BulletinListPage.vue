<script setup>
import { computed, nextTick, onActivated, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import AppIcon from '../components/AppIcon.vue'
import { absoluteDate } from '../utils/publicDisplay'
import { bulletinQuery, bulletinStatus, isHistoricalBulletin } from '../utils/bulletinDisplay'
import { firstImage } from '../utils/url'
import { BULLETIN_SORT_OPTIONS, BULLETIN_TYPES } from '../constants/bulletin'
import './editorial.css'

defineOptions({ name: 'BulletinListPage' })

const router = useRouter()
const route = useRoute()
const list = ref([])
const loading = ref(true)
const failed = ref(false)
const typeOptions = ['全部', ...BULLETIN_TYPES]
const pageSize = 8
const results = ref(null)
const query = ref(bulletinQuery(route.query))
const activeType = computed(() => query.value.type || '全部')
const activeSort = computed(() => query.value.sort || 'latest')
const badCover = ref('')
let lastLink

// This page is kept alive. Do not let a detail page or another route's query
// change the cached filters, page, or focused link while it is off screen.
watch(() => route.fullPath, () => {
  if (route.path === '/bulletins') query.value = bulletinQuery(route.query)
})
onActivated(async () => {
  const saved = lastLink
  lastLink = null
  if (!saved) return
  // During an out-in transition the previous detail can be shorter than this
  // list. Restore only once the cached list has its own full scroll height.
  await nextTick()
  if (route.fullPath !== saved.path || !saved.link.isConnected) return
  saved.link.focus({ preventScroll: true })
  window.scrollTo({ top: saved.top, behavior: 'instant' })
})

function hotScore(item, now) {
  const hours = (now - Date.parse(item.createTime)) / 3600000
  const freshness = 100 / (Number.isFinite(hours) ? Math.max(1, hours) : 9999)
  const imageBonus = firstImage(item.imageUrls) ? 12 : 0
  const titleScore = Math.min(20, String(item.title || '').trim().length * 0.45)
  const contentScore = Math.min(35, String(item.content || '').trim().length * 0.12)
  const cityBoost = String(item.bulletinType || '').includes('同城') ? 8 : 0
  return freshness + imageBonus + titleScore + contentScore + cityBoost
}

const latest = computed(() => [...list.value].sort((a, b) =>
  (Date.parse(b.createTime) || 0) - (Date.parse(a.createTime) || 0)))
const groups = computed(() => {
  const now = Date.now()
  const data = latest.value.filter(item => activeType.value === '全部' || item.bulletinType === activeType.value)
  if (activeSort.value === 'hot') data.sort((a, b) => hotScore(b, now) - hotScore(a, now))
  const recent = []
  const archive = []
  for (const item of data) (isHistoricalBulletin(item, now) ? archive : recent).push(item)
  return { recent, archive }
})
const archived = computed(() => query.value.archive === '1' || (!groups.value.recent.length && groups.value.archive.length > 0))
const items = computed(() => archived.value ? groups.value.archive : groups.value.recent)
const totalPages = computed(() => Math.max(1, Math.ceil(items.value.length / pageSize)))
const filters = computed(() => bulletinQuery(query.value, totalPages.value))
const page = computed(() => Number(filters.value.page || 1))
const lead = computed(() => page.value === 1 ? items.value[0] : null)
const cover = computed(() => firstImage(lead.value?.imageUrls))
const rows = computed(() => items.value.slice(lead.value ? 1 : (page.value - 1) * pageSize, page.value * pageSize))

watch([loading, filters], () => {
  if (route.path !== '/bulletins' || loading.value || failed.value) return
  // Normalize stale shared links, including the formerly selectable city sort.
  if (['type', 'sort', 'archive', 'page'].some(key => route.query[key] !== filters.value[key])) {
    router.replace({ path: route.path, query: filters.value, hash: route.hash })
  }
})

async function update(patch, moveToResults = false) {
  const next = bulletinQuery({ ...filters.value, page: undefined, ...patch })
  await router.replace({ path: '/bulletins', query: next })
  if (moveToResults) {
    await nextTick()
    results.value?.focus({ preventScroll: true })
    results.value?.scrollIntoView?.({ block: 'start' })
  }
}

function detailLink(item) {
  return { path: '/bulletins/' + item.bulletinId, query: filters.value }
}

function remember(event) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  lastLink = { path: route.fullPath, link: event.currentTarget, top: window.scrollY }
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    const data = await api.bulletinsAll()
    if (!Array.isArray(data)) throw new Error()
    list.value = data
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="editorial bulletin-index">
    <header class="index-head">
      <div>
        <p class="ed-kicker">滑板社区</p>
        <h1>社区快讯</h1>
      </div>
      <RouterLink class="ed-btn ed-primary" :to="{ path: '/bulletins/publish', query: filters }">
        <AppIcon name="plus" :size="17" />发布快讯
      </RouterLink>
    </header>

    <p v-if="loading" class="ed-surface ed-hint" role="status">正在加载快讯…</p>
    <div v-else-if="failed" class="ed-surface ed-state">
      <p role="alert">快讯加载失败，请稍后重试。</p>
      <button type="button" class="ed-btn" @click="load">重新加载</button>
    </div>
    <template v-else>
      <div class="index-filters">
        <div role="group" class="categories" aria-label="快讯分类">
          <button v-for="type in typeOptions" :key="type" type="button" class="ed-btn category"
            :aria-pressed="activeType === type" @click="update({ type, archive: undefined })">{{ type }}</button>
        </div>
        <select class="ed-field sorting" aria-label="快讯排序" :value="activeSort" @change="update({ sort: $event.target.value })">
          <option v-for="option in BULLETIN_SORT_OPTIONS" :key="option.value" :disabled="option.value === 'city'" :value="option.value">
            {{ option.label }}{{ option.value === 'city' ? '（暂无地区数据）' : '' }}
          </option>
        </select>
      </div>
      <p v-if="activeSort === 'hot'" class="ed-hint sort-note">热门快讯按发布时间、图文完整度和分类综合排序，不代表阅读量。</p>

      <div class="index-columns">
        <div class="ed-surface digest" :class="{ 'historical-bulletins': archived }">
          <h2 ref="results" tabindex="-1" class="ed-kicker" aria-live="polite">
            {{ archived ? '往期快讯' : '已发布快讯' }} · {{ items.length }} 条<span v-if="totalPages > 1"> · 第 {{ page }} 页</span>
          </h2>
          <p v-if="archived && items.length" class="ed-meta age-note">
            {{ groups.recent.length ? '' : '暂无其他快讯。' }}按发布日期归档，实际活动日期请核对原文。
          </p>
          <RouterLink v-if="lead" class="lead top-card" :to="detailLink(lead)" :aria-label="'读完整快讯：' + lead.title" @click="remember">
            <img v-if="cover && badCover !== cover" :src="cover" alt="" decoding="async" fetchpriority="high" @error="badCover = cover" />
            <div>
              <h3>{{ lead.title }}</h3>
              <p class="ed-meta byline">{{ absoluteDate(lead.createTime) }} · {{ bulletinStatus(lead) }} · {{ lead.publisherName || '匿名发布' }}</p>
              <p class="excerpt">{{ lead.content }}</p>
              <span class="ed-link">读完整快讯 <AppIcon name="arrow-right" :size="16" /></span>
            </div>
          </RouterLink>
          <RouterLink v-for="item in rows" :key="item.bulletinId" class="digest-row" :to="detailLink(item)" @click="remember">
            <div>
              <h3>{{ item.title }}</h3>
              <p class="ed-meta">{{ bulletinStatus(item) }} · {{ item.publisherName || '匿名发布' }}</p>
            </div>
            <span class="ed-meta">{{ absoluteDate(item.createTime) }}</span>
          </RouterLink>
          <div v-if="!items.length" class="ed-state no-items">
            <p>这里还没有{{ archived ? '往期快讯' : '快讯' }}。</p>
            <button v-if="activeType !== '全部' || archived" class="ed-btn" type="button" @click="update({ type: undefined, archive: undefined }, true)">查看全部分类</button>
            <RouterLink v-else class="ed-link" to="/community">去社区看帖子</RouterLink>
          </div>
          <nav v-if="totalPages > 1" class="digest-pages" aria-label="快讯分页">
            <button class="ed-btn" type="button" :disabled="page === 1" @click="update({ page: String(page - 1) }, true)">上一页</button>
            <span class="ed-meta">{{ page }} / {{ totalPages }}</span>
            <button class="ed-btn" type="button" :disabled="page >= totalPages" @click="update({ page: String(page + 1) }, true)">下一页</button>
          </nav>
          <section v-if="!archived && groups.archive.length" class="historical-bulletins archive-preview">
            <h3>往期快讯</h3>
            <p class="ed-meta">按发布日期归档，实际活动日期请核对原文。</p>
            <RouterLink v-for="item in groups.archive.slice(0, 2)" :key="item.bulletinId" class="digest-row" :to="detailLink(item)" @click="remember">
              <span>{{ item.title }}</span>
              <span class="ed-meta">{{ absoluteDate(item.createTime) }} · {{ bulletinStatus(item) }}</span>
            </RouterLink>
          </section>
          <div v-if="groups.recent.length && (groups.archive.length || archived)" class="archive-switch">
            <button class="ed-btn" type="button" @click="update({ archive: archived ? undefined : '1' }, true)">
              {{ archived ? '返回已发布快讯' : '查看往期快讯（' + groups.archive.length + '）' }}
            </button>
          </div>
        </div>

        <aside v-if="latest.length" class="ed-surface latest">
          <h2>全站最新</h2>
          <RouterLink v-for="item in latest.slice(0, 5)" :key="item.bulletinId" :to="detailLink(item)" @click="remember">
            <span>{{ item.title }}</span>
            <span class="ed-meta">{{ absoluteDate(item.createTime) }} · {{ bulletinStatus(item) }}</span>
          </RouterLink>
        </aside>
      </div>
    </template>
  </section>
</template>

<style scoped>
.index-head, .index-filters, .categories, .digest-row, .digest-pages, .archive-switch {
  display: flex;
  align-items: center;
  gap: 12px;
}
.index-head { justify-content: space-between; margin: 12px 0 24px; }
.index-head h1 { margin-top: 5px; }
.index-filters { flex-wrap: wrap; justify-content: space-between; margin-bottom: 18px; }
.categories { gap: 7px; flex-wrap: wrap; }
.categories .category { border-radius: 12px; padding-inline: 13px; font-weight: 570; }
.categories .category[aria-pressed=true] { background: var(--lg-coal, #102c27); color: #f3f9ee; border-color: var(--lg-accent, #102c27); }
.index-filters .sorting { width: 144px; padding-inline: 12px; font-size: 14px; font-weight: 610; }
.sort-note { margin-bottom: 16px; }
.index-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(248px, 26%);
  gap: 22px;
  align-items: start;
}
.digest h3, .latest h2 { font-size: 18px; line-height: 26px; letter-spacing: -.015em; }
.age-note, .byline { margin-top: 5px; }
.lead { display: flex; align-items: center; gap: 24px; padding: 18px 0; }
.lead img { flex: none; width: 34%; aspect-ratio: 1.38; max-height: 204px; object-fit: cover; border-radius: 16px; }
.lead h3 { font-size: clamp(20px, 2vw, 25px); line-height: 1.34; }
.excerpt {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  color: var(--ed-muted);
  margin: 10px 0 12px;
  font-size: 15px;
  line-height: 24px;
}
.lead .ed-link { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; }
.digest-row { min-height: 78px; justify-content: space-between; border-top: 1px solid var(--ed-line); padding: 14px 0; }
.digest-row > span { flex: none; font-variant-numeric: tabular-nums; }
.digest-row .ed-meta { margin-top: 3px; }
.no-items { margin-top: 16px; }
.latest a { display: grid; gap: 4px; padding: 13px 0; border-bottom: 1px solid var(--ed-line); font-size: 15px; font-weight: 600; }
.latest a:last-child { border-bottom: none; padding-bottom: 0; }
.latest .ed-meta { font-weight: 440; }
.latest a:hover span:first-child, .digest a:hover h3 { text-decoration: underline; text-underline-offset: 4px; }
.digest-pages, .archive-switch { justify-content: center; padding-top: 16px; border-top: 1px solid var(--ed-line); }
.archive-preview { padding: 18px 0 0; margin-top: 12px; border-top: 1px solid var(--ed-line); }
.archive-preview p { margin: 5px 0 12px; }
.archive-preview .digest-row { min-height: 60px; font-size: 15px; }
.archive-preview .digest-row:hover span:first-child { text-decoration: underline; }
.digest-pages + .archive-switch { border: 0; }
@media (max-width: 960px) {
  .index-columns { grid-template-columns: 1fr; }
}
@media (max-width: 600px) {
  .lead { align-items: stretch; flex-direction: column; gap: 14px; }
  .lead img { width: 100%; aspect-ratio: 2; }
  .digest-row { flex-direction: column; align-items: start; gap: 0; }
  .index-filters .sorting { width: 100%; }
}
</style>
