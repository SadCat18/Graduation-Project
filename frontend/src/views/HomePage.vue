<script setup>
import { computed, inject, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import ContentSkeleton from '../components/ContentSkeleton.vue'
import SkateboardSketch from '../components/SkateboardSketch.vue'
import { api } from '../api'
import { ACTIVITY_STATUS_LABEL, normalizeActivityStatus } from '../constants/activity'
import { isActivityExpired } from '../utils/activityExpiry'
import { isHistoricalBulletin, bulletinStatus } from '../utils/bulletinDisplay'
import { absoluteDate } from '../utils/publicDisplay'
import { normalizeMediaUrl, firstImage } from '../utils/url'
import { getToken, getAuthChangedEventName } from '../utils/auth'
import { localImageFallback } from '../utils/imageFallback'
import { loadCachedPublic } from '../utils/requestCache'

defineOptions({ name: 'HomePage' })

const openSearch = inject('openSearch')
const searchKeyword = inject('searchKeyword')
const currentSlide = ref(0)
const autoplayPaused = ref(false)
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
const prefersStill = ref(Boolean(reducedMotion?.matches))
const carouselHovered = ref(false)
const carouselFocused = ref(false)
const localCover = '/brand/skate-street-cover.svg'
let timerId = null
let visible = false
let bannerPreloadId = 0
const loadedBannerImages = new Set()
const bannerList = ref([])

const fallbackBanners = [
  {
    bannerId: -1,
    title: '城市街区 · 动作瞬间',
    imageUrl: 'https://images.pexels.com/photos/1984121/pexels-photo-1984121.jpeg?auto=compress&cs=tinysrgb&w=1800',
    linkUrl: '/community'
  },
  {
    bannerId: -2,
    title: '夜间公园 · 灯下练板',
    imageUrl: 'https://images.pexels.com/photos/27733613/pexels-photo-27733613.jpeg?auto=compress&cs=tinysrgb&w=1800',
    linkUrl: '/activities'
  },
  {
    bannerId: -3,
    title: '晴天约板 · 一起开练',
    imageUrl: 'https://images.pexels.com/photos/10923771/pexels-photo-10923771.jpeg?auto=compress&cs=tinysrgb&w=1800',
    linkUrl: '/community'
  },
  {
    bannerId: -4,
    title: '碗池训练 · 控制路线',
    imageUrl: 'https://images.pexels.com/photos/10590453/pexels-photo-10590453.jpeg?auto=compress&cs=tinysrgb&w=1800',
    linkUrl: '/community'
  },
  {
    bannerId: -5,
    title: '黑白街式 · 线条感',
    imageUrl: 'https://images.pexels.com/photos/8374782/pexels-photo-8374782.jpeg?auto=compress&cs=tinysrgb&w=1800',
    linkUrl: '/community'
  },
  {
    bannerId: -6,
    title: '公园斜坡 · 速度练习',
    imageUrl: 'https://images.pexels.com/photos/10923772/pexels-photo-10923772.jpeg?auto=compress&cs=tinysrgb&w=1800',
    linkUrl: '/activities'
  }
]

const activeBanners = computed(() => (bannerList.value.length ? bannerList.value : fallbackBanners))
const currentBanner = computed(() => activeBanners.value[currentSlide.value] || activeBanners.value[0])
const autoplayIntervalMs = computed(() => {
  const raw = Number(currentBanner.value?.intervalSeconds || activeBanners.value?.[0]?.intervalSeconds || 5)
  return (Number.isFinite(raw) ? Math.min(Math.max(raw, 2), 60) : 5) * 1000
})
const bannerLink = computed(() => {
  const target = String(currentBanner.value?.linkUrl || '').trim()
  return /^(?:https?:\/\/|\/(?!\/))/.test(target) && !target.includes('\\') ? target : ''
})

function prevBanner() {
  const count = activeBanners.value.length
  if (!count) return
  setCurrentSlide((currentSlide.value - 1 + count) % count)
}

function nextBanner() {
  const count = activeBanners.value.length
  if (!count) return
  setCurrentSlide((currentSlide.value + 1) % count)
}

function markBannerImageLoaded(url) {
  if (!url) return
  loadedBannerImages.add(url)
}

function preloadBannerImage(url) {
  if (!url || loadedBannerImages.has(url)) {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      loadedBannerImages.add(url)
      resolve()
    }
    img.onerror = resolve
    img.src = url
  })
}

function preloadNearbyBanner(index = currentSlide.value) {
  const count = activeBanners.value.length
  if (count <= 1) return
  const nextIndex = (index + 1) % count
  preloadBannerImage(activeBanners.value[nextIndex]?.imageUrl)
}

async function setCurrentSlide(index) {
  const count = activeBanners.value.length
  if (!count) return
  const normalizedIndex = (index + count) % count
  if (normalizedIndex === currentSlide.value) return
  const requestId = ++bannerPreloadId
  const nextImageUrl = activeBanners.value[normalizedIndex]?.imageUrl

  await preloadBannerImage(nextImageUrl)
  if (requestId !== bannerPreloadId) return
  currentSlide.value = normalizedIndex
  preloadNearbyBanner(normalizedIndex)
  startAutoplay()
}

function startAutoplay() {
  stopAutoplay()
  if (activeBanners.value.length <= 1 || autoplayPaused.value || carouselHovered.value || carouselFocused.value || prefersStill.value || !visible || document.hidden) return
  timerId = setTimeout(() => {
    nextBanner()
  }, autoplayIntervalMs.value)
}

function stopAutoplay() {
  if (timerId) {
    clearTimeout(timerId)
    timerId = null
  }
}

function syncCarouselHover(value) {
  carouselHovered.value = value
  startAutoplay()
}

function syncCarouselFocus(event) {
  carouselFocused.value = event.type === 'focusin' || event.currentTarget.contains(event.relatedTarget)
  startAutoplay()
}

function syncMotionPreference(event) {
  prefersStill.value = event.matches
  startAutoplay()
}

function toggleAutoplay() {
  autoplayPaused.value = !autoplayPaused.value
  startAutoplay()
}

const feeds = reactive({
  posts: { rows: [], state: 'loading' },
  activities: { rows: [], state: 'loading' },
  notices: { rows: [], state: 'loading' },
  bulletins: { rows: [], state: 'loading' },
  news: { rows: [], state: 'loading' }
})
const loaders = {
  posts: () => loadCachedPublic('home:posts', () => api.posts({ page: 1, size: 6 })),
  activities: () => loadCachedPublic('home:activities', () => api.publicActivities({ page: 1, size: 6 })),
  notices: () => loadCachedPublic('public:notices', () => api.notices()),
  bulletins: () => loadCachedPublic('public:bulletins:home', () => api.bulletins({ limit: 5 })),
  news: () => loadCachedPublic('public:news', () => api.news())
}
const anchorsReady = computed(() => Object.values(feeds).every(feed => feed.state !== 'loading'))
const reading = [
  { key: 'news', title: '滑板资讯', anchor: 'skate-news', id: 'newsId' },
  { key: 'bulletins', title: '社区快讯', anchor: 'home-bulletins', id: 'bulletinId' }
]
const recommendations = ref({ posts: [], activities: [] })
const featured = computed(() => feeds.posts.rows.slice(0, 3).map(post => ({
  ...post,
  digestCover: firstImage(post.images),
  digestMeta: [post.category, post.authorName].map(value => String(value ?? '').trim()).filter(Boolean).join(' · ')
})))
const freshPosts = computed(() => recommendations.value.posts.filter(
  post => !featured.value.some(item => item.postId === post.postId)).slice(0, 3))
const activities = computed(() => feeds.activities.rows.slice(0, 5))
const freshActivities = computed(() => recommendations.value.activities.filter(
  activity => !isActivityExpired(activity) && !activities.value.some(item => item.activityId === activity.activityId)).slice(0, 2))
const venueUrl = '/activities?panel=map#city-places'

function activityLabel(item) {
  if (isActivityExpired(item)) return '已过期'
  const status = normalizeActivityStatus(item.activityStatus ?? item.status)
  return ACTIVITY_STATUS_LABEL[status] || '查看活动'
}

async function loadFeed(key) {
  const feed = feeds[key]
  feed.state = 'loading'
  try {
    const data = await loaders[key]()
    const rows = ['posts', 'activities'].includes(key) ? data?.list : data
    if (!Array.isArray(rows)) throw new Error('内容暂不可用')
    feed.rows = rows
    feed.state = 'ready'
  } catch {
    feed.state = 'error'
  }
}

async function loadBanners() {
  try {
    const data = await loadCachedPublic('home:banners', () => api.publicBanners())
    if (!Array.isArray(data)) return
    bannerList.value = data.filter(item => String(item.status) !== '1' && item.imageUrl)
      .map(item => ({ ...item, imageUrl: normalizeMediaUrl(item.imageUrl) }))
    bannerPreloadId++
    currentSlide.value = 0
    preloadNearbyBanner(0)
    startAutoplay()
  } catch {
    // The bundled cover and default carousel do not depend on the banner API.
  }
}

let recommendationVersion = 0
let lastToken = ''
async function loadRecommendations() {
  const token = getToken()
  if (token === lastToken) return
  lastToken = token
  const version = ++recommendationVersion
  recommendations.value = { posts: [], activities: [] }
  if (!token) return
  try {
    const data = await api.recommendations()
    if (version !== recommendationVersion || token !== getToken()) return
    recommendations.value = {
      posts: Array.isArray(data?.posts) ? data.posts : [],
      activities: Array.isArray(data?.activities) ? data.activities : []
    }
  } catch {
    if (version === recommendationVersion) lastToken = ''
  }
}

onMounted(async () => {
  visible = true
  reducedMotion?.addEventListener?.('change', syncMotionPreference)
  document.addEventListener('visibilitychange', startAutoplay)
  window.addEventListener(getAuthChangedEventName(), loadRecommendations)
  loadBanners()
  // The initial rows settle before lower-priority sections. Each request can
  // fail independently, so a slow banner cannot block a deep link to notices.
  await Promise.all([loadFeed('posts'), loadFeed('activities')])
  for (const key of ['news', 'notices', 'bulletins']) loadFeed(key)
})
onActivated(() => {
  visible = true
  loadRecommendations()
  startAutoplay()
})
onDeactivated(() => {
  visible = false
  stopAutoplay()
})
onBeforeUnmount(() => {
  visible = false
  bannerPreloadId++
  recommendationVersion++
  reducedMotion?.removeEventListener?.('change', syncMotionPreference)
  document.removeEventListener('visibilitychange', startAutoplay)
  window.removeEventListener(getAuthChangedEventName(), loadRecommendations)
  stopAutoplay()
})
</script>

<template>
  <div class="home-wrap" :data-anchors-ready="anchorsReady">
    <div class="home-lead">
      <section class="hero-stage" aria-labelledby="home-title"
        @mouseenter="syncCarouselHover(true)" @mouseleave="syncCarouselHover(false)"
        @focusin="syncCarouselFocus" @focusout="syncCarouselFocus">
        <div class="home-intro">
          <p class="home-kicker"><span></span>滑板交流社区</p>
          <h1 id="home-title" tabindex="-1">第一脚，<br />滑出自己的路。</h1>
          <p class="home-intro-copy">先练会停下，再去找同城板友。<span class="hero-desktop-copy"><br />动作、训练与装备，都从下一步开始。</span></p>
          <div class="home-intro-actions">
            <RouterLink class="home-pill primary" to="/skate?tab=tricks">开始第一次练习 <span aria-hidden="true">↗</span></RouterLink>
            <RouterLink class="home-pill" :to="venueUrl">看同城场地</RouterLink>
          </div>
        </div>
        <div class="carousel-main" role="group" aria-label="推荐内容">
          <Transition name="carousel-fade">
            <img :key="currentBanner.imageUrl" :src="currentBanner.imageUrl" alt="" fetchpriority="high" decoding="async"
              @load="markBannerImageLoaded(currentBanner.imageUrl); preloadNearbyBanner(currentSlide)"
              @error="localImageFallback($event, localCover)" />
          </Transition>
          <div v-if="activeBanners.length > 1" class="carousel-tools lg-glass">
            <button type="button" aria-label="上一张" @click="prevBanner"><AppIcon name="arrow-left" /></button>
            <span class="carousel-count" aria-hidden="true">{{ String(currentSlide + 1).padStart(2, '0') }} / {{ activeBanners.length }}</span>
            <button type="button" aria-label="下一张" @click="nextBanner"><AppIcon name="arrow-right" /></button>
            <button v-if="!prefersStill" type="button" :aria-label="autoplayPaused ? '继续轮播' : '暂停轮播'" @click="toggleAutoplay">
              <span aria-hidden="true">{{ autoplayPaused ? '▶' : 'Ⅱ' }}</span>
            </button>
          </div>
          <div class="hero-caption">
            <a v-if="bannerLink.startsWith('http')" :href="bannerLink" target="_blank" rel="noopener noreferrer">
              {{ currentBanner.title || '查看推荐' }} <span aria-hidden="true">↗</span>
            </a>
            <RouterLink v-else-if="bannerLink" :to="bannerLink">{{ currentBanner.title || '查看推荐' }} <span aria-hidden="true">↗</span></RouterLink>
            <span v-else>{{ currentBanner.title }}</span>
            <div v-if="activeBanners.length > 1" class="dots">
              <button v-for="(banner, index) in activeBanners" :key="banner.bannerId ?? index"
                type="button" :aria-label="'切换到第' + (index + 1) + '张：' + (banner.title || '轮播内容')"
                :aria-current="index === currentSlide ? 'true' : undefined" @click="setCurrentSlide(index)" />
            </div>
          </div>
        </div>
      </section>
      <form role="search" aria-label="全站搜索" class="unified-search-box" @submit.prevent="openSearch(true)">
        <input v-model="searchKeyword" aria-label="搜索帖子、活动、场地、视频和动作" maxlength="50"
          placeholder="试试搜索：脚刹、护具、场地" autocomplete="off" />
        <button type="submit" aria-label="搜索" aria-haspopup="dialog"><AppIcon name="search" :size="19" /></button>
      </form>
    </div>

    <section class="home-practice" aria-labelledby="home-practice-title">
      <div class="home-heading practice-heading">
        <h2 id="home-practice-title">今天，想练什么？</h2>
      </div>
      <div class="practice-grid">
        <article class="surface first-ride" aria-labelledby="practice-title">
          <div class="practice-lead">
            <div>
              <p class="practice-label">今日练习 · 刹车控制</p>
              <h3 id="practice-title">低速脚刹练习</h3>
            </div>
            <div class="practice-visual" aria-hidden="true">
              <span class="practice-wheel-trail"></span>
              <SkateboardSketch class="practice-board" />
            </div>
          </div>
          <p class="practice-description">从慢滑开始，练习用后脚轻触地面，让滑板稳稳停下。</p>
          <RouterLink class="home-pill practice-action" to="/skate?tab=tricks&stage=braking">
            练习脚刹 <AppIcon name="arrow-right" :size="16" />
          </RouterLink>
        </article>
        <section class="surface digest" aria-labelledby="digest-title">
          <div class="digest-heading">
            <h3 id="digest-title">板友在聊</h3>
            <RouterLink class="more-link" to="/community">更多讨论 <AppIcon name="arrow-right" :size="15" /></RouterLink>
          </div>
          <ContentSkeleton v-if="feeds.posts.state === 'loading'" label="正在加载社区帖子" />
          <div v-else-if="feeds.posts.state === 'error'" class="digest-feedback">
            <p role="alert">暂时无法加载帖子。</p>
            <button class="home-pill" type="button" @click="loadFeed('posts')">重试</button>
          </div>
          <div v-else-if="!featured.length" class="digest-feedback">
            <p>还没有帖子。</p>
            <RouterLink class="more-link" to="/community/publish">分享一次练习 <AppIcon name="arrow-right" :size="15" /></RouterLink>
          </div>
          <ul v-else class="digest-list" role="list">
            <li v-for="post in featured" :key="post.postId">
              <RouterLink class="digest-row" :to="'/community/post/' + post.postId + '?source=home'">
                <img v-if="post.digestCover" :key="post.digestCover" class="digest-cover" :src="post.digestCover"
                  alt="" width="56" height="48" loading="lazy" decoding="async" @error="$event.currentTarget.hidden = true" />
                <span class="digest-details">
                  <strong>{{ post.title }}</strong>
                  <span v-if="post.digestMeta" class="meta">{{ post.digestMeta }}</span>
                </span>
                <AppIcon class="digest-arrow" name="arrow-right" :size="15" />
              </RouterLink>
            </li>
          </ul>
        </section>
      </div>
      <div class="shortcuts">
        <RouterLink to="/board-assistant">选板与护具 <span aria-hidden="true">↗</span></RouterLink>
        <RouterLink to="/ai-coach">问 AI 滑板老师 <span aria-hidden="true">↗</span></RouterLink>
        <RouterLink to="/activities">找同城板友 <span aria-hidden="true">↗</span></RouterLink>
      </div>
    </section>

    <div class="home-feed-grid">
      <section v-for="section in reading" :key="section.id" :class="section.key + '-stage'" :aria-labelledby="section.anchor">
        <div class="home-heading">
          <h2 :id="section.anchor" tabindex="-1">{{ section.title }}</h2>
          <RouterLink v-if="section.key === 'bulletins'" class="more-link" to="/bulletins">全部快讯 ↗</RouterLink>
        </div>
        <div class="reading-list">
          <ContentSkeleton v-if="feeds[section.key].state === 'loading'" :label="`正在加载${section.title}`" :count="2" />
          <p v-else-if="feeds[section.key].state === 'error'" role="alert">
            {{ section.key === 'news' ? '资讯' : '快讯' }}暂时加载失败，请重试。
            <button type="button" @click="loadFeed(section.key)">重试{{ section.key === 'news' ? '资讯' : '快讯' }}</button>
          </p>
          <p v-else-if="!feeds[section.key].rows.length" class="muted">暂无{{ section.title }}数据。</p>
          <RouterLink v-for="item in feeds[section.key].rows.slice(0, 6)" :key="item[section.id]" class="reading-row"
            :to="'/' + section.key + '/' + item[section.id] + '?source=home'">
            <span class="meta">
              <time>{{ absoluteDate(item.createTime) }}</time>
              <span v-if="section.key === 'bulletins'" :class="{ archived: isHistoricalBulletin(item) }">
                {{ bulletinStatus(item) }}{{ isHistoricalBulletin(item) ? ' · 时效待确认' : '' }}
              </span>
              <span v-else-if="item.sourceName">{{ item.sourceName }}</span>
            </span>
            <strong>{{ item.title }}</strong>
          </RouterLink>
        </div>
      </section>
    </div>

    <section class="home-events" aria-labelledby="home-events-title">
      <div class="home-heading">
        <h2 id="home-events-title">同城约板</h2>
        <RouterLink class="more-link" to="/activities">查看活动 ↗</RouterLink>
      </div>
      <ContentSkeleton v-if="feeds.activities.state === 'loading'" label="正在加载约板活动" variant="card" :count="2" />
      <p v-else-if="feeds.activities.state === 'error'" role="alert">暂时无法加载活动。<button @click="loadFeed('activities')">重试</button></p>
      <div v-else-if="!activities.length" class="home-compact-empty">
        <p>还没有约板活动。</p><RouterLink to="/activities/publish">发起约板 ↗</RouterLink>
      </div>
      <RouterLink v-for="item in activities" :key="item.activityId" :to="'/activities/' + item.activityId" class="event-row">
        <span><strong>{{ item.title }}</strong>
          <span class="meta">{{ [item.city, item.district, item.publisherName].filter(Boolean).join(' · ') }}</span>
        </span>
        <span class="event-time" v-if="item.activityTime">{{ absoluteDate(item.activityTime) }}</span>
        <span class="event-state">{{ activityLabel(item) }}</span>
      </RouterLink>
    </section>

    <section aria-labelledby="site-notices">
      <div class="home-heading"><h2 id="site-notices" tabindex="-1">平台公告</h2></div>
      <div class="surface notice-list">
        <ContentSkeleton v-if="feeds.notices.state === 'loading'" label="正在加载平台公告" :count="2" />
        <p v-else-if="feeds.notices.state === 'error'" role="alert">公告加载失败。<button @click="loadFeed('notices')">重试</button></p>
        <p v-else-if="!feeds.notices.rows.length" class="muted">暂无平台公告。</p>
        <article v-for="n in feeds.notices.rows" :key="n.noticeId" class="notice-item">
          <h3>{{ n.title }}</h3>
          <time v-if="n.createTime" class="meta">{{ absoluteDate(n.createTime) }}</time>
          <details v-if="n.content?.length > 180">
            <summary>展开或收起完整公告</summary>
            <p>{{ n.content }}</p>
          </details>
          <p v-else>{{ n.content }}</p>
        </article>
      </div>
    </section>

    <section v-if="freshPosts.length || freshActivities.length" aria-labelledby="recommended">
      <div class="home-heading"><h2 id="recommended">为你推荐</h2></div>
      <div class="home-feed-grid">
        <RouterLink v-for="item in freshPosts" :key="'post' + item.postId" :to="'/community/post/' + item.postId + '?source=home'"
          class="recommended-post" :class="{ 'feed-item-no-cover': !firstImage(item.images) }">
          <img v-if="firstImage(item.images)" :src="firstImage(item.images)" alt="" width="88" height="68"
            loading="lazy" decoding="async" @error="localImageFallback($event, localCover)" />
          <span><strong>{{ item.title }}</strong><span class="meta">{{ [item.category, item.authorName].filter(Boolean).join(' · ') }}</span></span>
        </RouterLink>
        <RouterLink v-for="item in freshActivities" :key="'activity' + item.activityId"
          class="recommended-post feed-item-no-cover" :to="'/activities/' + item.activityId">
          <span><strong>{{ item.title }}</strong><span class="meta">{{ item.city }} · {{ activityLabel(item) }}</span></span>
        </RouterLink>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home-wrap {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 40px;
  overflow-wrap: anywhere;
}
.home-wrap :is(h1, h2, h3, p) { margin: 0; }
.home-wrap h2 {
  font-size: clamp(22px, 2vw, 25px);
  line-height: 1.3;
  letter-spacing: -.03em;
  font-weight: 740;
}
.home-wrap h2:focus-visible { outline: 3px solid var(--lg-focus); outline-offset: 4px; border-radius: 6px; }
.home-lead { position: relative; display: grid; min-width: 0; }
.hero-stage {
  position: relative;
  isolation: isolate;
  min-height: 414px;
  border-radius: 32px;
  background: #102b24;
  color: #f2f8ef;
  overflow: hidden;
}
.home-intro {
  position: relative;
  z-index: 1;
  width: 48%;
  min-width: 440px;
  padding: 35px 0 26px clamp(28px, 3.5vw, 47px);
  pointer-events: none;
}
.home-intro :is(a, form, h1, p) { pointer-events: auto; }
.home-intro h1 {
  margin: 14px 0 12px;
  color: #f2f8ef;
  font-size: clamp(38px, 4.05vw, 56px);
  line-height: 1.13;
  letter-spacing: -.05em;
  font-weight: 780;
}
.home-kicker, .eyebrow { font-size: 13px; line-height: 20px; font-weight: 730; letter-spacing: .09em; }
.home-kicker { display: flex; gap: 8px; align-items: center; color: #d4eaa3; }
.home-kicker span { width: 7px; height: 7px; background: var(--lg-mark); border-radius: 50%; }
.home-intro-copy { color: #d6e3d7; font-size: 16px; line-height: 1.65; max-width: 21em; }
.home-intro-actions { display: flex; gap: 12px; flex-wrap: wrap; margin: 18px 0 16px; }
.home-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 9px 18px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 690;
  line-height: 1.35;
  white-space: nowrap;
  background: var(--lg-surface);
  color: var(--lg-text);
  border: 1px solid var(--lg-border);
  transition: color .18s, background-color .18s;
}
.home-pill:hover { background: var(--lg-tone); }
.home-intro-actions .home-pill { background: #ffffff0e; color: #fff; border-color: #ffffff75; }
.home-intro-actions .home-pill:hover { background: #ffffff26; }
.home-intro-actions .primary { background: var(--lg-primary); color: var(--lg-on-primary); border-color: transparent; }
.home-intro-actions .primary:hover { background: #dff3ae; }
.hero-stage :is(a, button, h1):focus-visible { outline: 3px solid #ebffbf; outline-offset: 3px; }
.unified-search-box {
  position: absolute;
  z-index: 2;
  bottom: 26px;
  left: clamp(28px, 3.5vw, 47px);
  display: flex;
  align-items: center;
  gap: 8px;
  width: min(420px, 100%);
  background: #10261f;
  border: 1px solid #81a197;
  border-radius: 14px;
  padding: 3px 5px 3px 13px;
}
.unified-search-box:focus-within { outline: 3px solid #ebffbf; outline-offset: 3px; }
.home-lead .unified-search-box input {
  flex: 1;
  width: 0;
  min-width: 0;
  background: transparent;
  border: 0;
  color: #fff;
  line-height: 22px;
  height: 44px;
  padding: 0;
  box-shadow: none;
  outline: none;
}
.home-lead .unified-search-box input::placeholder { color: #c8dbcd; }
.unified-search-box button {
  background: #e2edda;
  color: #1e352a;
  border: 0;
  border-radius: 10px;
  min-width: 46px;
  min-height: 44px;
  font-weight: 720;
}
.unified-search-box button:hover { background: var(--lg-primary); }
.carousel-main {
  position: absolute;
  inset: 0 0 0 31%;
  display: flex;
  flex-direction: column;
  gap: 16px;
  align-items: end;
  justify-content: space-between;
  padding: 18px 20px;
}
.carousel-main img, .carousel-main::after {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.carousel-main img { object-fit: cover; object-position: center; z-index: -2; }
.carousel-main::after {
  content: "";
  z-index: -1;
  background:
    linear-gradient(90deg, #102b24 0%, #102b24d9 16%, #102b2455 34%, transparent 52%),
    linear-gradient(180deg, transparent 46%, #071711c4 100%);
}
.carousel-fade-enter-active, .carousel-fade-leave-active { transition: opacity .4s ease; }
.carousel-fade-enter-from, .carousel-fade-leave-to { opacity: 0; }
.carousel-main .carousel-tools {
  display: flex;
  align-items: center;
  gap: 1px;
  border-radius: 99px;
  background: #0c231ecc;
  color: white;
  border-color: #ffffff70;
  font-size: 13px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
[data-solid="on"] .carousel-main .carousel-tools { background: #102c27; }
.carousel-main button {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border-radius: 50%;
  background: none;
  border: 0;
  color: white;
  box-shadow: none;
  font-size: 15px;
}
.carousel-main button:hover { background: #ffffff2e; }
.hero-caption {
  display: grid;
  justify-items: end;
  margin-top: auto;
  width: min(68%, 480px);
  color: #fff;
  text-align: right;
  font-size: 14px;
  line-height: 22px;
  font-weight: 650;
  letter-spacing: .05em;
  text-shadow: 0 1px 6px #091c13;
}
.hero-caption a { min-height: 44px; padding: 11px 4px; }
.hero-caption a:hover { text-decoration: underline; text-underline-offset: 4px; }
.dots { display: flex; flex-wrap: wrap; justify-content: end; }
.dots button { width: 26px; height: 26px; }
.dots button::after { content: ''; background: #fff; width: 7px; height: 7px; border-radius: 99px; }
.dots button[aria-current]::after { width: 18px; background: var(--lg-mark); }
.home-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}
.eyebrow { color: var(--lg-muted); }
.more-link { min-height: 44px; display: flex; align-items: center; color: var(--lg-accent); font-size: 14px; font-weight: 670; }
.practice-heading { margin-bottom: 14px; }
.practice-grid {
  display: grid;
  grid-template-columns: minmax(0, 11fr) minmax(0, 14fr);
  align-items: start;
  gap: 16px;
}
.surface { background: var(--lg-surface); border: 1px solid var(--lg-border); border-radius: 24px; padding: 23px; min-width: 0; }
.practice-grid > .surface { border-radius: 20px; padding: 18px 20px; }
.event-row, .shortcuts a { display: flex; gap: 14px; justify-content: space-between; align-items: center; min-height: 60px; }
.meta { color: var(--lg-muted); font-size: 13px; line-height: 20px; display: flex; flex-wrap: wrap; gap: 4px 12px; }
.notice-item + .notice-item { border-top: 1px solid var(--lg-border); }
.first-ride { background: var(--lg-tone); }
.practice-lead { display: grid; grid-template-columns: minmax(0, 1fr) clamp(76px, 11vw, 144px); align-items: center; gap: 8px; }
.practice-label { color: var(--lg-accent); font-size: 13px; font-weight: 650; line-height: 19px; }
.first-ride h3 { margin-block-start: 5px; font-size: clamp(20px, 2vw, 25px); line-height: 1.22; font-weight: 740; letter-spacing: -.02em; }
.first-ride .practice-description { margin-top: 10px; max-width: 34ch; color: var(--lg-muted); font-size: 14px; line-height: 1.65; }
.practice-action { margin-top: 14px; background: var(--lg-primary); color: var(--lg-on-primary); border-color: var(--lg-primary-border, transparent); }
.practice-action:hover { background: var(--lg-primary-hover, var(--lg-primary)); }
.practice-visual { position: relative; display: grid; align-items: center; isolation: isolate; pointer-events: none; }
.practice-board {
  width: 100%;
  rotate: -12deg;
  --sketch-line: var(--lg-accent);
  --sketch-deck-fill: var(--lg-soft);
  --sketch-wheel-fill: var(--lg-surface);
}
.practice-wheel-trail {
  position: absolute;
  z-index: -1;
  inset: 25% 4% 8% 14%;
  border-bottom: 1px dashed var(--lg-accent);
  border-radius: 0 0 70% 66%;
  rotate: -12deg;
  opacity: .38;
}
.digest-heading { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0 12px; }
.digest-heading h3 { font-size: 18px; font-weight: 740; line-height: 1.3; }
.digest :deep(.skeleton-row) { min-height: 68px; }
.digest .more-link { gap: 4px; }
.digest-list { list-style: none; margin: 0; padding: 0; }
.digest-list li + li { border-top: 1px solid var(--lg-border); }
.digest-row { display: flex; align-items: center; gap: 10px; min-height: 68px; padding-block: 8px; }
.digest-cover { display: block; flex: none; width: 56px; height: 48px; object-fit: cover; border-radius: 9px; }
.digest-cover[hidden] { display: none; }
.digest-details { min-width: 0; display: grid; gap: 2px; }
.digest-details .meta { display: block; }
.digest-row strong {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 16px;
  font-weight: 680;
  line-height: 1.4;
}
.digest-arrow { flex: none; color: var(--lg-accent); }
.digest-feedback { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 12px; min-height: 64px; color: var(--lg-muted); }
.practice-grid :is(a, button):focus-visible { outline: 2px solid var(--lg-focus); outline-offset: 3px; border-radius: 8px; }
@media (any-hover: hover) and (prefers-reduced-motion: no-preference) {
  .practice-board, .digest-arrow { transition: transform 200ms cubic-bezier(.2,.8,.3,1); }
  .first-ride:has(.practice-action:hover) .practice-board { transform: translateX(3px) rotate(3deg); }
  .digest-row:hover .digest-arrow { transform: translateX(3px); }
}
.shortcuts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-top: 14px; }
.shortcuts a { min-height: 61px; border-top: 1px solid var(--lg-border); font-size: 16px; font-weight: 650; }
.home-feed-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 32px; align-items: start; }
.home-feed-grid .home-heading { min-height: 44px; align-items: center; }
.reading-row { display: grid; gap: 6px; padding: 16px 0; min-height: 68px; border-top: 1px solid var(--lg-border); }
.reading-row strong, .notice-item h3 { font-size: 18px; line-height: 26px; font-weight: 680; }
.archived { font-weight: 660; }
.event-row { padding-block: 14px; border-top: 1px solid var(--lg-border); }
.event-row > span:first-child { flex: 1; }
.event-state { color: var(--lg-accent); font-size: 14px; font-weight: 650; }
.event-time { color: var(--lg-muted); font-size: 14px; font-variant-numeric: tabular-nums; }
.notice-item + .notice-item { margin-top: 20px; padding-top: 20px; }
.notice-item p { margin-top: 8px; color: var(--lg-muted); line-height: 1.75; max-width: 46em; white-space: pre-line; }
.notice-item summary { cursor: pointer; padding-block: 10px; color: var(--lg-accent); }
.home-compact-empty { display: grid; gap: 8px; color: var(--lg-muted); }
.home-compact-empty a { color: var(--lg-accent); font-weight: 680; padding-block: 10px; }
.recommended-post { display: grid; grid-template-columns: 88px 1fr; align-items: center; gap: 16px; min-height: 56px; }
.recommended-post img { width: 88px; height: 68px; object-fit: cover; border-radius: 12px; }
.feed-item-no-cover { grid-template-columns: 1fr; }
.home-wrap :is(.more-link, .shortcuts a, .reading-row strong, .digest-row strong, .event-row strong, .recommended-post strong, .home-compact-empty a) { text-underline-offset: 4px; }
.home-wrap :is(.more-link, .shortcuts a, .home-compact-empty a):hover,
.home-wrap :is(.reading-row, .digest-row, .event-row, .recommended-post):hover strong { color: var(--lg-accent); text-decoration: underline; }
@media (max-width: 980px) {
  .home-wrap { gap: 32px; }
  .hero-stage { min-height: auto; }
  .home-intro { min-width: 396px; padding: 30px 0 86px 24px; }
  .unified-search-box { bottom: 24px; left: 24px; }
  .carousel-main { left: 40%; }
  .hero-caption { width: 60%; }
}
@media (max-width: 755px) {
  .home-wrap { gap: 24px; }
  .home-lead { gap: 10px; }
  .hero-stage { border-radius: 20px; }
  .home-intro { width: auto; min-width: 0; padding: 20px 16px 68px; }
  .home-intro h1 { margin: 8px 0 6px; font-size: clamp(30px, 8vw, 40px); line-height: 1.1; }
  .home-intro-copy { font-size: 14px; line-height: 1.5; }
  .hero-desktop-copy { display: none; }
  .home-kicker, .eyebrow { font-size: 12px; }
  .home-intro-actions { gap: 8px; margin: 12px 0 0; }
  .home-pill { padding-inline: 11px; font-size: 13px; }
  .carousel-main { inset: 0; padding: 0 10px 9px 16px; display: grid; grid-template-columns: minmax(0,1fr) auto; align-content: end; align-items: end; gap: 8px; }
  .carousel-main img { object-position: 67% center; }
  .carousel-main::after {
    background:
      linear-gradient(90deg,#0b221cf7 4%,#0b221cc9 47%,#0b221c61 100%),
      linear-gradient(0deg,#0b221ce6 0%,transparent 40%);
  }
  .carousel-main .carousel-tools { grid-column: 2; grid-row: 1; border: 0; box-shadow: none; backdrop-filter: none; }
  .hero-caption { grid-column: 1; grid-row: 1; width: 100%; min-width: 0; align-self: end; text-align: left; justify-items: start; font-size: 12px; letter-spacing: 0; }
  .hero-caption :is(a,span:not([aria-hidden])) {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    max-width: 100%;
    overflow: hidden;
    line-height: 16px;
  }
  .hero-caption a { padding: 5px 0; }
  .hero-caption .dots { display: none; }
  .hero-stage:has(.carousel-tools) .hero-caption { justify-self: start; }
  .unified-search-box {
    position: static;
    width: 100%;
    background: var(--lg-surface);
    border-color: var(--lg-input-border);
    border-radius: 14px;
  }
  .home-lead .unified-search-box input { color: var(--lg-text); }
  .home-lead .unified-search-box input::placeholder { color: var(--lg-muted); }
  .unified-search-box button { background: var(--lg-soft); color: var(--lg-text); }
  .unified-search-box:focus-within { outline-color: var(--lg-focus); }
  .home-feed-grid, .practice-grid, .shortcuts { grid-template-columns: minmax(0, 1fr); }
  .home-heading { gap: 8px; }
  .home-wrap h2 { font-size: 21px; }
  .surface { padding: 14px; border-radius: 16px; }
  .practice-grid { gap: 12px; }
  .practice-grid > .surface { padding: 14px; border-radius: 16px; }
  .practice-lead { grid-template-columns: minmax(0, 1fr) clamp(72px, 22vw, 108px); }
  .digest-row, .digest :deep(.skeleton-row) { min-height: 64px; }
  .shortcuts { gap: 0; }
  .event-row { display: grid; grid-template-columns: 1fr auto; row-gap: 4px; }
  .event-state { grid-column: 2; grid-row: 1; }
  .event-time { grid-row: 2; }
}

/* Even the media scrim stays neutral in night mode; photos keep their own color. */
[data-color-mode="dark"] .hero-stage { background: var(--lg-bg); color: var(--lg-text); }
[data-color-mode="dark"] .home-intro h1 { color: var(--lg-text); }
[data-color-mode="dark"] .home-kicker { color: var(--lg-accent); }
[data-color-mode="dark"] .home-intro-copy { color: var(--lg-muted); }
[data-color-mode="dark"] .home-intro-actions .primary { border-color: var(--lg-primary-border); }
[data-color-mode="dark"] .home-intro-actions .primary:hover { background: var(--lg-primary-hover); }
[data-color-mode="dark"] .hero-stage :is(a, button, h1):focus-visible,
[data-color-mode="dark"] .unified-search-box:focus-within { outline-color: var(--lg-focus); }
[data-color-mode="dark"] .unified-search-box { background: var(--lg-surface); border-color: var(--lg-input-border); }
[data-color-mode="dark"] .home-lead .unified-search-box input::placeholder { color: var(--lg-muted); }
[data-color-mode="dark"] .unified-search-box button { background: var(--lg-tone); color: var(--lg-text); }
[data-color-mode="dark"] .unified-search-box button:hover { background: var(--lg-primary-hover); }
[data-color-mode="dark"] .carousel-main::after {
  background:
    linear-gradient(90deg, #101113 0%, #101113d9 16%, #10111355 34%, transparent 52%),
    linear-gradient(180deg, transparent 46%, #0c0d0fc4 100%);
}
[data-color-mode="dark"] .carousel-main .carousel-tools { background: #191b1fe6; }
[data-color-mode="dark"][data-solid="on"] .carousel-main .carousel-tools { background: var(--lg-surface); }
[data-color-mode="dark"] .hero-caption { text-shadow: 0 1px 6px #101113; }
@media (max-width: 755px) {
  [data-color-mode="dark"] .carousel-main::after {
    background:
      linear-gradient(90deg,#101113f7 4%,#101113c9 47%,#10111361 100%),
      linear-gradient(0deg,#101113e6 0%,transparent 40%);
  }
}
</style>
