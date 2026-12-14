<template>
  <section ref="panel" class="stickers" role="dialog" aria-label="表情包" @keydown.esc.stop.prevent="emit('close')">
    <header>
      <button type="button" :aria-pressed="!personal" @click="switchTab(false)">内置</button>
      <button type="button" :aria-pressed="personal" @click="switchTab(true)">我的</button>
      <span v-if="personal && limit">{{ items.length }}/{{ limit }}</span>
      <button v-if="personal && items.length" type="button" :disabled="busy" @click="editing = !editing">
        {{ editing ? '完成' : '管理' }}
      </button>
      <button type="button" aria-label="关闭表情包" @click="emit('close')">×</button>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="!personal" class="tiles">
      <button v-for="(label, key) in builtins" :key="key" type="button" :disabled="busy"
        :title="label" @click="chooseBuiltin(key)">
        <img :src="`/stickers/${key}.png`" :alt="label" />
      </button>
    </div>
    <div v-else class="tiles">
      <input ref="upload" hidden type="file" accept=".jpg,.jpeg,.png" @change="addLocal" />
      <button v-if="!editing" type="button" aria-label="添加本地表情" :disabled="busy" @click="upload.click()">
        <AppIcon name="plus" :size="24" />
      </button>
      <SavedSticker v-for="(item, index) in items" :key="item.stickerId" :item="item" :index="index"
        :editing="editing" :disabled="busy" @select="choose" @remove="remove" />
    </div>
    <small v-if="busy" role="status">处理中…</small>
  </section>
</template>

<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { api } from '../api'
import AppIcon from './AppIcon.vue'
import SavedSticker from './SavedSticker.vue'

// Microsoft Fluent Emoji 3D, MIT. See /stickers/LICENSE.txt.
// https://github.com/microsoft/fluentui-emoji/tree/1ffb34c752ecf5d402f04cfb4b392c77f57c54bc
const builtins = {
  'skateboard': '去滑板',
  'thumbs_up': '赞',
  'face_with_tears_of_joy': '笑哭',
  'saluting_face': '收到',
  'clapping_hands': '鼓掌',
  'fire': '火热',
  'smiling_face_with_sunglasses': '酷',
  'heart_hands': '比心',
  'pleading_face': '拜托',
  'melting_face': '融化',
  'thinking_face': '思考',
  'loudly_crying_face': '大哭',
  'face_screaming_in_fear': '震惊',
  'face_with_peeking_eye': '偷看',
  'flexed_biceps': '加油',
  'hundred_points': '满分',
  'party_popper': '庆祝',
  'sleeping_face': '晚安',
  'folded_hands': '感谢',
  'red_heart': '爱心'
}
const emit = defineEmits(['select', 'close'])
const panel = ref(null)
const upload = ref(null)
const personal = ref(false)
const editing = ref(false)
const busy = ref(false)
const error = ref('')
const items = ref([])
const limit = ref(0)
const controller = new AbortController()

function outside(event) {
  if (!panel.value.contains(event.target) && !event.target.closest('.sticker-toggle')) emit('close')
}
onMounted(() => {
  panel.value.querySelector('button').focus({ preventScroll: true })
  document.addEventListener('pointerdown', outside)
})
onBeforeUnmount(() => {
  controller.abort()
  document.removeEventListener('pointerdown', outside)
})

async function run(action) {
  if (busy.value) return
  error.value = ''
  busy.value = true
  try {
    await action()
  } catch (err) {
    error.value = err.message || '表情操作失败，请重试'
  } finally {
    busy.value = false
  }
}

function switchTab(mine) {
  if (busy.value) return
  personal.value = mine
  editing.value = false
  error.value = ''
  if (mine) run(async () => {
    const data = await api.privateStickers()
    items.value = data.list
    limit.value = data.limit
  })
}

function choose(blob) {
  if (controller.signal.aborted) return
  const ext = blob.type === 'image/png' ? 'png' : 'jpg'
  emit('select', new File([blob], 'sticker.' + ext, { type: blob.type }))
}

function chooseBuiltin(key) {
  run(async () => {
    const response = await fetch(`/stickers/${key}.png`, { signal: controller.signal, mode: 'same-origin' })
    if (!response.ok || response.headers.get('content-type') !== 'image/png') throw new Error('表情加载失败，请重试')
    choose(await response.blob())
  })
}

function addLocal(event) {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file) return
  run(async () => {
    if (!/\.(png|jpe?g)$/i.test(file.name) || !file.size || file.size > 10 * 1048576) {
      throw new Error('请选择 10 MiB 以内的 PNG 或 JPEG 图片')
    }
    const item = await api.addSticker(file)
    items.value.unshift(item)
  })
}

function remove(item) {
  if (!window.confirm('从我的表情中移除这张图片？')) return
  run(async () => {
    await api.removeSticker(item.stickerId)
    items.value = items.value.filter(entry => entry.stickerId !== item.stickerId)
    if (!items.value.length) editing.value = false
  })
}
</script>

<style scoped>
.stickers {
  position: absolute;
  z-index: 5;
  bottom: 100%;
  left: 8px;
  width: min(348px, calc(100% - 16px));
  padding: 10px;
  background: var(--night-surface, #fff);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: 0 10px 32px #0002;
}
header { display: flex; gap: 4px; align-items: center; margin-bottom: 8px; }
header span, small { font-size: 12px; color: var(--text-muted); }
header span { margin-right: auto; }
header button:last-child { margin-left: auto; font-size: 20px; }
button {
  min-height: 36px;
  padding: 4px 10px;
  border: 0;
  background: transparent;
  box-shadow: none;
  color: inherit;
}
button::before, button::after { display: none; }
button[aria-pressed="true"], button:hover { background: var(--night-surface-muted, #e6f5ef); }
button[aria-pressed="true"] { font-weight: 800; color: var(--accent); }
.tiles {
  display: grid;
  gap: 4px;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  max-height: min(256px, 35dvh);
  overflow: auto;
  overscroll-behavior: contain;
}
.tiles button { display: grid; place-items: center; aspect-ratio: 1; width: 100%; padding: 6px; }
.tiles :deep(img) { width: 100%; height: 100%; min-height: 0; object-fit: contain; }
p { color: var(--danger); margin: 6px; font-size: 13px; }
</style>
