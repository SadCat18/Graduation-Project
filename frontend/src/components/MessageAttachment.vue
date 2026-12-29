<template>
  <div v-if="image" ref="preview" class="preview">
    <img v-if="message.photo" class="local" :src="message.photo.url" alt="本地图片" />
    <template v-else-if="url">
      <button class="thumbnail" type="button" aria-label="放大图片" @click="openImage">
        <img :src="url" :alt="message.attachment.fileName" @error="previewFailed" />
      </button>
      <dialog ref="viewer" class="viewer" aria-label="图片预览" @close="onClose" @click.self="viewer.close()" @keydown="onViewerKey">
        <div class="viewer-actions">
          <button v-if="galleryList.length > 1" type="button" :disabled="galleryIndex <= 0" aria-label="上一张" @click="stepGallery(-1)">‹</button>
          <span v-if="galleryList.length > 1" class="zoom-label">{{ galleryIndex + 1 }} / {{ galleryList.length }}</span>
          <button v-if="galleryList.length > 1" type="button" :disabled="galleryIndex >= galleryList.length - 1" aria-label="下一张" @click="stepGallery(1)">›</button>
          <button type="button" @click="zoom = Math.max(0.5, Number((zoom - 0.25).toFixed(2)))">−</button>
          <span class="zoom-label">{{ Math.round(zoom * 100) }}%</span>
          <button type="button" @click="zoom = Math.min(3, Number((zoom + 0.25).toFixed(2)))">+</button>
          <button type="button" @click="rotate = (rotate + 90) % 360">旋转 90°</button>
          <button v-if="!small || full" type="button" @click="original = !original">{{ original ? '适应屏幕' : '原始尺寸' }}</button>
          <button type="button" @click="copyCurrent">复制</button>
          <button type="button" @click="downloadCurrent">下载</button>
          <button type="button" @click="triggerAnnotate">批注回复</button>
          <button type="button" autofocus @click="viewer.close()">关闭</button>
        </div>
        <div
          v-if="viewing"
          class="image-scroll"
          tabindex="0"
          @wheel.prevent="onWheel"
          @pointerdown="startPan"
          @pointermove="movePan"
          @pointerup="endPan"
          @pointercancel="endPan"
          @click.self="viewer.close()"
        >
          <button v-if="fullFailed" type="button" @click="loadFull(activeGalleryMessage)">大图加载失败，重试</button>
          <span v-else-if="(isDifferentGalleryItem && !full) || (small && !full)">大图加载中…</span>
          <img
            v-else
            :src="full || url"
            :alt="activeGalleryMessage.attachment?.fileName || message.attachment.fileName"
            :class="{ original }"
            :style="{ transform: `translate(${panX}px, ${panY}px) scale(${zoom}) rotate(${rotate}deg)`, cursor: zoom > 1 ? 'grab' : 'default' }"
            @error="fullFailed = true"
          />
        </div>
      </dialog>
    </template>
    <button v-else-if="failed" type="button" @click="load">图片加载失败，重试</button>
    <span v-else>图片加载中…</span>
  </div>
  <div v-else class="document">
    <span class="file-badge" :class="extClass">{{ fileExt }}</span>
    <div class="doc-info">
      <span class="doc-name" :title="message.attachment.fileName">{{ message.attachment.fileName }}</span>
      <small>{{ size }}</small>
    </div>
    <div class="doc-actions">
      <button v-if="message.messageId && canPreviewDoc" type="button" :disabled="busy" @click="openDocPreview">预览</button>
      <button v-if="message.messageId" type="button" :disabled="busy" @click="load">
        {{ busy ? '下载中…' : failed ? '下载失败，重试' : '下载' }}
      </button>
    </div>
    <dialog ref="docDialog" class="doc-modal" aria-label="文档预览" @click.self="closeDocPreview" @close="docPreviewOpen = false">
      <div class="doc-sheet" @click.stop>
        <header>
          <strong>{{ message.attachment.fileName }}</strong>
          <button type="button" @click="closeDocPreview">关闭</button>
        </header>
        <pre v-if="docTextContent !== null" class="doc-text">{{ docTextContent }}</pre>
        <iframe v-else-if="docPdfUrl" :src="docPdfUrl" title="PDF 预览" class="doc-pdf"></iframe>
      </div>
    </dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { api } from '../api'
import { notify } from '../utils/toast'

const props = defineProps({
  thumbnails: { type: Map, required: true },
  message: { type: Object, required: true },
  gallery: { type: Array, default: () => [] }
})
const emit = defineEmits(['annotate'])

const image = computed(() => props.message.messageType === 'image')
const fileExt = computed(() => {
  const name = props.message.attachment?.fileName || ''
  const parts = name.split('.')
  return parts.length > 1 ? parts.pop().toUpperCase().slice(0, 5) : 'FILE'
})
const extClass = computed(() => {
  const e = fileExt.value
  if (e === 'PDF') return 'ext-pdf'
  if (e === 'DOC' || e === 'DOCX') return 'ext-doc'
  if (e === 'XLS' || e === 'XLSX') return 'ext-xls'
  if (e === 'PPT' || e === 'PPTX') return 'ext-ppt'
  if (e === 'ZIP') return 'ext-zip'
  return 'ext-txt'
})
const canPreviewDoc = computed(() => ['TXT', 'MD', 'PDF'].includes(fileExt.value))
const size = computed(() => {
  const bytes = props.message.attachment.size
  if (bytes < 1024) return bytes + ' B'
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1048576).toFixed(1) + ' MiB'
})
const preview = ref(null)
const viewer = ref(null)
const docDialog = ref(null)
const docPreviewOpen = ref(false)
const docTextContent = ref(null)
const docPdfUrl = ref('')
const viewing = ref(false)
const original = ref(false)
const zoom = ref(1)
const rotate = ref(0)
const panX = ref(0)
const panY = ref(0)
let panning = false
let panStartX = 0
let panStartY = 0
const galleryIndex = ref(0)
const galleryList = computed(() => (props.gallery?.length ? props.gallery : [props.message]))
const activeGalleryMessage = computed(() => galleryList.value[galleryIndex.value] || props.message)
const isDifferentGalleryItem = computed(() => activeGalleryMessage.value?.messageId !== props.message?.messageId)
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
let lastBlob = null

watch(zoom, z => {
  if (z <= 1) { panX.value = 0; panY.value = 0 }
})

function releaseFull() {
  fullRequest?.abort()
  if (full.value) URL.revokeObjectURL(full.value)
  full.value = ''
  fullFailed.value = false
}

async function loadFull(targetMessage = props.message) {
  releaseFull()
  fullRequest = new AbortController()
  const { signal } = fullRequest
  try {
    const blob = await api.privateAttachment(targetMessage, signal)
    if (!signal.aborted) {
      lastBlob = blob
      full.value = URL.createObjectURL(blob)
    }
  } catch {
    if (!signal.aborted) fullFailed.value = true
  }
}

function openImage(event) {
  event.currentTarget.focus({ preventScroll: true })
  const idx = galleryList.value.findIndex(m => m.messageId === props.message.messageId)
  galleryIndex.value = idx >= 0 ? idx : 0
  original.value = false
  zoom.value = 1
  rotate.value = 0
  panX.value = 0
  panY.value = 0
  viewing.value = true
  viewer.value.showModal()
  if (small.value) loadFull(props.message)
}

function stepGallery(delta) {
  const next = galleryIndex.value + delta
  if (next < 0 || next >= galleryList.value.length) return
  galleryIndex.value = next
  zoom.value = 1
  rotate.value = 0
  panX.value = 0
  panY.value = 0
  original.value = false
  const target = activeGalleryMessage.value
  if (target.messageId === props.message.messageId && !small.value) {
    releaseFull()
  } else {
    void loadFull(target)
  }
}

function startPan(e) {
  if (zoom.value <= 1 || e.target.tagName !== 'IMG') return
  panning = true
  panStartX = e.clientX - panX.value
  panStartY = e.clientY - panY.value
}
function movePan(e) {
  if (!panning) return
  panX.value = e.clientX - panStartX
  panY.value = e.clientY - panStartY
}
function endPan() {
  panning = false
}

function onWheel(e) {
  const delta = e.deltaY < 0 ? 0.15 : -0.15
  zoom.value = Math.min(3, Math.max(0.5, Number((zoom.value + delta).toFixed(2))))
}

function onViewerKey(e) {
  if (e.key === '+' || e.key === '=') zoom.value = Math.min(3, Number((zoom.value + 0.25).toFixed(2)))
  if (e.key === '-') zoom.value = Math.max(0.5, Number((zoom.value - 0.25).toFixed(2)))
  if (e.key === 'r' || e.key === 'R') rotate.value = (rotate.value + 90) % 360
  if (e.key === 'ArrowLeft') stepGallery(-1)
  if (e.key === 'ArrowRight') stepGallery(1)
}

async function copyCurrent() {
  try {
    if (!lastBlob || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      throw new Error('当前浏览器不支持直接复制图片')
    }
    const type = lastBlob.type || 'image/png'
    await navigator.clipboard.write([new ClipboardItem({ [type]: lastBlob })])
    notify('图片已复制到剪贴板', 'success')
  } catch (e) {
    notify(e?.message || '复制失败，可使用下载保存', 'error')
  }
}

function downloadCurrent() {
  const target = full.value || url.value
  if (!target) return
  const a = document.createElement('a')
  a.href = target
  a.download = activeGalleryMessage.value?.attachment?.fileName || props.message.attachment?.fileName || 'image.png'
  a.click()
}

function triggerAnnotate() {
  const target = full.value || url.value
  if (!target) return
  viewer.value?.close()
  emit('annotate', { message: activeGalleryMessage.value || props.message, url: target })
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

async function openDocPreview() {
  if (!props.message.messageId || busy.value) return
  busy.value = true
  failed.value = false
  try {
    const blob = await api.privateAttachment(props.message)
    docTextContent.value = null
    if (docPdfUrl.value) URL.revokeObjectURL(docPdfUrl.value)
    docPdfUrl.value = ''
    if (fileExt.value === 'PDF') {
      docPdfUrl.value = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }))
    } else {
      docTextContent.value = await blob.text()
    }
    docPreviewOpen.value = true
    docDialog.value?.showModal?.()
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}

function closeDocPreview() {
  docDialog.value?.close?.()
  docPreviewOpen.value = false
  if (docPdfUrl.value) {
    URL.revokeObjectURL(docPdfUrl.value)
    docPdfUrl.value = ''
  }
  docTextContent.value = null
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
        if (thumbnails.size > 30) thumbnails.delete(thumbnails.keys().next().value)
      }
    }
    if (!blob) blob = await api.privateAttachment(message, signal)
    if (signal.aborted) return
    lastBlob = blob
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
  closeDocPreview()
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
  border-radius: 8px;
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
  align-items: center;
  align-self: flex-end;
  gap: 6px;
  flex-wrap: wrap;
  padding: max(10px, env(safe-area-inset-top)) 12px 10px;
}
.zoom-label { font-size: 12px; opacity: 0.9; padding: 0 4px; }
.viewer-actions button {
  padding: 0 12px;
  min-height: 38px;
  border-radius: 8px;
  text-decoration: none;
  background: #383c40;
  color: #fff;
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
  transition: transform 0.14s ease;
}
.image-scroll img.original { max-width: none; max-height: none; }
.document {
  display: flex;
  align-items: center;
  gap: 10px;
  overflow-wrap: anywhere;
  min-width: 200px;
}
.file-badge {
  flex: none;
  width: 40px;
  height: 44px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 800;
  color: #fff;
}
.ext-pdf { background: #dc2626; }
.ext-doc { background: #2563eb; }
.ext-xls { background: #16a34a; }
.ext-ppt { background: #ea580c; }
.ext-zip { background: #7c3aed; }
.ext-txt { background: #475569; }
.doc-info { flex: 1; min-width: 0; }
.doc-name { display: block; font-weight: 600; font-size: 13px; }
.doc-actions { display: flex; gap: 8px; flex: none; }
.doc-modal {
  border: 0;
  padding: 0;
  border-radius: 14px;
  width: min(760px, 94vw);
  max-height: 85dvh;
  background: var(--night-surface, #fff);
  color: var(--text, #18181b);
}
.doc-modal::backdrop { background: rgba(15, 23, 42, 0.65); }
.doc-sheet { display: flex; flex-direction: column; height: 78dvh; }
.doc-sheet header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line, #e2e8f0);
}
.doc-text {
  flex: 1;
  margin: 0;
  padding: 14px 16px;
  overflow: auto;
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
}
.doc-pdf { flex: 1; border: 0; width: 100%; }
button::before, button::after { display: none; }
small { display: block; margin-top: 2px; font-size: 11px; opacity: 0.78; }
button {
  background: transparent;
  border: 0;
  box-shadow: none;
  color: inherit;
  padding: 4px 2px;
  text-decoration: underline;
  cursor: pointer;
}
</style>
