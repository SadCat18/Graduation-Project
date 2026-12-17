import { computed, inject, ref } from 'vue'

export function useChartPalette() {
  const mode = inject('appColorMode', ref('light'))
  return computed(() => mode.value === 'dark' ? {
    text: '#eff5eb', muted: '#b3c6b6', grid: '#496354', surface: '#1b2722',
    tooltip: '#dceadd', tooltipText: '#172420', onMark: '#132219',
    series: ['#80d9bf', '#91beff', '#ffc68c', '#dbc0ff', '#cce785', '#bfd2c4']
  } : {
    text: '#172420', muted: '#4b6056', grid: '#ccd8cd', surface: '#fff',
    tooltip: '#17362e', tooltipText: '#eff5eb', onMark: '#fff',
    series: ['#0e6b58', '#245eaa', '#aa4d12', '#7444a8', '#28693e', '#526358']
  })
}
