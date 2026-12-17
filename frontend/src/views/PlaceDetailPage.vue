<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import { api } from '../api'
import { localReviewSummary, reviewScoreText, reviewCountText } from '../utils/localReviews'
import { placeTagLabel } from '../utils/publicDisplay'
import { getToken } from '../utils/auth'
import { ACTIVITY_EXPIRY_FILTER, filterActivitiesByExpiry } from '../utils/activityExpiry'
import { normalizeMediaUrl } from '../utils/url'
import { cityDirectory } from '../utils/regions'
import { mapSearchLink, venueRegion } from '../utils/venueRegion'
import { formatChinaTime } from '../utils/chinaTime'
import './explore.css'

const route = useRoute()
const router = useRouter()
const placeId = computed(() => Number(route.params.id))
const place = ref(null)
const reviews = ref([])
const relatedActivities = ref([])
const relatedVideos = ref([])
const loading = ref(false)
const loadError = ref('')
const submitting = ref(false)
const form = reactive({ score: 5, content: '', images: [] })
const imageUploading = ref(false)

const isLoggedIn = computed(() => !!getToken())
const reviewsLoading = ref(false), reviewsError = ref('')
let reviewSequence = 0
const reviewSummary = computed(() => localReviewSummary(place.value))
const gallery = computed(() => [...new Set(reviews.value.flatMap(item => splitImages(item.images)))].slice(0, 5))
const region = ref({})
const copyMessage = ref(''), updateMessage = ref(''), reviewError = ref('')
const activityError = ref(false), videoError = ref(false), loadingRelated = ref(false)
let sequence = 0
function returnFromPlace() {
  if (router.options?.history?.state?.back) router.back()
  else if (place.value) goActivities()
  else router.push('/activities')
}
async function copyAddress() {
  if (!place.value?.address) return
  try { await navigator.clipboard.writeText(place.value.address); copyMessage.value = '地址已复制' }
  catch (_) { copyMessage.value = '未能复制，请选中上方地址手动复制。' }
}

function splitImages(images) {
  return String(images || '')
    .split(',')
    .map(item => normalizeMediaUrl(item.trim()))
    .filter(Boolean)
}

function levelLabel(level) {
  const normalized = String(level || '').toUpperCase()
  if (normalized === 'BEGINNER') return '新手'
  if (normalized === 'ADVANCED') return '进阶'
  if (normalized === 'INTERMEDIATE') return '中级'
  return '等级待确认'
}

function normalizeSearchText(value) { return String(value || '').toLowerCase().trim() }

async function loadData() {
  const id = placeId.value
  const request = ++sequence
  loading.value = true
  loadError.value = ''
  place.value = null
  region.value = {}
  reviews.value = []
  relatedActivities.value = []
  relatedVideos.value = []
  activityError.value = false
  videoError.value = false
  try {
    const detail = await api.placeDetail(id)
    if (request !== sequence || id !== placeId.value) return
    if (Number(detail?.placeId) !== id || typeof detail?.name !== 'string' || !detail.name.trim()) throw new Error('场地资料不可用')
    place.value = detail
    loading.value = false
    loadingRelated.value = true
    relatedVideos.value = Array.isArray(detail?.relatedVideos) ? detail.relatedVideos.slice(0, 4) : []
    region.value = venueRegion(detail)
    await Promise.all([
      loadReviews(),
      cityDirectory().then(data => { if (request === sequence) region.value = venueRegion(detail, data) }).catch(() => {}),
      loadRelatedActivities(detail, request).catch(() => { if (request === sequence) activityError.value = true }),
      loadRelatedVideos(detail, request).catch(() => { if (request === sequence) videoError.value = true })
    ])
  } catch (_) {
    if (request === sequence) loadError.value = '场地详情暂不可用，请稍后重试。'
  } finally {
    if (request === sequence) { loading.value = false; loadingRelated.value = false }
  }
}

async function loadReviews() {
  const id = placeId.value, sequence = ++reviewSequence
  reviewsLoading.value = true; reviewsError.value = ''; reviews.value = []
  try {
    const list = await api.placeReviews(id)
    if (!Array.isArray(list)) throw new Error('评价资料格式不可用')
    if (sequence === reviewSequence && id === placeId.value) reviews.value = list
  } catch (e) {
    if (sequence === reviewSequence && id === placeId.value) reviewsError.value = e?.message || '评价加载失败'
  } finally { if (sequence === reviewSequence && id === placeId.value) reviewsLoading.value = false }
}

async function loadRelatedVideos(detail, request) {
  if (relatedVideos.value.length || !detail?.name) return
  const list = await api.videos()
  if (request !== sequence) return
  const placeName = normalizeSearchText(detail.name)
  const obstacleTags = Array.isArray(detail?.obstacleTags) ? detail.obstacleTags.map(normalizeSearchText) : []
  relatedVideos.value = (Array.isArray(list) ? list : [])
    .filter(item => {
      const text = normalizeSearchText(`${item.title || ''} ${item.intro || ''}`)
      if (placeName && text.includes(placeName)) return true
      return obstacleTags.some(tag => tag && text.includes(tag))
    })
    .slice(0, 4)
}

async function loadRelatedActivities(detail, request) {
  if (!detail?.name) return
  const data = await api.publicActivities({
    page: 1,
    size: 20,
    keyword: detail.name.slice(0,50),
    expired: false
  })
  if (request !== sequence) return
  relatedActivities.value = filterActivitiesByExpiry(data?.list || [], ACTIVITY_EXPIRY_FILTER.ACTIVE)
    .filter((item) => {
      if (item.placeId) return Number(item.placeId) === placeId.value
      return String(item.place || '').includes(detail.name) || String(item.address || '').includes(detail.name)
    })
    .slice(0, 4)
}

function goActivity(activityId) {
  if (!activityId) return
  router.push(`/activities/${activityId}`)
}

function goVideo(videoId) {
  if (!videoId) return
  router.push(`/videos/${videoId}`)
}

function goActivities() {
  router.push({
    path: '/activities',
    query: {
      placeId: String(placeId.value), place: place.value?.name || undefined,
      city: region.value.city || undefined, district: region.value.district || undefined
    }
  })
}

async function submitReview() {
  if (submitting.value || imageUploading.value) return
  if (!getToken()) { router.push('/login'); return }
  const request = sequence
  submitting.value = true
  reviewError.value = ''
  updateMessage.value = ''
  try {
    await api.createPlaceReview({
      placeId: placeId.value, score: Number(form.score),
      content: form.content.trim() || null, images: form.images.join(',') || null
    })
    if (request !== sequence) return
    form.score = 5
    form.content = ''
    form.images = []
    updateMessage.value = '评价已发布。'
    await loadData()
  } catch (_) {
    if (request === sequence) reviewError.value = '未能确认发布结果，请先查看最新评价。'
  } finally { submitting.value = false }
}

async function uploadImage(event) {
  const files = [...(event.target.files || [])]
  event.target.value = ''
  if (!files.length || submitting.value || imageUploading.value || !getToken()) return
  reviewError.value = ''
  updateMessage.value = ''
  const request = sequence
  imageUploading.value = true
  try {
    for (const file of files) {
      if (request !== sequence) return
      if (!/\.(jpe?g|png|gif|webp|bmp)$/i.test(file.name) || !file.size || file.size > 10 * 1024 * 1024) {
        reviewError.value = '请选择不超过 10 MB 的 JPG、PNG、GIF、WebP 或 BMP 图片。'
        return
      }
      const url = await api.uploadPostImage(file)
      if (request !== sequence) return
      if (typeof url !== 'string' || !url || url.includes(',')) throw new Error()
      if ([...form.images, url].join(',').length > 4000) {
        reviewError.value = '图片过多，请先移除部分图片。'
        return
      }
      form.images.push(url)
    }
  } catch (_) {
    if (request === sequence) reviewError.value = '部分图片上传失败，已上传的图片仍然保留。'
  } finally { imageUploading.value = false }
}

onMounted(loadData)
watch(placeId, () => {
  copyMessage.value = ''
  reviewError.value = ''
  updateMessage.value = ''
  Object.assign(form, { score: 5, content: '', images: [] })
  void loadData()
})
onBeforeUnmount(() => { sequence++; reviewSequence++ })
</script>

<template>
  <div class="explore-page place-detail-page">
    <header class="ex-heading">
      <div>
        <p class="ex-kicker">去滑板 / 场地详情</p>
        <h1>{{ place?.name || '场地详情' }}</h1>
      </div>
      <button @click="returnFromPlace">返回</button>
    </header>
    <p v-if="loading" class="ex-note" role="status">场地加载中…</p>
    <p v-else-if="loadError" class="ex-alert" role="alert">{{ loadError }} <button @click="loadData">重试</button></p>
    <div v-else-if="place" class="ex-columns spot-layout">
      <section class="ex-panel ex-stack spot-overview">
        <h2 class="spot-address"><AppIcon name="location" :size="19" /> {{ place.address || '详细地址待确认' }}</h2>
        <div class="ex-actions spot-address-actions">
          <button class="btn-primary" aria-label="查看附近活动" @click="goActivities">附近活动</button>
          <button v-if="place.address" @click="copyAddress">复制地址</button>
          <a v-if="mapSearchLink(place)" :href="mapSearchLink(place)" target="_blank" rel="noopener noreferrer" class="ex-button" aria-label="在高德搜索 ↗">高德地图 ↗</a>
        </div>
        <p v-if="copyMessage" class="muted" role="status">{{ copyMessage }}</p>
        <p v-if="place.intro" class="ex-copy">{{ place.intro }}</p>
        <div class="ex-actions">
          <span class="ex-tag">{{ levelLabel(place.suitableLevel) }}</span>
          <span v-for="tag in place.obstacleTags || []" :key="tag" class="ex-tag">{{ placeTagLabel(tag) }}</span>
        </div>
        <div class="ex-note">
          <strong>练习前先看现场</strong>
          <p v-for="tip in place.safetyTips || []" :key="tip">{{ placeTagLabel(tip) }}</p>
          <p v-if="!place.safetyTips?.length">先看路面、人流和天气，再选练习区域。</p>
          <p>自由练习前，请确认当天开放时间和入场要求。</p>
        </div>
      </section>
      <aside class="ex-stack spot-community">
        <section v-if="gallery.length" class="ex-panel ex-stack">
          <h2>滑友实拍</h2>
          <div class="spot-gallery">
            <img v-for="img in gallery" :key="img" :src="img" loading="lazy" alt="场地实拍" />
          </div>
        </section>
        <section class="ex-panel ex-stack">
          <h2>滑友评价</h2>
          <p v-if="reviewSummary?.count">{{ reviewScoreText(place) }} 分 · {{ reviewCountText(place) }}</p>
          <p v-else class="muted">{{ reviewScoreText(place) }}</p>
          <p v-if="reviewsLoading" role="status">正在读取评价…</p>
          <p v-else-if="reviewsError" role="alert">评价加载失败。<button @click="loadReviews">重试评价</button></p>
          <p v-else-if="!reviews.length" class="muted">尚无评价，欢迎分享你的体验。</p>
          <article v-for="item in reviews" :key="item.reviewId" class="spot-review">
            <div class="ex-row"><strong>{{ item.username }}</strong><span>{{ item.score }} 分</span></div>
            <p class="muted">{{ formatChinaTime(item.createTime) }}</p>
            <p v-if="item.content" class="ex-copy">{{ item.content }}</p>
            <div class="ex-actions">
              <img v-for="img in splitImages(item.images)" :key="img" :src="img" class="spot-preview" alt="评价照片" loading="lazy" />
            </div>
          </article>
          <a class="ex-link" href="#review-form">写评价 ↓</a>
        </section>
      </aside>
      <div v-if="loadingRelated || activityError || videoError || relatedActivities.length || relatedVideos.length" class="ex-stack spot-related">
        <p v-if="loadingRelated" class="muted" role="status">正在查找相关活动和视频…</p>
        <p v-else-if="activityError || videoError" class="muted">
          {{ activityError ? '相关活动暂不可用。' : '' }}{{ videoError ? '相关视频暂不可用。' : '' }}
        </p>
        <section v-if="relatedActivities.length" class="ex-panel ex-stack">
          <h2>近期约板</h2>
          <article v-for="item in relatedActivities" :key="item.activityId" class="ex-row">
            <div><h3>{{ item.title }}</h3><p class="muted">{{ formatChinaTime(item.activityTime) }}</p></div>
            <button @click="goActivity(item.activityId)">查看活动</button>
          </article>
        </section>
        <section v-if="relatedVideos.length" class="ex-panel">
          <div class="related-videos">
            <h2>相关教学视频</h2>
            <button v-for="item in relatedVideos" :key="item.videoId" class="ex-link" @click="goVideo(item.videoId)">
              <img v-if="item.cover" :src="normalizeMediaUrl(item.cover)" alt="" loading="lazy" />
              <AppIcon v-else name="play" :size="22" />{{ item.title }}
            </button>
          </div>
        </section>
      </div>
      <section id="review-form" class="ex-panel ex-stack">
        <h2>写下练习体验</h2>
        <form v-if="isLoggedIn" class="ex-stack" @submit.prevent="submitReview">
          <label>评分
            <select v-model.number="form.score" :disabled="submitting">
              <option v-for="n in [5,4,3,2,1]" :key="n" :value="n">{{ n }} 分</option>
            </select>
          </label>
          <label>评价内容（选填）
            <textarea v-model="form.content" :disabled="submitting" maxlength="1000" placeholder="路面是否平整，适合什么动作，什么时候人少？" />
          </label>
          <label>上传场地照片（选填）
            <input type="file" multiple accept=".jpg,.jpeg,.png,.gif,.webp,.bmp" :disabled="imageUploading || submitting" @change="uploadImage" />
          </label>
          <p class="muted" role="status">{{ imageUploading ? '正在上传…' : '每张不超过 10 MB，可一次选择多张。' }}</p>
          <div v-if="form.images.length" class="ex-actions">
            <div v-for="(image,i) in form.images" :key="image + i" class="ex-stack">
              <img :src="normalizeMediaUrl(image)" :alt="`已选照片 ${i+1}`" class="spot-preview" />
              <button type="button" :disabled="submitting || imageUploading" :aria-label="`移除照片 ${i+1}`" @click="form.images.splice(i,1)">移除</button>
            </div>
          </div>
          <p v-if="reviewError" role="alert" class="ex-alert">{{ reviewError }}</p>
          <p v-if="updateMessage" role="status" class="ex-note">{{ updateMessage }}</p>
          <button class="btn-primary" :disabled="submitting || imageUploading">{{ submitting ? '提交中…' : '发布评价' }}</button>
        </form>
        <RouterLink v-else class="ex-link" to="/login">登录后评价场地</RouterLink>
      </section>
    </div>
  </div>
</template>

<style scoped>
.spot-layout { grid-template-columns: minmax(0,1.7fr) minmax(300px,1fr); grid-template-areas: 'overview community' 'related community' 'form community'; grid-template-rows: auto auto 1fr; }
.spot-overview { grid-area: overview; }
.spot-community { grid-area: community; }
.spot-related { grid-area: related; }
.spot-layout #review-form { grid-area: form; }
.spot-address { text-wrap: wrap; font-size: clamp(18px,1.6vw,23px); }
.place-detail-page .ex-heading > div { flex: 1 1 300px; }
.place-detail-page h1 { font-size: clamp(28px,3vw,38px); }
.spot-gallery { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; }
.spot-gallery img { width: 100%; aspect-ratio: 4/3; object-fit: cover; border-radius: 14px; }
.spot-gallery img:first-child { grid-column: 1/-1; }
.spot-review { border-top: 1px solid var(--ex-line); padding-top: 12px; }
.spot-preview { width: 84px; height: 84px; border-radius: 12px; object-fit: cover; }
.related-videos { display: grid; gap: 12px; justify-items: start; }
.related-videos img { width: 84px; height: 52px; object-fit: cover; border-radius: 10px; }
@media (max-width: 980px) {
  .spot-layout { grid-template-columns: minmax(0,1fr); grid-template-areas: 'overview' 'community' 'related' 'form'; grid-template-rows: auto; gap: 12px; }
}
@media (max-width: 620px) {
  .place-detail-page .spot-address-actions { gap: 6px; }
  .spot-address-actions :is(button,.ex-button) { padding-inline: 7px; font-size: 14px; }
}
</style>
