<script setup>
import { onMounted, ref, watch } from 'vue'
import AppIcon from '../AppIcon.vue'

const props = defineProps({
  open: Boolean,
  title: { type: String, required: true },
  headingId: { type: String, required: true },
  drawer: Boolean
})
const emit = defineEmits(['close'])
const dialog = ref(null)

function syncOpen() {
  const element = dialog.value
  if (!element) return
  if (props.open && !element.open) element.showModal()
  else if (!props.open && element.open) element.close()
}

function onOutside(event) {
  if (event.target !== dialog.value) return
  const { left, top, right, bottom } = event.target.getBoundingClientRect()
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
    emit('close')
  }
}

onMounted(syncOpen)
watch(() => props.open, syncOpen, { flush: 'post' })
</script>

<template>
  <dialog ref="dialog" class="studio-dialog" :class="{ 'studio-dialog-drawer': drawer }" :aria-labelledby="headingId"
    @cancel.prevent="emit('close')" @close="open && emit('close')" @click="onOutside">
    <div v-if="open" class="studio-dialog-frame">
      <header class="studio-dialog-header">
        <h2 :id="headingId">{{ title }}</h2>
        <button class="studio-icon-button" type="button" :aria-label="'关闭' + title" @click="emit('close')">
          <AppIcon name="x" :size="19" />
        </button>
      </header>
      <div class="studio-dialog-body"><slot /></div>
    </div>
  </dialog>
</template>

<style scoped>
.studio-dialog {
  box-sizing: border-box;
  width: min(560px, calc(100% - 32px));
  max-width: none;
  max-height: min(84vh, 740px);
  max-height: min(84dvh, 740px);
  margin: auto;
  padding: 0;
  overflow: auto;
  overscroll-behavior: contain;
  background: var(--lg-surface);
  color: var(--lg-text);
  border: 1px solid var(--lg-border);
  border-radius: 22px;
  box-shadow: 0 26px 60px #080b0b50;
}
.studio-dialog::backdrop { background: #0b1011a6; }
.studio-dialog[open] { animation: studio-dialog-open 180ms cubic-bezier(.2,.8,.2,1) both; }
.studio-dialog-header {
  position: sticky; top: 0; z-index: 3;
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 12px 18px;
  background: var(--lg-glass); border-bottom: 1px solid var(--lg-border);
  -webkit-backdrop-filter: var(--lg-filter); backdrop-filter: var(--lg-filter);
}
.studio-dialog-header h2 { margin: 0; font-size: 20px; line-height: 1.25; }
.studio-dialog-body { padding: 16px 18px 18px; }
.studio-dialog-header .studio-icon-button {
  display: grid; place-items: center; flex: none;
  width: 44px; min-height: 44px; padding: 0;
  border: 1px solid var(--lg-border); border-radius: 12px;
  background: var(--lg-surface); color: var(--lg-text);
}
.studio-dialog-header .studio-icon-button:hover { border-color: var(--lg-accent); color: var(--lg-accent); }
.studio-dialog-drawer {
  inset: auto 0 0;
  width: 100%; margin: 0; border-width: 1px 0 0;
  border-radius: 22px 22px 0 0;
  max-height: min(85vh, 780px); max-height: min(85dvh, 780px);
}
.studio-dialog-drawer .studio-dialog-header {
  padding-top: 16px;
}
.studio-dialog-drawer .studio-dialog-header::before {
  content: ""; position: absolute; inset: 6px auto auto calc(50% - 18px);
  width: 36px; height: 3px; border-radius: 99px;
  background: var(--lg-input-border); opacity: .65; pointer-events: none;
}
.studio-dialog-drawer .studio-dialog-body { padding-bottom: max(20px, calc(env(safe-area-inset-bottom, 0px) + 12px)); }
@keyframes studio-dialog-open {
  from { opacity: 0; translate: 0 9px; }
  to { opacity: 1; translate: 0 0; }
}
@media (prefers-reduced-motion: reduce) { .studio-dialog[open] { animation: none; } }
@media (max-width: 400px) {
  .studio-dialog-header, .studio-dialog-body { padding-inline: 14px; }
}
</style>
