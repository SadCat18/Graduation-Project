<template>
  <SocialModal :visible="visible" :title="selected ? '消息上下文' : '查找聊天记录'" wide @close="$emit('close')">
    <section v-if="selected" class="history-context">
      <button class="btn-soft" type="button" @click="back">返回搜索结果</button>
      <p v-if="pending" role="status">正在读取上下文…</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <ol v-if="context.length" class="history-items" aria-label="消息上下文">
        <li v-for="hit in context" :key="hit.messageId" :class="{ current: hit.messageId === selected.messageId }">
          <span class="hit-meta">{{ hit.mine ? '我' : counterparty }} · {{ time(hit.createTime) }}
            <b v-if="hit.messageId === selected.messageId">匹配消息</b>
          </span>
          <p>{{ preview(hit) }}</p>
        </li>
      </ol>
    </section>
    <section v-else class="history-search">
      <p class="history-hint">只搜当前会话。媒体按类型看，文件可搜名称，不识别语音内容。</p>
      <form class="history-form" @submit.prevent="search(true)">
        <label class="history-query">关键词
          <input ref="field" v-model="query" type="search" maxlength="80" placeholder="输入文字或文件名" />
        </label>
        <label>类型
          <select v-model="kind">
            <option value="all">全部</option>
            <option value="text">文字</option>
            <option value="media">图片和视频</option>
            <option value="file">文件</option>
            <option value="voice">语音</option>
          </select>
        </label>
        <button class="btn-primary" type="submit" :disabled="pending || !canSearch">查找</button>
      </form>
      <p v-if="pending" role="status">正在查找…</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-else-if="attempted && !pending && !rows.length" role="status">没有匹配记录。试试其他关键词或类型。</p>
      <ol v-if="rows.length" class="history-items" aria-label="搜索结果">
        <li v-for="hit in rows" :key="hit.messageId">
          <button type="button" class="result-row" @click="open(hit)">
            <span class="hit-meta">{{ hit.mine ? '我' : counterparty }} · {{ time(hit.createTime) }} · {{ label(hit) }}</span>
            <span>{{ preview(hit) }}</span>
            <span class="result-action">查看上下文</span>
          </button>
        </li>
      </ol>
      <button v-if="next" class="btn-soft" type="button" :disabled="pending" @click="search(false)">加载更多结果</button>
    </section>
  </SocialModal>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { api } from '../api'
import SocialModal from './SocialModal.vue'

const props=defineProps({visible:Boolean,conversationId:[Number,String],counterparty:{type:String,default:'对方'}})
defineEmits(['close'])
const field=ref(null), query=ref(''), kind=ref('all'), rows=ref([]), next=ref(null), selected=ref(null)
const context=ref([]), pending=ref(false), error=ref(''), attempted=ref(false)
const canSearch=computed(()=>Boolean(query.value.trim()) || !['all','text'].includes(kind.value))
let sequence=0
function reset(clearInput=false) {
  sequence++
  if (clearInput) { query.value=''; kind.value='all' }
  rows.value=[]; context.value=[]; next.value=null; selected.value=null
  pending.value=false; attempted.value=false; error.value=''
}
watch(()=>[props.visible,props.conversationId], async ([visible])=>{
  reset(true)
  if (visible) { await nextTick(); field.value?.focus() }
})
watch([query,kind],()=>reset())
async function search(first) {
  if (!canSearch.value || !props.conversationId || pending.value) return
  const request=++sequence
  pending.value=true; error.value=''
  if (first) { rows.value=[]; next.value=null }
  try {
    const result=await api.searchPrivateHistory(props.conversationId,{
      keyword:query.value.trim(), kind:kind.value, beforeMessageId:first ? null : next.value
    })
    if (request !== sequence) return
    if (!Array.isArray(result?.list)) throw new Error('暂时无法读取记录')
    rows.value=first ? result.list : [...new Map([...rows.value,...result.list].map(item=>[item.messageId,item])).values()]
    next.value=result.nextBeforeMessageId || null
    attempted.value=true
  } catch (err) {
    if (request === sequence) error.value=err?.message || '查找失败，请重试。'
  } finally {
    if (request === sequence) pending.value=false
  }
}
function back() {
  sequence++; selected.value=null;context.value=[];pending.value=false;error.value=''
  nextTick(()=>field.value?.focus())
}
async function open(hit) {
  const request=++sequence
  selected.value=hit;context.value=[];pending.value=true;error.value=''
  try {
    const result=await api.privateHistoryContext(props.conversationId,hit.messageId)
    if (request !== sequence) return
    if (!Array.isArray(result)) throw new Error('暂时无法读取消息上下文')
    context.value=result
    await nextTick()
    if (request === sequence) document.querySelector('.history-context .history-items .current')?.scrollIntoView({block:'center'})
  } catch (err) {
    if (request === sequence) error.value=err?.message || '读取失败，请返回重试。'
  } finally {
    if (request === sequence) pending.value=false
  }
}
const labels={ text:'文字',image:'图片',video:'视频',file:'文件',voice:'语音' }
const label=hit=>labels[hit.messageType] || '消息'
const preview=hit=>hit.preview || label(hit)
function time(value) {
  const date=new Date(value)
  return value && !Number.isNaN(date.valueOf())
    ? new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(date)
    : '时间未知'
}
</script>

<style scoped>
.history-search,.history-context { color:var(--lg-text,var(--text)); display:grid; gap:12px; }
.history-hint,.hit-meta { margin:0; color:var(--lg-muted,var(--text-muted)); font-size:13px; line-height:1.55; }
.history-form { display:grid; grid-template-columns:minmax(0,1fr) minmax(92px,auto) auto; gap:8px; align-items:end; }
.history-form label { min-width:0; display:grid; gap:4px; font-size:13px; }
.history-form :is(input,select) {
  width:100%; min-width:0; min-height:44px; padding:6px 10px; background:var(--lg-soft,var(--surface-muted));
  color:inherit; border:1px solid var(--lg-input-border,var(--line-strong)); border-radius:10px; font:inherit; font-size:16px;
}
.history-search :is(.btn-primary,.btn-soft),.history-context .btn-soft { min-height:44px; justify-self:start; }
.history-items { list-style:none; padding:0; margin:0; min-width:0; display:grid; gap:6px; }
.history-items li,.result-row { min-width:0; overflow-wrap:anywhere; }
.result-row { display:grid; gap:4px; padding:9px 12px; width:100%; min-height:54px; text-align:start; }
.result-action { color:var(--lg-accent,var(--accent)); font-size:13px; }
.history-context li { padding:8px 10px; border:1px solid var(--lg-border,var(--line)); border-radius:10px; }
.history-context li.current { background:var(--lg-tone,var(--surface-muted)); border-color:var(--lg-accent,var(--accent)); }
.history-context p { margin:3px 0; white-space:pre-wrap; }
.hit-meta b { color:var(--lg-accent,var(--accent)); }
@media (max-width:450px) {
  .history-form { grid-template-columns:minmax(0,1fr) auto; }
  .history-query { grid-column:1/-1; }
}
</style>
