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
const mapEnabled = ref(false)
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
const venueSearch = ref(''), venueLimit = ref(8)
const areaPlaces = computed(() => {
  const venues = places.value.filter(item => venueMatches(item, applied.value, directory.value))
  // The recommender intentionally returns only linked venues if any match.
  // Keep those first, but the directory must also expose quiet spots.
  const first = buildActivityPlaceRecommendations(venues, list.value, venues.length)
  if (first.length === venues.length) return first
  const linked = new Set(first.map(item => item.placeId))
  const rest = venues.filter(item => !linked.has(item.placeId))
  return first.concat(buildActivityPlaceRecommendations(rest, [], rest.length))
})
const matchingPlaces = computed(() => {
  const text = venueSearch.value.trim().toLowerCase()
  return text ? areaPlaces.value.filter(place => [place.name, place.address]
    .some(value => String(value || '').toLowerCase().includes(text))) : areaPlaces.value
})
const recommendedPlaces = computed(() => matchingPlaces.value.slice(0, venueLimit.value))
watch(venueSearch, () => { venueLimit.value = 8 })
function showAllCities() {
  router.replace({ path: '/activities', query: { ...queryFor({ expiry: applied.value.expiry }), panel:'map' }, hash: '#city-places' })
}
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
  if (applied.value.city !== value.city || applied.value.district !== value.district) {
    venueSearch.value = ''
    venueLimit.value = 8
  }
  applied.value = value
  if (!changed) return
  actionText.value = ''
  selectedActivityId.value = null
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
// AMap defaults to Beijing when setCity fails or its callback arrives late.
// Use only points in the current results; never guess coordinates from a name.
function canLocate(item) {
  return !!locationPoint(item) && venueMatches(item, applied.value, directory.value)
}
const mapActivities = computed(() => list.value.filter(canLocate))
const mapPoints = computed(() => {
  const activities = mapActivities.value.map(item => ({
    key: 'activity:' + item.activityId, point: locationPoint(item), title: item.title, select: () => locate(item)
  }))
  const venues = areaPlaces.value.filter(place => locationPoint(place)
    && (!applied.value.placeId || String(place.placeId) === applied.value.placeId))
    .map(place => ({
      key: 'venue:' + place.placeId, point: locationPoint(place), title: place.name, select: () => router.push('/places/' + place.placeId)
    }))
  return activities.concat(venues)
})
const noMapPoints = computed(() => !mapPoints.value.length && !loading.value && !placesLoading.value
  && (mapEnabled.value || !!applied.value.city || !!applied.value.district || !!applied.value.placeId))
function releaseMap() {
  markers.forEach(marker => marker.setMap(null))
  markers = []
  map?.destroy()
  map = null
  mapReady.value = false
}
function renderMarkers() {
  if (!active || disposed || !mapApi || !mapEnabled.value || !mapRef.value) return
  const targets = mapPoints.value
  if (!targets.length || (compact.value && mobilePanel.value !== 'map')) {
    releaseMap()
    return
  }
  try {
    const center = targets[0].point
    if (!map) map = new mapApi.Map(mapRef.value, { center, zoom: 15, viewMode: '3D' })
    markers.forEach(marker => marker.setMap(null))
    markers = targets.map(({ point, title, select }) => {
      const marker = new mapApi.Marker({ position: point, title, map })
      marker.on('click', select)
      return marker
    })
    if (markers.length > 1) map.setFitView(markers)
    else map.setZoomAndCenter(15, center)
    mapReady.value = true
  } catch (_) {
    releaseMap()
    mapEnabled.value = false
    mapError.value = true
  }
}
// The expiry clock rebuilds the list every 30s. Don't undo a user's pan
// or zoom unless visible markers, their labels, or the panel actually change.
const markerKey = computed(() => JSON.stringify(mapPoints.value.map(({ key, point, title }) => [key, point, title])))
watch([markerKey, compact, mobilePanel], renderMarkers, { flush: 'post' })
async function requestMap() {
  if (map || disposed || noMapPoints.value) return
  if (mapPromise) return mapPromise
  mapLoading.value = true
  mapError.value = false
  mapPromise = (async () => {
    try {
      mapApi = await loadAMap()
      if (disposed || !mapRef.value) return
      mapEnabled.value = true
      await nextTick()
      renderMarkers()
    } catch (_) {
      if (!disposed) { mapEnabled.value = false; mapError.value = true }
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
  if (!point || !canLocate(item)) return
  selectedActivityId.value = item.activityId
  if (compact.value && mobilePanel.value !== 'map') await showMobilePanel('map', true)
  else await nextTick()
  await requestMap()
  if (selectedActivityId.value === item.activityId && map && mapActivities.value.includes(item)) map.setZoomAndCenter(15, point)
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
  // A newly published venue review invalidates public:places.
  if (!active && route.path === '/activities') void loadPlaces()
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
  releaseMap()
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
                <button v-if="canLocate(item)" class="ex-link" :aria-label="`地图定位：${item.title}`" @click="locate(item)">地图定位</button>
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
          <p v-if="noMapPoints" class="muted map-unavailable">
            <AppIcon name="location" />
            <span>{{ area }}暂无可标注的集合点。{{ areaPlaces.length ? '请按下方场地地址查找。' : '可换个地区查看。' }}</span>
          </p>
          <div v-show="!noMapPoints" class="map-stage">
            <div v-if="!mapReady" class="ex-map-idle">
              <AppIcon name="map" :size="32" :class="{ 'venue-pulse': mapLoading }" />
              <p v-if="mapError" role="alert">地图暂不可用，仍可查看下方场地地址。</p>
              <p v-else-if="mapLoading" role="status">地图加载中…</p>
              <p v-else class="muted">地图显示活动集合点，场地地址见下方。</p>
              <button :disabled="mapLoading" @click="requestMap">{{ mapError ? '重试地图' : '加载地图' }}</button>
            </div>
            <div v-show="mapEnabled && mapPoints.length" ref="mapRef" class="ex-map" :class="{ 'map-starting': !mapReady }"></div>
          </div>
          <div v-if="mapReady" class="ex-pins ex-actions">
            <button v-for="item in mapActivities" :key="item.activityId"
              :aria-pressed="selectedActivityId === item.activityId" @click="locate(item)">{{ item.title }}</button>
            <span v-if="!mapActivities.length" class="muted">地图上显示的是场地，暂无可标注的活动集合点。</span>
          </div>
        </div>
        <section id="city-places" class="ex-panel venue-directory" aria-labelledby="directory-heading">
          <div class="ex-row">
            <h2 id="directory-heading">{{ area }}场地</h2>
            <button v-if="applied.city || applied.district" class="ex-link" @click="showAllCities">看全国</button>
          </div>
          <div v-if="placesLoading && !places.length" class="venue-skeleton venue-pulse" role="status" aria-label="场地加载中">
            <span v-for="n in 3" :key="n"></span>
          </div>
          <p v-else-if="placesError" role="alert">场地暂不可用。<button @click="loadPlaces">重试场地</button></p>
          <p v-else-if="!areaPlaces.length" class="muted">暂无可确认的{{ area }}场地，试试其他地区。</p>
          <template v-else>
            <label v-if="areaPlaces.length > 1 || venueSearch" class="venue-search">
              <AppIcon name="search" />
              <input type="search" v-model="venueSearch" aria-label="搜索场地名称或地址" placeholder="搜场地名称或地址" maxlength="100" />
            </label>
            <p v-if="!matchingPlaces.length" class="muted" role="status">
              没找到匹配的场地。<button class="ex-link" @click="venueSearch = ''">清除搜索</button>
            </p>
            <article v-for="p in recommendedPlaces" :key="p.placeId" class="ex-place-row">
              <div class="venue-icon" :class="{ 'has-meetup':p.hasActivityLink }">
                <AppIcon :name="p.hasActivityLink ? 'activity' : 'location'" :size="21" />
              </div>
              <div>
                <h3><RouterLink :to="'/places/' + p.placeId">{{ p.name }}</RouterLink></h3>
                <p class="muted">{{ p.address || '地址待确认' }}</p>
                <p v-if="localReviewSummary(p)?.count" class="venue-score">★ {{ reviewScoreText(p) }} 分 · {{ localReviewSummary(p).count }} 条本站评价</p>
                <p v-else class="muted">{{ reviewScoreText(p) }}</p>
                <button v-if="p.hasActivityLink" class="ex-link" @click="applyFilter({placeId:String(p.placeId),place:p.name,keyword:''})">看 {{ p.relatedCount }} 场相关活动</button>
              </div>
              <AppIcon name="arrow-right" class="venue-arrow" />
            </article>
            <button v-if="matchingPlaces.length > venueLimit" class="more-venues" @click="venueLimit += 8">查看更多场地（还有 {{ matchingPlaces.length - venueLimit }} 处）</button>
          </template>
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
.ex-listing { border-top: 1px solid var(--ex-line); padding-top: 14px; }
.ex-listing { display: grid; gap: 6px; }
.ex-listing.is-located { border-color: var(--ex-brand); }
.ex-listing p { font-size: 15px; }
.venue-directory { display: grid; grid-template-columns: minmax(0,1fr); gap: 12px; }
.venue-directory .venue-search { position: relative; color: var(--ex-muted); }
.venue-search svg { position: absolute; left: 13px; top: 14px; pointer-events: none; }
.venue-search input { padding-left: 40px; }
.ex-place-row {
  position: relative; display: grid; align-items: start;
  grid-template-columns: auto minmax(0,1fr) auto; gap: 12px;
  padding-top: 14px; border-top: 1px solid var(--ex-line);
}
.ex-place-row h3 { font-size: 17px; margin: 0 0 5px; }
.ex-place-row h3 a { color: var(--ex-ink); }
.ex-place-row h3 a::after { content: ''; position: absolute; inset: 0; }
.ex-place-row button { position: relative; }
.ex-place-row:hover h3 a, .ex-place-row:focus-within h3 a { color: var(--ex-brand); }
.ex-place-row p + p { margin-top: 3px; font-size: 13px; }
.venue-icon { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 13px; color: var(--ex-brand); background: var(--lg-tone); }
.venue-icon.has-meetup { color: var(--lg-on-primary); background: var(--lg-primary); }
.venue-score, .venue-arrow { color: var(--ex-brand); }
.venue-arrow { align-self: center; }
.venue-skeleton { display: grid; gap: 12px; }
.venue-skeleton span { height: 76px; border-radius: 14px; background: var(--ex-soft); }
@media (prefers-reduced-motion: no-preference) {
  .venue-pulse { animation: venue-pulse 1.2s ease-in-out infinite alternate; }
}
@keyframes venue-pulse { to { opacity: .5; } }
.map-unavailable { display: flex; align-items: center; gap: 8px; }
.map-unavailable svg { flex: none; }
.map-stage { display: grid; grid-template-columns: minmax(0,1fr); }
.map-stage > div { grid-area: 1 / 1; }
.map-stage .map-starting { visibility: hidden; }
@media (max-width: 380px) {
  .ex-place-row { gap: 8px; }
  .venue-icon { width: 32px; height: 32px; border-radius: 10px; }
}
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
