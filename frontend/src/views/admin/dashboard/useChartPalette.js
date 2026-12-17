import { computed, inject, ref } from 'vue'

export function useChartPalette() {
  const mode = inject('appColorMode', ref('light'))
  return computed(() => mode.value === 'dark' ? {
    text: '#f4f4f5', muted: '#bfc3ca', grid: '#4a4f59', surface: '#191b1f',
    tooltip: '#272a30', tooltipText: '#f4f4f5', onMark: '#101113',
    series: ['#96c4aa', '#91beff', '#ffc68c', '#dbc0ff', '#e5d290', '#bfc3ca']
  } : {
    text: '#172420', muted: '#4b6056', grid: '#ccd8cd', surface: '#fff',
    tooltip: '#17362e', tooltipText: '#eff5eb', onMark: '#fff',
    series: ['#0e6b58', '#245eaa', '#aa4d12', '#7444a8', '#28693e', '#526358']
  })
}
