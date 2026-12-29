<script setup>
import { computed, ref } from 'vue'
import AppIcon from '../AppIcon.vue'
import ContentSkeleton from '../ContentSkeleton.vue'
import { boardVariantTitle } from '../../board/presentation'
import { money, parseBudget, priceLabel } from '../../board/state'

const props = defineProps({
  demand: { type: Object, required: true },
  lockedNames: { type: Array, required: true },
  results: { type: Array, required: true },
  meta: Object,
  state: String,
  error: String,
  loading: Boolean,
  applying: Boolean
})
const emit = defineEmits(['recommend', 'apply'])
const purpose = ref(props.demand.purpose || 'BALANCED')
const surface = ref(props.demand.surface || 'MIXED')
const budget = ref(props.demand.budgetCents == null ? '' : String(props.demand.budgetCents / 100))
const budgetError = ref('')
const justChanged = ref(false)
const isBusy = computed(() => props.loading || props.applying)
const labels = {
  BUDGET_INSUFFICIENT: '没有预算内的完整搭配。',
  NO_MATCH: '暂无符合当前条件的搭配。',
  INSUFFICIENT_DATA: '以下搭配有待确认的配件。'
}
function suggest() {
  budgetError.value = ''
  let budgetCents = null
  if (budget.value.trim()) {
    try { budgetCents = parseBudget(budget.value) }
    catch (error) { budgetError.value = error.message; return }
    if (budgetCents > 1_000_000_000_000) { budgetError.value = '这个金额超出可核算范围，请缩小预算。'; return }
  }
  justChanged.value = false
  emit('recommend', { purpose: purpose.value, surface: surface.value, budgetCents })
}
function selectionLabel(result, index) {
  if (result.evaluation?.items?.length) return boardVariantTitle(result.evaluation, index)
  return '搭配 ' + (index + 1)
}
function costLabel(result) {
  const value = result.evaluation
  const unconfirmed = result.tentative || result.budgetStatus === 'UNCONFIRMED'
  if (value?.priceComplete === true && Number.isSafeInteger(value.totalCents)) {
    const base = priceLabel(value) + ' ' + money(value.totalCents)
    if (Number.isSafeInteger(value.budgetDeltaCents)) {
      return base + ' · ' + (value.budgetDeltaCents >= 0 ? '预算剩余 ' : '超出预算 ') + money(Math.abs(value.budgetDeltaCents))
    }
    return base
  }
  if (value?.items?.some(item => Number.isSafeInteger(item.lineTotalCents)) && Number.isSafeInteger(value?.knownSubtotalCents)) {
    return priceLabel(value) + ' ' + money(value.knownSubtotalCents) + (unconfirmed ? '（完整总价与预算待确认）' : '（另有未计价件）')
  }
  return unconfirmed ? '暂无总价 · 预算待确认' : '暂无总价'
}
const minimumEval = computed(() => {
  const plan = props.meta?.minimumFeasiblePlan
  if (!plan) return null
  return plan.evaluation || plan
})
const minimumPriceText = computed(() => {
  const ev = minimumEval.value
  if (!ev || ev.priceComplete !== true || !Number.isSafeInteger(ev.totalCents)) return ''
  return `${priceLabel(ev)} ${money(ev.totalCents)}`
})
</script>

<template>
  <form class="studio-guide-form" @submit.prevent="suggest">
    <div class="studio-guide-fields">
      <label>主要用途
        <select v-model="purpose" :disabled="isBusy" @change="justChanged = true">
          <option value="BALANCED">动作和滑行兼顾</option>
          <option value="ACTION">街式动作练习</option>
          <option value="CRUISE">日常滑行代步</option>
        </select>
      </label>
      <label>常滑路面
        <select v-model="surface" :disabled="isBusy" @change="justChanged = true">
          <option value="MIXED">路面不固定</option>
          <option value="SMOOTH">平整地面</option>
          <option value="ROUGH">粗糙地面</option>
        </select>
      </label>
      <label class="studio-budget-field">预算（元，可不填）
        <input v-model.trim="budget" type="text" inputmode="decimal" maxlength="15" autocomplete="off" placeholder="例如 800"
          :disabled="isBusy" :aria-invalid="Boolean(budgetError)" :aria-describedby="budgetError ? 'studio-budget-error' : undefined"
          @input="justChanged = true; budgetError = ''" />
      </label>
    </div>
    <p v-if="budgetError" id="studio-budget-error" class="studio-guide-error" role="alert">{{ budgetError }}</p>
    <p v-if="lockedNames.length" class="studio-guided-locks">已锁定：{{ lockedNames.join('、') }}</p>
    <button class="studio-button studio-primary" data-testid="studio-guide-submit" type="submit" :disabled="isBusy">
      {{ loading ? '搭配中…' : '查看推荐搭配' }} <AppIcon name="arrow-right" :size="15" />
    </button>

    <ContentSkeleton v-if="loading" label="正在匹配搭配" :count="2" />
    <template v-else-if="!justChanged">
      <p v-if="error" class="studio-guide-error" role="alert">{{ error }}</p>
      <p v-else-if="labels[state]" class="studio-guide-state" role="status">{{ labels[state] }}</p>
      <p v-if="minimumPriceText" class="studio-guide-state" data-testid="studio-guide-minimum" role="status">
        本次搜索内最低可行方案：{{ minimumPriceText }}<template v-if="meta?.shortfallCents > 0">（超出预算 {{ money(meta.shortfallCents) }}）</template>
      </p>
      <p v-if="meta?.searchTruncated" class="studio-guide-state" data-testid="studio-guide-truncated" role="status">
        仅展示本次搜索范围内的结果，未遍历全目录，不代表全市场最低价或无货。
      </p>
      <ul v-if="results.length" class="studio-guide-results" aria-label="推荐搭配">
        <li v-for="(result, i) in results" :key="JSON.stringify(result.selection)">
          <div><strong>{{ selectionLabel(result, i) }}</strong><span>{{ costLabel(result) }}</span></div>
          <button class="studio-button" data-testid="studio-guide-apply" type="button" :disabled="isBusy" @click="emit('apply', result)">
            {{ applying ? '正在加载…' : '试装这一套' }}
          </button>
        </li>
      </ul>
    </template>
    <p v-else-if="results.length" class="studio-guide-state">条件已修改，重新查看推荐后再试装。</p>
  </form>
</template>

<style scoped>
.studio-guide-form { display: grid; gap: 13px; }
.studio-guide-form p { margin: 0; font-size: 14px; line-height: 1.55; color: var(--lg-muted); }
.studio-guide-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.studio-budget-field { grid-column: 1 / -1; }
.studio-guide-fields label { display: grid; gap: 5px; color: var(--lg-text); font-size: 13px; font-weight: 650; }
.studio-guide-fields :is(input,select) {
  width: 100%; min-width: 0; min-height: 44px; padding: 7px 10px;
  border-radius: 10px; border: 1px solid var(--lg-input-border); background: var(--lg-surface);
  color: var(--lg-text); font: inherit; font-size: 16px;
}
.studio-guide-form > button { justify-self: start; }
.studio-guide-form .studio-guide-error { color: var(--lg-text); border-inline-start: 3px solid var(--lg-accent); padding-inline-start: 9px; }
.studio-guided-locks { padding: 8px 10px; border-radius: 9px; background: var(--lg-soft); }
.studio-guide-results { display: grid; gap: 7px; margin: 0; padding: 0; list-style: none; }
.studio-guide-results li {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 10px; color: var(--lg-text); border: 1px solid var(--lg-border); border-radius: 10px;
}
.studio-guide-results li > div { min-width: 0; overflow-wrap: anywhere; }
.studio-guide-results span { display: block; color: var(--lg-muted); font-size: 12px; }
.studio-guide-results button { flex: none; }
@media (max-width: 365px) { .studio-guide-fields { grid-template-columns: minmax(0, 1fr); } }
</style>
