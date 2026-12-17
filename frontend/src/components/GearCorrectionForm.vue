<script setup>
import { computed, reactive, ref } from 'vue'
import { api } from '../api'
import { getToken } from '../utils/auth'

const props = defineProps({ equipmentId:Number, name:String, returnTo:{type:String,required:true} })
const open = ref(false), sending = ref(false), failure = ref(''), submitted = ref(false)
const kind = computed(() => props.equipmentId ? 'CORRECTION' : 'NEW_MODEL')
const form = reactive({ title:'', details:'', sourceUrl:'', observedDate:'' })
const signedIn = computed(() => !!getToken())
async function submit() {
  if (sending.value || submitted.value || !signedIn.value) return
  failure.value = ''
  const title = props.equipmentId ? `${props.name} · 资料纠错`.slice(0, 100) : form.title.trim()
  if (!title || !form.details.trim() || !form.observedDate) {
    failure.value = '请写清型号、需要修改的地方和核对日期。'; return
  }
  try {
    const source = new URL(form.sourceUrl)
    if (source.protocol !== 'https:' || source.username || source.password) throw new Error()
  } catch { failure.value = '请填写可核对的 HTTPS 来源链接。'; return }
  sending.value = true
  try {
    await api.submitGearUpdate({
      kind:kind.value, title, details:form.details.trim(), sourceUrl:form.sourceUrl.trim(),
      observedDate:form.observedDate, ...(props.equipmentId && {targetEquipmentId:props.equipmentId})
    })
    submitted.value = true
  } catch (error) { failure.value = error?.message || '没有提交成功，原输入已保留。' }
  finally { sending.value = false }
}
</script>

<template>
  <section class="gear-correction">
    <div v-if="submitted">
      <p role="status">线索已提交，管理员核对后才会更新装备资料。</p>
      <RouterLink :to="{path:'/profile',query:{tab:'content',view:'equipment'},hash:'#gear-review-history'}" class="gear-correction-link">查看我的提交</RouterLink>
    </div>
    <RouterLink v-else-if="!signedIn" :to="{path:'/login',query:{returnTo}}" class="gear-correction-link">
      {{ equipmentId ? '登录后纠错' : '登录后补充新款' }}
    </RouterLink>
    <template v-else>
      <button type="button" :aria-expanded="open" :disabled="sending" @click="open = !open">
        {{ open ? '收起' : equipmentId ? '装备信息有误？' : '补充一款装备' }}
      </button>
      <form v-if="open" class="gear-correction-fields" @submit.prevent="submit">
        <p class="muted">请附品牌规格页、产品页等可核对的来源。未经审核不会公开。</p>
        <label v-if="!equipmentId">品牌和型号 <input v-model="form.title" maxlength="100" required></label>
        <label>{{ equipmentId ? '哪里需要修改？' : '规格和补充说明' }}
          <textarea v-model="form.details" rows="3" maxlength="2000" required />
        </label>
        <div class="gear-evidence-row">
          <label>来源链接 <input v-model="form.sourceUrl" type="url" placeholder="https://" maxlength="512" required></label>
          <label>核对日期 <input v-model="form.observedDate" type="date" required></label>
        </div>
        <p v-if="failure" role="alert">{{ failure }}</p>
        <button type="submit" class="btn-primary" :disabled="sending">{{ sending ? '提交中…' : '提交待审' }}</button>
      </form>
    </template>
  </section>
</template>

<style scoped>
.gear-correction{padding-top:12px;border-top:1px solid var(--lg-border);min-width:0}
.gear-correction button,.gear-correction-link{min-height:44px}
.gear-correction-link{display:inline-flex;align-items:center}
.gear-correction-fields{display:grid;gap:12px;padding:12px 0;max-width:680px}
.gear-correction-fields p{margin:0}
.gear-correction-fields label{display:grid;gap:6px;min-width:0;margin:0}
.gear-correction-fields :is(input,textarea){width:100%;min-height:44px}
.gear-correction-fields button{justify-self:start}
.gear-evidence-row{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:10px}
@media(max-width:550px){.gear-evidence-row{grid-template-columns:minmax(0,1fr)}}
</style>
