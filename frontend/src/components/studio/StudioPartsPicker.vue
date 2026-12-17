<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { boardApi } from '../../api/board'
import AppIcon from '../AppIcon.vue'
import StudioCatalogCard from './StudioCatalogCard.vue'
import {studioCatalogCards,studioCategory,studioCategoryLabels,studioDemoCards,studioDimensions,studioKey} from '../../studio/catalog'

const props=defineProps({
  category:String, selectedKey:String, locked:Boolean,
  demoCandidates:{type:Array,default:()=>[]}, initialVariant:String,
  actionLabel:{type:String,default:'加入组装'}, browse:Boolean, compact:Boolean, assemblyOnly:Boolean
})
const emit=defineEmits(['pick','compare'])
const localCategory=ref(props.browse?studioCategory(props.category):'')
const fixedCategory=computed(()=>props.browse?'':studioCategory(props.category))
const activeCategory=computed(()=>fixedCategory.value||localCategory.value)
const dimension=computed(()=>studioDimensions[activeCategory.value])
const entries=computed(()=>Object.entries(studioCategoryLabels).filter(([key])=>!props.assemblyOnly||key!=='COMPLETE'))
const fields=reactive({keyword:'',brand:'',measure:''})
const applied=ref({})
const cards=ref([]), page=ref(1), total=ref(0), loading=ref(false), fault=ref(''), fieldError=ref('')
const size=8
let ticket=0
const pageCount=computed(()=>Math.max(1,Math.ceil(total.value/size)))
const searched=computed(()=>Object.values(applied.value).some(Boolean))
const fallback=computed(()=>!props.browse && !loading.value && !cards.value.length && !searched.value
  ? studioDemoCards(props.demoCandidates,activeCategory.value) : [])
const ariaStatus=computed(()=>loading.value?'正在读取配件':fault.value?'配件暂时无法读取'
  : total.value?`共 ${total.value} 款，第 ${page.value} 页`:'没有配件')
const title=computed(()=>fixedCategory.value ? `选择${studioCategoryLabels[fixedCategory.value]}` : '查找配件')
const preferredKey=computed(()=>studioKey(props.initialVariant) || studioKey(props.selectedKey))
function requestParams(wanted) {
  const req={page:wanted,size,...applied.value}
  if (activeCategory.value) req.category=activeCategory.value
  return req
}
async function load(wanted=1) {
  const request=++ticket
  const target=Math.min(10000,Math.max(1,wanted))
  loading.value=true; fault.value=''; cards.value=[]
  try {
    const data=await boardApi.catalog(requestParams(target))
    if (request!==ticket) return
    if (!Number.isSafeInteger(data?.total)||data.total<0||!Array.isArray(data?.list)) throw new Error('invalid catalogue')
    const rendered=studioCatalogCards(data.list)
    if (rendered.length!==data.list.length) throw new Error('invalid catalogue product')
    page.value=target; total.value=data.total; cards.value=rendered
  } catch {
    if (request!==ticket) return
    page.value=target;total.value=0
    fault.value='暂时无法加载已发布配件，请重试。'
  } finally { if (request===ticket) loading.value=false }
}
function submit() {
  fieldError.value=''
  const phrase=fields.keyword.trim().slice(0,100)
  if (phrase && new Set(phrase.split(/\s+/)).size>8) { fieldError.value='最多填写八个关键词，试试品牌加型号。'; return }
  const model=fields.measure.trim()
  if (dimension.value && model && (!/^\d{1,5}(?:\.\d{1,3})?$/.test(model) || Number(model)<=0)) {
    fieldError.value=`请输入有效的${dimension.value.label}，例如 ${dimension.value.example}。`; return
  }
  const brand=fields.brand.trim().slice(0,120)
  applied.value={...(phrase&&{keyword:phrase}),...(brand&&{brand}),
    ...(model && dimension.value && {dimension:dimension.value.key,measure:model}) }
  load()
}
function clear() {
  fields.keyword=''; fields.brand=''; fields.measure=''; fieldError.value=''; applied.value={}
  load()
}
function updateCategory() {
  fields.measure=''; fieldError.value=''
  const {dimension:oldDimension,measure:oldMeasure,...rest}=applied.value
  applied.value=rest
}
watch([activeCategory, () => props.initialVariant],([category, variant], previous)=>{
  if (category!==previous?.[0]) updateCategory()
  if (studioKey(variant) && variant!==previous?.[1]) applied.value={ variant }
  else if (applied.value.variant && (category!==previous?.[0] || !variant)) applied.value={}
  load()
},{immediate:true})
watch(()=>props.category,(value)=>{if(props.browse)localCategory.value=studioCategory(value)})
onBeforeUnmount(()=>{ticket++})
</script>

<template>
  <section class="studio-picker" :aria-label="title">
    <header v-if="!compact" class="studio-picker-top">
      <div><p class="studio-picker-kicker">配件目录</p><h2>{{ title }}</h2></div>
      <span v-if="!loading && total" class="studio-picker-count">{{ total }} 款</span>
    </header>

    <form class="studio-search" aria-label="搜索配件" @submit.prevent="submit">
      <div class="studio-search-field">
        <AppIcon name="search" :size="17" />
        <input v-model="fields.keyword" type="search" inputmode="search" maxlength="100" aria-label="品牌、型号或规格名称" placeholder="品牌、型号或尺寸" />
      </div>
      <button type="submit" class="studio-search-action" :disabled="loading">搜索</button>
      <details class="studio-filters" :open="browse">
        <summary>筛选<template v-if="applied.brand || applied.measure"> · 已启用</template></summary>
        <div class="studio-filter-fields">
          <label v-if="!fixedCategory">配件种类
            <select v-model="localCategory">
              <option value="">全部类别</option>
              <option v-for="[key,label] in entries" :key="key" :value="key">{{ label }}</option>
            </select>
          </label>
          <label>指定品牌
            <input v-model="fields.brand" maxlength="120" placeholder="如 Independent" />
          </label>
          <label v-if="dimension">{{ dimension.label }}
            <input v-model="fields.measure" inputmode="decimal" maxlength="10" :placeholder="dimension.example" />
          </label>
        </div>
      </details>
      <button v-if="searched || fields.keyword || fields.brand || fields.measure" type="button" class="studio-clear" @click="clear">清除条件</button>
    </form>

    <p v-if="fieldError" class="studio-invalid-search" role="alert">{{ fieldError }}</p>
    <p class="studio-sr-status" role="status" aria-live="polite">{{ ariaStatus }}</p>
    <div :aria-busy="loading" :class="['studio-picker-results',{ 'studio-catalog-grid':browse }]">
      <div v-if="loading" class="studio-picker-skeleton" aria-hidden="true"><i></i><i></i><i></i></div>
      <div v-else-if="fault" class="studio-picker-state" role="alert"><p>{{ fault }}</p><button type="button" @click="load(page)">重试</button></div>
      <div v-else-if="!cards.length" class="studio-picker-state">
        <strong>{{ searched ? '没有匹配的配件' : '还没有已发布的配件' }}</strong>
        <p>{{ searched ? '试试删掉部分关键词，或清除尺寸和品牌筛选。' : '资料审核发布后会出现在这里。不会把示意模型当成商品。' }}</p>
        <button v-if="searched" type="button" @click="clear">清除筛选</button>
      </div>
      <StudioCatalogCard v-for="card in cards" :key="card.product.key" :card="card" :selected-key="selectedKey"
        :preferred-key="preferredKey" :locked="locked" :action-label="actionLabel" :allow-complete="browse && !assemblyOnly"
        @pick="emit('pick',$event)" @compare="emit('compare',$event)" />
    </div>

    <template v-if="fallback.length">
      <p class="studio-demo-notice">下面是结构演示件。可以用于预览，不是商品，也不参与购买渠道匹配。</p>
      <StudioCatalogCard v-for="card in fallback" :key="card.product.key" :card="card" :selected-key="selectedKey"
        :locked="locked" :action-label="'加入示意'" @pick="emit('pick',$event)" />
    </template>

    <nav v-if="!loading && !fault && pageCount>1" class="studio-catalog-paging" aria-label="配件目录分页">
      <button type="button" :disabled="page<=1" @click="load(page-1)">上一页</button>
      <span>{{ page }} / {{ pageCount }}</span>
      <button type="button" :disabled="page>=pageCount" @click="load(page+1)">下一页</button>
    </nav>
  </section>
</template>

<style scoped>
.studio-picker { display:grid; gap:12px; min-width:0; color:var(--lg-text,#172420); }
.studio-picker-top { display:flex; justify-content:space-between; align-items:end; gap:8px; }
.studio-picker-kicker { margin:0 0 3px; font-size:.69rem; font-weight:740; letter-spacing:.1em; color:var(--lg-accent,#175f52); }
.studio-picker-top h2 { margin:0; font-size:1.1rem; letter-spacing:-.035em; }
.studio-picker-count { font-size:.78rem; color:var(--lg-muted,#4b6056); }
.studio-search { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px; align-items:center; min-width:0; }
.studio-search-field {
  display:flex; align-items:center; gap:8px; color:var(--lg-muted,#4b6056); min-width:0; border-radius:9px; padding:0 8px;
  border:1px solid var(--lg-input-border,#809188); background:var(--lg-surface,#fff); min-height:44px; box-sizing:border-box;
}
.studio-search-field svg { flex:none; }
.studio-search-field input {
  padding:5px 0; margin:0; flex:1; min-width:0; height:auto; width:100%; border:0; background:transparent;
  box-shadow:none; color:var(--lg-text,#172420); font-size:.84rem; line-height:1.5; appearance:none;
}
.studio-search-field input:focus { outline:none; }
.studio-search-field:focus-within { outline:2px solid var(--lg-focus,#166153); outline-offset:1px; }
.studio-picker button {
  min-height:44px; padding:6px 10px; margin:0; border:1px solid var(--lg-border,#d8e0d8); border-radius:9px;
  background:var(--lg-surface,#fff); color:var(--lg-text,#172420); font-size:.8rem; font-weight:680;
}
.studio-picker button:disabled { opacity:.55; }
.studio-picker .studio-search-action { background:var(--lg-primary,#cce785); color:var(--lg-on-primary,#142319); border-color:transparent; }
.studio-filters { grid-column:1 / -1; min-width:0; }
.studio-filters summary { cursor:pointer; display:list-item; padding:0 4px; line-height:44px; min-height:44px; font-size:.78rem; color:var(--lg-muted,#4b6056); }
.studio-filter-fields { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(120px,100%),1fr)); gap:6px; min-width:0; }
.studio-filter-fields label { display:grid; gap:4px; font-size:.74rem; margin:0; min-width:0; color:var(--lg-muted,#4b6056); }
.studio-filter-fields :is(select,input) {
  padding:5px 7px; box-sizing:border-box; margin:0; min-height:44px; width:100%; min-width:0; border-radius:8px;
  border:1px solid var(--lg-input-border,#809188); color:var(--lg-text,#172420); background:var(--lg-surface,#fff); font-size:.82rem;
}
.studio-picker .studio-clear { grid-column:1 / -1; justify-self:start; }
.studio-picker-results { display:grid; gap:8px; min-width:0; }
.studio-catalog-grid { grid-template-columns: repeat(auto-fit,minmax(min(310px,100%),1fr)); align-items:start; gap:14px; }
.studio-picker-skeleton,.studio-picker-state { grid-column:1 / -1; }
.studio-picker-skeleton { display:grid; gap:8px; }
.studio-picker-skeleton i { height:85px; border-radius:10px; background:var(--lg-soft,#eef1ec); }
.studio-picker-state { color:var(--lg-muted,#4b6056); border:1px dashed var(--lg-border,#d8e0d8); padding:13px; border-radius:11px; font-size:.82rem; }
.studio-invalid-search { margin:0; color:var(--lg-muted,#4b6056); font-size:.8rem; }
.studio-picker-state p { margin:4px 0; line-height:1.6; }
.studio-picker-state button { margin-top:6px; }
.studio-demo-notice { margin:0; color:var(--lg-muted,#4b6056); font-size:.8rem; line-height:1.5; }
.studio-catalog-paging { display:flex; justify-content:center; align-items:center; flex-wrap:wrap; gap:8px; color:var(--lg-muted,#4b6056); font-size:.8rem; }
.studio-picker :is(button,select,summary):focus-visible { outline:2px solid var(--lg-focus,#166153); outline-offset:2px; }
.studio-sr-status { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }
</style>
