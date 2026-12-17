<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AdminEmptyState from './AdminEmptyState.vue'
import echarts from './echarts'
import { useChartPalette } from './useChartPalette'

const props = defineProps({
  conversion: { type: Object, default: () => ({}) },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' }
})

defineEmits(['refresh'])

const chartEl = ref(null)
const palette = useChartPalette()
let chart = null
let chartElement = null
let resizeObserver = null
const views = computed(() => Number(props.conversion?.views || 0))
const signs = computed(() => Number(props.conversion?.signs || 0))
const rate = computed(() => Number(props.conversion?.rate || 0))
const hasData = computed(() => views.value > 0 || signs.value > 0)

function disposeChart() {
  resizeObserver?.disconnect()
  resizeObserver = null
  chart?.dispose()
  chart = null
  chartElement = null
}

function renderChart() {
  if (chartEl.value !== chartElement) {
    disposeChart()
    chartElement = chartEl.value
    if (chartElement) {
      chart = echarts.init(chartElement)
      if (typeof ResizeObserver !== 'undefined') {
        const instance = chart
        resizeObserver = new ResizeObserver(() => { if (chart === instance) instance.resize() })
        resizeObserver.observe(chartElement)
      }
    }
  }
  if (!chartEl.value || !hasData.value) return
  const theme = palette.value
  chart.setOption({
    animationDuration: 360,
    color: theme.series,
    tooltip: { renderMode: 'richText', trigger: 'item', formatter: '{b}\n{c}', backgroundColor: theme.tooltip, borderWidth: 0, textStyle: { color: theme.tooltipText } },
    series: [{
      type: 'funnel',
      left: '8%', top: 8, bottom: 6, width: '84%', minSize: '44%', maxSize: '100%',
      sort: 'descending', gap: 5,
      label: { show: true, position: 'inside', color: theme.onMark, fontWeight: 700, formatter: '{b}  {c}' },
      labelLine: { show: false },
      itemStyle: { borderColor: theme.surface, borderWidth: 2, borderRadius: 5 },
      data: [{ name: '活动浏览', value: views.value }, { name: '完成报名', value: signs.value }]
    }]
  }, true)
}

watch([chartEl, palette, () => props.conversion, () => props.loading, () => props.error], renderChart, { deep: true, flush: 'post' })
onBeforeUnmount(disposeChart)
</script>

<template>
  <section class="dashboard-card funnel-panel" aria-labelledby="funnel-title">
    <header class="dashboard-section-head"><div><span class="dashboard-kicker">活动转化</span><h2 id="funnel-title">浏览到报名</h2></div><strong>{{ loading || error ? '—' : rate + '%' }}</strong></header>
    <div v-if="loading" class="funnel-loading" role="status">正在加载转化数据</div>
    <AdminEmptyState v-else-if="error" icon="x" title="转化加载失败" :description="error" action-label="重新加载" @action="$emit('refresh')" />
    <AdminEmptyState v-else-if="!hasData" icon="activities" title="暂无转化数据" description="当前尚未记录活动浏览或报名。" action-label="刷新数据" @action="$emit('refresh')" />
    <div v-else ref="chartEl" class="funnel-chart" role="img" tabindex="0" :aria-label="`活动浏览 ${views}，报名 ${signs}，转化率 ${rate}%`"></div>
    <div v-if="!loading && !error" class="funnel-summary"><span><i class="is-view"></i>浏览 <strong>{{ views }}</strong></span><span><i class="is-sign"></i>报名 <strong>{{ signs }}</strong></span></div>
  </section>
</template>

<style scoped>
.dashboard-card { height: 100%; border: 1px solid var(--admin-line); border-radius: 14px; padding: 14px; background: var(--admin-surface); }
.dashboard-section-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 6px; }
.dashboard-kicker { display: inline-flex; margin-bottom: 5px; border-radius: 999px; padding: 3px 8px; background: var(--admin-warning-bg); color: var(--admin-warning); font-size: 12px; font-weight: 800; }
.dashboard-section-head h2 { margin: 0; color: var(--admin-text); font-size: 17px; }
.dashboard-section-head > strong { color: var(--admin-accent); font-size: 28px; line-height: 1; }
.funnel-chart { width: 100%; height: 230px; outline: none; }
.funnel-chart:focus-visible { border-radius: 10px; box-shadow: 0 0 0 3px rgba(8, 122, 109, .16); }
.funnel-summary { display: flex; justify-content: center; gap: 16px; color: var(--admin-muted); font-size: 12px; }
.funnel-summary span { display: inline-flex; align-items: center; gap: 5px; }
.funnel-summary i { width: 8px; height: 8px; border-radius: 50%; }.is-view { background: var(--admin-accent); }.is-sign { background: var(--admin-warning); }
.funnel-summary strong { color: var(--admin-text); }
.funnel-loading { min-height: 220px; display: grid; place-content: center; color: var(--admin-muted); font-size: 12px; }
@media (max-width: 760px) { .funnel-chart { min-height: 220px; } }
</style>
