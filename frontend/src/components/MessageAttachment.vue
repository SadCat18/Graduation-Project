<template>
  <div v-if="image" ref="preview" class="preview">
    <img v-if="message.photo" class="local" :src="message.photo.url" alt="本地图片" />
    <template v-else-if="url">
      <button class="thumbnail" type="button" aria-label="放大图片" @click="openImage">
        <img :src="url" :alt="message.attachment.fileName" @error="previewFailed" />
      </button>
      <dialog ref="viewer" class="viewer" aria-label="图片预览" @close="onClose" @click.self="viewer.close()">
        <div class="viewer-actions">
          <button v-if="!small || full" type="button" @click="original = !original">{{ original ? '适应屏幕' : '原始尺寸' }}</button>
          <button type="button" autofocus @click="viewer.close()">关闭</button>
        </div>
        <div v-if="viewing" class="image-scroll" tabindex="0" @click.self="viewer.close()">
          <button v-if="fullFailed" type="button" @click="loadFull">大图加载失败，重试</button>
          <span v-else-if="small && !full">大图加载中…</span>
          <img v-else :src="full || url" :alt="message.attachment.fileName" :class="{ original }" @error="fullFailed = true" />
        </div>
      </dialog>
    </template>
    <button v-else-if="failed" type="button" @click="load">图片加载失败，重试</button>
    <span v-else>图片加载中…</span>
  </div>
  <div v-else class="document">
    <span>{{ message.attachment.fileName }}</span>
    <small>{{ size }}</small>
    <button v-if="message.messageId" type="button" :disabled="busy" @click="load">
      {{ busy ? '下载中…' : failed ? '下载失败，重试' : '下载' }}
    </button>
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { api } from '../api'

const props = defineProps({ thumbnails: { type: Map, required: true }, message: { type: Object, required: true } })
const image = computed(() => props.message.messageType === 'image')
const size = computed(() => {
  const bytes = props.message.attachment.size
  if (bytes < 1024) return bytes + ' B'
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1048576).toFixed(1) + ' MiB'
})
const preview = ref(null)
const viewer = ref(null)
const viewing = ref(false)
const original = ref(false)
let visible = false
const url = ref('')
const busy = ref(false)
const failed = ref(false)
let observer
let request
const small = ref(false)
const full = ref('')
const fullFailed = ref(false)
let fullRequest

function releaseFull() {
  fullRequest?.abort()
  if (full.value) URL.revokeObjectURL(full.value)
  full.value = ''
  fullFailed.value = false
}

async function loadFull() {
  releaseFull()
  fullRequest = new AbortController()
  const { signal } = fullRequest
  try {
    const blob = await api.privateAttachment(props.message, signal)
    if (!signal.aborted) full.value = URL.createObjectURL(blob)
  } catch {
    if (!signal.aborted) fullFailed.value = true
  }
}

function openImage(event) {
  event.currentTarget.focus({ preventScroll: true })
  original.value = false
  viewing.value = true
  viewer.value.showModal()
  if (small.value) loadFull()
}

function onClose() {
  if (viewer.value?.open) return
  releaseFull()
  viewing.value = false
  if (!visible) release()
}

function release() {
  request?.abort()
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
  busy.value = false
}

function previewFailed() {
  release()
  if (small.value) {
    props.thumbnails.delete(props.message.messageId)
    load(false)
  } else failed.value = true
}

async function load(useThumbnail = true) {
  if (!props.message.messageId || busy.value || url.value) return
  request = new AbortController()
  const { signal } = request
  failed.value = false
  busy.value = true
  try {
    const { message, thumbnails } = props
    const id = message.messageId
    let blob
    small.value = false
    if (useThumbnail && image.value && message.hasThumbnail) {
      blob = thumbnails.get(id) || await api.imageThumbnail(message, signal).catch(() => null)
      if (signal.aborted) return
      if (blob) {
        small.value = true
        thumbnails.delete(id)
        thumbnails.set(id, blob)
        if (thumbnails.size > 24) thumbnails.delete(thumbnails.keys().next().value)
      }
    }
    if (!blob) blob = await api.privateAttachment(message, signal)
    if (signal.aborted) return
    const src = URL.createObjectURL(blob)
    if (image.value) {
      url.value = src
    } else {
      const link = document.createElement('a')
      link.href = src
      link.download = props.message.attachment.fileName
      link.click()
      setTimeout(() => URL.revokeObjectURL(src), 1000)
    }
  } catch {
    if (!signal.aborted) failed.value = true
  } finally {
    if (!signal.aborted) busy.value = false
  }
}

function observeImage() {
  if (!image.value || observer) return
  observer = new IntersectionObserver(entries => {
    if (!preview.value) return
    visible = entries.at(-1).isIntersecting
    if (visible) load()
    else if (!viewer.value?.open) release()
  }, { root: preview.value.closest('.message-scroll'), rootMargin: '160px 0px' })
  observer.observe(preview.value)
}
onMounted(observeImage)
watch(() => props.message.messageId, () => { if (visible) load() })
onBeforeUnmount(() => {
  observer?.disconnect()
  viewer.value?.close()
  releaseFull()
  release()
})
</script>

<style scoped>
.preview {
  display: grid;
  place-items: center;
  width: min(210px, 50vw);
  max-width: 100%;
  height: 160px;
}
.thumbnail {
  width: 100%;
  height: 100%;
  padding: 0;
  cursor: zoom-in;
}
.local, .thumbnail img {
  display: block;
  width: 100%;
  height: 160px;
  object-fit: contain;
}
.viewer {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  padding: 0;
  border: 0;
  color: white;
  background: transparent;
  overscroll-behavior: contain;
}
.viewer[open] { display: flex; flex-direction: column; }
.viewer::backdrop { background: rgb(0 0 0 / 88%); }
.viewer-actions {
  display: flex;
  align-self: flex-end;
  gap: 8px;
  padding: max(10px, env(safe-area-inset-top)) 12px 10px;
}
.viewer-actions button {
  padding: 0 16px;
  min-height: 44px;
  text-decoration: none;
  background: #383c40;
}
.image-scroll {
  display: flex;
  flex: 1;
  overflow: auto;
  overscroll-behavior: contain;
}
.image-scroll > :is(button,span) { margin: auto; }
.image-scroll img {
  margin: auto;
  flex: none;
  max-width: 100%;
  max-height: 100%;
}
.image-scroll img.original { max-width: none; max-height: none; }
.document {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 16px;
  overflow-wrap: anywhere;
}
.document button {
  grid-column: 2;
  grid-row: 1 / 3;
  min-height: 40px;
  min-width: 44px;
}
.document small { grid-column: 1; }
button::before, button::after { display: none; }
small { display: block; margin-top: 4px; }
button {
  background: transparent;
  border: 0;
  box-shadow: none;
  color: inherit;
  padding: 6px 0;
  text-decoration: underline;
  cursor: pointer;
}
</style>
