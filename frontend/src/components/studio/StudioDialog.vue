<script setup>
import { onMounted, ref, watch } from 'vue'
import AppIcon from '../AppIcon.vue'

const props = defineProps({
  open: Boolean,
  title: { type: String, required: true },
  headingId: { type: String, required: true },
  drawer: Boolean,
  panel: Boolean
})
const emit = defineEmits(['close'])
const dialog = ref(null)
let wasPanel = false

function syncOpen() {
  const element = dialog.value
  if (!element) return
  if (element.open && (!props.open || wasPanel !== props.panel)) element.close()
  if (props.open && !element.open) {
    wasPanel = props.panel
    if (wasPanel) element.show()
    else element.showModal()
  }
}

function onOutside(event) {
  if (event.target !== dialog.value) return
  const { left, top, right, bottom } = event.target.getBoundingClientRect()
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
    emit('close')
  }
}

onMounted(syncOpen)
watch(() => [props.open, props.panel], syncOpen, { flush: 'post' })
</script>

<template>
  <dialog ref="dialog" class="studio-dialog" :class="{ 'studio-dialog-drawer': drawer, 'studio-dialog-panel': panel }" :aria-labelledby="headingId"
    @cancel.prevent="emit('close')" @close="open && !dialog?.open && emit('close')" @click="onOutside">
    <div v-if="open" class="studio-dialog-frame">
      <header class="studio-dialog-header">
        <h2 :id="headingId">{{ title }}</h2>
        <button class="studio-icon-button" type="button" :aria-label="'关闭' + title" @click="emit('close')">
          <AppIcon name="x" :size="19" />
        </button>
      </header>
      <div class="studio-dialog-body"><slot /></div>
      <footer v-if="$slots.footer" class="studio-dialog-footer"><slot name="footer" /></footer>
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
.studio-dialog-footer {
  position: sticky; bottom: 0; z-index: 3;
  padding: 7px 14px;
  background: var(--lg-glass); border-top: 1px solid var(--lg-border);
  -webkit-backdrop-filter: var(--lg-filter); backdrop-filter: var(--lg-filter);
}
.studio-dialog-header .studio-icon-button {
  display: grid; place-items: center; flex: none;
  width: 44px; min-height: 44px; padding: 0;
  border: 1px solid var(--lg-border); border-radius: 12px;
  background: var(--lg-surface); color: var(--lg-text);
}
.studio-dialog-header .studio-icon-button:hover { border-color: var(--lg-accent); color: var(--lg-accent); }
.studio-dialog-panel {
  position: absolute; z-index: 4; inset: 12px 12px 12px auto;
  width: var(--studio-editor-width, 380px); max-height: none; height: auto; margin: 0;
  border-radius: 20px; background: var(--lg-surface);
}
.studio-dialog-panel .studio-dialog-frame,.studio-dialog-drawer .studio-dialog-frame {
  display: flex; flex-direction: column; min-height: 100%;
}
.studio-dialog-panel .studio-dialog-header,.studio-dialog-drawer .studio-dialog-header { padding: 8px 14px; }
.studio-dialog-panel .studio-dialog-body,.studio-dialog-drawer .studio-dialog-body { flex: 1; padding: 9px 14px 10px; }
.studio-dialog-panel .studio-dialog-header h2,.studio-dialog-drawer .studio-dialog-header h2 { font-size: 17px; }
.studio-dialog-panel .studio-icon-button,.studio-dialog-drawer .studio-icon-button { background: transparent; border-color: transparent; }
.studio-dialog-drawer {
  position: fixed; inset: auto 0 0;
  width: 100%; margin: 0; border-width: 1px 0 0;
  border-radius: 22px 22px 0 0;
  max-height: min(66vh, 730px); max-height: min(66dvh, 730px);
}
.studio-dialog-drawer::backdrop { background: #080e0b45; }
.studio-dialog-drawer .studio-dialog-header { padding-top: 14px; }
.studio-dialog-drawer .studio-dialog-footer { padding-bottom: max(7px, env(safe-area-inset-bottom, 0px)); }
.studio-dialog-drawer .studio-dialog-header::before {
  content: ""; position: absolute; inset: 6px auto auto calc(50% - 18px);
  width: 36px; height: 3px; border-radius: 99px;
  background: var(--lg-input-border); opacity: .65; pointer-events: none;
}
@media (max-height: 470px) {
  .studio-dialog-drawer { max-height: 85dvh; }
}
@keyframes studio-dialog-open {
  from { opacity: 0; translate: 0 9px; }
  to { opacity: 1; translate: 0 0; }
}
@media (prefers-reduced-motion: reduce) { .studio-dialog[open] { animation: none; } }
@media (max-width: 400px) {
  .studio-dialog-header, .studio-dialog-body { padding-inline: 14px; }
}
</style>
