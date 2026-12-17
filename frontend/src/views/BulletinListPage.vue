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
const typeOptions = BULLETIN_TYPES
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
const latestElsewhere = computed(() => query.value.type
  ? latest.value.filter(item => item.bulletinType !== activeType.value).slice(0, 4)
  : [])
const archivePreview = computed(() => !archived.value ? groups.value.archive.slice(0, 2) : [])
const showRail = computed(() => Boolean(latestElsewhere.value.length || archivePreview.value.length))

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
    <header class="ed-page-head index-head">
      <h1>社区快讯</h1>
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
        <select class="ed-field" aria-label="快讯分类" :value="query.type || ''" @change="update({ type: $event.target.value, archive: undefined })">
          <option value="">全部分类</option>
          <option v-for="type in typeOptions" :key="type">{{ type }}</option>
        </select>
        <select class="ed-field sorting" aria-label="快讯排序" :value="activeSort" @change="update({ sort: $event.target.value })">
          <option v-for="option in BULLETIN_SORT_OPTIONS" :key="option.value" :disabled="option.value === 'city'" :value="option.value">
            {{ option.label }}{{ option.value === 'city' ? '（暂无地区数据）' : '' }}
          </option>
        </select>
      </div>
      <p v-if="activeSort === 'hot'" class="ed-hint sort-note">热门快讯按发布时间、图文完整度和分类综合排序，不代表阅读量。</p>

      <div class="index-columns" :class="{ 'has-rail': showRail }">
        <div class="ed-surface digest" :class="{ 'historical-bulletins': archived }">
          <h2 ref="results" tabindex="-1" class="ed-kicker" aria-live="polite">
            {{ archived ? '往期快讯' : '已发布快讯' }} · {{ items.length }} 条<span v-if="totalPages > 1"> · 第 {{ page }} 页</span>
          </h2>
          <p v-if="archived && items.length" class="ed-meta age-note">
            {{ groups.recent.length ? '' : '暂无其他快讯。' }}按发布日期归档，实际活动日期请核对原文。
          </p>
          <RouterLink v-if="lead" class="lead top-card" :class="{ 'with-cover': cover && badCover !== cover }"
            :to="detailLink(lead)" :aria-label="'读完整快讯：' + lead.title" @click="remember">
            <div>
              <h3>{{ lead.title }}</h3>
              <p class="ed-meta byline">{{ absoluteDate(lead.createTime) }} · {{ bulletinStatus(lead) }} · {{ lead.publisherName || '匿名发布' }}</p>
              <p v-if="lead.content" class="excerpt">{{ lead.content }}</p>
              <span class="ed-link">读完整快讯 <AppIcon name="arrow-right" :size="15" /></span>
            </div>
            <img v-if="cover && badCover !== cover" :src="cover" alt="" decoding="async" fetchpriority="high" @error="badCover = cover" />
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
          <div v-if="archived && groups.recent.length" class="archive-switch">
            <button class="ed-btn" type="button" @click="update({ archive: undefined }, true)">返回已发布快讯</button>
          </div>
        </div>

        <aside v-if="showRail" class="ed-surface bulletin-rail" aria-label="其他快讯">
          <section v-if="archivePreview.length" class="historical-bulletins">
            <h2>往期快讯</h2>
            <p class="ed-meta age-note">按发布日期归档，实际活动日期请核对原文。</p>
            <RouterLink v-for="item in archivePreview" :key="item.bulletinId" :to="detailLink(item)" @click="remember">
              <span>{{ item.title }}</span>
              <span class="ed-meta">{{ absoluteDate(item.createTime) }} · {{ bulletinStatus(item) }}</span>
            </RouterLink>
            <button class="ed-btn" type="button" @click="update({ archive: '1' }, true)">查看往期快讯（{{ groups.archive.length }}）</button>
          </section>
          <section v-if="latestElsewhere.length">
            <h2>全站最新 <span class="ed-meta">其他分类</span></h2>
            <RouterLink v-for="item in latestElsewhere" :key="item.bulletinId" :to="detailLink(item)" @click="remember">
              <span>{{ item.title }}</span>
              <span class="ed-meta">{{ absoluteDate(item.createTime) }} · {{ bulletinStatus(item) }}</span>
            </RouterLink>
          </section>
        </aside>
      </div>
    </template>
  </section>
</template>

<style scoped>
.bulletin-index { max-width: 1120px; margin-inline: auto; }
.index-filters { display: grid; grid-template-columns: repeat(2, minmax(0, 164px)); gap: 8px; margin-bottom: 14px; }
.index-filters select { font-size: 15px; }
.sort-note { margin: -6px 0 12px; font-size: 13px; }
.index-columns { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; align-items: start; }
.index-columns.has-rail { grid-template-columns: minmax(0, 1fr) minmax(230px, 23%); }
.digest { padding-block: 12px; }
.digest h3, .bulletin-rail h2 { font-size: 18px; line-height: 26px; letter-spacing: -.015em; }
.age-note, .byline { margin-top: 4px; }
.lead { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 14px; min-height: 68px; padding-block: 12px; }
.lead.with-cover { grid-template-columns: minmax(0, 1fr) minmax(0, 184px); }
.lead img { width: 100%; aspect-ratio: 3 / 2; object-fit: cover; border-radius: 12px; }
.lead h3 { font-size: clamp(19px, 2vw, 24px); line-height: 1.25; }
.excerpt {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  color: var(--ed-muted);
  margin: 4px 0 5px;
  font-size: 15px;
  line-height: 22px;
}
.lead .ed-link { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; }
.digest-row { min-height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 7px 12px; border-top: 1px solid var(--ed-line); padding-block: 10px; }
.digest-row > span { flex: none; font-variant-numeric: tabular-nums; }
.no-items { padding-block: 14px; }
.bulletin-rail { padding-block: 16px; }
.bulletin-rail section + section { margin-top: 13px; padding-top: 11px; border-top: 1px solid var(--ed-line); }
.bulletin-rail h2 span { margin-inline-start: 4px; font-weight: 450; }
.bulletin-rail a { display: grid; gap: 2px; padding-block: 9px; font-size: 14px; font-weight: 600; border-bottom: 1px solid var(--ed-line); }
.bulletin-rail a:last-child { border-bottom: 0; padding-bottom: 0; }
.bulletin-rail a .ed-meta { font-weight: 450; }
.bulletin-rail button { margin-top: 9px; }
.bulletin-rail a:hover span:first-child, .digest a:hover h3 { text-decoration: underline; text-underline-offset: 4px; }
.digest-pages, .archive-switch { display: flex; align-items: center; gap: 8px; justify-content: center; padding-top: 10px; border-top: 1px solid var(--ed-line); }
.digest-pages + .archive-switch { border: 0; }
@media (max-width: 950px) {
  .index-columns.has-rail { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .index-filters { grid-template-columns: repeat(2, minmax(0, 1fr)); margin-bottom: 10px; }
  .digest, .bulletin-rail { padding-inline: 13px; }
  .lead { gap: 9px; }
  .lead.with-cover { grid-template-columns: minmax(0, 1fr) 78px; }
  .lead img { aspect-ratio: 4 / 3; border-radius: 9px; }
  .digest-row { align-items: start; flex-direction: column; gap: 0; }
  .digest-row h3 { font-size: 16px; line-height: 22px; }
}
</style>
