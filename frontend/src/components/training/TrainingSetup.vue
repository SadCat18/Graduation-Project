<script setup>
import { computed, watch } from 'vue'
import { chinaDate, label } from '../../training/display'
import { draftPayload, newTrainingDraft } from '../../training/setupDraft'
const props = defineProps({ templates: Array, disabled: Boolean })
const form = defineModel({ type: Object, default: newTrainingDraft })
const emit = defineEmits(['preview','change','template'])
const selected = computed(() => props.templates?.find(item => `${item.id}@${item.version}` === form.value.template))
const payload = computed(() => draftPayload(form.value, props.templates))
watch(() => form.value.template, () => emit('template', selected.value))
watch(() => JSON.stringify(form.value), () => emit('change'), { flush: 'sync' })
function submit() { if (!props.disabled && payload.value) emit('preview', payload.value) }
</script>
<template>
  <form class="training-form setup-form" @submit.prevent="submit">
    <fieldset :disabled="disabled" class="setup-fieldset">
      <label>训练模板<select v-model="form.template" required><option value="">请选择训练模板</option><option v-for="item in templates" :key="`${item.id}-${item.version}`" :value="`${item.id}@${item.version}`">{{ item.title }} · 版本 {{ item.version }}</option></select></label>
      <label>我的训练目标<input v-model="form.goal" required minlength="1" maxlength="100" placeholder="例如：先练稳平地脚刹" /></label>
      <label>当前水平（用户自评）<select v-model="form.selfLevel" required><option value="">请选择自评水平</option><option v-for="level in ['BEGINNER','FOUNDATION','INTERMEDIATE']" :key="level" :value="level">{{ label(level) }}</option></select></label>
      <label>单次可用分钟<input v-model.number="form.sessionMinutes" type="number" min="5" max="120" step="1" required /></label>
      <label>计划开始日期（中国日期）<input v-model="form.startDate" type="date" :min="chinaDate()" required /></label>
      <fieldset class="training-days"><legend>每周可以练习哪几天？</legend><label v-for="(day,index) in ['一','二','三','四','五','六','日']" :key="index"><input v-model="form.trainingDays" type="checkbox" :value="index+1" />周{{ day }}</label></fieldset>
      <p class="setup-hint">至少选一天。预览只展示排期，不会建立计划或发送给 AI。</p>
      <button class="btn-primary" :disabled="!payload">预览训练安排</button>
    </fieldset>
  </form>
</template>
<style scoped>
.setup-form{display:block}
.setup-fieldset{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 14px;border:0;padding:0;margin:0;min-width:0}
.setup-fieldset>label{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin:0;font-size:14px;font-weight:650}
.setup-fieldset :is(input,select){height:44px}
.setup-fieldset .training-days{padding:8px;grid-column:1/-1}
.setup-fieldset .training-days label{font-weight:500}
.setup-fieldset .training-days input{height:16px}
.setup-fieldset>p,.setup-fieldset>button{grid-column:1/-1;margin:0}
.setup-fieldset>button{justify-self:start;min-height:44px}
.setup-hint{font-size:13px;color:var(--lg-muted,#50665d);line-height:20px}
@media(max-width:560px){.setup-fieldset{grid-template-columns:minmax(0,1fr)}}
</style>
