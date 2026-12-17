<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import SocialModal from '../components/SocialModal.vue'
import { api } from '../api'
import { clearCachedResource } from '../utils/requestCache'
import { focusContent } from '../utils/pageFocus'
import { localReviewSummary, reviewScoreText, reviewCountText } from '../utils/localReviews'
import { placeTagLabel } from '../utils/publicDisplay'
import { getToken } from '../utils/auth'
import { ACTIVITY_EXPIRY_FILTER, filterActivitiesByExpiry } from '../utils/activityExpiry'
import { normalizeMediaUrl, parseImages } from '../utils/url'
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
const form = reactive({ score: null, content: '', images: [] })
const composing = ref(route.hash === '#review-form')
const reviewPanel = ref(null)
const unconfirmed = ref(false)
const imageUploading = ref(false)

const isLoggedIn = computed(() => !!getToken())
const reviewsLoading = ref(false), reviewsError = ref('')
let reviewSequence = 0
const reviewSummary = computed(() => localReviewSummary(place.value))
const failedPhotos = ref(new Set())
const selectedPhoto = ref('')
const reviewRows = computed(() => reviews.value.map(item => ({
  ...item,
  photos: [...new Set(parseImages(item.images))].filter(url => !failedPhotos.value.has(url))
})))
const gallery = computed(() => [...new Set(reviewRows.value.flatMap(item => item.photos))])
const photoIndex = computed(() => gallery.value.indexOf(selectedPhoto.value))

function skipPhoto(url) {
  if (selectedPhoto.value === url) selectedPhoto.value = ''
  failedPhotos.value.add(url)
}
function changePhoto(delta) {
  const count = gallery.value.length
  if (count) selectedPhoto.value = gallery.value[(photoIndex.value + delta + count) % count]
}
async function toggleReview() {
  composing.value = !composing.value
  await nextTick()
  if (composing.value) focusContent(reviewPanel.value)
}

const region = ref({})
const copyMessage = ref(''), updateMessage = ref(''), reviewError = ref('')
const activityError = ref(false), videoError = ref(false), loadingRelated = ref(false)
let sequence = 0
function returnFromPlace() {
  if (router.options?.history?.state?.back) router.back()
  else if (place.value) router.push('/activities?panel=map#city-places')
  else router.push('/activities')
}
async function copyAddress() {
  const address = place.value?.address, request = sequence
  if (!address) return
  try {
    await navigator.clipboard.writeText(address)
    if (request === sequence) copyMessage.value = '地址已复制'
  } catch (_) {
    if (request === sequence) copyMessage.value = '请长按或选中地址复制。'
  }
}

function levelLabel(level) {
  const normalized = String(level || '').toUpperCase()
  if (normalized === 'BEGINNER') return '新手'
  if (normalized === 'ADVANCED') return '进阶'
  if (normalized === 'INTERMEDIATE') return '中级'
  return ''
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
    void loadReviews()
    void cityDirectory().then(data => { if (request === sequence) region.value = venueRegion(detail, data) }).catch(() => {})
    await Promise.all([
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
    if (!Array.isArray(list) || list.some(item => !item || (item.placeId != null && Number(item.placeId) !== id))) {
      throw new Error('评价资料格式不可用')
    }
    if (sequence === reviewSequence && id === placeId.value) reviews.value = list
  } catch (e) {
    if (sequence === reviewSequence && id === placeId.value) reviewsError.value = e?.message || '评价加载失败'
  } finally { if (sequence === reviewSequence && id === placeId.value) reviewsLoading.value = false }
}

async function loadRelatedVideos(detail, request) {
  if (Array.isArray(detail?.relatedVideos) || !detail?.name) return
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

// Refresh just this panel. A network failure after a valid receipt must
// never ask the author to resubmit or show a stale aggregate as current.
async function refreshFeedback() {
  const id = placeId.value, request = sequence
  if (!place.value || submitting.value) return
  place.value.localReviewSummary = null
  await Promise.all([
    loadReviews(),
    api.placeDetail(id).then(detail => {
      if (request === sequence && Number(detail?.placeId) === id) {
        place.value.localReviewSummary = detail.localReviewSummary
      }
    }).catch(() => {})
  ])
}

async function submitReview() {
  if (!form.score || unconfirmed.value || submitting.value || imageUploading.value) return
  if (!getToken()) { router.push({ path: '/login', query: { returnTo: route.path } }); return }
  const request = sequence, id = placeId.value
  submitting.value = true
  reviewError.value = ''
  updateMessage.value = ''
  try {
    const receipt = await api.createPlaceReview({
      placeId: id, score: Number(form.score),
      content: form.content.trim() || null, images: form.images.join(',') || null
    })
    clearCachedResource('public:places')
    if (request !== sequence) return
    if (!/^[1-9][0-9]*$/.test(String(receipt?.reviewId)) || Number(receipt.placeId) !== id) throw new Error()
    Object.assign(form, { score: null, content: '', images: [] })
    composing.value = false
    updateMessage.value = '评价已发布。'
    await nextTick()
    focusContent(reviewPanel.value)
  } catch (_) {
    if (request === sequence) unconfirmed.value = true
  } finally {
    if (request === sequence) {
      submitting.value = false
      void refreshFeedback()
    }
  }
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
  } finally { if (request === sequence) imageUploading.value = false }
}

onMounted(loadData)
watch(placeId, () => {
  copyMessage.value = ''
  reviewError.value = ''
  updateMessage.value = ''
  composing.value = route.hash === '#review-form'
  submitting.value = imageUploading.value = unconfirmed.value = false
  selectedPhoto.value = ''
  failedPhotos.value.clear()
  Object.assign(form, { score: null, content: '', images: [] })
  void loadData()
})
onBeforeUnmount(() => { sequence++; reviewSequence++ })
</script>

<template>
  <div class="explore-page place-detail-page">
    <div class="venue-nav">
      <button class="ex-link" @click="returnFromPlace"><AppIcon name="arrow-left" />返回</button>
      <RouterLink v-if="place" class="ex-link" to="/activities?panel=map#city-places">
        <AppIcon name="map" />浏览更多场地
      </RouterLink>
    </div>

    <div v-if="loading" class="ex-panel spot-overview" role="status" aria-label="场地加载中">
      <div class="spot-summary placeholder" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
      <div class="spot-visual placeholder" aria-hidden="true"></div>
    </div>
    <p v-else-if="loadError" class="ex-alert" role="alert">{{ loadError }} <button @click="loadData">重试</button></p>
    <template v-else-if="place">
      <header class="ex-panel spot-overview">
        <div class="spot-summary">
          <h1>{{ place.name }}</h1>
          <div class="spot-address">
            <AppIcon name="location" :size="19" />
            <p>{{ place.address || '详细地址待确认' }}</p>
            <button v-if="place.address" class="ex-link" aria-label="复制地址" title="复制地址" @click="copyAddress">
              <AppIcon :name="copyMessage === '地址已复制' ? 'check' : 'copy'" :size="19" />
            </button>
          </div>
          <p v-if="copyMessage" class="muted" role="status">{{ copyMessage }}</p>
          <div v-if="levelLabel(place.suitableLevel) || place.obstacleTags?.length" class="ex-actions spot-tags">
            <span v-if="levelLabel(place.suitableLevel)" class="ex-tag"><AppIcon name="skateboard" />{{ levelLabel(place.suitableLevel) }}</span>
            <span v-for="tag in place.obstacleTags || []" :key="tag" class="ex-tag">{{ placeTagLabel(tag) }}</span>
          </div>
          <p v-if="place.intro" class="ex-copy intro">{{ place.intro }}</p>
          <div class="ex-actions spot-actions">
            <a v-if="mapSearchLink(place)" :href="mapSearchLink(place)" target="_blank" rel="noopener noreferrer"
              class="ex-button map-search" aria-label="在高德地图搜索（新窗口）">
              <AppIcon name="map" />高德地图<AppIcon name="arrow-right" :size="15" class="external" />
            </a>
            <button aria-label="查看附近活动" @click="goActivities"><AppIcon name="activity" />附近活动</button>
          </div>
        </div>
        <div class="spot-visual">
          <button v-if="gallery.length" :key="gallery[0]" class="photo-cover" @click="selectedPhoto = gallery[0]">
            <img :src="gallery[0]" alt="" @error="skipPhoto($event.target.getAttribute('src'))" />
            <span class="photo-label"><AppIcon name="image" :size="16" />滑友照片 · {{ gallery.length }} 张</span>
          </button>
          <template v-else>
            <img src="../assets/venue-skate.svg" alt="" />
            <span class="photo-label">插画 · 非实景</span>
          </template>
        </div>
      </header>

      <div class="spot-layout">
        <section id="review-form" ref="reviewPanel" class="ex-panel ex-stack review-panel" tabindex="-1" aria-labelledby="review-heading">
          <div class="ex-row">
            <h2 id="review-heading"><AppIcon name="comments" :size="22" />滑友评价</h2>
            <button v-if="isLoggedIn" class="compose-toggle" :aria-expanded="composing" aria-controls="venue-editor"
              :disabled="submitting || imageUploading" @click="toggleReview">
              <AppIcon :name="composing ? 'x' : 'plus'" :size="17" />{{ composing ? '收起评价' : '写评价' }}
            </button>
            <RouterLink v-else class="ex-button compose-toggle" :to="{ path:'/login', query:{ returnTo:route.path } }">登录后评价</RouterLink>
          </div>
          <p v-if="updateMessage" role="status" class="receipt"><AppIcon name="check" />{{ updateMessage }}</p>
          <form v-if="isLoggedIn" v-show="composing" id="venue-editor" class="ex-stack" @submit.prevent="submitReview">
            <fieldset :disabled="submitting">
              <legend>这次体验怎么样？</legend>
              <div class="score-options">
                <label v-for="n in 5" :key="n">
                  <input type="radio" name="place-score" v-model.number="form.score" :value="n" required />
                  <span><b aria-hidden="true">★</b>{{ n }} 分</span>
                </label>
              </div>
            </fieldset>
            <label>评价内容（选填）
              <textarea v-model="form.content" :disabled="submitting" maxlength="1000" placeholder="路面平整吗？什么时候人少？" />
            </label>
            <div class="ex-actions">
              <label class="upload-photo">
                <AppIcon name="image" />添加照片
                <input type="file" multiple accept=".jpg,.jpeg,.png,.gif,.webp,.bmp" :disabled="imageUploading || submitting" @change="uploadImage" />
              </label>
              <span class="muted" role="status">{{ imageUploading ? '正在上传…' : '每张不超过 10 MB，可多选。' }}</span>
            </div>
            <div v-if="form.images.length" class="ex-actions">
              <div v-for="(image,i) in form.images" :key="image + i" class="chosen-photo">
                <img :src="normalizeMediaUrl(image)" :alt="'已选照片 ' + (i+1)" class="spot-preview" />
                <button type="button" class="ex-link" :disabled="submitting || imageUploading" :aria-label="'移除照片 ' + (i+1)" @click="form.images.splice(i,1)">移除</button>
              </div>
            </div>
            <p v-if="reviewError" role="alert" class="ex-alert">{{ reviewError }}</p>
            <div v-if="unconfirmed" class="ex-alert" role="alert">
              <p>暂时没能确认是否发布成功。请先看下方的最新评价，避免重复发布。</p>
              <div class="ex-actions">
                <button type="button" :disabled="reviewsLoading" @click="refreshFeedback">刷新评价</button>
                <button type="button" :disabled="reviewsLoading || !!reviewsError" @click="unconfirmed = false">确认未发布</button>
              </div>
            </div>
            <button class="btn-primary" :disabled="!form.score || submitting || imageUploading || unconfirmed">{{ submitting ? '发布中…' : '发布评价' }}</button>
          </form>
          <div v-if="reviewsLoading" class="placeholder review-loading" role="status" aria-label="评价加载中">
            <span></span><span></span>
          </div>
          <template v-else>
            <p v-if="reviewSummary?.count" class="local-rating">
              <strong>★ {{ reviewScoreText(place) }} 分</strong>{{ reviewCountText(place) }}
            </p>
            <p v-else-if="!reviews.length" class="muted">{{ reviewScoreText(place) }}</p>
            <p v-if="reviewsError" role="alert">评价加载失败。<button @click="loadReviews">重试评价</button></p>
            <p v-else-if="!reviews.length && !reviewSummary?.count" class="invitation">尚无评价，欢迎分享你的体验。</p>
            <p v-else-if="!reviews.length" class="muted">评价详情暂不可用。<button @click="refreshFeedback">刷新评价</button></p>
            <article v-for="item in reviewRows" :key="item.reviewId" class="spot-review">
              <div class="ex-row"><strong>{{ item.username }}</strong><span class="user-score">★ {{ item.score }} 分</span></div>
              <p class="muted">{{ formatChinaTime(item.createTime) }}</p>
              <p v-if="item.content" class="ex-copy">{{ item.content }}</p>
              <div v-if="item.photos.length" class="ex-actions">
                <button v-for="(img, i) in item.photos" :key="img" class="photo-open" @click="selectedPhoto = img">
                  <img :src="img" class="spot-preview" :alt="'查看评价照片 ' + (i+1)" loading="lazy" @error="skipPhoto(img)" />
                </button>
              </div>
            </article>
          </template>
        </section>

        <aside class="ex-panel spot-tips">
          <h2><AppIcon name="admin" :size="22" />出发前</h2>
          <ul>
            <li>先确认当天的开放时间和入场要求。</li>
            <li v-for="tip in place.safetyTips || []" :key="tip">{{ placeTagLabel(tip) }}</li>
            <li v-if="!place.safetyTips?.length">先看路面、人流和天气，再选练习区域。</li>
          </ul>
        </aside>
      </div>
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
            <img v-if="item.cover && !failedPhotos.has(normalizeMediaUrl(item.cover))" :src="normalizeMediaUrl(item.cover)" alt="" loading="lazy" @error="skipPhoto(normalizeMediaUrl(item.cover))" />
            <AppIcon v-else name="play" :size="22" />{{ item.title }}
          </button>
        </div>
      </section>
      <div v-if="loadingRelated" class="placeholder related-loading" role="status" aria-label="正在查找活动和视频"><span></span></div>
      <p v-else-if="activityError || videoError" class="muted">
        {{ activityError ? '相关活动暂不可用。' : '' }}{{ videoError ? '相关视频暂不可用。' : '' }}
      </p>
      <SocialModal :visible="photoIndex >= 0" title="滑友照片" wide @close="selectedPhoto = ''">
        <img v-if="selectedPhoto" class="full-photo" :src="selectedPhoto" :alt="'场地照片 ' + (photoIndex+1)" @error="skipPhoto(selectedPhoto)" />
        <div v-if="gallery.length > 1" class="ex-row">
          <button @click="changePhoto(-1)"><AppIcon name="arrow-left" />上一张</button>
          <span aria-live="polite">{{ photoIndex+1 }} / {{ gallery.length }}</span>
          <button @click="changePhoto(1)">下一张<AppIcon name="arrow-right" /></button>
        </div>
      </SocialModal>
    </template>
  </div>
</template>

<style scoped>
.place-detail-page { width: min(100%, 1152px); margin-inline: auto; }
.venue-nav { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-block: -6px; }
.venue-nav .ex-link { min-height: 44px; display: inline-flex; align-items: center; gap: 7px; }
.venue-nav a.ex-link { color: var(--ex-muted); font-weight: 500; }
.spot-overview {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  gap: 18px;
  padding: 12px;
  border-radius: 28px;
}
.spot-summary { min-width: 0; align-self: center; padding: clamp(12px, 2.25vw, 30px); }
.spot-summary h1 { font-size: clamp(28px, 3.1vw, 40px); line-height: 1.24; }
.spot-address { display: flex; align-items: center; gap: 6px; margin-block: 5px 10px; min-height: 44px; color: var(--ex-muted); }
.spot-address > svg, .spot-actions svg, .related-videos svg { flex: none; }
.spot-address p { user-select: text; }
.spot-address button { min-width: 44px; }
.spot-address button:hover { background: var(--ex-soft); }
.spot-tags.ex-actions { gap: 7px; }
.spot-tags .ex-tag { gap: 5px; color: var(--ex-ink); }
.spot-tags .ex-tag:first-child { color: var(--ex-brand); background: var(--lg-tone); }
.intro { margin-top: 14px; font-size: 16px; }
.spot-actions { margin-top: 24px; }
.spot-actions :is(a, button) { min-height: 46px; padding-inline: 19px; }
.spot-actions .map-search { background: var(--lg-coal); color: #f7fff0; }
.spot-actions .map-search:hover { background: #215346; }
.spot-actions .external { transform: rotate(-45deg); margin-left: -4px; }
.spot-visual { position: relative; min-height: 285px; overflow: hidden; border-radius: 18px; background: var(--ex-soft); }
.spot-visual img, .spot-visual .photo-cover { position: absolute; inset: 0; width: 100%; height: 100%; padding: 0; border: 0; object-fit: cover; }
.spot-visual .photo-cover:focus-visible { outline: 3px solid #fff; outline-offset: -6px; }
.photo-label {
  display: inline-flex; align-items: center; gap: 6px;
  position: absolute; right: 14px; bottom: 14px;
  padding: 5px 10px; color: white; border: 1px solid #ffffff36; border-radius: 999px;
  font-size: 13px; font-weight: 560; background: #0c211dd9;
}
.spot-layout { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(320px, 1fr); gap: 18px; align-items: start; }
.place-detail-page h2 { display: flex; align-items: center; gap: 9px; font-size: 20px; }
.place-detail-page h2 svg { color: var(--ex-brand); }
.spot-tips { background: var(--lg-tone); }
.spot-tips ul { display: grid; gap: 5px; padding-left: 1.2em; margin-top: 13px; font-size: 15px; }
.spot-tips li::marker { color: var(--ex-brand); }
.review-panel { gap: 14px; }
.review-panel .compose-toggle { padding-inline: 14px; border-radius: 999px; color: var(--ex-brand); background: var(--lg-tone); }
.invitation { font-size: 16px; }
.local-rating, .receipt { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; color: var(--ex-muted); font-size: 14px; }
.local-rating strong { font-size: 20px; }
.local-rating strong, .user-score, .receipt { color: var(--ex-brand); }
.spot-review { border-top: 1px solid var(--ex-line); padding-top: 16px; overflow-wrap: anywhere; }
.spot-review .ex-copy, .spot-review .ex-actions { margin-top: 10px; }
.spot-preview { display: block; width: 84px; height: 84px; border-radius: 12px; object-fit: cover; }
.spot-review .photo-open { padding: 0; border: 0; }
.full-photo { display: block; width: 100%; max-height: 65dvh; object-fit: contain; margin-bottom: 12px; border-radius: 10px; }
#venue-editor { margin-bottom: 6px; padding-bottom: 20px; border-bottom: 1px solid var(--ex-line); }
#venue-editor fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
#venue-editor legend { font-weight: 600; font-size: 15px; padding: 0 0 8px; }
.score-options { display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: 6px; }
.score-options label, #venue-editor .upload-photo { position: relative; cursor: pointer; }
.score-options span, #venue-editor .upload-photo {
  display: flex; gap: 5px; align-items: center; justify-content: center;
  min-height: 46px; border: 1px solid var(--ex-line); border-radius: 12px;
  background: var(--ex-paper); line-height: 1.3;
}
.score-options b { font-size: 18px; line-height: 1; color: var(--ex-muted); }
.score-options input:checked + span { color: var(--ex-brand); border-color: var(--ex-brand); background: var(--lg-tone); box-shadow: inset 0 0 0 1px var(--ex-brand); }
.score-options input:checked + span b { color: inherit; }
#venue-editor .upload-photo { padding: 8px 12px; }
.score-options input, #venue-editor input[type="file"] { position: absolute; inset: 0; margin: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.score-options label:focus-within span, #venue-editor .upload-photo:focus-within { outline: 3px solid var(--ex-focus); outline-offset: 2px; }
.score-options label:hover span, #venue-editor .upload-photo:hover { border-color: var(--ex-brand); }
.chosen-photo { display: grid; justify-items: center; }
#venue-editor .ex-alert .ex-actions { margin-top: 8px; }
.related-videos { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; justify-items: start; }
.related-videos h2 { grid-column: 1/-1; }
.related-videos img { width: 84px; height: 52px; object-fit: cover; border-radius: 10px; }
.related-videos button { text-align: left; }
.placeholder span, .spot-visual.placeholder {
  display: block; border-radius: 14px;
  background: linear-gradient(110deg, var(--ex-soft) 25%, var(--ex-paper) 45%, var(--ex-soft) 62%) 100% 0 / 260% 100%;
  animation: spot-sweep 1.65s ease-in-out infinite;
}
.placeholder span { width: 84%; height: 18px; margin-top: 16px; }
.placeholder span:first-child { width: 60%; height: 32px; margin: 0; }
.placeholder span:nth-child(4) { width: 55%; height: 46px; margin-top: 28px; }
.related-loading.placeholder span { width: 100%; height: 52px; }
@keyframes spot-sweep { to { background-position: -60% 0; } }
@media (prefers-reduced-motion: reduce) {
  .placeholder span, .spot-visual.placeholder { animation: none; }
}
@media (max-width: 860px) {
  .spot-overview { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 10px; }
  .spot-summary { padding: 12px; }
  .spot-actions :is(a,button) { padding-inline: 12px; }
  .spot-layout { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .spot-tips { grid-row: 1; }
}
@media (max-width: 700px) {
  .place-detail-page .spot-overview { grid-template-columns: minmax(0,1fr); padding: 7px; border-radius: 22px; gap: 6px; }
  .spot-visual { grid-row: 1; min-height: 0; height: clamp(126px, 41vw, 225px); border-radius: 16px; }
  .spot-summary { display: flex; flex-direction: column; padding: 8px 10px 12px; }
  .spot-summary h1 { font-size: clamp(24px, 6.8vw, 30px); }
  .spot-address { margin-block: 1px 7px; font-size: 15px; }
  .spot-actions.ex-actions { display: grid; grid-template-columns: 1.12fr 1fr; gap: 7px; margin-top: 14px; }
  .spot-actions :is(a,button) { padding-inline: 4px; gap: 5px; font-size: 14px; }
  .photo-label { right: 9px; bottom: 9px; padding: 4px 8px; font-size: 12px; }
  .intro { order: 1; font-size: 15px; }
  .related-videos { grid-template-columns: minmax(0,1fr); }
  .spot-tips ul { gap: 4px; margin-top: 9px; }
  .place-detail-page h2 { font-size: 18px; gap: 6px; }
  .score-options { gap: 4px; }
  .score-options span { font-size: 13px; gap: 2px; flex-direction: column; padding-block: 6px; }
  .review-panel .compose-toggle { padding-inline: 9px; gap: 3px; font-size: 14px; }
  .full-photo + .ex-row button { padding-inline: 6px; font-size: 14px; }
}
</style>
