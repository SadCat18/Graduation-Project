<script setup>
import { computed, nextTick, ref } from 'vue'
import StudioPartsPicker from './StudioPartsPicker.vue'
import StudioPartCompare from './StudioPartCompare.vue'
import StudioSlotStrip from './StudioSlotStrip.vue'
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
const compareArea = ref(null)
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
async function revealSpecs() {
  await nextTick()
  compareArea.value?.querySelector('.studio-compare')?.focus({ preventScroll: true })
  compareArea.value?.scrollIntoView({ block: 'nearest' })
}
async function compare(item) {
  if (!item?.key) return
  compareTarget.value = { ...item, category: props.category }
  await revealSpecs()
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
    <div class="studio-installed">
      <div>
        <span class="studio-installed-label">当前{{ label }}</span>
        <strong v-if="installed">{{ installed.label }}</strong>
        <span v-else class="studio-installed-empty">还未选择{{ label }}</span>
      </div>
      <div v-if="installed" class="studio-installed-actions">
        <button type="button" :aria-label="'查看' + label + '规格'" @click="revealSpecs">参数</button>
        <button type="button" :aria-pressed="locked" :aria-label="(locked ? '解锁' : '锁定') + label"
          :disabled="busy" @click="emit('lock', category)">
          <svg width="13" height="13" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M3.6 5V3.8a2.4 2.4 0 0 1 4.8 0V5m-5.6 0h6.4a.8.8 0 0 1 .8.8v4.1a.8.8 0 0 1-.8.8H2.8a.8.8 0 0 1-.8-.8V5.8a.8.8 0 0 1 .8-.8Z" stroke="currentColor" stroke-width="1.1" />
          </svg>
          {{ locked ? '已锁定' : '锁定' }}
        </button>
        <button type="button" :aria-label="'移除' + label" :disabled="busy || locked" @click="emit('remove', category)">
          <AppIcon name="x" :size="13" />移除
        </button>
      </div>
    </div>
    <p v-if="locked" class="studio-lock-note">已锁定的配件不会被手动换件或推荐方案替换。</p>
    <div class="studio-selector-scroller">
      <StudioPartsPicker compact :category="category" :selected-key="installed?.key || ''"
        :locked="locked || busy" :demo-candidates="demoItems" @pick="pick" @compare="compare" />
      <div v-if="installed || candidate" ref="compareArea">
        <StudioPartCompare :category="category" :category-label="label" :current="installed"
          :candidate="candidate" :deck="selection.DECK" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.studio-selection-panel { display: flex; flex-direction: column; min-width: 0; }
.studio-selection-panel > :not(.studio-selector-scroller) { flex: none; }
.studio-selector-scroller { min-width: 0; }
.studio-selector-scroller :deep(.studio-part-top) { grid-template-columns: 54px minmax(0, 1fr); gap: 8px; padding: 8px; }
.studio-selector-scroller :deep(.studio-part-art) { width: 54px; height: 44px; border-radius: 8px; }
.studio-selector-scroller :deep(.studio-art-label) { font-size: 9px; bottom: 2px; }
.studio-selector-scroller :deep(.studio-part-actions) { padding: 4px 7px; }
.studio-installed { display: flex; justify-content: space-between; align-items: center; gap: 7px 12px; margin: 9px 0 8px; min-width: 0; }
.studio-installed > div:first-child { min-width: 0; }
.studio-installed-label { display: block; color: var(--lg-muted); font-size: 12px; line-height: 1.35; }
.studio-installed strong,.studio-installed-empty { display: block; font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
.studio-installed-empty,.studio-lock-note { color: var(--lg-muted); }
.studio-lock-note { margin: -2px 0 9px; font-size: 12px; }
.studio-installed-actions { display: flex; align-items: center; gap: 4px; }
.studio-installed-actions button {
  display: inline-flex; gap: 3px; align-items: center; justify-content: center;
  min-width: 44px; min-height: 44px; padding: 3px 6px;
  white-space: nowrap; font-size: 12px; background: var(--lg-surface); color: var(--lg-text);
  border: 1px solid var(--lg-border); border-radius: 9px;
}
.studio-installed-actions button:not(:disabled):is(:hover,[aria-pressed="true"]) { color: var(--lg-accent); border-color: var(--lg-accent); background: var(--lg-soft); }
.studio-installed-actions button:disabled { opacity: .56; cursor: not-allowed; }
@media (max-width: 350px) { .studio-installed-actions svg { display: none; } }
</style>
