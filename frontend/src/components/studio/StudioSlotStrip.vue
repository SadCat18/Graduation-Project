<script setup>
defineProps({
  slots: { type: Array, required: true },
  active: { type: String, required: true },
  selection: { type: Object, required: true },
  locked: { type: Set, required: true }
})
const emit = defineEmits(['select'])
</script>

<template>
  <div class="studio-slot-strip" role="group" aria-label="配件部位">
    <button v-for="slot in slots" :key="slot.key" class="studio-slot" type="button"
      :data-category="slot.key" :aria-pressed="active === slot.key"
      :aria-label="slot.label + (locked.has(slot.key) ? '，已锁定' : selection[slot.key] ? '，已选' : '，未选')"
      @click="emit('select', slot.key)">
      {{ slot.label }}
      <svg v-if="locked.has(slot.key)" width="10" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
        <path d="M3.6 5V3.8a2.4 2.4 0 0 1 4.8 0V5m-5.6 0h6.4a.8.8 0 0 1 .8.8v4.1a.8.8 0 0 1-.8.8H2.8a.8.8 0 0 1-.8-.8V5.8a.8.8 0 0 1 .8-.8Z"
          stroke="currentColor" stroke-width="1.1" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.studio-slot-strip {
  display: flex; align-items: stretch; gap: 3px;
  border-bottom: 1px solid var(--lg-border);
  min-width: 0; overflow-x: auto; scrollbar-width: thin;
}
.studio-slot-strip .studio-slot {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 3px;
  flex: 1 0 44px; min-width: 44px; min-height: 44px;
  padding: 0 3px; color: var(--lg-muted); border: 0; border-radius: 0;
  background: transparent; text-align: center; font-size: 13px; white-space: nowrap;
}
.studio-slot-strip .studio-slot[aria-pressed="true"] { color: var(--lg-accent); box-shadow: inset 0 -2px var(--lg-accent); font-weight: 720; }
.studio-slot-strip .studio-slot:hover { color: var(--lg-accent); background: var(--lg-soft); }
.studio-slot-strip .studio-slot:focus-visible { outline-offset: -4px; }
@media (max-width: 365px) {
  .studio-slot-strip { display: grid; grid-template-columns: repeat(4, minmax(44px, 1fr)); }
}
</style>
