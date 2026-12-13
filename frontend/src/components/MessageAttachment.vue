<template>
  <div v-if="image" ref="preview" class="preview">
    <img v-if="url" :src="url" :alt="message.attachment.fileName" @error="previewFailed" />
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
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { api } from '../api'

const props = defineProps({ message: { type: Object, required: true } })
const image = computed(() => props.message.messageType === 'image' && props.message.messageId)
const size = computed(() => {
  const bytes = props.message.attachment.size
  if (bytes < 1024) return bytes + ' B'
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1048576).toFixed(1) + ' MiB'
})
const preview = ref(null)
const url = ref('')
const busy = ref(false)
const failed = ref(false)
let observer
let request

function release() {
  request?.abort()
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
  busy.value = false
}

function previewFailed() {
  release()
  failed.value = true
}

async function load() {
  if (busy.value || url.value) return
  request = new AbortController()
  const { signal } = request
  failed.value = false
  busy.value = true
  try {
    const blob = await api.privateAttachment(props.message, signal)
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

onMounted(() => {
  if (!image.value) return
  observer = new IntersectionObserver(entries => {
    if (!preview.value) return
    if (entries.at(-1).isIntersecting) load()
    else release()
  })
  observer.observe(preview.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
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
.preview img {
  width: 100%;
  height: 160px;
  object-fit: contain;
}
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
