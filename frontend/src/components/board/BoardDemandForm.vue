<script setup>
import { reactive, ref, watch } from 'vue'
import AppIcon from '../AppIcon.vue'
import { parseBudget } from '../../board/state'
const props = defineProps({ initial: Object, busy: Boolean, searching: Boolean, locked: Boolean, shortcuts: Boolean, action: { type: String, default: '查找方案' } })
const emit = defineEmits(['submit', 'edit'])
const form = reactive({ budget: props.initial?.budgetCents != null ? (props.initial.budgetCents / 100).toFixed(2) : '', purpose: props.initial?.purpose || 'ACTION', preference: props.initial?.preference || 'UNSURE', recommendationType: props.initial?.recommendationType || 'BOTH', shoeValue: props.initial?.shoeSize?.value || '', shoeSystem: props.initial?.shoeSize?.system || 'CN' })
const errors = reactive({ budget: '', shoe: '' })
const optional = ref(null)
watch(() => form.budget, () => { errors.budget = '' })
watch(() => form.shoeValue, () => { errors.shoe = '' })
// Invalidate the request at edit time, including incomplete budgets and optional shoe sizes.
watch(form, () => emit('edit'), { flush: 'sync' })
function submit() {
  if (props.busy || props.locked) return
  errors.budget = ''; errors.shoe = ''
  let budgetCents
  try { budgetCents = parseBudget(form.budget) } catch (e) { errors.budget = e.message }
  const shoe = form.shoeValue === '' ? null : Number(form.shoeValue)
  if (shoe !== null && (!Number.isFinite(shoe) || shoe <= 0 || shoe > 100)) errors.shoe = '请填写有效鞋码（大于0且不超过100）'
  if (errors.budget || errors.shoe) { if (errors.shoe && optional.value) optional.value.open = true; return }
  emit('submit', { budgetCents, purpose: form.purpose, preference: form.preference, recommendationType: form.recommendationType, shoeSize: shoe === null ? null : { value: shoe, system: form.shoeSystem } })
}
</script>
<template>
  <form class="board-form" @submit.prevent="submit">
    <div v-if="shortcuts" class="board-presets" role="group" aria-label="预算快捷选择">
      <button v-for="amount in [500, 800, 1200]" :key="amount" type="button" :disabled="locked"
        :aria-pressed="Number(form.budget) === amount" @click="form.budget = String(amount)">¥{{ amount }}</button>
    </div>
    <label>人民币预算（元）<input :disabled="locked" v-model="form.budget" inputmode="decimal" aria-describedby="budget-help budget-error" :aria-invalid="!!errors.budget" placeholder="例如 600.00" /><small id="budget-help">金额大于 0，最多两位小数。</small><span v-if="errors.budget" id="budget-error" role="alert">{{ errors.budget }}</span></label>
    <label>主要用途<select :disabled="locked" v-model="form.purpose"><option value="ACTION">基础动作练习</option><option value="CRUISE">日常滑行</option><option value="BALANCED">两者兼顾</option></select></label>
    <label>偏好<select :disabled="locked" v-model="form.preference"><option value="EASY_START">容易上手</option><option value="COMFORT">滑行舒适</option><option value="VALUE">价格实惠</option><option value="UNSURE">不确定</option></select></label>
    <label>推荐类型<select :disabled="locked" v-model="form.recommendationType"><option value="BOTH">都可以</option><option value="COMPLETE">成品整板</option><option value="ASSEMBLY">自己组装</option></select></label>
    <button class="btn-primary" :disabled="busy || locked" :aria-busy="searching">
      <span v-if="searching" class="gear-spinner" aria-hidden="true" />
      <AppIcon v-else-if="shortcuts" name="search" :size="17" />
      {{ searching ? '查找中…' : busy && !shortcuts ? '计算中…' : action }}
    </button>
    <details ref="optional" class="board-optional"><summary>补充信息（选填）</summary>
    <label>鞋码（选填）<input :disabled="locked" v-model="form.shoeValue" inputmode="decimal" aria-describedby="shoe-help shoe-error" :aria-invalid="!!errors.shoe" placeholder="仅记录，不参与排序" /><small id="shoe-help">仅记录鞋码，不参与尺寸推断或排序。</small><span v-if="errors.shoe" id="shoe-error" role="alert">{{ errors.shoe }}</span></label>
    <label>尺码体系<select :disabled="locked" v-model="form.shoeSystem"><option>CN</option><option>EU</option><option>US</option><option>UK</option></select></label>
    </details>
    <p v-if="!shortcuts" class="muted">只看双翘滑板，不必花完预算。</p>
  </form>
</template>
