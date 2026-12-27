<template>
  <button ref="tile" type="button" class="video-open" :class="{ compact: file }" :aria-label="(file ? '预览视频 ' : '播放视频 ') + name" :disabled="disabled" @click="open">
    <img v-if="cover" :src="cover" alt="" :class="{ loading: !ready }" @load="ready = true; emit('resize')" @error="clearCover" />
    <small v-else>{{ name }}</small>
    <span aria-hidden="true">▶</span>
  </button>
  <dialog ref="viewer" class="video-viewer" aria-label="视频预览" @click.self="close" @cancel.prevent="close">
    <header>
      <a v-if="downloadUrl" :href="downloadUrl" :download="name" @click="download">下载视频</a>
      <button type="button" autofocus @click="close">关闭</button>
    </header>
    <p v-if="failed" role="alert">视频加载失败，请关闭后重试</p>
    <p v-else-if="!url">视频加载中…</p>
    <p v-else-if="unsupported" role="alert">浏览器无法播放此视频，可下载后查看</p>
    <video v-else ref="player" :src="url" controls playsinline preload="metadata" @play="schedule" @pause="schedule" @error="recover"></video>
  </dialog>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { videoThumbnail } from '../utils/videoThumbnail'
import { videoAccess } from '../api/privateVideo'
import { api } from '../api'

const props = defineProps({ file: File, message: Object, disabled: Boolean, signal: AbortSignal })
const emit = defineEmits(['open', 'resize'])
const ready = ref(false)
const name = computed(() => props.file?.name || props.message.attachment.fileName)
const tile = ref(null)
const cover = ref('')
const loading = new AbortController()
let observer

function clearCover() {
  if (cover.value) URL.revokeObjectURL(cover.value)
  cover.value = ''
}

onMounted(() => {
  const local = props.file || props.message.file
  async function loadCover() {
    try {
      const blob = await (local ? videoThumbnail(local, props.signal) : api.videoThumbnail(props.message, loading.signal))
      if (blob && !loading.signal.aborted) cover.value = URL.createObjectURL(blob)
    } catch { /* Original stays playable without a thumbnail. */ }
  }
  if (local) loadCover()
  else if (props.message.hasThumbnail) {
    observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      loadCover()
    })
    observer.observe(tile.value)
  }
})
onBeforeUnmount(() => {
  observer?.disconnect()
  loading.abort()
  clearCover()
})

const viewer = ref(null)
const player = ref(null)
const url = ref('')
const failed = ref(false)
const unsupported = ref(false)
let grant, renewAt, timer, retried
const downloadUrl = ref('')

function release() {
  clearTimeout(timer)
  window.removeEventListener('pagehide', close)
  document.removeEventListener('visibilitychange', schedule)
  props.signal?.removeEventListener('abort', close)
  if (player.value) {
    player.value.pause()
    player.value.removeAttribute('src')
    player.value.load()
  }
  if (url.value.startsWith('blob:')) URL.revokeObjectURL(url.value)
  url.value = downloadUrl.value = ''
  grant?.close()
  grant = null
}

function close() {
  viewer.value?.close()
  release()
}

function schedule() {
  clearTimeout(timer)
  if (!grant || !player.value || player.value.paused || document.hidden) return
  timer = setTimeout(authorize, Math.max(0, renewAt - Date.now()))
}

async function authorize() {
  const active = grant
  if (!active) return false
  try {
    const data = await active.authorize()
    if (grant !== active) return false
    const ttl = Math.min(300, data.expiresInSeconds)
    renewAt = Date.now() + Math.max(ttl - 60, ttl / 2, 1) * 1000
    url.value = data.url
    downloadUrl.value = data.downloadUrl
    schedule()
    return true
  } catch {
    if (grant === active) {
      failed.value = true
      release()
    }
    return false
  }
}

async function download(event) {
  if (!grant) return
  if (Date.now() < renewAt) return grant.downloading()
  event.preventDefault()
  const link = event.currentTarget
  if (await authorize()) link.click()
}

async function recover(event) {
  const video = event.currentTarget
  if (!url.value || video !== player.value) return
  if (!grant || retried) {
    clearTimeout(timer)
    unsupported.value = true
    return
  }
  retried = true
  const position = video.currentTime
  const resume = !video.paused
  if (!await authorize() || video !== player.value) return
  video.load()
  video.currentTime = position
  if (resume) video.play().catch(() => {})
}

function open() {
  if (props.signal?.aborted) return
  emit('open')
  failed.value = unsupported.value = retried = false
  viewer.value.showModal()
  window.addEventListener('pagehide', close)
  props.signal?.addEventListener('abort', close, { once: true })
  const local = props.file || props.message.file
  if (local) {
    url.value = downloadUrl.value = URL.createObjectURL(local)
    return
  }
  try {
    grant = videoAccess(props.message, close)
    document.addEventListener('visibilitychange', schedule)
    void authorize()
  } catch { failed.value = true }
}

onBeforeUnmount(release)
</script>

<style scoped>
.video-open {
  position: relative;
  display: grid;
  place-items: center;
  width: min(220px, 53vw);
  max-width: 100%;
  min-height: 106px;
  padding: 0;
  overflow: hidden;
  background: #17202d;
  border: 0;
  border-radius: 10px;
  color: white;
}
.video-open img.loading { position: absolute; visibility: hidden; }
.video-open img { display: block; width: 100%; max-height: min(280px, 42vh); object-fit: cover; }
.video-open span {
  position: absolute;
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: #0009;
  color: white;
  font-size: 17px;
}
.video-open small { align-self: end; max-width: 100%; padding: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.video-open.compact { width: 76px; min-height: 54px; height: 54px; }
.compact img { height: 54px; }
.compact span { width: 30px; height: 30px; font-size: 13px; }
.compact small { font-size: 10px; padding: 0; }
.video-viewer {
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: max(10px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom));
  border: 0;
  background: #101215;
  color: white;
}
.video-viewer[open] { display: flex; flex-direction: column; gap: 12px; }
header { display: flex; align-items: center; gap: 20px; justify-content: flex-end; }
header button { min-height: 44px; padding: 0 16px; background: #383c40; }
header button, header a, p { color: white; }
video { width: 100%; min-height: 0; flex: 1; object-fit: contain; }
</style>
