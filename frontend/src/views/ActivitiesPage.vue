<script setup>
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import { api } from '../api'
import { ACTIVITY_STATUS_LABEL, normalizeActivityStatus } from '../constants/activity'
import { getToken } from '../utils/auth'
import { loadAMap } from '../utils/amap'
import { getCachedResource } from '../utils/requestCache'
import { canCancelSignActivity, canSignActivity, filterActivitiesByExpiry, getActivityStatusLabel } from '../utils/activityExpiry'
import { formatChinaTime } from '../utils/chinaTime'
import { cityDirectory } from '../utils/regions'
import { focusContent } from '../utils/pageFocus'
import { activityAddressLabel, locationPoint, normalizeCity, venueMatches } from '../utils/venueRegion'
import { reviewScoreText, localReviewSummary } from '../utils/localReviews'
import { buildActivityPlaceRecommendations } from '../utils/activityPlaceRecommendations'
import './explore.css'

defineOptions({ name: 'ActivitiesPage' })
const router = useRouter()
const route = useRoute()
const directory = ref([]), regionError = ref(false)
const rows = ref([]), loading = ref(false), loadError = ref(''), total = ref(0)
const places = ref([]), placesLoading = ref(false), placesError = ref(false)
const mapRef = ref(null), mapLoading = ref(false), mapReady = ref(false), mapError = ref(false)
const selectedActivityId = ref(null), compact = ref(false), mobilePanel = ref('list')
const actionId = ref(null), actionText = ref(''), actionError = ref(false)
const now = ref(Date.now())
const advancedFilters = ref(false), advancedToggle = ref(null)
const cityInput = ref(null), mobileTabs = ref(null), mapHeading = ref(null)
const pageSize = 50
let directorySequence = 0
let map = null, markers = [], mapApi, mapPromise, generation = 0, disposed = false, tick
let lastQuery = '', lastPanel = '', active = false
const field = (value, size = 50) => typeof value === 'string' ? value.trim().slice(0, size) : ''
function readFilters(query = {}) {
  return {
    city: field(query.city), district: field(query.district), keyword: field(query.keyword),
    expiry: query.expiry === 'expired' ? 'expired' : 'active',
    placeId: /^[1-9]\d{0,15}$/.test(field(query.placeId)) ? query.placeId : '',
    place: field(query.place, 100)
  }
}
function queryFor(value) {
  const clean = readFilters(value)
  if (clean.expiry === 'active') delete clean.expiry
  return Object.fromEntries(Object.entries(clean).filter(([, v]) => v))
}
const applied = ref(readFilters(route.query))
const activeExtraCount = computed(() => Number(!!applied.value.district) + Number(!!applied.value.keyword))
const filter = reactive({ ...applied.value })
const districtOptions = computed(() => {
  const city = normalizeCity(filter.city, directory.value)
  return directory.value.find(row => row.city === city)?.districts || []
})
const list = computed(() => filterActivitiesByExpiry(rows.value, applied.value.expiry, now.value)
  .filter(item => {
    const { placeId, place } = applied.value
    if (!placeId) return true
    return item.placeId ? String(item.placeId) === placeId :
      Boolean(place && (item.place === place || item.address?.includes(place)))
  }))
const recommendedPlaces = computed(() => buildActivityPlaceRecommendations(
  places.value.filter(item => venueMatches(item, applied.value, directory.value)), list.value, 8
))
const area = computed(() => [applied.value.city, applied.value.district].filter(Boolean).join(' · ') || '全国')
const archive = computed(() => applied.value.expiry === 'expired')
const hasFilter = computed(() => Object.keys(queryFor(applied.value)).length > 0)
function onResize() { compact.value = window.innerWidth <= 768 }
function goPublish() { router.push(getToken() ? '/activities/publish' : '/login') }
function activityLink(item) {
  return { path: `/activities/${item.activityId}`, query: queryFor(applied.value) }
}
function updateCity() {
  filter.district = ''
  filter.placeId = ''
  filter.place = ''
}
async function applyFilter(changes = {}) {
  const next = { ...filter, ...changes }
  next.city = normalizeCity(next.city, directory.value)
  const location = { path: '/activities', query: queryFor(next) }
  if (router.resolve(location).fullPath === route.fullPath) {
    Object.assign(filter, readFilters(location.query))
    await loadData()
  } else await router.replace(location)
  if (compact.value && advancedFilters.value) {
    const restoreFocus = document.getElementById('activity-advanced')?.contains(document.activeElement)
    advancedFilters.value = false
    if (restoreFocus) {
      await nextTick()
      advancedToggle.value?.focus({ preventScroll: true })
    }
  }
}
function changeCity() {
  cityInput.value?.focus()
  cityInput.value?.select()
}
async function restore() {
  if (route.path !== '/activities') return
  const value = readFilters(route.query)
  const id = JSON.stringify(value)
  const panel = route.query.panel === 'map' ? 'map' : 'list'
  const changed = lastQuery !== id
  if (!changed && panel === lastPanel) return
  lastQuery = id
  lastPanel = panel
  mobilePanel.value = panel
  Object.assign(filter, value)
  applied.value = value
  if (!changed) return
  actionText.value = ''
  selectedActivityId.value = null
  if (map && value.city) map.setCity(value.city)
  await loadData()
}
watch(() => route.fullPath, restore)
async function loadData(append = false) {
  const current = ++generation
  const { city, district, keyword, expiry } = applied.value
  const params = {
    page: append ? Math.floor(rows.value.length / pageSize) + 1 : 1, size: pageSize,
    expired: expiry === 'expired', city: city || undefined, district: district || undefined,
    keyword: keyword || undefined
  }
  loading.value = true
  loadError.value = ''
  if (!append) {
    rows.value = []
    total.value = 0
  }
  try {
    let data
    if (getToken()) {
      try { data = await api.myActivities(params) }
      catch (error) {
        if (![401,403].includes(error?.response?.status)) throw error
        data = await api.publicActivities(params)
      }
    } else data = await api.publicActivities(params)
    if (current !== generation || disposed) return
    if (!Array.isArray(data?.list)) throw new Error()
    now.value = Date.now()
    rows.value = append ? [...rows.value, ...data.list] : data.list
    total.value = data.list.length < pageSize ? rows.value.length : Number(data.total) || rows.value.length
  } catch (_) {
    if (current === generation) loadError.value = '活动列表暂时打不开，请稍后重试。'
  } finally {
    if (current === generation) loading.value = false
  }
}
async function loadDirectory() {
  const request = ++directorySequence
  regionError.value = false
  try {
    const result = await cityDirectory()
    if (!Array.isArray(result) || !result.length) throw new Error()
    if (!disposed && request === directorySequence) directory.value = result
  } catch (_) {
    if (!disposed && request === directorySequence) regionError.value = true
  }
}
async function loadPlaces() {
  if (placesLoading.value) return
  placesLoading.value = true
  placesError.value = false
  try {
    const data = await getCachedResource('public:places', () => api.places(), 300000)
    if (!Array.isArray(data)) throw new Error()
    places.value = data
  } catch (_) { placesError.value = true }
  finally { placesLoading.value = false }
}
async function changeSign(item, join) {
  if (actionId.value || !(join ? canSignActivity(item) : canCancelSignActivity(item))) return
  if (!getToken()) { router.push('/login'); return }
  actionId.value = item.activityId
  actionText.value = ''
  actionError.value = false
  try {
    await (join ? api.signActivity(item.activityId) : api.cancelSignActivity(item.activityId))
    if (disposed) return
    actionText.value = join ? `已提交「${item.title}」报名，等待发起人确认。` : `已退出「${item.title}」报名。`
    await loadData()
  } catch (_) {
    actionError.value = true
    actionText.value = '未能确认报名变化，请稍后查看参与状态。'
    if (!disposed) await loadData()
  } finally { actionId.value = null }
}
function renderMarkers() {
  if (!map || !mapApi) return
  markers.forEach(marker => marker.setMap(null))
  markers = []
  list.value.forEach(item => {
    const point = locationPoint(item)
    if (!point) return
    const marker = new mapApi.Marker({ position: point, title: item.title, map })
    marker.on('click', () => locate(item))
    markers.push(marker)
  })
}
watch(list, renderMarkers)
async function requestMap() {
  if (map || disposed) return
  if (mapPromise) return mapPromise
  mapLoading.value = true
  mapError.value = false
  mapPromise = (async () => {
    try {
      await nextTick()
      const AMap = await loadAMap()
      if (disposed || !mapRef.value) return
      mapApi = AMap
      map = new AMap.Map(mapRef.value, { zoom: 11, viewMode: '3D' })
      if (applied.value.city) map.setCity(applied.value.city)
      else if (AMap.CitySearch) new AMap.CitySearch().getLocalCity((status, result) => {
        if (status === 'complete' && result?.city && map && !applied.value.city && !selectedActivityId.value) map.setCity(result.city)
      })
      mapReady.value = true
      renderMarkers()
    } catch (_) {
      map?.destroy()
      map = null
      mapReady.value = false
      mapError.value = true
    } finally { mapLoading.value = false; mapPromise = null }
  })()
  return mapPromise
}
async function showMobilePanel(panel, moveFocus = false) {
  mobilePanel.value = panel
  await nextTick()
  if (disposed || !compact.value || mobilePanel.value !== panel) return
  mobileTabs.value?.scrollIntoView?.({ block: 'start', behavior: 'instant' })
  if (moveFocus && panel === 'map') focusContent(mapHeading.value, false)
}
async function locate(item) {
  const point = locationPoint(item)
  if (!point) return
  selectedActivityId.value = item.activityId
  if (compact.value && mobilePanel.value !== 'map') await showMobilePanel('map', true)
  else await nextTick()
  await requestMap()
  if (selectedActivityId.value === item.activityId && map) map.setZoomAndCenter(15, point)
}
function status(item) {
  return getActivityStatusLabel(item, now.value) || ACTIVITY_STATUS_LABEL[normalizeActivityStatus(item.activityStatus ?? item.status)] || '状态待确认'
}
function activate() {
  if (active) return
  active = true
  onResize()
  window.addEventListener('resize', onResize)
  tick = window.setInterval(() => { now.value = Date.now() }, 30000)
  void restore()
}
function deactivate() {
  active = false
  window.removeEventListener('resize', onResize)
  window.clearInterval(tick)
}
onMounted(() => { activate(); void loadDirectory(); void loadPlaces() })
onActivated(() => {
  if (!active && lastQuery === JSON.stringify(readFilters(route.query)) && route.path === '/activities') {
    now.value = Date.now()
    void loadData()
  }
  activate()
})
onDeactivated(deactivate)
onBeforeUnmount(() => {
  disposed = true
  generation++
  deactivate()
  markers.forEach(marker => marker.setMap(null))
  map?.destroy()
  map = null
})
</script>

<template>
  <div class="explore-page activity-page">
    <header class="ex-heading">
      <div>
        <p class="ex-kicker">去滑板 / 同城</p>
        <h1>同城约板活动</h1>
        <p class="muted">找同城活动，也看看附近有哪些场地。</p>
      </div>
      <button class="btn-primary" @click="goPublish"><AppIcon name="plus" :size="17" />发布约板活动</button>
    </header>
    <div v-if="compact" ref="mobileTabs" class="ex-tabs explore-switch" role="group" aria-label="活动和地图视图">
      <button :aria-pressed="mobilePanel === 'list'" @click="showMobilePanel('list')">活动列表</button>
      <button :aria-pressed="mobilePanel === 'map'" @click="showMobilePanel('map')">地图与场地</button>
    </div>
    <div class="ex-columns">
      <section v-show="!compact || mobilePanel === 'list'" class="ex-stack">
        <div class="ex-panel ex-stack">
          <form class="ex-filter" @submit.prevent="applyFilter()">
            <label>城市
              <input ref="cityInput" v-model="filter.city" list="activity-cities" maxlength="50" placeholder="全国" @input="updateCity" />
            </label>
            <datalist id="activity-cities">
              <option v-for="item in directory" :key="item.province + item.city" :value="item.city">{{ item.province }}</option>
            </datalist>
            <div v-show="!compact || advancedFilters" id="activity-advanced" class="ex-filter-more" role="group" aria-label="次级筛选">
              <label>区县
                <input v-model="filter.district" list="activity-districts" placeholder="不限" maxlength="50" @input="filter.placeId='';filter.place=''" />
              </label>
              <datalist id="activity-districts"><option v-for="d in districtOptions" :key="d" :value="d" /></datalist>
              <label>关键词<input v-model="filter.keyword" placeholder="地点、动作或活动名" maxlength="50" type="search" /></label>
            </div>
            <button type="submit" class="btn-primary">筛选</button>
          </form>
          <p v-if="regionError" role="alert" class="muted">地区列表暂不可用，可以直接输入城市。<button @click="loadDirectory">重试地区资料</button></p>
          <div class="activity-toolbar">
            <div class="ex-tabs" role="group" aria-label="活动时间">
              <button aria-label="近期活动" :aria-pressed="!archive" @click="applyFilter({expiry:'active'})">{{ compact ? '近期' : '近期活动' }}</button>
              <button aria-label="往期活动" :aria-pressed="archive" @click="applyFilter({expiry:'expired'})">{{ compact ? '往期' : '往期活动' }}</button>
            </div>
            <button v-if="compact" ref="advancedToggle" class="activity-more-filter" :aria-expanded="advancedFilters" aria-controls="activity-advanced" @click="advancedFilters = !advancedFilters">
              更多筛选<span v-if="activeExtraCount" class="ex-filter-count" :aria-label="`，已启用 ${activeExtraCount} 项`">{{ activeExtraCount }}</span>
            </button>
            <button v-if="hasFilter" class="ex-link activity-filter-clear" aria-label="清除筛选" @click="applyFilter(readFilters())">{{ compact ? '清除' : '清除筛选' }}</button>
          </div>
          <div v-if="applied.placeId" class="ex-row ex-note">
            {{ applied.place || '所选场地' }}
            <button class="ex-link" @click="applyFilter({placeId:'',place:''})">{{ applied.city ? '查看全市活动' : '不限场地' }}</button>
          </div>
          <p v-if="actionText" :class="actionError ? 'ex-alert' : 'ex-note'" role="status">{{ actionText }}</p>
          <p v-if="loadError" class="ex-alert" role="alert">{{ loadError }} <button @click="loadData()">重试</button></p>
          <p v-if="loading" role="status">正在查找{{ area }}的活动…</p>
          <div v-if="!loading && !loadError && !list.length" class="ex-empty">
            <p class="ex-kicker">{{ area }} / {{ archive ? '往期' : '近期' }}</p>
            <h2>暂无{{ archive ? '往期' : '近期' }}活动</h2>
            <p class="muted">{{ hasFilter ? '换个城市或放宽筛选条件，看看还有哪些板友在约练。' : '先看看场地，或从往期活动里找灵感。' }}</p>
            <div class="ex-actions">
              <button v-if="!archive" @click="applyFilter({expiry:'expired'})">看往期</button>
              <button @click="changeCity">换城市</button>
              <button v-if="compact" @click="showMobilePanel('map', true)">看场地</button>
            </div>
          </div>
          <article v-for="item in list" :key="item.activityId" class="ex-listing" :class="{ 'is-located': selectedActivityId === item.activityId }">
            <div class="ex-row">
              <h2><RouterLink :to="activityLink(item)">{{ item.title }}</RouterLink></h2>
              <span class="ex-tag">{{ status(item) }}</span>
            </div>
            <p><AppIcon name="notice" :size="16" /> {{ formatChinaTime(item.activityTime) }}</p>
            <p><AppIcon name="location" :size="16" /> {{ activityAddressLabel(item) || '地点待确认' }}</p>
            <div class="ex-row">
              <p class="muted">{{ [item.activityType, item.publisherName].filter(Boolean).join(' · ') }}{{ item.activityType || item.publisherName ? ' · ' : '' }}{{ item.signNum == null ? '人数待确认' : `${item.signNum} 人已报名` }}{{ item.maxNum ? ` / ${item.maxNum} 人` : '' }}</p>
              <div class="ex-actions">
                <button v-if="canSignActivity(item, now)" :disabled="!!actionId" @click="changeSign(item,true)">报名</button>
                <button v-else-if="canCancelSignActivity(item, now)" :disabled="!!actionId" @click="changeSign(item,false)">退出报名</button>
                <button v-if="locationPoint(item)" class="ex-link" :aria-label="`地图定位：${item.title}`" @click="locate(item)">地图定位</button>
              </div>
            </div>
          </article>
          <button v-if="rows.length < total" :disabled="loading" @click="loadData(true)">加载更多活动</button>
        </div>
      </section>
      <aside v-show="!compact || mobilePanel === 'map'" class="right-pane ex-stack">
        <div class="ex-panel map-card">
          <div class="ex-row">
            <h2 ref="mapHeading">活动地图</h2>
            <span class="ex-tag">{{ area }}</span>
          </div>
          <div v-if="!mapReady" class="ex-map-idle">
            <AppIcon name="map" :size="35" />
            <p v-if="mapError" role="alert">地图暂不可用，仍可查看活动和场地地址。</p>
            <p v-else-if="mapLoading" role="status">地图加载中…</p>
            <p v-else>有坐标的集合点会标在地图上。</p>
            <button :disabled="mapLoading" @click="requestMap">{{ mapError ? '重试地图' : '加载地图' }}</button>
          </div>
          <div v-show="mapReady || mapLoading" ref="mapRef" class="ex-map"></div>
          <div v-if="mapReady" class="ex-pins ex-actions">
            <button v-for="item in list.filter(locationPoint)" :key="item.activityId"
              :aria-pressed="selectedActivityId === item.activityId" @click="locate(item)">{{ item.title }}</button>
            <span v-if="!list.some(locationPoint)" class="muted">当前筛选没有带坐标的活动。</span>
          </div>
        </div>
        <section id="city-places" class="ex-panel ex-stack">
          <div class="ex-row">
            <h2>{{ area }}场地</h2>
            <button v-if="applied.city || applied.district" class="ex-link" @click="applyFilter({...readFilters(),expiry:applied.expiry})">看全国</button>
          </div>
          <p v-if="placesLoading" role="status">场地加载中…</p>
          <p v-else-if="placesError" role="alert">场地暂不可用。<button @click="loadPlaces">重试场地</button></p>
          <p v-else-if="!recommendedPlaces.length" class="muted">暂无可确认的{{ area }}场地，试试其他地区。</p>
          <article v-for="p in recommendedPlaces" :key="p.placeId" class="ex-place-row">
            <h3><RouterLink :to="`/places/${p.placeId}`">{{ p.name }} ↗</RouterLink></h3>
            <p class="muted">{{ p.address || '地址待确认' }}</p>
            <p v-if="localReviewSummary(p)?.count">{{ reviewScoreText(p) }} 分 · {{ localReviewSummary(p).count }} 条本站评价</p>
            <p v-else class="muted">{{ reviewScoreText(p) }}</p>
            <button v-if="p.hasActivityLink" class="ex-link" @click="applyFilter({placeId:String(p.placeId),place:p.name,keyword:''})">看 {{ p.relatedCount }} 场相关活动</button>
          </article>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.explore-switch { scroll-margin-top: 90px; }
.right-pane {
  position: sticky;
  top: 100px;
  max-height: calc(100vh - 116px);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.activity-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
.activity-toolbar .activity-filter-clear { margin-inline-start: auto; }
.ex-filter-more { display: contents; }
.ex-filter-count { color: var(--ex-brand); font-variant-numeric: tabular-nums; font-weight: 700; }
.ex-filter {
  display: grid;
  grid-template-columns: minmax(0,1fr) minmax(0,.9fr) minmax(0,1.5fr) auto;
  gap: 10px;
  align-items: end;
}
.ex-listing, .ex-place-row { border-top: 1px solid var(--ex-line); padding-top: 14px; }
.ex-listing { display: grid; gap: 6px; }
.ex-listing.is-located { border-color: var(--ex-brand); }
.ex-listing p { font-size: 15px; }
.ex-place-row p { margin-top: 5px; }
.map-card { display: grid; gap: 14px; }
.ex-map-idle {
  display: grid;
  gap: 12px;
  min-height: 190px;
  place-items: center;
  align-content: center;
  padding: 18px;
  text-align: center;
  background-color: var(--ex-soft);
  background-image: linear-gradient(32deg, transparent 49%, var(--ex-line) 49%, var(--ex-line) 50%, transparent 50%),
    linear-gradient(136deg, transparent 49%, var(--ex-line) 49%, var(--ex-line) 50%, transparent 50%);
  background-size: 88px 74px, 162px 176px;
  border-radius: 16px;
}
.ex-pins button { font-size: 13px; }
@media (max-width: 980px) {
  .right-pane {
    position: static;
    max-height: none;
    overflow: visible;
  }
}
@media (max-width: 768px) {
  .explore-switch { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); width: 100%; padding: 2px; }
  .ex-filter { grid-template-columns: minmax(0,1fr) max-content; gap: 9px; }
  .ex-filter > button { grid-column: 2; grid-row: 1; }
  .ex-filter-more { grid-column: 1 / -1; grid-row: 2; display: grid; grid-template-columns: minmax(0,.75fr) minmax(0,1fr); gap: 9px; }
  .activity-toolbar .ex-tabs { padding: 2px; gap: 2px; }
  .activity-toolbar .ex-tabs button, .activity-toolbar .activity-more-filter { padding-inline: 8px; font-size: 14px; }
  .activity-toolbar .activity-filter-clear { min-width: 44px; }
}
</style>
