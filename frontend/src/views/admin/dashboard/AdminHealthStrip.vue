<script setup>
import AppIcon from '../../../components/AppIcon.vue'

defineProps({
  health: { type: Object, required: true },
  pendingTotal: { type: Number, default: 0 },
  anomalyCount: { type: Number, default: 0 },
  updatedAt: { type: String, default: '' },
  rangeDays: { type: Number, default: 7 },
  loading: { type: Boolean, default: false },
  ready: { type: Boolean, default: false },
  error: { type: String, default: '' }
})

defineEmits(['refresh', 'update:rangeDays'])
</script>

<template>
  <section class="health-strip" :class="`tone-${health.tone}`" aria-label="后台健康决策条">
    <div class="health-state">
      <span class="health-icon"><AppIcon :name="health.icon" :size="18" /></span>
      <span>
        <small>整体健康状态</small>
        <strong role="status">{{ health.label }}</strong>
      </span>
    </div>
    <div class="health-fact">
      <small>待处理总数</small>
      <strong>{{ ready ? pendingTotal : '—' }}</strong>
    </div>
    <div class="health-fact">
      <small>异常趋势</small>
      <strong>{{ ready ? anomalyCount + ' 项' : '—' }}</strong>
    </div>
    <div class="health-range" role="group" aria-label="工作台时间范围">
      <small>时间范围</small>
      <span>
        <button type="button" :class="{ active: rangeDays === 7 }" :aria-pressed="rangeDays === 7" @click="$emit('update:rangeDays', 7)">近 7 天</button>
        <button type="button" :class="{ active: rangeDays === 30 }" :aria-pressed="rangeDays === 30" @click="$emit('update:rangeDays', 30)">近 30 天</button>
      </span>
    </div>
    <div class="health-update">
      <small>最近刷新</small>
      <span>{{ updatedAt || '尚未刷新' }}</span>
    </div>
    <button type="button" class="health-refresh" :disabled="loading" @click="$emit('refresh')">
      <AppIcon name="refresh" :size="15" />
      {{ loading ? '刷新中…' : '刷新工作台' }}
    </button>
    <p v-if="error" class="health-error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.health-strip {
  --tone: var(--admin-accent);
  border: 1px solid color-mix(in srgb, var(--tone) 28%, var(--admin-line));
  border-radius: 14px;
  padding: 12px 14px;
  background: color-mix(in srgb, var(--tone) 5%, var(--admin-surface));
  display: grid;
  grid-template-columns: minmax(155px, 1.15fr) repeat(2, minmax(62px, .45fr)) minmax(124px, .75fr) minmax(88px, .55fr) auto;
  align-items: center;
  gap: 12px;
}

.tone-danger { --tone: var(--admin-danger); }
.tone-warning { --tone: var(--admin-warning); }
.tone-success { --tone: var(--admin-success); }
.tone-neutral { --tone: var(--admin-muted); }

.health-state,
.health-fact,
.health-range,
.health-update {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
}

.health-state span:last-child,
.health-fact,
.health-range,
.health-update { display: grid; gap: 2px; }

.health-icon {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  background: var(--tone);
  color: var(--admin-on-tone);
}

.health-strip small { color: var(--admin-muted); font-size: 12px; }
.health-strip strong { color: var(--admin-text); font-size: 16px; }
.health-fact strong { font-size: 22px; line-height: 1; }
.health-update span { color: var(--admin-muted); font-size: 13px; }
.health-range > span { display: inline-flex; gap: 4px; }
.health-range button { min-height: 28px; border: 1px solid var(--admin-line); border-radius: 8px; padding: 0 8px; background: var(--admin-surface); color: var(--admin-muted); font-size: 12px; font-weight: 700; }
.health-range button.active { border-color: var(--admin-accent); background: var(--admin-tint); color: var(--admin-accent); }
.health-range button:focus-visible { outline: 3px solid rgba(8, 122, 109, .18); outline-offset: 1px; }

.health-refresh {
  min-height: 40px;
  border: 0;
  border-radius: 11px;
  padding: 0 14px;
  background: var(--tone);
  color: var(--admin-on-tone);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  font-weight: 700;
}

.health-error { grid-column: 1 / -1; margin: 0; color: var(--admin-danger); }
@media (max-width: 760px) {
  .health-strip { grid-template-columns: 1fr 1fr; }
  .health-state { grid-column: 1 / -1; }
  .health-update { order: 4; }
  .health-refresh { order: 5; width: 100%; }
  .health-error { order: 6; }
}
</style>
