<template>
  <div class="saved-tile" :class="{ editing }">
    <button
      ref="tile"
      type="button"
      class="tile-btn"
      :disabled="disabled"
      :aria-label="ariaLabel"
      :title="item.label || '个人表情'"
      @click="activate"
      @pointerenter="onEnter"
      @pointerleave="onLeave"
    >
      <img v-if="src" :src="src" :alt="item.label || '个人表情'" @error="fail" />
      <span v-else class="tile-state">{{ failed ? '重试' : '…' }}</span>
    </button>
    <span v-if="item.label && !editing" class="tile-caption">{{ item.label }}</span>
    <div v-if="editing" class="tile-ops">
      <button type="button" class="op-pin" title="置顶" :disabled="disabled" @click.stop="emit('pin', item)">顶</button>
      <button type="button" class="op-edit" title="改标签" :disabled="disabled" @click.stop="emit('rename', item)">标</button>
      <button type="button" class="op-del" title="删除" :disabled="disabled" @click.stop="emit('remove', item)">×</button>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../api'

const props = defineProps({ item: Object, index: Number, editing: Boolean, disabled: Boolean })
const emit = defineEmits(['select', 'remove', 'pin', 'rename', 'preview'])
const tile = ref(null)
const src = ref('')
const failed = ref(false)
const ariaLabel = computed(() =>
  (props.editing ? '管理表情' : failed.value ? '重新加载表情' : (props.item?.label || '选择表情')) + (props.index + 1)
)
let observer
let request
let blob
let hoverTimer = null

function release() {
  request?.abort()
  request = null
  if (src.value) URL.revokeObjectURL(src.value)
  src.value = ''
  blob = null
}

function fail() {
  release()
  failed.value = true
}

async function load() {
  if (request) return
  failed.value = false
  request = new AbortController()
  const { signal } = request
  try {
    const data = await api.stickerImage(props.item, signal)
    if (signal.aborted) return
    blob = data
    src.value = URL.createObjectURL(data)
  } catch {
    if (!signal.aborted) fail()
  }
}

function activate() {
  if (props.editing) {
    emit('remove', props.item)
  } else if (blob) {
    emit('select', { item: props.item, blob, url: src.value })
  } else {
    load()
  }
}

function onEnter() {
  if (!src.value || props.editing) return
  clearTimeout(hoverTimer)
  hoverTimer = setTimeout(() => {
    if (src.value) emit('preview', { url: src.value, label: props.item?.label || '个人表情' })
  }, 300)
}

function onLeave() {
  clearTimeout(hoverTimer)
  hoverTimer = null
  emit('preview', null)
}

onMounted(() => {
  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(entries => {
      if (!tile.value) return
      if (entries.at(-1).isIntersecting) load()
      else release()
    })
    observer.observe(tile.value)
  } else {
    load()
  }
})
onBeforeUnmount(() => {
  clearTimeout(hoverTimer)
  observer?.disconnect()
  release()
})
</script>

<style scoped>
.saved-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.tile-btn {
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  width: 100%;
  padding: 5px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  cursor: pointer;
}
.tile-btn:hover { background: var(--night-surface-muted, #eef4f1); }
.tile-btn img { width: 100%; height: 100%; object-fit: contain; }
.tile-state { font-size: 11px; color: var(--text-muted); }
.tile-caption {
  font-size: 10px;
  color: var(--text-muted);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tile-ops {
  position: absolute;
  inset: 2px 2px auto 2px;
  display: flex;
  justify-content: space-between;
  gap: 2px;
}
.tile-ops button {
  width: 20px;
  height: 20px;
  min-height: 20px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  font-size: 11px;
  line-height: 20px;
  color: #fff;
  cursor: pointer;
}
.op-pin { background: #0f766e; }
.op-edit { background: #2563eb; }
.op-del { background: #dc2626; }
</style>
