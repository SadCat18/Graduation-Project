<template>
  <section ref="panel" class="stickers" role="dialog" aria-label="表情包" @keydown.esc.stop.prevent="emit('close')">
    <header class="sticker-head">
      <div class="pack-tabs" role="tablist" aria-label="表情主题">
        <button type="button" role="tab" :aria-pressed="activeTab === 'inline'" @click="switchTab('inline')">表情</button>
        <button
          v-for="pack in manifest.packs"
          :key="pack.id"
          type="button"
          role="tab"
          :aria-pressed="activeTab === pack.id"
          @click="switchTab(pack.id)"
        >
          {{ pack.name }}
        </button>
        <button type="button" role="tab" :aria-pressed="activeTab === 'personal'" @click="switchTab('personal')">
          我的<em v-if="limit" class="count-tag">{{ items.length }}/{{ limit }}</em>
        </button>
      </div>
      <div class="head-actions">
        <button v-if="activeTab === 'personal' && items.length" type="button" class="mini-btn" :disabled="busy" @click="editing = !editing">
          {{ editing ? '完成' : '管理' }}
        </button>
        <button type="button" class="close-btn" aria-label="关闭表情包" @click="emit('close')">×</button>
      </div>
    </header>

    <div v-if="recent.length && activeTab !== 'inline'" class="recent-strip">
      <span class="strip-label">最近</span>
      <button
        v-for="(rec, idx) in recent"
        :key="idx"
        type="button"
        class="recent-item"
        :title="rec.label || '常用表情'"
        :disabled="busy"
        @click="selectRecent(rec)"
      >
        <img :src="rec.url" :alt="rec.label || '表情'" />
      </button>
    </div>

    <div v-if="activeTab === 'personal'" class="personal-toolbar">
      <input v-model="personalKeyword" type="search" placeholder="搜索个人表情标签…" aria-label="搜索个人表情" />
    </div>

    <p v-if="error" class="err-line" role="alert">{{ error }}</p>

    <!-- Inline small emojis -->
    <div v-if="activeTab === 'inline'" class="tiles inline-grid">
      <button
        v-for="item in manifest.inline"
        :key="item.key"
        type="button"
        class="inline-tile"
        :title="item.label + ' ' + item.code"
        @click="emit('insert-inline', item.code)"
      >
        <img :src="item.url" :alt="item.label" />
        <span>{{ item.label }}</span>
      </button>
    </div>

    <!-- Personal stickers -->
    <div v-else-if="activeTab === 'personal'" class="tiles">
      <input ref="upload" hidden type="file" accept=".jpg,.jpeg,.png,.gif,.webp" @change="addLocal" />
      <button v-if="!editing" type="button" class="add-tile" aria-label="添加本地表情" title="支持 PNG/JPG/GIF/WebP" :disabled="busy" @click="upload.click()">
        <AppIcon name="plus" :size="22" />
        <small>添加</small>
      </button>
      <SavedSticker
        v-for="(item, index) in filteredPersonal"
        :key="item.stickerId"
        :item="item"
        :index="index"
        :editing="editing"
        :disabled="busy"
        @select="choosePersonal"
        @pin="pinPersonal"
        @rename="renamePersonal"
        @remove="remove"
        @preview="hoverPreview = $event"
      />
    </div>

    <!-- Built-in themed sticker packs -->
    <div v-else class="tiles pack-grid">
      <button
        v-for="item in currentPackItems"
        :key="item.key"
        type="button"
        class="pack-tile"
        :disabled="busy"
        :title="item.label"
        @click="chooseBuiltin(activeTab, item)"
        @pointerenter="startHover(item)"
        @pointerleave="clearHover"
      >
        <img :src="item.url" :alt="item.label" />
        <span>{{ item.label }}</span>
      </button>
    </div>

    <!-- 2x hover preview popover -->
    <div v-if="hoverPreview" class="hover-magnifier" aria-hidden="true">
      <img :src="hoverPreview.url" :alt="hoverPreview.label" />
      <span>{{ hoverPreview.label }}</span>
    </div>

    <small v-if="busy" class="status-line" role="status">处理中…</small>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../api'
import { FALLBACK_PACKS, loadRecentStickers, loadStickerPacks, pushRecentSticker } from '../utils/messageRich'
import AppIcon from './AppIcon.vue'
import SavedSticker from './SavedSticker.vue'

const props = defineProps({
  userId: { type: [Number, String], default: '' }
})

const emit = defineEmits(['select', 'send-sticker', 'insert-inline', 'close'])

const panel = ref(null)
const upload = ref(null)
const manifest = ref(FALLBACK_PACKS)
const activeTab = ref('skate-life')
const editing = ref(false)
const busy = ref(false)
const error = ref('')
const items = ref([])
const limit = ref(100)
const personalKeyword = ref('')
const recent = ref([])
const hoverPreview = ref(null)
const controller = new AbortController()
let hoverTimer = null

const currentPackItems = computed(() => {
  const pack = (manifest.value.packs || []).find(p => p.id === activeTab.value)
  return pack ? pack.items : []
})

const filteredPersonal = computed(() => {
  const kw = personalKeyword.value.trim().toLowerCase()
  if (!kw) return items.value
  return items.value.filter(i => (i.label || '').toLowerCase().includes(kw))
})

function outside(event) {
  if (panel.value && !panel.value.contains(event.target) && !event.target.closest('.sticker-toggle')) {
    emit('close')
  }
}

onMounted(async () => {
  recent.value = loadRecentStickers(props.userId)
  panel.value?.querySelector('button')?.focus({ preventScroll: true })
  document.addEventListener('pointerdown', outside)
  const loaded = await loadStickerPacks()
  manifest.value = loaded
  if (!loaded.packs?.some(p => p.id === activeTab.value) && loaded.packs?.length) {
    activeTab.value = loaded.packs[0].id
  }
})

onBeforeUnmount(() => {
  clearTimeout(hoverTimer)
  controller.abort()
  document.removeEventListener('pointerdown', outside)
})

function startHover(item) {
  clearTimeout(hoverTimer)
  hoverTimer = setTimeout(() => {
    hoverPreview.value = { url: item.url, label: item.label }
  }, 300)
}

function clearHover() {
  clearTimeout(hoverTimer)
  hoverTimer = null
  hoverPreview.value = null
}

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

function switchTab(tab) {
  if (busy.value) return
  activeTab.value = tab
  editing.value = false
  error.value = ''
  clearHover()
  if (tab === 'personal') {
    run(async () => {
      const data = await api.privateStickers()
      items.value = data.list || []
      limit.value = data.limit || 100
    })
  }
}

function chooseBuiltin(packId, item) {
  clearHover()
  recent.value = pushRecentSticker(props.userId, {
    source: 'builtin',
    pack: packId,
    key: item.key,
    label: item.label,
    url: item.url
  })
  emit('send-sticker', {
    source: 'builtin',
    pack: packId,
    key: item.key,
    label: item.label,
    url: item.url
  })
}

function choosePersonal({ item, blob }) {
  clearHover()
  if (item?.stickerId) {
    emit('send-sticker', {
      source: 'personal',
      stickerId: item.stickerId,
      label: item.label || '',
      contentType: item.contentType || blob?.type || 'image/png'
    })
  } else if (blob) {
    const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/gif' ? 'gif' : blob.type === 'image/webp' ? 'webp' : 'jpg'
    emit('select', new File([blob], 'sticker.' + ext, { type: blob.type }))
  }
}

function selectRecent(rec) {
  if (rec.source === 'builtin') {
    emit('send-sticker', rec)
  } else if (rec.source === 'personal' && rec.stickerId) {
    emit('send-sticker', rec)
  }
}

function addLocal(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  run(async () => {
    if (!/\.(png|jpe?g|gif|webp)$/i.test(file.name) || !file.size || file.size > 10 * 1048576) {
      throw new Error('请选择 10 MiB 以内的 PNG、JPEG、GIF 或 WebP 图片')
    }
    const item = await api.addSticker(file)
    items.value.unshift(item)
  })
}

function pinPersonal(item) {
  run(async () => {
    const updated = await api.updateSticker(item.stickerId, { pinToTop: true })
    items.value = [updated, ...items.value.filter(entry => entry.stickerId !== item.stickerId)]
  })
}

function renamePersonal(item) {
  const next = window.prompt('给这个表情加一个搜索标签（最多 32 字）：', item.label || '')
  if (next === null) return
  run(async () => {
    const updated = await api.updateSticker(item.stickerId, { label: next.trim() })
    items.value = items.value.map(entry => (entry.stickerId === item.stickerId ? updated : entry))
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
  z-index: 20;
  bottom: calc(100% + 8px);
  left: 8px;
  width: min(440px, calc(100% - 16px));
  padding: 10px 12px 12px;
  background: var(--night-surface, #fff);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: 0 14px 36px rgba(15, 23, 42, 0.16);
}
.sticker-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--line);
  padding-bottom: 6px;
}
.pack-tabs {
  display: flex;
  gap: 3px;
  overflow-x: auto;
  scrollbar-width: none;
  flex: 1;
}
.pack-tabs::-webkit-scrollbar { display: none; }
.pack-tabs button {
  flex: none;
  min-height: 30px;
  padding: 3px 9px;
  border: 0;
  border-radius: 999px;
  font-size: 12px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}
.pack-tabs button[aria-pressed="true"] {
  background: color-mix(in srgb, var(--accent, #0f766e) 14%, transparent);
  color: var(--accent, #0f766e);
  font-weight: 700;
}
.count-tag { font-style: normal; font-size: 10px; margin-left: 3px; opacity: 0.85; }
.head-actions { display: flex; align-items: center; gap: 4px; flex: none; }
.mini-btn, .close-btn {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 8px;
}
.close-btn { font-size: 18px; line-height: 1; }
.recent-strip {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 2px 8px;
  overflow-x: auto;
}
.strip-label { font-size: 11px; color: var(--text-muted); flex: none; margin-right: 2px; }
.recent-item {
  width: 34px;
  height: 34px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: transparent;
  cursor: pointer;
  flex: none;
}
.recent-item img { width: 100%; height: 100%; object-fit: contain; }
.personal-toolbar { margin-bottom: 8px; }
.personal-toolbar input {
  width: 100%;
  padding: 6px 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  font-size: 12px;
  background: transparent;
  color: inherit;
}
.tiles {
  display: grid;
  gap: 6px;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  max-height: min(270px, 38dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 2px;
}
.inline-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.pack-tile, .inline-tile, .add-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 6px 4px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.pack-tile:hover, .inline-tile:hover, .add-tile:hover {
  background: var(--night-surface-muted, #eef4f1);
}
.pack-tile img { width: 54px; height: 54px; object-fit: contain; }
.inline-tile img { width: 32px; height: 32px; object-fit: contain; }
.pack-tile span, .inline-tile span, .add-tile small {
  font-size: 11px;
  color: var(--text-muted);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.add-tile { border: 1px dashed var(--line); min-height: 72px; }
.hover-magnifier {
  position: absolute;
  right: 12px;
  bottom: calc(100% + 10px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 12px;
  background: var(--night-surface, #fff);
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.2);
  pointer-events: none;
}
.hover-magnifier img { width: 116px; height: 116px; object-fit: contain; }
.hover-magnifier span { font-size: 12px; font-weight: 600; }
.err-line { color: var(--danger, #dc2626); margin: 4px 2px 6px; font-size: 12px; }
.status-line { display: block; margin-top: 6px; font-size: 12px; color: var(--text-muted); }
</style>
