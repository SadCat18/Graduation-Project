<script setup>
import { computed } from 'vue'
import { estimateNotes, referenceBudgetLowerBound } from '../../board/presentation'
import BoardChecks from './BoardChecks.vue'
import { isReference, money, optionLabel, priceLabel, publicSourceTitle, reasonLabel, referenceNotice, safeSource, sourceDate } from '../../board/state'
const props = defineProps({ evaluation: { type: Object, required: true }, sources: { type: Boolean, default: true }, budgetCents: Number, compact: Boolean, showBudget: Boolean, sharedNotice: Boolean })
const referenceExcess = computed(() => referenceBudgetLowerBound(props.evaluation, props.budgetCents))
// A price-conflict response can replace the total without refreshing its delta.
// Use the actual submitted budget in that case, never derive a balance from a partial quote.
const difference = computed(() => {
  const { totalCents, budgetDeltaCents } = props.evaluation
  if (!Number.isSafeInteger(totalCents) || totalCents < 0 || !Number.isSafeInteger(budgetDeltaCents)) return null
  return Number.isSafeInteger(props.budgetCents) && props.budgetCents > 0 ? props.budgetCents - totalCents : budgetDeltaCents
})
const emptyStudioSubtotal = computed(() => {
  const ev = props.evaluation
  return ev.demand?.pricingPolicy === 'KNOWN_PACKAGES' && ev.totalCents == null &&
    !(Number.isSafeInteger(ev.knownSubtotalCents) && ev.knownSubtotalCents > 0) &&
    !ev.items?.some(item => Number.isSafeInteger(item.lineTotalCents))
})
const notes = computed(() => estimateNotes(props.evaluation))
const origins = computed(() => props.sources
  ? (props.evaluation.items || []).flatMap(item => [...(item.sources || []), ...(item.quoteSources || [])])
  : [])
</script>
<template>
  <div class="board-pricing">
    <div :class="{ 'gear-figures': showBudget }">
      <p><strong v-if="emptyStudioSubtotal">暂无可核报价</strong><strong v-else><span>{{ priceLabel(evaluation) }}</span> {{ money(evaluation.totalCents == null ? evaluation.knownSubtotalCents : evaluation.totalCents) }}</strong></p>
      <p v-if="showBudget && difference != null" :class="{ 'gear-over': difference < 0 }">
        <strong><span>{{ isReference(evaluation) ? '参考' : '' }}{{ difference >= 0 ? '预算剩余' : '超出预算' }}</span> {{ money(Math.abs(difference)) }}</strong>
      </p>
    </div>
    <p v-if="evaluation.totalCents == null">完整总价未知；资料不足，不能判断完整预算。</p>
    <p v-if="referenceExcess != null" class="board-error" role="status">按当前参考明细，已知部分至少超预算{{ (referenceExcess / 100).toFixed(2) }}元</p>
    <component :is="compact ? 'details' : 'div'" v-if="sources && (evaluation.missing?.length || evaluation.checks?.length)" class="gear-evidence">
      <summary v-if="compact">{{ evaluation.missing?.length ? `${evaluation.missing.length} 项待补 · ` : '' }}查看检查依据</summary>
      <p v-for="(missing,i) in evaluation.missing || []" :key="`missing-${i}`">资料缺口：{{ reasonLabel(missing, isReference(evaluation)) }}</p>
      <BoardChecks v-if="evaluation.checks?.length" :checks="evaluation.checks" />
    </component>
    <template v-if="isReference(evaluation)">
      <p v-if="!sharedNotice" class="muted gear-price-note">{{ referenceNotice }}</p>
      <details v-if="notes.length || origins.length" class="gear-price-info">
        <summary>{{ origins.length ? '查看配件来源' : '估价说明' }}</summary>
        <ul v-if="notes.length" class="gear-notes">
          <li v-for="(note,i) in notes" :key="i"><b v-if="note.scope">{{ note.scope }}：</b>{{ note.text }}</li>
        </ul>
        <div v-for="(source,i) in origins" :key="i" class="board-source">
          <a v-if="safeSource(source.url)" :href="safeSource(source.url)" target="_blank" rel="noopener noreferrer">{{ publicSourceTitle(source.title, '查看来源') }}</a><span v-else>{{ publicSourceTitle(source.title, '未提供来源链接') }}</span>
          <span> · 采集 {{ sourceDate(source) }} · {{ optionLabel(source.verificationStatus) || '待核实' }}</span>
        </div>
      </details>
    </template>
  </div>
</template>
