<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import { api } from '../api'
import { normalizeMediaUrl } from '../utils/url'
import { focusContent } from '../utils/pageFocus'
import { lessonFocus, lessonMedia, lessonTopic } from '../utils/lessonMedia'

const route = useRoute()
const router = useRouter()
const video = ref(null), related = ref([]), loading = ref(false), failed = ref(false)
const playerError = ref(false), coverError = ref(false), copied = ref(''), titleRef = ref(null)
const brokenThumbnails = ref(new Set())
let sequence = 0, copyTimer
const id = computed(() => Number(route.params.id))
const media = computed(() => lessonMedia(video.value?.url))
const textLesson = computed(() => !media.value.direct && !media.value.external)
const practiceRoute = computed(() => {
  const stages = { brake: 'braking', protection: 'basics', gear: 'basics', ollie: 'ollie' }
  const stage = route.query.stage || stages[lessonTopic(video.value?.title)]
  return { path: '/skate', query: { tab: 'tricks', ...(stage ? { stage } : {}) } }
})
const cover = computed(() => coverError.value ? '' : normalizeMediaUrl(video.value?.cover))
const externalHost = computed(() => media.value.external ? new URL(media.value.external).hostname : '')
const notes = computed(() => lessonFocus(video.value))
const trickTags = computed(() => [...new Set(String(video.value?.trickTags || '').split(/[,，、]/).map(tag => tag.trim()).filter(Boolean))])
const qualityScore = computed(() => {
  const value = Number(video.value?.qualityScore)
  return Number.isFinite(value) && value > 0 && value <= 100 ? value : null
})
const intro = computed(() => String(video.value?.intro || '').split(/\r?\n/).map(v => v.trim()).filter(Boolean))
const relatedVideos = computed(() => {
  const topic = lessonTopic(video.value?.title)
  return related.value.filter(item => Number(item.videoId) !== id.value).slice()
    .sort((a,b) => Number(Boolean(topic && lessonTopic(b.title) === topic)) - Number(Boolean(topic && lessonTopic(a.title) === topic)))
    .slice(0,4)
})
const source = computed(() => String(route.query.from || ''))
const toSource = computed(() => ({
  'profile-videos': { path: '/profile', query: { tab: 'creation' }, hash: '#profile-video-library' },
  skate: { path: '/skate', query: { tab: 'tricks', ...(typeof route.query.stage === 'string' ? { stage: route.query.stage } : {}) } },
  'ai-coach': { path: '/ai-coach', query: typeof route.query.session === 'string' ? { session: route.query.session } : {} },
  home: { path: '/' }
}[source.value] || { path: '/skate', query: { tab:'tricks' } }))
const backLabel = computed(() => ({
  'profile-videos': '我的视频库', skate:'学习路径', 'ai-coach':'AI 滑板老师', home:'首页'
}[source.value] || '学习路径'))
const coachRoute = computed(() => ({ path: '/ai-coach', query: {
  lesson: String(id.value), q: '我在学习《' + (video.value?.title || '滑板教学') + '》。请建议下一步练习，并提醒安全要点。'
}}))
function date(value) { return value ? String(value).replace('T',' ').slice(0,16) : '' }
function openRelated(item) { router.push({ path:'/videos/' + item.videoId, query:route.query }) }
async function loadVideo() {
  const requestId = ++sequence, videoId = id.value
  video.value = null; failed.value = false; playerError.value = false; coverError.value = false; copied.value = ''
  if (!Number.isSafeInteger(videoId) || videoId <= 0) { failed.value = true; loading.value = false; return }
  loading.value = true
  // The detail should never fail just because similar lessons could not be fetched.
  api.videos().then(list => { if (requestId === sequence) related.value = Array.isArray(list) ? list : [] })
    .catch(() => { if (requestId === sequence) related.value = [] })
  try {
    const result = await api.videoDetail(videoId)
    if (requestId !== sequence) return
    if (!result?.videoId) throw new Error('NOT_AVAILABLE')
    video.value = result
  } catch { if (requestId === sequence) failed.value = true }
  finally {
    if (requestId === sequence) {
      loading.value = false
      await nextTick()
      if (requestId === sequence) {
        focusContent(titleRef.value, false)
        window.scrollTo({ top:0, left:0, behavior:'instant' })
      }
    }
  }
}
function lessonUrl() { return new URL(router.resolve('/videos/' + id.value).href, window.location.origin).href }
function showCopyStatus(value) {
  copied.value = value
  window.clearTimeout(copyTimer)
  copyTimer = window.setTimeout(() => { copied.value = '' }, 3500)
}
async function copyVideoLink() {
  try {
    await navigator.clipboard.writeText(lessonUrl())
    showCopyStatus('已复制课程链接')
  } catch { showCopyStatus('未能复制，可从地址栏复制课程链接') }
}
async function shareVideo() {
  if (!navigator.share) return copyVideoLink()
  try { await navigator.share({ title:video.value?.title, url:lessonUrl() }) }
  catch (error) { if (error?.name !== 'AbortError') return copyVideoLink() }
}
watch(id, loadVideo, { immediate:true })
onBeforeUnmount(() => { sequence++; window.clearTimeout(copyTimer) })
</script>

<template>
  <section class="lesson-watch">
    <header class="lesson-nav" :class="{ 'has-video': video }">
      <RouterLink :to="toSource" class="lesson-control lesson-back" :aria-label="backLabel">
        <AppIcon name="arrow-left" :size="16" /> <span>{{ backLabel }}</span>
      </RouterLink>
      <div v-if="video" class="lesson-actions">
        <button type="button" class="lesson-control" @click="shareVideo"><AppIcon name="share" :size="16" /> 分享课程</button>
        <RouterLink :to="coachRoute" class="lesson-control lesson-primary"><AppIcon name="skateboard" :size="16" /> 向 AI 提问</RouterLink>
      </div>
      <template v-if="video">
      <div class="watch-action-bar" role="group" aria-label="视频操作">
        <button type="button" class="lesson-control" @click="copyVideoLink"><AppIcon name="copy" :size="16" /> 复制课程链接</button>
        <RouterLink :to="coachRoute" class="lesson-control lesson-primary"><AppIcon name="skateboard" :size="16" /> 向 AI 提问</RouterLink>
      </div>
      </template>
    </header>
    <p v-if="copied" class="lesson-note lesson-copy-status" role="status">{{ copied }}</p>
    <p v-if="loading" class="lesson-panel" role="status">正在加载教学内容…</p>
    <section v-else-if="failed" class="lesson-panel">
      <h1 ref="titleRef">暂时找不到这节课</h1>
      <p>可能已下架或网络中断。可以重试，也可以回学习路径。</p>
      <button type="button" class="lesson-control" @click="loadVideo">重新加载</button>
    </section>
    <template v-else-if="video">
      <div class="lesson-title">
        <p v-if="textLesson" class="lesson-eyebrow">文字课</p>
        <h1 ref="titleRef">{{ video.title || '滑板教学' }}</h1>
        <p v-if="date(video.createTime)" class="lesson-note">发布于 {{ date(video.createTime) }}</p>
      </div>
      <div class="lesson-grid">
        <article class="lesson-main">
          <video v-if="media.direct && !playerError" :key="video.videoId" class="lesson-player"
            :src="media.direct" :poster="cover || undefined" controls playsinline preload="metadata"
            :aria-label="video.title || '教学视频'" @error="playerError = true"></video>
          <section v-else-if="media.external || playerError" class="lesson-panel media-unavailable" aria-label="视频播放状态">
            <img v-if="cover" :src="cover" alt="" @error="coverError = true" />
            <div>
              <p class="lesson-eyebrow">{{ media.external ? '外部视频' : '播放失败' }}</p>
              <h2>{{ media.external ? '到原站观看' : '视频暂不可播放' }}</h2>
              <p v-if="media.external">此来源不支持站内播放，将在 {{ externalHost }} 打开。</p>
              <p v-else>视频加载失败，可以重试，或先看本页的练习要点。</p>
              <a v-if="media.external" :href="media.external" class="lesson-control lesson-primary" target="_blank" rel="noopener noreferrer">打开原视频</a>
              <button v-if="playerError" type="button" class="lesson-control" @click="playerError = false">重试播放</button>
            </div>
          </section>
          <section class="lesson-panel lesson-prose">
            <template v-if="notes.length">
              <h2>先这样练</h2>
              <ol><li v-for="note in notes" :key="note">{{ note }}</li></ol>
            </template>
            <template v-if="intro.length">
              <h2>这节课讲什么</h2>
              <p v-for="(line,index) in intro" :key="index">{{ line }}</p>
            </template>
            <p v-if="!intro.length && !notes.length" class="lesson-note">这节课还没有文字要点，可以先去学习路径找对应动作。</p>
            <RouterLink :to="practiceRoute" class="lesson-control lesson-primary lesson-practice">去学习路径练习</RouterLink>
            <details v-if="video.creatorSeries || trickTags.length || qualityScore !== null" class="lesson-meta">
              <summary>课程资料</summary>
              <p v-if="video.creatorSeries">创作者系列：{{ video.creatorSeries }}</p>
              <ul v-if="trickTags.length" class="lesson-tags" aria-label="动作标签"><li v-for="tag in trickTags" :key="tag">{{ tag }}</li></ul>
              <p v-if="qualityScore !== null" class="lesson-note">资料完整度：{{ qualityScore }}/100 · 依据封面、简介和标签等资料，不代表教学水平。</p>
            </details>
          </section>
        </article>
        <aside v-if="relatedVideos.length" class="lesson-panel lesson-related" aria-label="其他教学">
          <h2>接着学</h2>
          <button v-for="item in relatedVideos" :key="item.videoId" class="related-row" type="button" @click="openRelated(item)">
            <span class="related-art">
              <img v-if="item.cover && !brokenThumbnails.has(item.videoId)" :src="normalizeMediaUrl(item.cover)" alt="" loading="lazy"
                @error="brokenThumbnails.add(item.videoId)" />
              <AppIcon v-else name="play" :size="18" />
            </span>
            <span><strong>{{ item.title || '滑板教学' }}</strong>
              <small>{{ lessonMedia(item.url).direct || lessonMedia(item.url).external ? '查看课程' : '阅读文字课' }}</small></span>
          </button>
        </aside>
      </div>
    </template>
  </section>
</template>

<style scoped>
.lesson-watch {color:var(--lg-text,#152622);width:min(100%,1280px);margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr);gap:13px;min-width:0;padding:3px 0 32px}
.lesson-nav,.lesson-actions{display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap}
.lesson-control {display:inline-flex;gap:7px;align-items:center;min-height:44px;justify-content:center;padding:8px 15px;border:1px solid var(--lg-border,#d9e4de);border-radius:24px;background:var(--lg-glass,var(--lg-surface,#fff));backdrop-filter:blur(16px);color:var(--lg-text,#152622);font-size:14px;line-height:20px;font-weight:600;cursor:pointer;text-decoration:none}
.lesson-primary{background:var(--lg-primary,#195b49);color:var(--lg-on-primary,#fff);border-color:transparent;backdrop-filter:none}
.lesson-eyebrow{font-size:12px;line-height:18px;font-weight:740;letter-spacing:.12em;color:var(--lg-accent,#217261);margin:0 0 5px}
.lesson-title h1,.lesson-panel h1{font-size:clamp(29px,3.3vw,44px);line-height:1.15;margin:0 0 4px;font-weight:740;letter-spacing:-.04em;scroll-margin-top:95px;overflow-wrap:anywhere}
.lesson-note{font-size:13px;line-height:20px;color:var(--lg-muted,#556765);margin:0}
.lesson-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(250px,306px);gap:24px;align-items:start}
.lesson-main{display:grid;gap:18px;min-width:0}
.lesson-player{width:100%;aspect-ratio:16/9;display:block;max-height:64vh;background:#151c20;border-radius:20px;object-fit:contain}
.lesson-panel{background:var(--lg-surface,#fff);border:1px solid var(--lg-border,#d9e4de);border-radius:20px;padding:20px 24px;min-width:0}
.lesson-panel h2{font-size:22px;line-height:29px;margin:0 0 8px}
.lesson-panel p:not(.lesson-eyebrow){margin:.35em 0 .85em;line-height:1.6;overflow-wrap:anywhere}
.media-unavailable{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:21px;min-height:182px;background:var(--lg-soft,#eff5ef)}
.media-unavailable:not(:has(img)){grid-template-columns:minmax(0,1fr)}
.media-unavailable img{max-width:200px;aspect-ratio:4/3;object-fit:cover;border-radius:14px}
.lesson-prose{font-size:16px;line-height:26px}
.lesson-prose h2:not(:first-child){margin-top:24px}
.lesson-practice{margin-top:17px}
.lesson-prose ol{margin:0;padding-left:1.45rem}
.lesson-prose li+li{margin-top:8px}
.lesson-related{padding:17px}
.related-row{display:grid;grid-template-columns:68px minmax(0,1fr);gap:11px;align-items:start;min-height:67px;width:100%;padding:11px 0;text-align:left;background:transparent;border:0;border-radius:0;box-shadow:none;color:var(--lg-text,#152622);border-bottom:1px solid var(--lg-border,#d9e4de)}
.related-row:last-child{border-bottom:0}
.related-row strong{font-size:14px;line-height:20px;display:block;white-space:normal;overflow-wrap:anywhere}
.related-row small{font-size:12px;color:var(--lg-muted,#556765);display:block;margin-top:3px}
.related-art{display:grid;place-items:center;width:68px;height:49px;background:var(--lg-soft,#eff5ef);border-radius:9px;overflow:hidden}
.related-art img{width:100%;height:100%;object-fit:cover}
.lesson-meta{border-top:1px solid var(--lg-border,#d9e4de);padding-top:12px;margin-top:19px}
.lesson-meta summary{cursor:pointer;font-size:14px;font-weight:650;min-height:32px}
.lesson-tags{display:flex;gap:6px;flex-wrap:wrap;list-style:none;margin:6px 0 9px;padding:0!important}
.lesson-tags li{font-size:13px;color:var(--lg-accent,#217261);background:var(--lg-soft,#eff5ef);border-radius:20px;padding:3px 9px;margin:0!important;max-width:100%;overflow-wrap:anywhere}
.watch-action-bar{display:none}
.lesson-watch :is(h1,h2)[tabindex="-1"]:focus{outline:none}
.lesson-copy-status{margin:0;color:var(--lg-accent,#217261)}
@media (max-width:980px){
  .lesson-watch{padding-bottom:26px}
  .lesson-actions{display:none}
  .lesson-nav.has-video{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center}
  .watch-action-bar{display:flex;gap:6px;align-items:center;justify-content:flex-end;min-width:0}
  .watch-action-bar .lesson-control{padding:7px 11px;gap:5px;font-size:13px;backdrop-filter:none;box-shadow:none;white-space:nowrap}
  .watch-action-bar .lesson-primary{background:var(--lg-primary,#195b49)}
}
@media(max-width:520px){
  .lesson-nav.has-video .lesson-back{width:44px;padding:0}
  .lesson-nav.has-video .lesson-back span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .lesson-title h1{font-size:clamp(26px,7vw,32px)}
  .lesson-panel{padding:13px 15px}
  .lesson-grid,.lesson-main{gap:12px}
}
@media (max-width:850px){.lesson-grid{grid-template-columns:minmax(0,1fr)}}
@media (max-width:520px){.media-unavailable{grid-template-columns:minmax(0,1fr)}.media-unavailable img{max-width:100%;width:100%;max-height:130px}}
@media (prefers-reduced-transparency:reduce){.lesson-control,.watch-action-bar{backdrop-filter:none;background:var(--lg-surface,#fff)}.lesson-primary{background:var(--lg-primary,#195b49)}}
</style>
