<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { api } from '../../api'
import SocialModal from '../../components/SocialModal.vue'
import { adminDraftKey, readAdminDraft, writeAdminDraft } from './sessionDraft'

const p = defineProps({ kind: { type: String, required: true }, initial: { type: Object, default: null } })
const emit = defineEmits(['close', 'saved'])
const isNews = p.kind === 'news'
const entity = isNews ? '资讯' : '公告'
const categories = ['赛事资讯', '装备动态', '技巧教学', '社区动态', '官方公告', '品牌资讯', '未分类']
const draft = reactive({
  title: p.initial?.title || '', content: p.initial?.content || '',
  summary: '', category: '', cover: '', sourceName: '', sourceUrl: ''
})
const heading = ref(null)
const errors = ref('')
const ai = ref(null)
const aiError = ref('')
const aiLoading = ref(false)
const adopted = ref(null)
const pending = ref(null)
const confirmError = ref('')
const submitting = ref(false)
const uncertain = ref(false)
const savedId = ref(null)
const previewOpen = computed(() => Boolean(pending.value))
const signature = () => JSON.stringify(draft)
const newsState = (visible) => visible ? '1' : '0'
const noticeState = (visible) => visible ? '0' : '1'
const title = computed(() => p.initial ? '编辑公告' : '新建' + entity)
const canPreviewAi = computed(() => isNews && !!draft.title.trim() && !!draft.content.trim() && !aiLoading.value && draft.content.length <= 20000)
const wasPublished = computed(() => !isNews && p.initial && String(p.initial.status) === '0')
const draftNote = ref('')
let cacheKey = ''
let cached = false
let completed = false
const cacheDraft = () => {
  if (cached && !completed) {
    const canStore = writeAdminDraft(cacheKey, { draft: values(), adopted: adopted.value, uncertain: uncertain.value })
    if (cacheKey && !canStore) draftNote.value = '浏览器暂时不能保留草稿，请勿直接关闭或刷新。'
  }
}
watch([draft, adopted, uncertain], cacheDraft, { deep: true })
onMounted(async () => {
  try { cacheKey = await adminDraftKey(p.kind + ':' + (p.initial?.noticeId || 'new')) } catch (_) { cacheKey = '' }
  const saved = readAdminDraft(cacheKey)
  if (saved?.draft && Object.values(draft).every(value => !value || value === p.initial?.title || value === p.initial?.content)) {
    Object.assign(draft, Object.fromEntries(Object.keys(draft).filter(k => typeof saved.draft[k] === 'string').map(k => [k, saved.draft[k]])))
    adopted.value = saved.adopted || null
    uncertain.value = Boolean(saved.uncertain)
    draftNote.value = '已恢复本标签页中的编辑记录。'
    if (uncertain.value) draftNote.value += ' 上次提交结果未确认，请返回列表核对。'
  } else if (!cacheKey) {
    draftNote.value = '此浏览器环境不能记住草稿，离开页面前请先保存。'
  }
  cached = true
})
const titleLimit = isNews ? 200 : 100
const textLimit = isNews ? 50000 : 5000

watch(draft, () => {
  // A suggestion never silently replaces changes entered after requesting it.
  if (ai.value && ai.value.key !== signature()) ai.value = null
  if (errors.value) errors.value = ''
})
function validHttpUrl(value) {
  if (!value) return true
  try { return ['http:', 'https:'].includes(new URL(value).protocol) } catch (_) { return false }
}
function values() { return Object.fromEntries(Object.entries(draft).map(([k,v]) => [k, v.trim()])) }
function validated() {
  const data = values()
  if (!data.title || !data.content) { errors.value = `请填写${entity}标题和正文。`; return null }
  if (data.title.length > titleLimit || data.content.length > textLimit) { errors.value = '标题或正文超过字数限制。'; return null }
  if (isNews && (!validHttpUrl(data.sourceUrl) || !validHttpUrl(data.cover))) {
    errors.value = '原文链接和封面地址须为完整的 http 或 https 链接。'
    return null
  }
  return data
}
async function previewAi() {
  if (!canPreviewAi.value) return
  const source = values()
  const key = signature()
  aiLoading.value = true
  aiError.value = ''
  ai.value = null
  try {
    const response = await api.adminNewsAiPreview({ originTitle: source.title, originContent: source.content, sourceName: source.sourceName })
    if (key !== signature()) { aiError.value = '输入已变化，本次 AI 建议未采用。'; return }
    if (!response?.success) throw new Error(response?.message || '没有得到可用的 AI 建议')
    const patch = Object.fromEntries([
      ['title', response.aiTitle, 200], ['content', response.aiTranslatedContent, 50000],
      ['summary', response.aiSummary, 1000], ['category', response.aiCategory, 30]
    ].filter(([k,v,len]) => typeof v === 'string' && v.trim() && v.trim().length <= len &&
      (k !== 'category' || categories.includes(v.trim()))).map(([k,v]) => [k,v.trim()]))
    if (!Object.keys(patch).length) throw new Error('没有得到可采用的字段')
    ai.value = { key, original: source, patch, response }
  } catch (error) {
    aiError.value = error?.message || 'AI 预览失败，草稿已保留。'
  } finally { aiLoading.value = false }
}
function applyAi() {
  const suggestion = ai.value
  if (!suggestion || signature() !== suggestion.key) return
  adopted.value = suggestion
  Object.assign(draft, suggestion.patch)
  ai.value = null
  aiError.value = '已将选用字段填入表单，仍可修改。没有保存或发布。'
}
function openPreview(visible) {
  const data = validated()
  if (!data) return
  if (uncertain.value) { errors.value = '上一笔操作未确认。请先到列表核对，避免重复提交。'; return }
  const status = isNews ? newsState(visible) : noticeState(visible)
  const snapshot = isNews ? { ...data, status } : { title: data.title, content: data.content, status }
  if (isNews && adopted.value) {
    const { original, patch } = adopted.value
    Object.assign(snapshot, {
      originTitle: original.title, originContent: original.content, originSummary: original.summary,
      aiTitle: patch.title || '', aiSummary: patch.summary || '', aiCategory: patch.category || '', aiTranslatedContent: patch.content || ''
    })
  }
  pending.value = { data: snapshot, visible }
  confirmError.value = ''
  savedId.value = null
}
function closePreview() {
  if (!submitting.value) pending.value = null
}
function finish(entry, snapshot) {
  const status = snapshot.data.status
  if (String(entry?.status) !== status || String(entry?.title || '').trim() !== snapshot.data.title ||
      String(entry?.content || '').trim() !== snapshot.data.content) {
    throw new Error('这次保存尚未通过回读核对，不要重复提交。')
  }
  completed = true
  writeAdminDraft(cacheKey, null)
  emit('saved', { kind: p.kind, status, label: snapshot.visible
    ? entity + '已发布，已核对服务端记录。'
    : isNews ? '资讯已保存到待审核列表，未公开。' : '公告已存为未发布，未公开。' })
}
async function readSaved() {
  const id = savedId.value
  if (!id || !pending.value) return
  const snapshot = pending.value
  const entry = isNews ? await api.adminNewsDetail(id) :
    (await api.adminNotices())?.find(record => String(record.noticeId) === String(id))
  finish(entry, snapshot)
}
async function recheck() {
  if (submitting.value || !savedId.value) return
  submitting.value = true
  try { await readSaved() } catch (error) {
    confirmError.value = error?.message || '回读未成功，请在列表中核对。'
  } finally { submitting.value = false }
}
async function submit() {
  if (!pending.value || submitting.value || uncertain.value) return
  submitting.value = true
  confirmError.value = ''
  const snapshot = pending.value
  let acknowledged = false
  try {
    const result = isNews ? await api.adminCreateNews(snapshot.data) : p.initial?.noticeId
      ? await api.adminUpdateNotice(p.initial.noticeId, snapshot.data)
      : await api.adminCreateNotice(snapshot.data)
    acknowledged = true
    savedId.value = isNews ? result?.newsId : result?.noticeId
    if (!savedId.value) throw new Error('服务器未返回可核对的记录编号，请前往列表检查。')
    await readSaved()
  } catch (error) {
    const message = error?.message || '操作未完成'
    uncertain.value = acknowledged || /请求超时|network error|failed to fetch|status code 5\d\d/i.test(message)
    confirmError.value = uncertain.value
      ? message + '。不要重复提交，请先核对记录。'
      : message + '。草稿已保留，可返回修改或重试。'
  } finally { submitting.value = false }
}
function backToList() {
  cacheDraft()
  emit('close')
}

nextTick(() => heading.value?.focus({ preventScroll: true }))
</script>

<template>
  <section class="card admin-publish" aria-labelledby="admin-publish-title">
    <header>
      <div>
        <h2 id="admin-publish-title" ref="heading" tabindex="-1">{{ title }}</h2>
        <p class="muted">先填写内容，核对预览后再确认。{{ isNews ? '待审核不对外展示。' : '发布后会出现在首页。' }}</p>
      </div>
      <button type="button" class="btn-soft" @click="backToList">返回{{ entity }}列表</button>
    </header>
    <p v-if="draftNote" class="muted" role="status">{{ draftNote }}</p>
    <form class="admin-publish-fields" @submit.prevent="openPreview(true)">
      <label>{{ entity }}标题 <input v-model="draft.title" :maxlength="titleLimit" required /></label>
      <label>{{ entity }}正文 <textarea v-model="draft.content" :maxlength="textLimit" rows="7" required /></label>
      <template v-if="isNews">
        <label>资讯摘要（选填）<textarea v-model="draft.summary" maxlength="1000" rows="3" /></label>
        <label>资讯分类（选填）
          <select v-model="draft.category"><option value="">未指定</option><option v-for="item in categories" :key="item">{{ item }}</option></select>
        </label>
        <details class="admin-source-fields">
          <summary>来源和封面（选填）</summary>
          <label>来源名称 <input v-model="draft.sourceName" maxlength="100" /></label>
          <label>原文链接 <input v-model="draft.sourceUrl" type="url" maxlength="500" /></label>
          <label>封面地址 <input v-model="draft.cover" type="url" maxlength="500" /></label>
        </details>
        <section class="admin-ai-draft" aria-label="AI 建议">
          <button type="button" class="btn-soft" :disabled="!canPreviewAi" @click="previewAi">{{ aiLoading ? '正在获取建议…' : '获取 AI 建议' }}</button>
          <span class="muted">仅预览标题、摘要、分类或翻译，不会自动保存。正文超过 2 万字时请手动编辑。</span>
          <p v-if="aiError" role="status">{{ aiError }}</p>
          <div v-if="ai" class="admin-ai-fields">
            <dl>
              <template v-for="[key, name] in [['title','建议标题'],['content','建议正文'],['summary','建议摘要'],['category','建议分类']]" :key="key">
                <template v-if="ai.patch[key]"><dt>{{ name }}</dt><dd>{{ ai.patch[key] }}</dd></template>
              </template>
            </dl>
            <button type="button" class="btn-soft" @click="applyAi">采用以上建议</button>
          </div>
        </section>
      </template>
      <p v-if="errors" role="alert" class="admin-publish-error">{{ errors }}</p>
      <div class="admin-publish-actions">
        <button type="button" class="btn-soft" @click="openPreview(false)">{{ isNews ? '保存为待审核' : wasPublished ? '下线并保存草稿' : '保存为草稿' }}</button>
        <button type="submit" class="btn-primary">预览并发布</button>
      </div>
    </form>
    <SocialModal :visible="previewOpen" :title="(pending?.visible ? '预览发布' : '核对草稿') + entity" :locked="submitting" wide @close="closePreview">
      <template v-if="pending">
        <p class="muted">{{ pending.visible ? '确认后公开展示以下内容。' : isNews ? '确认后进入待审核列表，不会发布。' : '确认后保存为未发布公告。' }}</p>
        <article class="admin-publish-preview">
          <h3>{{ pending.data.title }}</h3>
          <p v-if="pending.data.category || pending.data.sourceName">{{ [pending.data.category, pending.data.sourceName].filter(Boolean).join(' · ') }}</p>
          <p v-if="pending.data.summary">{{ pending.data.summary }}</p>
          <p>{{ pending.data.content }}</p>
          <a v-if="pending.data.sourceUrl" :href="pending.data.sourceUrl" target="_blank" rel="noopener noreferrer">核对原文链接</a>
        </article>
        <p v-if="confirmError" role="alert" class="admin-publish-error">{{ confirmError }}</p>
        <div class="admin-publish-actions">
          <button type="button" class="btn-soft" :disabled="submitting" @click="closePreview">返回编辑</button>
          <button v-if="uncertain && savedId" type="button" class="btn-primary" :disabled="submitting" @click="recheck">重新核对结果</button>
          <button v-else type="button" class="btn-primary" :disabled="submitting || uncertain" @click="submit">
            {{ submitting ? '正在提交…' : pending.visible ? '确认发布' + entity : '确认保存草稿' }}
          </button>
        </div>
      </template>
    </SocialModal>
  </section>
</template>

<style scoped>
.admin-publish { color: var(--admin-text); }
.admin-publish header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 16px; }
.admin-publish h2, .admin-publish h3 { margin: 0; line-height: 1.25; overflow-wrap: anywhere; }
.admin-publish header p { margin: 6px 0 0; }
.admin-publish-fields, .admin-source-fields, .admin-publish label { display: grid; gap: 8px; }
.admin-publish-fields { width: min(100%, 800px); gap: 16px; }
.admin-publish label { font-size: 14px; line-height: 1.45; font-weight: 650; }
.admin-publish :is(input, textarea, select) { min-width: 0; color: var(--admin-text); background: var(--admin-surface); border-color: var(--lg-input-border); }
.admin-publish textarea { resize: vertical; }
.admin-publish :is(details, .admin-ai-draft, .admin-publish-preview) { border: 1px solid var(--admin-line); border-radius: 14px; background: var(--admin-soft); padding: 13px; }
.admin-source-fields label { margin-top: 10px; }
.admin-source-fields summary { cursor: pointer; }
.admin-ai-draft > span { margin-left: 10px; font-size: 13px; }
.admin-ai-fields { margin-top: 10px; border-top: 1px solid var(--admin-line); overflow-wrap: anywhere; }
.admin-ai-fields dl { display: grid; grid-template-columns: minmax(68px, max-content) minmax(0, 1fr); gap: 10px; }
.admin-ai-fields dt { font-weight: 700; }
.admin-ai-fields dd { margin: 0; white-space: pre-wrap; max-height: 170px; overflow: auto; }
.admin-publish-preview { max-height: 48dvh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.admin-publish-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.admin-publish-actions button, .admin-publish header button { min-height: 44px; }
.admin-publish-error { color: var(--admin-danger); margin: 0; }
@media (max-width: 600px) {
  .admin-publish header { align-items: flex-start; flex-wrap: wrap; }
  .admin-ai-draft > span { display: block; margin: 8px 0 0; }
}
</style>
