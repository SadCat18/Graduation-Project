<template>
  <button ref="tile" type="button" :disabled="disabled" :aria-label="label" @click="activate">
    <img v-if="src" :src="src" alt="" @error="fail" />
    <span v-else>{{ failed ? '重试' : '…' }}</span>
    <b v-if="editing" aria-hidden="true">−</b>
  </button>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../api'

const props = defineProps({ item: Object, index: Number, editing: Boolean, disabled: Boolean })
const emit = defineEmits(['select', 'remove'])
const tile = ref(null)
const src = ref('')
const failed = ref(false)
const label = computed(() => (props.editing ? '移除表情' : failed.value ? '重新加载表情' : '选择表情') + (props.index + 1))
let observer
let request
let blob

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
  if (props.editing) emit('remove', props.item)
  else if (blob) emit('select', blob)
  else load()
}

onMounted(() => {
  observer = new IntersectionObserver(entries => {
    if (!tile.value) return
    if (entries.at(-1).isIntersecting) load()
    else release()
  })
  observer.observe(tile.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  release()
})
</script>

<style scoped>
b {
  position: absolute;
  top: 0;
  right: 0;
  width: 20px;
  border-radius: 50%;
  background: var(--danger);
  color: white;
}
</style>
