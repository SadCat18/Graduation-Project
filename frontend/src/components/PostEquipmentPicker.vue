<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { api } from '../api'
import { communityEquipmentId } from '../utils/communityNavigation.mjs'
import ContentSkeleton from './ContentSkeleton.vue'
import SocialModal from './SocialModal.vue'

const props = defineProps({ visible: Boolean, selectedId: { type: String, default: '' } })
const emit = defineEmits(['close', 'select'])
const pageSize = 8
const page = ref(1)
const total = ref(0)
const draft = ref('')
const keyword = ref('')
const rows = ref([])
const error = ref('')
const loading = ref(false)
const pages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
let version = 0

async function load(targetPage) {
  const request = ++version
  page.value = targetPage
  loading.value = true
  error.value = ''
  try {
    const response = await api.skateEquipments({
      page: targetPage, size: pageSize, ...(keyword.value ? { keyword: keyword.value } : {})
    })
    if (request !== version || !props.visible) return
    const count = Number(response?.total)
    if (!Array.isArray(response?.list) || !Number.isSafeInteger(count) || count < 0) throw new Error()
    rows.value = response.list.map(row => row?.equipment).filter(gear => communityEquipmentId(gear?.equipmentId) && gear.equipmentName)
    total.value = count
    if (targetPage > pages.value) await load(pages.value)
  } catch {
    if (request === version && props.visible) error.value = '暂时无法读取装备，可以重试。'
  } finally {
    if (request === version) loading.value = false
  }
}

function search() {
  keyword.value = draft.value.trim().slice(0, 80)
  return load(1)
}
watch(() => props.visible, visible => {
  if (visible) load(1)
  else { version++; loading.value = false }
}, { immediate: true })
onBeforeUnmount(() => { version++ })
</script>

<template>
  <SocialModal :visible="visible" title="选择关联的装备" @close="emit('close')">
    <p class="muted">选一件装备，同款板友就能找到这篇帖子。</p>
    <form class="equipment-picker-search" role="search" @submit.prevent="search">
      <input v-model="draft" type="search" aria-label="搜索装备名称或品牌" maxlength="80" placeholder="搜装备名称或品牌" />
      <button class="btn-soft" type="submit">搜索</button>
    </form>
    <ContentSkeleton v-if="loading" label="正在查找装备" :count="2" />
    <div v-else-if="error" role="alert">{{ error }} <button type="button" class="btn-soft" @click="load(page)">重试</button></div>
    <p v-else-if="!rows.length" role="status" class="muted">{{ keyword ? '没有找到这件装备。试试其它名称或品牌。' : '还没有可关联的装备资料。' }}</p>
    <ul v-else class="equipment-picker-list">
      <li v-for="gear in rows" :key="gear.equipmentId">
        <button type="button" class="btn-soft" :aria-pressed="communityEquipmentId(gear.equipmentId) === selectedId" @click="emit('select', gear)">
          <strong>{{ gear.equipmentName }}</strong><span v-if="gear.brand || gear.category" class="muted">{{ [gear.brand, gear.category].filter(Boolean).join(' · ') }}</span>
        </button>
      </li>
    </ul>
    <nav v-if="!error && pages > 1" class="equipment-picker-pages" aria-label="装备结果页码">
      <button type="button" class="btn-soft" :disabled="loading || page <= 1" @click="load(page - 1)">上一页</button>
      <span class="muted" aria-live="polite">{{ page }} / {{ pages }}</span>
      <button type="button" class="btn-soft" :disabled="loading || page >= pages" @click="load(page + 1)">下一页</button>
    </nav>
  </SocialModal>
</template>

<style scoped>
.equipment-picker-search, .equipment-picker-pages { display: flex; align-items: stretch; gap: 8px; }
.equipment-picker-search input { flex: 1; min-width: 0; }
.equipment-picker-pages { align-items: center; justify-content: space-between; }
.equipment-picker-list { display: grid; gap: 6px; margin-block: 12px; padding: 0; list-style: none; }
.equipment-picker-list button { display: grid; gap: 2px; width: 100%; justify-items: start; text-align: left; overflow-wrap: anywhere; }
.equipment-picker-list span { font-size: 12px; }
.equipment-picker-list button[aria-pressed="true"] { border-color: var(--lg-accent, var(--accent)); }
button { min-height: 44px; }
</style>
