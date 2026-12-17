<script setup>
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'

const props = defineProps({
  visible: Boolean,
  title: { type: String, required: true },
  wide: Boolean,
  locked: Boolean
})
const emit = defineEmits(['close'])
const modal = ref(null)
const titleId = useId()
let restoreFocus = null

function requestClose() {
  if (!props.locked) emit('close')
}

watch(() => props.visible, async visible => {
  if (visible) {
    restoreFocus = document.activeElement
    await nextTick()
    if (!props.visible || !modal.value) return
    if (typeof modal.value.showModal === 'function') {
      if (!modal.value.open) modal.value.showModal()
    } else {
      modal.value.setAttribute('open', '')
      modal.value.querySelector('[autofocus]')?.focus()
    }
  } else {
    if (modal.value?.open) {
      if (typeof modal.value.close === 'function') modal.value.close()
      else modal.value.removeAttribute('open')
    }
    await nextTick()
    if (!props.visible && restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true })
    restoreFocus = null
  }
}, { immediate: true, flush: 'pre' })

onBeforeUnmount(() => {
  if (modal.value?.open && typeof modal.value.close === 'function') modal.value.close()
  restoreFocus = null
})
</script>

<template>
  <dialog ref="modal" :class="['social-dialog', { 'social-dialog-wide': wide }]" :aria-labelledby="titleId" aria-modal="true" @cancel.prevent="requestClose">
    <header class="dialog-heading">
      <p :id="titleId" class="dialog-title" role="heading" aria-level="2">{{ title }}</p>
      <button type="button" class="btn-soft" aria-label="关闭对话框" :disabled="locked" autofocus @click="requestClose">关闭</button>
    </header>
    <slot v-if="visible" />
  </dialog>
</template>

<style scoped>
.social-dialog {
  width: min(480px, calc(100% - 32px)); max-height: calc(100dvh - 40px); overflow: auto;
  padding: 22px; border: 1px solid var(--lg-border, var(--line)); border-radius: 22px;
  color: var(--lg-text, var(--text)); background: var(--lg-surface, var(--surface));
  box-shadow: var(--lg-shadow, var(--shadow-md)); overscroll-behavior: contain;
}
.social-dialog-wide { width: min(890px, calc(100% - 32px)); }
.social-dialog::backdrop { background: rgb(8 16 13 / .68); }
.dialog-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.dialog-heading .dialog-title { margin: 0; font-size: 22px; line-height: 1.26; }
.dialog-heading button { min-height: 44px; }
</style>
