<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { getToken, getName } from '../utils/auth'
import { loadAMap } from '../utils/amap'
import { cityDirectory, regionOptions } from '../utils/regions'
import { resolveCitySelection } from '../utils/regionSelection'
import { buildActivityAiFields, resolveActivitySubmitText } from '../utils/activityAiContent'

import { chinaTimestamp, formatChinaTime, hasDifferentTime } from '../utils/chinaTime'
import { locationPoint, venueMatches, venueRegion } from '../utils/venueRegion'
import { focusContent } from '../utils/pageFocus'
import './explore.css'

const router = useRouter()
const step = ref(0), message = ref(''), problem = ref(''), errorField = ref('')
const heading = ref(null), suggestedHeading = ref(null), aiButton = ref(null), aiDialog = ref(null), aiHeading = ref(null)
const steps = ['基本信息', '集合地点', '确认预览']
const aiMaterial = ref(''), placeHint = ref(''), mapLoading = ref(false)
const directory = ref([]), placeSearch = ref(''), placeLoadError = ref(false)
const draftOwner = getName()
const draftKey = draftOwner ? `skate_activity_draft:${draftOwner}` : ''
const draftAvailable = ref(false)
const pendingSubmitKey = draftKey ? draftKey + ':submission-pending' : ''
const submissionUncertain = ref(false)
const clockWarning = computed(() => hasDifferentTime(form.activityTime, form.activityDesc, form.content))
let aiController, poiRequest = 0
const searchingPoi = ref(false)
const generatingCopy = ref(false)
const submitting = ref(false)
const mapReady = ref(false)
const mapError = ref('')
const searchResults = ref([])
const places = ref([])
const provinceOptions = ref([])
const cityOptions = ref([])
const districtOptions = ref([])
const loadingRegions = ref(false)
const regionError = ref(false)
const aiResult = ref(null)
const aiFields = computed(() => buildActivityAiFields(aiResult.value))
const availablePlaces = computed(() => {
  const text = placeSearch.value.trim().toLowerCase()
  return places.value.filter(place => {
    if (text && ![place.name, place.address].join(' ').toLowerCase().includes(text)) return false
    return !form.city || venueMatches(place, form, directory.value)
  }).slice(0, 6)
})

const mapRef = ref(null)
const locationKeyword = ref('')
const form = reactive({
  title: '',
  content: '',
  activityDesc: '',
  activityType: '',
  province: '',
  city: '',
  district: '',
  place: '',
  address: '',
  longitude: null,
  latitude: null,
  activityTime: '',
  maxNum: 2
})
const selectedPlaceId = ref(null)

const isLoggedIn = computed(() => !!getToken())
const activityBaseContent = computed(() => [aiMaterial.value, form.activityDesc, form.content].map(v => v.trim()).filter(Boolean).join('\n'))

let mapInstance = null
let geocoderInstance = null
let placeSearchInstance = null
let citySearchInstance = null
let pickedMarker = null
let regionRequest = 0
let locationRequest = 0
let disposed = false

function backToList() {
  if (submitting.value || generatingCopy.value) return
  if (/^\/activities(?:[?#]|$)/.test(router.options?.history?.state?.back || '')) router.back()
  else router.push('/activities')
}

function normalizeRegionName(value) {
  if (Array.isArray(value)) {
    return value[0] || ''
  }
  return value || ''
}

async function loadRegions(province = form.province, city = form.city, district = form.district, location = null) {
  const request = ++regionRequest
  const current = () => !disposed && request === regionRequest
  loadingRegions.value = true
  regionError.value = false
  try {
    const provinces = provinceOptions.value.length ? provinceOptions.value : await regionOptions('province')
    const selectedProvince = provinces.includes(province) ? province : ''
    const cities = selectedProvince ? await regionOptions('city', selectedProvince) : []
    const selectedCity = resolveCitySelection(cities, city, selectedProvince)
    const districts = selectedCity ? await regionOptions('district', selectedProvince, selectedCity) : []
    if (!current() || (location != null && location !== locationRequest)) return
    provinceOptions.value = provinces
    cityOptions.value = cities
    districtOptions.value = districts
    form.province = selectedProvince
    form.city = selectedCity
    form.district = districts.includes(district) ? district : ''
  } catch (_) {
    if (current() && (location == null || location === locationRequest)) {
      regionError.value = true
      Object.assign(form, { province, city, district })
    }
  } finally {
    if (current()) loadingRegions.value = false
  }
}

function clearSelectedLocation() {
  locationRequest++
  poiRequest++
  searchingPoi.value = false
  searchResults.value = []
  placeHint.value = ''
  selectedPlaceId.value = null
  form.longitude = null
  form.latitude = null
  if (pickedMarker) pickedMarker.setMap(null)
}

function onProvinceChange() {
  clearSelectedLocation()
  form.city = ''
  form.district = ''
  cityOptions.value = []
  districtOptions.value = []
  void loadRegions(form.province, '', '')
}

function onCityChange() {
  clearSelectedLocation()
  form.district = ''
  districtOptions.value = []
  void loadRegions(form.province, form.city, '')
}

async function setProvinceCityDistrict(province, city, district, location) {
  if (regionError.value) {
    Object.assign(form, { province, city, district })
    return
  }
  await loadRegions(province, city, district, location)
}

function reverseGeocode(lng, lat) {
  return new Promise((resolve) => {
    if (!geocoderInstance || !Number.isFinite(lng) || !Number.isFinite(lat)) {
      resolve(null)
      return
    }
    geocoderInstance.getAddress([lng, lat], (status, result) => {
      if (status !== 'complete') {
        resolve(null)
        return
      }
      resolve(result?.regeocode || null)
    })
  })
}

async function initMap() {
  if (mapLoading.value || mapReady.value || disposed) return
  mapLoading.value = true
  mapError.value = ''
  await nextTick()
  if (!mapRef.value) { mapLoading.value = false; return }

  try {
    const AMap = await loadAMap()
    if (disposed || !mapRef.value) return
    mapInstance = new AMap.Map(mapRef.value, {
      zoom: 11,
      viewMode: '3D'
    })
    geocoderInstance = new AMap.Geocoder()
    placeSearchInstance = new AMap.PlaceSearch({
      city: '全国',
      pageSize: 8
    })
    citySearchInstance = new AMap.CitySearch()

    citySearchInstance.getLocalCity((status, result) => {
      if (status === 'complete' && result?.city && mapInstance && !form.city && !selectedPlaceId.value && form.longitude == null) {
        mapInstance.setCity(result.city)
      }
    })

    mapInstance.on('click', (e) => {
      selectCoordinateFromMap(e.lnglat.lng, e.lnglat.lat)
    })
    mapReady.value = true
    const point = locationPoint(form)
    if (point) showPickedMarker(...point)
    else if (form.city) mapInstance.setCity(form.city)
  } catch (_) {
    mapInstance?.destroy()
    mapInstance = null
    if (!disposed) mapError.value = '地图暂不可用，仍可选择地区并填写地点和地址。'
  } finally { mapLoading.value = false }
}

function searchPoi() {
  if (!mapReady.value || !placeSearchInstance || step.value !== 1) return
  const keyword = locationKeyword.value.trim()
  const id = ++poiRequest
  searchResults.value = []
  if (!keyword) { searchingPoi.value = false; return }
  searchingPoi.value = true
  placeHint.value = ''
  placeSearchInstance.setCity(form.city || form.province || '全国')
  placeSearchInstance.search(`${form.district}${keyword}`, (status, result) => {
    if (disposed || id !== poiRequest) return
    searchingPoi.value = false
    searchResults.value = status === 'complete' ? result?.poiList?.pois || [] : []
    if (!searchResults.value.length) placeHint.value = '没有搜到地点，可以手动填写。'
  })
}

async function selectPoi(poi) {
  if (!poi?.location) return
  const lng = Number(poi.location.lng)
  const lat = Number(poi.location.lat)
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return

  if (step.value !== 1 || !locationPoint({ longitude: lng, latitude: lat })) return
  clearSelectedLocation()
  const request = ++locationRequest
  form.longitude = lng
  form.latitude = lat
  showPickedMarker(lng, lat)
  form.place = poi.name || ''
  Object.assign(form, { province: '', city: '', district: '', address: '' })
  const regeocode = await reverseGeocode(lng, lat)
  if (disposed || request !== locationRequest) return
  const component = regeocode?.addressComponent
  form.address = regeocode?.formattedAddress || poi.address || poi.name || ''
  await setProvinceCityDistrict(
    normalizeRegionName(component?.province) || normalizeRegionName(poi.pname) || form.province,
    normalizeRegionName(component?.city) || normalizeRegionName(poi.cityname),
    normalizeRegionName(component?.district) || normalizeRegionName(poi.adname),
    request
  )
}

async function selectRecommendPlace(item) {
  if (step.value !== 1 || submitting.value) return
  clearSelectedLocation()
  const request = locationRequest
  const point = locationPoint(item)
  selectedPlaceId.value = item.placeId || null
  Object.assign(form, { province:'', city:'', district:'', place:item.name || '', address:item.address || '' })
  if (point) {
    ;[form.longitude, form.latitude] = point
    showPickedMarker(...point)
  }
  const data = venueRegion(item, directory.value)
  await setProvinceCityDistrict(data.province, data.city, data.district, request)
  if (disposed || request !== locationRequest) return
  placeHint.value = [
    form.city ? '请核对已带入的地区和地址。' : '没有明确地区，还需选择省市区。',
    form.city && !form.district ? '区县未确认，可手动补充。' : '',
    !point ? '没有可核实的坐标，可直接使用文字地址。' : ''
  ].filter(Boolean).join('')
  // On single-column layouts the recommendation list sits below the fields it fills.
  if (window.innerWidth <= 980) {
    await nextTick()
    if (!disposed && request === locationRequest && step.value === 1) focusContent(heading.value)
  }
}

function selectCoordinateFromMap(lng, lat) {
  if (step.value !== 1 || !locationPoint({ longitude: lng, latitude: lat })) return
  clearSelectedLocation()
  const request = ++locationRequest
  Object.assign(form, { province:'', city:'', district:'', place:'', address:'' })
  selectedPlaceId.value = null
  form.longitude = Number(lng.toFixed(6))
  form.latitude = Number(lat.toFixed(6))
  showPickedMarker(form.longitude, form.latitude)
  if (!geocoderInstance) return
  geocoderInstance.getAddress([form.longitude, form.latitude], async (status, result) => {
    if (disposed || request !== locationRequest) return
    if (status !== 'complete') { placeHint.value = '地点暂无法自动带入，请手动填写。'; return }
    const component = result?.regeocode?.addressComponent
    await setProvinceCityDistrict(
      normalizeRegionName(component?.province) || form.province,
      normalizeRegionName(component?.city) || normalizeRegionName(component?.province),
      normalizeRegionName(component?.district),
      request
    )
    if (disposed || request !== locationRequest) return
    form.address = result?.regeocode?.formattedAddress || form.address || ''
    if (!form.place) {
      form.place = component?.township || component?.street || form.address || '地图选点'
    }
  })
}

function showPickedMarker(lng, lat) {
  if (!mapInstance || !window.AMap || !locationPoint({ longitude: lng, latitude: lat })) return
  if (pickedMarker) pickedMarker.setMap(null)
  pickedMarker = new window.AMap.Marker({
    position: [lng, lat],
    map: mapInstance,
    icon: 'https://webapi.amap.com/theme/v1.3/markers/n/mark_r.png'
  })
  mapInstance.setZoomAndCenter(14, [lng, lat])
}

function showProblem(text, field = '') {
  problem.value = text
  errorField.value = field
  nextTick(() => {
    const target = document.getElementById(field || 'event-problem')
    if (!target) return
    target.focus({ preventScroll:true })
    target.scrollIntoView?.({ block: 'center' })
  })
  return false
}

function resetMessages() {
  errorField.value = ''
  problem.value = ''
  message.value = ''
}

function storeDraft() {
  sessionStorage.setItem(draftKey, JSON.stringify({ form, material: aiMaterial.value, placeId: selectedPlaceId.value }))
  draftAvailable.value = true
}
function saveDraft() {
  resetMessages()
  if (!draftKey || getName() !== draftOwner) return showProblem('请重新登录后再保存草稿。')
  try {
    storeDraft()
    message.value = '草稿已存到当前标签页，关闭标签页后不再保留。'
  } catch (_) { showProblem('未能保存草稿，请检查浏览器的会话存储权限。') }
}
function clearSubmissionMarker() {
  try { if (pendingSubmitKey) sessionStorage.removeItem(pendingSubmitKey) } catch (_) { /* storage unavailable */ }
  submissionUncertain.value = false
}
function allowAnotherSubmission() {
  if (submitting.value || !submissionUncertain.value) return
  clearSubmissionMarker()
  resetMessages()
  message.value = '已解除暂停。请核对预览后再提交。'
}
async function restoreDraft() {
  if (!draftKey || getName() !== draftOwner || submitting.value || generatingCopy.value) return
  resetMessages()
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey))
    if (!draft?.form) throw new Error()
    clearSelectedLocation()
    for (const key of Object.keys(form)) {
      if (Object.hasOwn(draft.form, key)) form[key] = draft.form[key]
    }
    aiMaterial.value = draft.material || ''
    selectedPlaceId.value = draft.placeId || null
    aiResult.value = null
    await loadRegions()
    const point = locationPoint(form)
    if (point) showPickedMarker(...point)
    message.value = '已恢复草稿，发布前请核对时间和地点。'
  } catch (_) { showProblem('草稿暂时无法恢复。') }
}

function finishGeneration() {
  aiController = null
  generatingCopy.value = false
  aiDialog.value?.close?.()
  nextTick(() => (aiHeading.value || aiButton.value)?.focus())
}
function cancelGeneration() {
  aiController?.abort()
  finishGeneration()
  message.value = '已取消等待，表单内容未改变。'
}
async function generateActivityCopy() {
  if (generatingCopy.value || submitting.value) return
  resetMessages()
  if (!getToken()) { router.push('/login'); return }
  if (!form.title.trim()) return showProblem('请先填写活动标题。','event-title')
  if (!activityBaseContent.value) return showProblem('请写下活动说明或要点，供 AI 参考。','event-desc')
  const controller = new AbortController()
  aiController = controller
  generatingCopy.value = true
  aiResult.value = null
  await nextTick()
  if (disposed || controller.signal.aborted) return
  aiDialog.value?.showModal?.()
  try {
    const result = await api.activityDescription({
      title: form.title.trim(),
      activityTime: form.activityTime || '待定',
      location: [form.city, form.district, form.place || form.address].filter(Boolean).join(' '),
      place: form.place.trim(),
      address: form.address.trim(),
      maxNum: Number(form.maxNum) || 2,
      content: activityBaseContent.value
    }, controller.signal)
    if (disposed || aiController !== controller) return
    if (!result?.title && !result?.description && !buildActivityAiFields(result).content) throw new Error()
    aiResult.value = result
  } catch (_) {
    if (!disposed && aiController === controller) problem.value = '暂时没有生成建议，可直接填写并继续。'
  } finally {
    if (!disposed && aiController === controller) finishGeneration()
  }
}
function applyAi(field = 'all') {
  const proposed = { title: aiResult.value?.title, ...aiFields.value }
  for (const key of Object.keys(proposed)) {
    if (proposed[key] && (field === key || field === 'all')) form[key] = proposed[key]
  }
  resetMessages()
  message.value = '已应用建议。请核对具体时间、地点和安全说明。'
}

function validateBasics() {
  if (!form.title.trim() || form.title.trim().length > 100) return showProblem('请填写 100 字以内的活动标题。', 'event-title')
  const stamp = chinaTimestamp(form.activityTime)
  if (!Number.isFinite(stamp) || stamp < Date.now()) return showProblem('请选择晚于当前时间的北京时间。', 'event-time')
  if (!form.activityType.trim() || form.activityType.trim().length > 30) return showProblem('请填写活动类型。', 'event-type')
  if (!Number.isInteger(form.maxNum) || form.maxNum < 2 || form.maxNum > 6) return showProblem('人数上限应为 2 到 6 的整数。', 'event-capacity')
  if (form.activityDesc.trim().length < 10 || form.activityDesc.trim().length > 2000) return showProblem('集合与安全说明需写 10 到 2000 字。', 'event-desc')
  if (form.content.trim().length > 10000) return showProblem('补充信息不能超过 10000 字。', 'event-extra')
  return true
}
function validateLocation() {
  if (loadingRegions.value) return showProblem('地区资料还在加载，请稍后再试。')
  if (!form.city.trim()) return showProblem('请填写集合城市。', form.province || regionError.value ? 'event-city' : 'event-province')
  if (!form.place.trim()) return showProblem('请填写具体集合点。', 'event-place')
  if (form.place.trim().length > 100 || form.address.trim().length > 200) return showProblem('集合点不能超过 100 字，地址不能超过 200 字。', 'event-place')
  return true
}
async function goStep(index) {
  if (generatingCopy.value || submitting.value) return
  resetMessages()
  if (index > 0 && !validateBasics()) { step.value = 0; return }
  if (index === 2 && !validateLocation()) { step.value = 1; return }
  if (index !== 1) {
    locationRequest++
    poiRequest++
    searchingPoi.value = false
    searchResults.value = []
  }
  step.value = index
  await nextTick()
  heading.value?.focus()
  heading.value?.scrollIntoView?.({ block:'start' })
  if (index === 1 && mapInstance) mapInstance.resize?.()
}

async function publishActivity() {
  if (step.value !== 2 || submitting.value || generatingCopy.value || submissionUncertain.value || disposed) return
  resetMessages()
  if (!getToken() || getName() !== draftOwner) { router.push('/login'); return }
  if (!validateBasics()) { step.value = 0; return }
  if (!validateLocation()) { step.value = 1; return }
  const { activityDesc, content } = resolveActivitySubmitText(form)
  const payload = {
    title: form.title.trim(), content, activityDesc, activityType: form.activityType.trim(),
    placeId: selectedPlaceId.value, place: form.place.trim(), address: form.address.trim() || null,
    city: form.city.trim(), district: form.district.trim() || null, longitude: form.longitude,
    latitude: form.latitude, activityTime: form.activityTime, maxNum: form.maxNum
  }
  submitting.value = true
  submissionUncertain.value = true
  // A timeout, lost response or reload does not prove the service didn't write.
  // Do not send again without a separate acknowledgment, even after reloading a draft.
  try {
    if (pendingSubmitKey) sessionStorage.setItem(pendingSubmitKey, 'true')
    if (draftKey) storeDraft()
  } catch (_) { /* guard is still active in memory */ }
  try {
    const receipt = await api.createActivity(payload)
    const activityId = Number(receipt?.activityId)
    if (!Number.isSafeInteger(activityId) || activityId <= 0) throw new Error('缺少提交凭据')
    // A newer route instance may already be displaying or editing that draft.
    if (disposed) return
    clearSubmissionMarker()
    try { if (draftKey) sessionStorage.removeItem(draftKey) } catch (_) { /* already accepted */ }
    draftAvailable.value = false
    step.value = 3
    await nextTick()
    heading.value?.focus()
  } catch (_) {
    if (!disposed) showProblem('未能确认提交结果，已暂停再次提交。')
  } finally { submitting.value = false }
}

watch(() => form.city, city => {
  if (city && mapInstance && form.longitude == null) mapInstance.setCity(city)
})

onMounted(async () => {
  if (!isLoggedIn.value) { router.push('/login'); return }
  try {
    draftAvailable.value = Boolean(draftKey && sessionStorage.getItem(draftKey))
    submissionUncertain.value = Boolean(pendingSubmitKey && sessionStorage.getItem(pendingSubmitKey) === 'true')
  } catch (_) { /* manual entry remains available */ }
  void loadRegions()
  void cityDirectory().then(data => { if (!disposed) directory.value = data }).catch(() => {})
  try {
    const results = await api.places()
    if (!disposed) places.value = Array.isArray(results) ? results : []
  } catch (_) { placeLoadError.value = true }
})
onBeforeUnmount(() => {
  disposed = true
  aiController?.abort()
  aiDialog.value?.close?.()
  if (pickedMarker) pickedMarker.setMap(null)
  mapInstance?.destroy()
})
</script>

<template>
  <div class="explore-page publish-shell">
    <dialog ref="aiDialog" aria-labelledby="draft-title" @cancel.prevent="cancelGeneration">
      <div class="ex-stack">
        <h2 id="draft-title">AI 正在整理活动文案</h2>
        <p>生成后可先预览，再决定是否应用。</p>
        <button autofocus @click="cancelGeneration">取消生成</button>
      </div>
    </dialog>
    <div class="ex-stack" :inert="generatingCopy" :aria-busy="generatingCopy || submitting">
      <header class="ex-heading">
        <div><p class="ex-kicker">去滑板 / 同城约板</p><h1>发布约板活动</h1></div>
        <button :disabled="submitting" @click="backToList">返回活动列表</button>
      </header>
      <ol v-if="step < 3" class="event-steps">
        <li v-for="(item,index) in steps" :key="item" :aria-current="step === index ? 'step' : undefined">
          <span>{{ index+1 }}</span>{{ item }}
        </li>
      </ol>
      <div class="ex-columns">
        <section class="ex-panel ex-stack publish-form-card">
          <div class="ex-row">
            <h2 ref="heading" tabindex="-1">{{ steps[step] || '已提交审核' }}</h2>
            <button v-if="step === 0 && draftAvailable" class="ex-link" @click="restoreDraft">恢复草稿</button>
          </div>
          <p v-if="problem" id="event-problem" role="alert" class="ex-alert" tabindex="-1">{{ problem }}</p>
          <p v-if="message" class="ex-note" role="status">{{ message }}</p>
          <div v-if="submissionUncertain && !submitting" class="ex-note ex-stack">
            <p>上次提交可能已经完成。先到个人主页查看「我发布的活动」，有记录就不要重发。</p>
            <div class="ex-actions">
              <RouterLink class="ex-button" to="/profile">查看个人主页</RouterLink>
              <button type="button" @click="allowAnotherSubmission">已核对，没有发布记录</button>
            </div>
          </div>
          <div v-show="step === 0" class="ex-stack">
            <div class="ex-two publish-title-time">
              <label>活动标题<input id="event-title" v-model="form.title" maxlength="100" placeholder="例：周末平地练脚刹" :aria-invalid="errorField === 'event-title'" /></label>
              <label>开始时间（北京时间）<input id="event-time" v-model="form.activityTime" type="datetime-local" :aria-invalid="errorField === 'event-time'" /></label>
            </div>
            <div class="ex-two event-parameters">
              <label>活动类型<input id="event-type" v-model="form.activityType" maxlength="30" placeholder="平地、街式、碗池…" :aria-invalid="errorField === 'event-type'" /></label>
              <label>人数上限（2–6 人）<input id="event-capacity" v-model.number="form.maxNum" type="number" min="2" max="6" :aria-invalid="errorField === 'event-capacity'" /></label>
            </div>
            <label>集合与安全说明（必填，至少 10 字）
              <textarea id="event-desc" v-model="form.activityDesc" maxlength="2000" placeholder="集合标志、适合人群、护具要求和天气预案" :aria-invalid="errorField === 'event-desc'" />
            </label>
            <details class="event-options">
              <summary>补充信息或提供 AI 素材（选填）</summary>
              <div class="ex-stack">
                <label>补充信息（会随活动发布）
                  <textarea id="event-extra" v-model="form.content" maxlength="10000" placeholder="练习安排、费用等" />
                </label>
                <label>AI 生成素材（不会发布）
                  <textarea id="event-notes" v-model="aiMaterial" maxlength="2000" placeholder="补充你希望写进文案的信息" />
                </label>
              </div>
            </details>
            <section v-if="aiResult" class="ex-note ex-stack">
              <h3 ref="aiHeading" tabindex="-1">文案建议</h3>
              <div v-if="aiResult.title" class="ex-stack"><strong>{{ aiResult.title }}</strong><button @click="applyAi('title')">仅应用标题</button></div>
              <div v-if="aiFields.activityDesc" class="ex-stack"><p class="ex-copy">{{ aiFields.activityDesc }}</p><button @click="applyAi('activityDesc')">仅应用说明</button></div>
              <div v-if="aiFields.content" class="ex-stack"><p class="ex-copy">{{ aiFields.content }}</p><button @click="applyAi('content')">仅应用补充信息</button></div>
              <button @click="applyAi()">应用全部内容</button>
            </section>
          </div>
          <div v-show="step === 1" class="ex-stack">
            <div class="ex-row">
              <p class="muted">可直接填地址，也可从推荐场地或地图选点。</p>
              <button v-if="availablePlaces.length" class="ex-link" type="button" @click="focusContent(suggestedHeading)">去选推荐场地 ↓</button>
            </div>
            <p v-if="loadingRegions" role="status">地区资料加载中…</p>
            <div v-if="regionError" class="ex-stack">
              <div class="ex-row">地区列表暂不可用，可手动填写。<button @click="loadRegions()">重新加载地区</button></div>
              <div class="ex-two">
                <label>城市<input id="event-city" v-model="form.city" aria-label="城市" maxlength="50" @input="clearSelectedLocation" /></label>
                <label>区县（选填）<input v-model="form.district" aria-label="区县" maxlength="50" @input="clearSelectedLocation" /></label>
              </div>
            </div>
            <div v-else class="ex-three">
              <label>省份<select id="event-province" v-model="form.province" aria-label="省份" :disabled="!provinceOptions.length" @change="onProvinceChange">
                <option value="">选择省份</option><option v-for="item in provinceOptions" :key="item" :value="item">{{ item }}</option>
              </select></label>
              <label>城市<select id="event-city" v-model="form.city" aria-label="城市" :disabled="!cityOptions.length" @change="onCityChange">
                <option value="">{{ form.province ? '选择城市' : '先选省份' }}</option><option v-for="item in cityOptions" :key="item" :value="item">{{ item }}</option>
              </select></label>
              <label>区县（选填）<select v-model="form.district" aria-label="区县" :disabled="!districtOptions.length" @change="clearSelectedLocation">
                <option value="">选择区县</option><option v-for="item in districtOptions" :key="item" :value="item">{{ item }}</option>
              </select></label>
            </div>
            <label>集合点<input id="event-place" v-model="form.place" placeholder="地点名（必填）" maxlength="100" @input="clearSelectedLocation" /></label>
            <label>详细地址（选填）<input v-model="form.address" placeholder="详细地址" maxlength="200" @input="clearSelectedLocation" /></label>
            <p class="muted">经纬度（地图自动填） · {{ locationPoint(form)?.join('，') || '未定位，使用文字地址' }}</p>
            <p v-if="placeHint" class="ex-note" role="status">{{ placeHint }}</p>
            <div v-if="mapReady" class="ex-stack">
              <label>地图搜索<input v-model="locationKeyword" placeholder="场地关键词" @keyup.enter="searchPoi" /></label>
              <button :disabled="searchingPoi" @click="searchPoi">{{ searchingPoi ? '搜索中…' : '搜索场地' }}</button>
              <div v-for="poi in searchResults" :key="poi.id" class="ex-row">
                <div><strong>{{ poi.name }}</strong><p class="muted">{{ [poi.pname,poi.cityname,poi.adname,poi.address].filter(Boolean).join(' ') }}</p></div>
                <button @click="selectPoi(poi)">选用</button>
              </div>
            </div>
          </div>
          <div v-if="step === 2" class="ex-stack">
            <h3>{{ form.title }}</h3>
            <p>{{ formatChinaTime(form.activityTime) }}</p>
            <p>{{ [form.city, form.district, form.place, form.address].filter(Boolean).join(' · ') }}</p>
            <p>{{ form.activityType }} · 最多 {{ form.maxNum }} 人</p>
            <p class="ex-copy">{{ form.activityDesc }}</p>
            <p v-if="form.content" class="ex-copy">{{ form.content }}</p>
            <p v-if="clockWarning" role="alert" class="ex-alert">说明里的时间与登记时间不同，请核实后再发布。</p>
            <p v-if="[form.activityDesc,form.content].some(text => text.includes('待定'))" class="ex-note">文案仍有“待定”，请确认实际安排已写清楚。</p>
          </div>
          <p v-if="step === 3" role="status">活动已提交，审核通过后会出现在同城活动中。</p>
          <div v-if="step < 3" class="ex-row publish-actions">
            <div class="ex-actions">
              <button v-if="step" :disabled="submitting" @click="goStep(step-1)">上一步</button>
              <button class="ex-link" :disabled="submitting || generatingCopy" @click="saveDraft">保存草稿</button>
              <button v-if="step === 0" ref="aiButton" :disabled="generatingCopy" @click="generateActivityCopy">AI 生成文案</button>
            </div>
            <button v-if="step < 2" class="btn-primary" :disabled="generatingCopy" @click="goStep(step+1)">{{ step === 0 ? '下一步：集合地点' : '预览活动' }}</button>
            <button v-else class="btn-primary" :disabled="submitting || generatingCopy || submissionUncertain" @click="publishActivity">{{ submitting ? '提交中…' : '确认发布活动' }}</button>
          </div>
        </section>
        <aside v-if="step < 3" class="ex-stack">
          <section v-show="step === 1" class="ex-panel ex-stack">
            <div class="ex-row">
              <h2>地图选点</h2>
              <button v-if="!mapReady" :disabled="mapLoading" @click="initMap">{{ mapLoading ? '正在加载…' : mapError ? '重试地图' : '加载地图' }}</button>
            </div>
            <p v-if="mapError" role="status" class="muted">{{ mapError }}</p>
            <div v-show="mapLoading || mapReady" ref="mapRef" class="ex-map"></div>
          </section>
          <section v-show="step === 1" class="ex-panel ex-stack">
            <h2 ref="suggestedHeading" tabindex="-1">推荐场地</h2>
            <label>查找场地<input v-model="placeSearch" type="search" placeholder="输入名称或地址" /></label>
            <p v-if="placeLoadError" class="muted">场地暂不可用，可直接填写地址。</p>
            <p v-else-if="!availablePlaces.length" class="muted">没有匹配的场地，可手动填写。</p>
            <div v-for="item in availablePlaces" :key="item.placeId" class="recommend-item">
              <div><strong>{{ item.name }}</strong><p class="muted">{{ item.address }}</p></div>
              <button @click="selectRecommendPlace(item)">使用</button>
            </div>
          </section>
          <section v-if="step !== 1" class="ex-note ex-stack">
            <p class="ex-kicker">{{ step === 2 ? '提交前' : '活动须知' }}</p>
            <p>{{ step === 2 ? '核对集合时间、地点及安全要求。提交后需等待审核。' : '把适合的水平、集合标志、护具要求写清楚，板友才能判断是否参加。' }}</p>
          </section>
        </aside>
      </div>
    </div>
  </div>
</template>

<style scoped>
.publish-shell { max-width: 1140px; width: 100%; margin-inline: auto; }
.publish-shell .publish-form-card, .publish-form-card .ex-stack { gap: 12px; }
.publish-shell .publish-form-card textarea { min-height: 88px; }
.event-options { border-top: 1px solid var(--ex-line); border-bottom: 1px solid var(--ex-line); padding-block: 6px; }
.event-options[open] { padding-bottom: 12px; }
.event-options > .ex-stack { margin-top: 6px; }
.publish-actions { gap: 8px; }
.publish-shell .ex-columns { grid-template-columns: minmax(0,1.78fr) minmax(300px,1fr); }
.event-steps { display: flex; align-items: center; gap: clamp(12px,3vw,36px); padding: 0; list-style: none; }
.event-steps li { display: flex; align-items: center; gap: 8px; color: var(--ex-muted); font-size: 15px; }
.event-steps li[aria-current] { color: var(--ex-brand); font-weight: 650; }
.event-steps span { display: grid; place-items: center; width: 30px; height: 30px; background: var(--ex-soft); border-radius: 50%; }
.event-steps [aria-current] span { background: var(--lg-primary,var(--primary)); color: var(--lg-on-primary,var(--theme-on-primary)); }
.recommend-item { display: grid; gap: 10px; grid-template-columns: minmax(0,1fr) auto; align-items: center; padding-top: 12px; border-top: 1px solid var(--ex-line); }
.publish-shell summary { cursor: pointer; padding-block: 6px; }
@media (max-width: 980px) {
  .publish-shell .ex-columns { grid-template-columns: minmax(0,1fr); }
}
@media (max-width: 620px) {
  .event-parameters { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; }
  .publish-actions .ex-actions :is(button,.ex-link) { padding-inline: 8px; font-size: 14px; }
}
@media (max-width: 570px) {
  .event-steps { justify-content: space-between; gap: 4px; }
  .event-steps li { gap: 4px; font-size: 13px; }
  .event-steps span { width: 23px; height: 23px; flex: 0 0 23px; }
  .publish-shell .event-options summary { font-size: 14px; }
}
</style>
