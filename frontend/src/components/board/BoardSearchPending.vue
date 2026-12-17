<script setup>
import { onMounted, ref } from 'vue'
import { money, optionLabel } from '../../board/state'
defineProps({ demand: { type: Object, required: true }, restoring: Boolean })
const panel = ref(null)
onMounted(() => {
  // A phone keyboard or collapsed browser chrome may leave the status below the fold.
  if (window.innerWidth <= 960 && panel.value.getBoundingClientRect().top + 160 > window.innerHeight - 90) {
    panel.value.scrollIntoView?.({ block: 'start', behavior: 'instant' })
  }
})
</script>
<template>
  <section ref="panel" class="card gear-pending">
    <div role="status" aria-live="polite" aria-atomic="true" class="gear-search-status">
      <svg viewBox="0 0 84 50" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2.6">
        <path d="M9 39h65" opacity=".2"/>
        <g class="gear-rolling">
          <path d="M14 17q4 6 12 6h32q8 0 12-6" stroke-width="3.8"/>
          <path d="M27 24v3m30-3v3"/>
          <circle cx="27" cy="31" r="4"/><circle cx="57" cy="31" r="4"/>
        </g>
      </svg>
      <div>
        <h2>{{ restoring ? '正在恢复你的方案' : '正在匹配滑板方案' }}</h2>
        <p>{{ money(demand.budgetCents) }} 预算 · {{ optionLabel(demand.purpose) }}{{ demand.preference && demand.preference !== 'UNSURE' ? ' · ' + optionLabel(demand.preference) : '' }}</p>
      </div>
    </div>
    <div class="gear-skeletons" aria-hidden="true">
      <div v-for="n in 3" :key="n"><span/><span/><span/><span/></div>
    </div>
  </section>
</template>
<style scoped>
.gear-pending { scroll-margin-top: 96px; }
.gear-search-status { display: flex; align-items: center; gap: clamp(8px,1.4vw,20px); padding-block: 10px; }
.gear-search-status svg { width: clamp(54px,7vw,84px); flex-shrink: 0; color: var(--gear-brand); }
.gear-search-status h2 { font-size: clamp(18px,2vw,23px); }
.gear-search-status p { margin-top: 4px; font-size: 14px; color: var(--gear-muted); }
.gear-skeletons { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 12px; }
.gear-skeletons > div { display: grid; gap: 14px; padding: 20px 16px; border: 1px solid var(--gear-line); border-radius: 16px; }
.gear-skeletons span { width: 83%; height: 13px; background: color-mix(in srgb, var(--gear-muted) 15%, var(--gear-paper)); border-radius: 8px; }
.gear-skeletons span:nth-child(2) { width: 52%; height: 21px; }
.gear-skeletons span:nth-child(3) { margin-block: 16px; width: 65%; }
.gear-skeletons span:last-child { width: 100%; height: 40px; border-radius: 12px; }
@media (max-width: 680px) {
  .gear-skeletons { grid-template-columns: 1fr; }
  .gear-skeletons > div:last-child { display: none; }
  .gear-skeletons > div { grid-template-columns: 1fr 30%; }
  .gear-skeletons span:nth-child(2) { width: 100%; }
  .gear-skeletons span:nth-child(3) { margin-block: 0; }
  .gear-skeletons span:last-child { grid-column: 1 / -1; }
}
@media (prefers-reduced-motion: no-preference) {
  .gear-rolling { animation: gear-roll 2.1s ease-in-out infinite; transform-origin: 42px 31px; }
  .gear-skeletons span { animation: gear-breathe 1.65s ease-in-out infinite; }
  .gear-skeletons > div:nth-child(2) span { animation-delay: .15s; }
  .gear-skeletons > div:nth-child(3) span { animation-delay: .3s; }
}
@keyframes gear-roll {
  0%,100% { transform: translateX(-6px); }
  45% { transform: translate(3px,-5px) rotate(-8deg); }
  66% { transform: translateX(6px); }
}
@keyframes gear-breathe { 50% { opacity: .43; } }
</style>
