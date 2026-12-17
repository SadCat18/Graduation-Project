<script setup>
import AppIcon from '../../../components/AppIcon.vue'

defineProps({
  items: { type: Array, default: () => [] }
})

defineEmits(['select'])
</script>

<template>
  <section class="dashboard-card quick-panel" aria-labelledby="quick-title">
    <header class="dashboard-section-head">
      <div>
        <h2 id="quick-title">发布与审核</h2>
      </div>
    </header>
    <div class="quick-list">
      <button v-for="item in items" :key="item.key" type="button" @click="$emit('select', item)">
        <span class="quick-icon"><AppIcon :name="item.icon" :size="16" /></span>
        <span><strong>{{ item.label }}</strong><small>{{ item.shortDesc || item.desc }}</small></span>
        <em v-if="item.badge">{{ item.badge }}</em>
        <AppIcon name="arrow-right" :size="14" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.dashboard-card { height: 100%; border: 1px solid var(--admin-line); border-radius: 14px; padding: 14px; background: var(--admin-surface); }
.dashboard-section-head { margin-bottom: 12px; }
.dashboard-kicker { display: inline-flex; margin-bottom: 5px; border-radius: 999px; padding: 3px 8px; background: var(--admin-tint); color: var(--admin-accent); font-size: 12px; font-weight: 800; }
.dashboard-section-head h2 { margin: 0; color: var(--admin-text); font-size: 17px; }
.quick-list { display: grid; gap: 8px; }
.quick-list button { min-height: 44px; border: 1px solid var(--admin-line); border-radius: 12px; padding: 8px 9px; background: var(--admin-soft); color: var(--admin-text); display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; align-items: center; gap: 8px; text-align: left; }
.quick-list button:hover, .quick-list button:focus-visible { border-color: var(--admin-success-line); background: var(--admin-soft); }
.quick-icon { width: 31px; height: 31px; border-radius: 10px; display: grid; place-items: center; background: var(--admin-tint); color: var(--admin-accent); }
.quick-list button > span:nth-child(2) { min-width: 0; display: grid; gap: 1px; }
.quick-list strong { font-size: 13px; }
.quick-list small { overflow: hidden; color: var(--admin-muted); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.quick-list em { min-width: 23px; border-radius: 999px; padding: 3px 7px; background: var(--admin-warning); color: var(--admin-on-tone); font-size: 11px; font-style: normal; text-align: center; }
</style>
