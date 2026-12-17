<script setup>
defineProps({
  label: { type: String, required: true },
  count: { type: Number, default: 3 },
  variant: { type: String, default: 'list' },
  announce: { type: Boolean, default: true }
})
</script>

<template>
  <div class="content-skeleton" :data-variant="variant" :role="announce ? 'status' : undefined">
    <span v-if="announce" class="skeleton-label">{{ label }}</span>
    <div v-for="index in count" :key="index" class="skeleton-row" aria-hidden="true">
      <span v-if="variant === 'card'" class="skeleton-thumb"></span>
      <div class="skeleton-lines">
        <span class="skeleton-title"></span>
        <span class="skeleton-text"></span>
        <span v-if="variant === 'article'" class="skeleton-text short"></span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.content-skeleton {
  --skeleton-base: color-mix(in srgb, var(--lg-muted, #597067) 14%, transparent);
  --skeleton-light: color-mix(in srgb, var(--lg-muted, #597067) 7%, transparent);
  display: grid;
  border-radius: inherit;
}
.skeleton-label {
  position: absolute; inline-size: 1px; block-size: 1px; padding: 0;
  margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
}
.skeleton-row { display: flex; gap: 14px; align-items: center; min-height: 68px; padding-block: 12px; }
.skeleton-row + .skeleton-row { border-block-start: 1px solid var(--lg-border, #dbe3dd); }
.skeleton-lines { display: grid; gap: 8px; flex: 1; min-inline-size: 0; }
.skeleton-thumb, .skeleton-title, .skeleton-text {
  display: block;
  border-radius: 7px;
  background: var(--skeleton-base);
  background-image: linear-gradient(100deg, transparent 18%, var(--skeleton-light), transparent 78%);
  background-size: 220% 100%;
  animation: skeleton-roll 1.55s ease-in-out infinite;
}
.skeleton-title { width: min(72%, 26rem); height: 15px; }
.skeleton-text { width: min(90%, 40rem); height: 10px; }
.skeleton-text.short { width: min(58%, 25rem); }
.skeleton-thumb { width: clamp(44px, 10vw, 80px); aspect-ratio: 4 / 3; flex-shrink: 0; }
[data-variant="card"] .skeleton-row { min-height: 92px; }
[data-variant="article"] .skeleton-row { min-height: 102px; }
[data-variant="article"] .skeleton-title { height: 20px; margin-bottom: 4px; }
.skeleton-row:nth-child(even) .skeleton-title { width: min(57%, 20rem); }
@keyframes skeleton-roll { from { background-position: 210% 0; } to { background-position: -15% 0; } }
@media (prefers-reduced-motion: reduce), (forced-colors: active) {
  .skeleton-thumb, .skeleton-title, .skeleton-text { animation: none; background-image: none; }
}
@media (forced-colors: active) {
  .skeleton-thumb, .skeleton-title, .skeleton-text { border: 1px solid GrayText; }
}
</style>
