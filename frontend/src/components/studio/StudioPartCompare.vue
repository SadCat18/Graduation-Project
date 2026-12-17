<script setup>
import { computed } from 'vue'
import AppIcon from '../AppIcon.vue'
import { specValue } from '../../board/presentation'
import { safeSource } from '../../board/state'

const props = defineProps({
  category: { type: String, required: true },
  categoryLabel: { type: String, required: true },
  current: Object,
  candidate: Object,
  deck: Object
})

const dataKeys = {
  DECK: [['widthInch', '板宽', '″'], ['lengthInch', '板长', '″'], ['wheelbaseInch', '轴距', '″'], ['shape', '板型']],
  TRUCK: [['sizeCode', '型号'], ['axleWidthInch', '轴宽', '″'], ['heightMm', '桥高', ' mm'], ['deckMinInch', '厂家建议板宽下限', '″'], ['deckMaxInch', '厂家建议板宽上限', '″']],
  WHEEL: [['diameterMm', '轮径', ' mm'], ['hardnessValue', '硬度数值'], ['hardnessScale', '硬度体系'], ['widthMm', '轮宽', ' mm'], ['contactPatchMm', '接地面', ' mm']],
  BEARING: [['standard', '轴承标准'], ['innerDiameterMm', '内径', ' mm'], ['outerDiameterMm', '外径', ' mm'], ['widthMm', '厚度', ' mm']],
  GRIP: [['widthInch', '宽', '″'], ['lengthInch', '长', '″'], ['widthMm', '宽', ' mm'], ['lengthMm', '长', ' mm']],
  HARDWARE: [['lengthMm', '螺丝长度', ' mm'], ['headType', '螺丝头型'], ['nutsIncluded', '含螺母']],
  RISER: [['heightMm', '垫片厚度', ' mm'], ['thicknessMm', '垫片厚度', ' mm'], ['shape', '垫片形状']]
}
const sides = computed(() => [props.current, props.candidate].filter(Boolean))
const valueAt = (part, key) => part?.specs?.[key]?.value ?? part?.specs?.[key]
function known(value) {
  return typeof value === 'number' ? Number.isFinite(value)
    : typeof value === 'string' ? Boolean(value.trim()) && !['UNKNOWN', 'N/A'].includes(value.trim().toUpperCase())
      : typeof value === 'boolean'
}
function format(value, unit = '') {
  if (!known(value)) return '待核'
  return specValue(value) + unit
}
function inches(value) {
  if (!known(value) || typeof value === 'boolean' || !/^\d+(\.\d+)?$/.test(String(value))) return null
  const number = Number(value)
  return number > 0 && number < 30 ? number : null
}
function axleOffset(part) {
  const deck = inches(valueAt(props.deck, 'widthInch') ?? valueAt(props.deck, 'deckWidthInch'))
  const axle = inches(valueAt(part, 'axleWidthInch'))
  if (deck == null || axle == null) return null
  const offset = Math.round((axle - deck) * 25.4 / 2 * 100) / 100
  if (Math.abs(offset) < .005) return '同宽'
  return '每侧 ' + (offset > 0 ? '+' : '−') + Math.abs(offset).toFixed(2) + ' mm'
}
const rows = computed(() => {
  const records = []
  for (const [key, label, unit] of dataKeys[props.category] || []) {
    if (records.some(row => row.label === label)) continue
    const values = sides.value.map(part => valueAt(part, key))
    if (values.some(known)) records.push({ label, values: values.map(value => format(value, unit)) })
  }
  if (props.category === 'TRUCK') {
    const values = sides.value.map(axleOffset)
    if (values.some(Boolean)) records.push({ label: '轴端相对板边', values: values.map(value => value || '待核') })
  }
  return records
})
const showAxleNote = computed(() => rows.value.some(row => row.label === '轴端相对板边'))
const sourceLinks = computed(() => {
  const unique = new Map()
  for (const part of sides.value) {
    for (const source of part.sources || []) {
      const href = safeSource(source?.url || source?.href)
      if (href && !unique.has(href)) unique.set(href, source?.title || source?.label || '规格来源')
    }
  }
  return [...unique].map(([href, label]) => ({ href, label }))
})
const partLabel = part => part?.label || props.categoryLabel
</script>

<template>
  <section class="studio-compare" data-testid="studio-compare" aria-labelledby="studio-compare-title" tabindex="-1">
    <header>
      <h3 id="studio-compare-title">{{ sides.length === 2 ? '规格对照' : categoryLabel + '规格' }}</h3>
      <span v-if="sides.length === 2" class="studio-compare-tag">同类比较</span>
    </header>
    <p v-if="!sides.length" class="studio-compare-note">选中一个候选，即可查看具体规格。</p>
    <template v-else-if="rows.length">
      <table>
        <thead>
          <tr>
            <th scope="col">参数</th>
            <th v-for="(part, i) in sides" :key="part.key" scope="col"
              :aria-label="partLabel(part)">{{ i === 0 && current ? '当前' : '候选' }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.label">
            <th scope="row">{{ row.label }}</th>
            <td v-for="(value, i) in row.values" :key="i">{{ value }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="showAxleNote" class="studio-compare-note">按居中安装比较轴端，并非轮子外缘。厂家适配区间是建议，不能据此断言装不上。</p>
    </template>
    <p v-else class="studio-compare-note">这件配件还没有可核实的对照参数。</p>
    <ul v-if="sourceLinks.length" class="studio-spec-sources" aria-label="规格来源">
      <li v-for="source in sourceLinks" :key="source.href">
        <a :href="source.href" target="_blank" rel="noopener noreferrer">
          {{ source.label }} <AppIcon name="arrow-right" :size="13" />
          <span class="studio-source-suffix">（在新标签页打开）</span>
        </a>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.studio-compare { padding: 12px; margin-top: 12px; border: 1px solid var(--lg-border); border-radius: 12px; background: var(--lg-soft); }
.studio-compare:focus-visible { outline: 2px solid var(--lg-focus); outline-offset: 2px; }
.studio-compare header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.studio-compare h3 { margin: 0; font-size: 14px; line-height: 1.4; }
.studio-compare-tag { padding: 2px 6px; border-radius: 6px; color: var(--lg-accent); background: var(--lg-surface); font-size: 11px; white-space: nowrap; }
.studio-compare table { width: 100%; margin-top: 5px; border-collapse: collapse; font-size: 13px; line-height: 1.45; }
.studio-compare th { font-weight: 540; }
.studio-compare th,.studio-compare td { padding: 6px 3px; border-bottom: 1px solid var(--lg-border); }
.studio-compare th:first-child { padding-left: 0; color: var(--lg-muted); text-align: start; }
.studio-compare td,.studio-compare th:not(:first-child) { text-align: end; font-variant-numeric: tabular-nums; }
.studio-compare td { font-weight: 650; overflow-wrap: anywhere; }
.studio-compare td:nth-child(3) { color: var(--lg-accent); }
.studio-compare-note { margin: 7px 0 0; color: var(--lg-muted); font-size: 12px; line-height: 1.55; }
.studio-spec-sources { margin: 5px 0 0; padding: 0; list-style: none; }
.studio-spec-sources a { display: inline-flex; align-items: center; gap: 3px; min-height: 32px; color: var(--lg-accent); font-size: 12px; text-decoration: underline; text-underline-offset: 3px; }
.studio-spec-sources svg { flex: none; }
.studio-source-suffix { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; white-space: nowrap; }
@media (pointer: coarse) { .studio-spec-sources a { min-height: 44px; } }
</style>
