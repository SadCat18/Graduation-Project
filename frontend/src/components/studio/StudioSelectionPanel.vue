<script setup>
import { computed, ref } from 'vue'
import StudioDialog from './StudioDialog.vue'
import StudioPartsPicker from './StudioPartsPicker.vue'
import StudioPartCompare from './StudioPartCompare.vue'
import StudioSlotStrip from './StudioSlotStrip.vue'
import { studioPartName } from '../../studio/catalog'
import AppIcon from '../AppIcon.vue'

const props = defineProps({
  slots: { type: Array, required: true },
  category: { type: String, required: true },
  selection: { type: Object, required: true },
  lockedCategories: { type: Set, required: true },
  demoCandidates: { type: Object, required: true },
  demo: Boolean,
  busy: Boolean
})
const emit = defineEmits(['select', 'pick', 'lock', 'remove'])
const compareTarget = ref(null)
const comparing = ref(false)
const label = computed(() => props.slots.find(slot => slot.key === props.category)?.label || '配件')
const installed = computed(() => props.selection[props.category])
const locked = computed(() => props.lockedCategories.has(props.category))
const demoItems = computed(() => props.demoCandidates[props.category] || [])
const candidate = computed(() => {
  if (compareTarget.value?.category === props.category && compareTarget.value.key !== installed.value?.key) {
    return compareTarget.value
  }
  if (props.demo && props.category === 'TRUCK') return demoItems.value.find(item => item.key !== installed.value?.key)
  return null
})
function compare(item) {
  if (!item?.key) return
  if (item.key !== installed.value?.key) compareTarget.value = { ...item, category: props.category }
  comparing.value = true
}
function pick(item) {
  if (props.busy || locked.value || !item?.key) return
  if (installed.value && installed.value.key !== item.key) compareTarget.value = installed.value
  emit('pick', props.category, item)
}
</script>

<template>
  <div class="studio-selection-panel">
    <StudioSlotStrip :slots="slots" :active="category" :selection="selection" :locked="lockedCategories"
      @select="emit('select', $event)" />
    <div class="studio-selector-scroller">
      <StudioPartsPicker compact :category="category" :selected-key="installed?.key || ''"
        :locked="locked || busy" :demo-candidates="demoItems" @pick="pick" @compare="compare">
        <template #installed>
          <button v-if="installed" type="button" class="studio-current" aria-haspopup="dialog"
            :aria-label="'查看' + label + '规格'" @click="compare(installed)">
            <AppIcon name="check" :size="16" /> {{ studioPartName(installed) }}
          </button>
        </template>
        <template #lock>
          <button v-if="installed" class="studio-lock" type="button" :disabled="busy" :aria-pressed="locked"
            :aria-label="(locked ? '解锁' : '锁定') + label" :title="(locked ? '解锁' : '锁定') + label" @click="emit('lock', category)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
              <path :d="locked ? 'M7 10V7a5 5 0 0 1 10 0v3' : 'M7 10V7a5 5 0 0 1 10-1'" />
              <rect x="4" y="10" width="16" height="12" rx="3" /><path d="M12 15v2"/>
            </svg>
            {{ locked ? '已锁定' : '锁定' }}
          </button>
        </template>
        <template #remove>
          <button v-if="installed" type="button" class="studio-remove" :aria-label="'移除' + label"
            :disabled="busy || locked" @click="emit('remove', category)"><AppIcon name="x" :size="14" />移除</button>
        </template>
      </StudioPartsPicker>
    </div>
    <StudioDialog :open="comparing" :title="installed && candidate ? '规格对比' : label + '规格'"
      heading-id="studio-comparison-title" @close="comparing = false">
      <StudioPartCompare :category="category" :category-label="label" :current="installed"
        :candidate="candidate" :deck="selection.DECK" />
    </StudioDialog>
  </div>
</template>

<style scoped>
.studio-selection-panel { display: flex; flex-direction: column; min-width: 0; gap: 14px; }
.studio-selection-panel > :not(.studio-selector-scroller) { flex: none; }
.studio-selector-scroller { min-width: 0; }
.studio-current,.studio-lock,.studio-remove {
  display: inline-flex; gap: 5px; align-items: center; justify-content: center;
  min-width: 44px; min-height: 44px; padding: 0 6px; font-size: 13px;
  white-space: nowrap; background: transparent; color: var(--lg-muted);
  border: 0; border-radius: 9px;
}
.studio-current { flex: 1; justify-content: start; white-space: normal; text-align: left; overflow-wrap: anywhere; color: var(--lg-text); }
.studio-current svg { flex: none; color: var(--lg-accent); }
.studio-lock[aria-pressed="true"],.studio-lock:hover,.studio-remove:not(:disabled):hover,.studio-current:hover { color: var(--lg-accent); background: var(--lg-soft); }
.studio-remove:disabled { opacity: .5; cursor: not-allowed; }
</style>
