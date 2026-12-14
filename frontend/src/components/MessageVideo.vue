<template>
  <button type="button" class="video-open" :disabled="disabled" @click="open">
    <span>{{ file ? '预览视频' : '播放视频' }}</span>
    <small>{{ name }}</small>
  </button>
  <dialog ref="viewer" class="video-viewer" aria-label="视频预览" @click.self="viewer.close()" @close="release">
    <header>
      <a v-if="url" :href="url" :download="name">下载视频</a>
      <button type="button" autofocus @click="viewer.close()">关闭</button>
    </header>
    <p v-if="failed" role="alert">视频加载失败，请关闭后重试</p>
    <p v-else-if="!url">视频加载中…</p>
    <p v-else-if="unsupported" role="alert">浏览器无法播放此视频，可下载后查看</p>
    <video v-else ref="player" :src="url" controls playsinline preload="metadata" @error="unsupported = true"></video>
  </dialog>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { api } from '../api'

const props = defineProps({ file: File, message: Object, disabled: Boolean })
const emit = defineEmits(['open'])
const name = computed(() => props.file?.name || props.message.attachment.fileName)
const viewer = ref(null)
const player = ref(null)
const url = ref('')
const failed = ref(false)
const unsupported = ref(false)
let request

function release() {
  request?.abort()
  if (player.value) {
    player.value.pause()
    player.value.removeAttribute('src')
    player.value.load()
  }
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
}

async function open() {
  emit('open')
  failed.value = unsupported.value = false
  viewer.value.showModal()
  request = new AbortController()
  const { signal } = request
  try {
    const data = props.file || props.message.file || await api.privateAttachment(props.message, signal)
    if (!signal.aborted) url.value = URL.createObjectURL(data)
  } catch {
    if (!signal.aborted) failed.value = true
  }
}

onBeforeUnmount(release)
</script>

<style scoped>
.video-open {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  max-width: 100%;
  padding: 4px;
  color: inherit;
  background: transparent;
  box-shadow: none;
  border: none;
  text-align: left;
  font-size: 14px;
}
.video-open span::before { content: '▶ '; }
small { font-size: 12px; opacity: .8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
