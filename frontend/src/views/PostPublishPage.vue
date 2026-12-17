<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import SocialModal from '../components/SocialModal.vue'
import { api } from '../api'
import { useCommunityDraft } from '../utils/communityDraft'
import { usePublicCategories } from '../utils/publicCategories'
import { getToken } from '../utils/auth'
import { communityPostLocation, markCommunityListStale, pickCommunityQuery } from '../utils/communityNavigation.mjs'

const router = useRouter()
const route = useRoute()

function backToCommunity() {
  router.push({ path: '/community', query: pickCommunityQuery(route.query) })
}

const uploading = ref(false)
const polishing = ref(false)
const fileInputRef = ref(null)
const selectedImages = ref([])
const previewUrls = ref([])
const aiResult = ref(null)
const aiSource = ref(null)
const aiOriginal = ref(null)
const latestApply = ref(null)
const aiMessage = ref('')
const publishError = ref('')
const uploadMessage = ref('')
const polishButton = ref(null)
const resultHeading = ref(null)
const aiFields = ['title', 'content', 'category']
let requestVersion = 0
const maxImageCount = 9
const { options: categoryOptions, metadata: categoryMetadata, loading: categoriesLoading, error: categoriesError, load: fetchCategories } = usePublicCategories('create')


const postForm = reactive({
  title: '',
  category: '技巧交流',
  content: ''
})

const finishDraft = useCommunityDraft('post', postForm, aiFields)
const hasRestoredDraft = ref(Boolean(postForm.title.trim() || postForm.content.trim()))

async function loadCategories() {
  const initial = postForm.category
  await fetchCategories()
  const requested = pickCommunityQuery(route.query).category
  const candidate = categoryMetadata.value?.aliasMap?.[requested] || requested
  if (!hasRestoredDraft.value && !postForm.title.trim() && !postForm.content.trim() && postForm.category === initial &&
      categoryOptions.value.some(option => option.key === candidate)) postForm.category = candidate
}
onMounted(loadCategories)

const canRunAiPolish = computed(() => postForm.title.trim() || postForm.content.trim())
const draftSnapshot = () => Object.fromEntries(aiFields.map(field => [field, postForm[field]]))
const stalePolish = computed(() => !!aiSource.value && aiFields.some(field => postForm[field] !== aiSource.value[field]))
const canUndo = computed(() => latestApply.value && aiFields.some(field =>
  latestApply.value.before[field] !== latestApply.value.after[field] && postForm[field] === latestApply.value.after[field]))
const categoryValid = computed(() => /^[\p{Script=Han}A-Za-z0-9_\-\s]*$/u.test(postForm.category))
const publishWarnings = computed(() => buildPublishWarnings(postForm.title, postForm.content))

function buildPublishWarnings(title, content) {
  const text = `${title || ''} ${content || ''}`.trim()
  const compact = text.replace(/\s+/g, '')
  const warnings = []
  const linkCount = (text.match(/https?:\/\/|www\./gi) || []).length
  if (compact && compact.length < 8) warnings.push('内容偏短，建议补充动作背景、地点或经验细节。')
  if (linkCount > 1) warnings.push('包含多个外部链接，发布后可能被管理员重点复核。')
  if (/(.)\1{8,}|(.{2,8})\2{3,}/.test(compact)) warnings.push('检测到重复文本，建议整理后再发布。')
  if (/约架|骚扰|赌博|贷款|代刷|外挂|casino|loan/i.test(text)) warnings.push('包含敏感词，请确认表达符合社区规则。')
  return warnings
}

function clearPreviewUrls() {
  previewUrls.value.forEach(url => URL.revokeObjectURL(url))
  previewUrls.value = []
}

function clearImageSelection() {
  selectedImages.value = []
  clearPreviewUrls()
  if (fileInputRef.value) fileInputRef.value.value = ''
}

function triggerSelectImages() {
  fileInputRef.value?.click()
}

function onSelectImages(event) {
  const rawFiles = Array.from(event.target.files || [])
  const pickedFiles = rawFiles.filter(file => file.type.startsWith('image/') && file.size <= 10 * 1024 * 1024)
  uploadMessage.value = rawFiles.length === pickedFiles.length ? '' : '已跳过不支持的图片或大于 10 MB 的文件。'
  if (!pickedFiles.length) {
    if (fileInputRef.value) fileInputRef.value.value = ''
    return
  }

  const mergedFiles = [...selectedImages.value]
  for (const file of pickedFiles) {
    if (mergedFiles.length >= maxImageCount) { uploadMessage.value = '最多选择 9 张图片，其余没有加入。'; break }
    const duplicate = mergedFiles.some(
      item => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified
    )
    if (!duplicate) mergedFiles.push(file)
  }

  selectedImages.value = mergedFiles
  clearPreviewUrls()
  previewUrls.value = selectedImages.value.map(file => URL.createObjectURL(file))
  if (fileInputRef.value) fileInputRef.value.value = ''
}

function removeSelectedImage(index) {
  const removedUrl = previewUrls.value[index]
  if (removedUrl) URL.revokeObjectURL(removedUrl)
  selectedImages.value.splice(index, 1)
  previewUrls.value.splice(index, 1)
}

async function runAiPolish() {
  if (polishing.value || uploading.value) return
  if (!getToken()) { router.push('/login'); return }
  if (!canRunAiPolish.value) {
    aiMessage.value = '请先填写标题或正文，再使用 AI 润色。'
    return
  }
  if (postForm.content.trim().length > 10000) {
    aiMessage.value = 'AI 一次可润色 10,000 字；原稿未修改，可自行发布更长的正文。'
    return
  }
  const version = ++requestVersion
  const source = draftSnapshot()
  aiResult.value = aiSource.value = aiOriginal.value = null
  aiMessage.value = ''
  polishing.value = true
  let completed = false
  try {
    const result = await api.postPolish({
      title: source.title.trim() || '未命名滑板帖子',
      content: source.content.trim() || '请根据标题补全并优化正文表达'
    })
    if (version !== requestVersion) return
    const safeText = (value, max) => typeof value === 'string' && value.length <= max ? value : ''
    const category = safeText(result?.category, 30)
    aiSource.value = source
    aiOriginal.value = source
    aiResult.value = {
      title: safeText(result?.title, 100),
      content: safeText(result?.content, 20000),
      category: /^[\p{Script=Han}A-Za-z0-9_\-\s]*$/u.test(category) ? category : '',
      summary: safeText(result?.summary, 1000),
      riskTips: Array.isArray(result?.riskTips) ? result.riskTips.filter(x => typeof x === 'string') : []
    }
    completed = true
  } catch (e) {
    if (version === requestVersion) aiMessage.value = e?.message || 'AI 润色失败，草稿仍在，可稍后重试。'
  } finally {
    if (version === requestVersion) {
      polishing.value = false
      if (completed) {
        await nextTick()
        requestAnimationFrame(() => resultHeading.value?.focus())
      }
    }
  }
}

async function stopWaiting() {
  ++requestVersion
  polishing.value = false
  aiMessage.value = '已停止等待，草稿未修改。'
  await nextTick()
  requestAnimationFrame(() => polishButton.value?.focus({ preventScroll: true }))
}

function applyAiFields(fields) {
  if (polishing.value || !aiResult.value || stalePolish.value) return
  const before = draftSnapshot()
  for (const field of fields) {
    if (aiResult.value[field]) postForm[field] = aiResult.value[field]
  }
  const after = draftSnapshot()
  if (aiFields.some(field => before[field] !== after[field])) latestApply.value = { before, after }
  aiSource.value = after
}
function applyAiTitle() { applyAiFields(['title']) }
function applyAiContent() { applyAiFields(['content']) }
function applyAiCategory() { applyAiFields(['category']) }
function applyAiAll() { applyAiFields(aiFields) }

function undoAi() {
  if (!latestApply.value) return
  const { before, after } = latestApply.value
  const sourceWasCurrent = !stalePolish.value
  for (const field of aiFields) if (postForm[field] === after[field]) postForm[field] = before[field]
  if (sourceWasCurrent && aiSource.value) aiSource.value = draftSnapshot()
  latestApply.value = null
  aiMessage.value = '已撤销最近一次采用，之后手工改动的字段未被覆盖。'
}

async function uploadSelectedImages() {
  if (!selectedImages.value.length) return []
  const uploadResults = await Promise.all(
    selectedImages.value.map(file => api.uploadPostImage(file))
  )
  if (uploadResults.some(value => typeof value !== 'string' || !value.trim())) throw new Error('有图片未能上传，请保留草稿后重试。')
  return uploadResults
}

async function publishPost() {
  if (uploading.value || polishing.value) return
  publishError.value = ''
  if (!getToken()) {
    router.push('/login')
    return
  }
  if (!postForm.title.trim()) {
    publishError.value = '请填写帖子标题。'
    return
  }

  if (!categoryValid.value) { publishError.value = '分类仅支持中文、字母、数字、空格及 - 和 _。'; return }
  uploading.value = true
  try {
    const imageUrls = await uploadSelectedImages()
    const created = await api.createPost({
      title: postForm.title.trim(),
      category: postForm.category.trim(),
      content: postForm.content.trim(),
      images: imageUrls.join(',')
    })
    api.trackProductEvent({
      eventType: 'PUBLISH_POST',
      targetType: 'POST',
      targetId: created?.postId,
      sourcePage: 'post-publish'
    }).catch(() => {})
    finishDraft()
    markCommunityListStale()
    const detail = communityPostLocation(created?.postId, route.query)
    if (detail) await router.replace(detail)
    else backToCommunity()
  } catch (e) {
    publishError.value = e?.message || '发布失败，草稿仍在，请稍后重试。'
  } finally {
    uploading.value = false
  }
}

onBeforeUnmount(() => {
  ++requestVersion
  clearPreviewUrls()
})
</script>

<template>
  <div class="publish-shell">
    <SocialModal :visible="polishing" title="AI 正在润色帖子" @close="stopWaiting">
      <p role="status">正在生成标题、正文和分类建议。原稿不会被自动修改。</p>
      <button type="button" class="btn-soft" @click="stopWaiting">停止等待，返回编辑</button>
    </SocialModal>

    <section :inert="polishing || undefined" :aria-busy="polishing" class="compose-work">
      <header class="compose-header">
        <button type="button" class="btn-soft" :disabled="uploading" @click="backToCommunity">← 返回社区</button>
        <p class="compose-kicker">社区 / 创作</p>
        <h1>发布社区帖子</h1>
        <p>分享一次练习、一个装备经验，或一条滑行路线。</p>
      </header>
      <form class="compose-grid" @submit.prevent="publishPost">
        <section class="compose-main card">
          <label for="post-title">标题 <span>必填 · {{ postForm.title.length }}/100</span></label>
          <input id="post-title" v-model="postForm.title" maxlength="100" :disabled="uploading" placeholder="帖子标题（如：新手 Ollie 训练心得）" required />
          <label for="post-category">分类 <span>可选</span></label>
          <input id="post-category" v-model="postForm.category" maxlength="30" :disabled="uploading" list="post-category-suggestions" placeholder="分类（可自由输入）" />
          <datalist id="post-category-suggestions"><option v-for="item in categoryOptions" :key="item.key" :value="item.key">{{ item.label }}</option></datalist>
          <p v-if="categoriesLoading" role="status">分类建议加载中…</p>
          <p v-if="categoriesError" role="alert">分类建议加载失败：{{ categoriesError }} <button type="button" @click="loadCategories">重试分类建议</button></p>
          <label for="post-content">正文（可选） <span>{{ postForm.content.length }}/20,000</span></label>
          <textarea id="post-content" v-model="postForm.content" maxlength="20000" :disabled="uploading" placeholder="写下你的滑板内容..." />
          <div v-if="publishWarnings.length" class="publish-warning">
            <strong>发布前提醒</strong>
            <ul><li v-for="warning in publishWarnings" :key="warning">{{ warning }}</li></ul>
          </div>

          <section v-if="aiResult" class="ai-panel" aria-labelledby="post-ai-results">
            <header class="panel-head">
              <h2 id="post-ai-results" ref="resultHeading" tabindex="-1">AI 润色建议</h2>
              <button type="button" class="btn-primary" :disabled="stalePolish || uploading" @click="applyAiAll">应用全部结果</button>
            </header>
            <p v-if="stalePolish" class="notice" role="status">原稿已修改，这批建议已过期。重新润色可生成与当前草稿匹配的建议。</p>
            <p v-else class="muted">预览后按需采用；没有自动替换原稿。</p>
            <div class="ai-field">
              <div class="panel-head"><h3>标题</h3><button type="button" class="btn-soft" :disabled="!aiResult.title || stalePolish || uploading" @click="applyAiTitle">应用 AI 标题</button></div>
              <p>{{ aiResult.title || '没有修改建议' }}</p><details><summary>查看生成时的标题</summary><p>{{ aiOriginal?.title || '未填写' }}</p></details>
            </div>
            <div class="ai-field">
              <div class="panel-head"><h3>分类</h3><button type="button" class="btn-soft" :disabled="!aiResult.category || stalePolish || uploading" @click="applyAiCategory">采用推荐分类</button></div>
              <p>{{ aiResult.category || '没有分类建议' }}</p>
            </div>
            <div class="ai-field">
              <div class="panel-head"><h3>正文</h3><button type="button" class="btn-soft" :disabled="!aiResult.content || stalePolish || uploading" @click="applyAiContent">应用 AI 正文</button></div>
              <p>{{ aiResult.content || '没有修改建议' }}</p><details><summary>查看生成时的正文</summary><p>{{ aiOriginal?.content || '未填写' }}</p></details>
            </div>
            <details v-if="aiResult.summary || aiResult.riskTips.length" class="ai-field">
              <summary>摘要与安全提醒</summary><p v-if="aiResult.summary">{{ aiResult.summary }}</p>
              <ul v-if="aiResult.riskTips.length"><li v-for="(tip, index) in aiResult.riskTips" :key="index">{{ tip }}</li></ul>
            </details>
          </section>
        </section>
        <aside class="compose-aside">
          <section class="card craft-panel">
            <h2>草稿与润色</h2>
            <p v-if="hasRestoredDraft" class="muted">已恢复此标签页的文字草稿。</p>
            <p class="muted">仅此浏览器标签页暂存文字；刷新或站内返回可恢复。离开后要重新选择本地图片。</p>
            <button ref="polishButton" type="button" class="btn-soft" :disabled="polishing || uploading" @click="runAiPolish">
              <AppIcon name="refresh" :size="15" />
              {{ stalePolish ? '重新润色' : 'AI 润色' }}
            </button>
            <button v-if="canUndo" type="button" class="btn-soft" :disabled="uploading" @click="undoAi">撤销上次采用</button>
            <p v-if="aiMessage" class="muted" role="status">{{ aiMessage }}</p>
          </section>
          <section class="card craft-panel">
            <div class="panel-head"><h2>配图</h2><span class="muted">{{ selectedImages.length }}/{{ maxImageCount }}</span></div>
            <input ref="fileInputRef" class="file-input" type="file" accept="image/*" multiple @change="onSelectImages" />
            <button type="button" class="btn-soft" :disabled="uploading" @click="triggerSelectImages"><AppIcon name="upload" :size="15" /> 选择本地图片</button>
            <p class="muted">最多 9 张，每张不超过 10 MB。</p>
            <p v-if="uploadMessage" role="status">{{ uploadMessage }}</p>
            <div v-if="previewUrls.length" class="preview-grid">
              <div v-for="(url, index) in previewUrls" :key="url" class="preview-item">
                <img :src="url" :alt="`待发布的第 ${index + 1} 张图片`" />
                <button type="button" :disabled="uploading" :aria-label="`移除第 ${index + 1} 张图片`" @click="removeSelectedImage(index)">移除</button>
              </div>
            </div>
            <button v-if="selectedImages.length" type="button" :disabled="uploading" class="btn-soft" @click="clearImageSelection">清空图片</button>
          </section>
        </aside>
        <footer class="compose-actions">
          <p v-if="publishError" class="error" role="alert">{{ publishError }}</p>
          <button class="btn-primary publish-btn" type="submit" :disabled="uploading || polishing">{{ uploading ? '上传并发布中...' : '确认发布帖子' }}</button>
        </footer>
      </form>
    </section>
  </div>
</template>

<style scoped>
.publish-shell { max-width: 1100px; margin-inline: auto; }
.compose-header { margin: 0 0 24px; }
.compose-header h1 { font-size: clamp(30px, 3.6vw, 42px); line-height: 1.16; margin: 0; }
.compose-header p { margin: 8px 0 0; color: var(--lg-muted, var(--text-muted)); }
.compose-header p.compose-kicker { margin: 16px 0 6px; color: var(--lg-accent, var(--accent)); font-size: 13px; font-weight: 700; }
.compose-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(230px, 280px); gap: 18px 24px; align-items: start; }
.compose-grid .card { min-width: 0; padding: 22px; border-radius: 22px; background: var(--lg-surface, var(--surface)); box-shadow: none; }
.compose-main, .craft-panel, .compose-aside { display: grid; gap: 12px; }
.compose-main label { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--lg-text, var(--text)); font-size: 14px; font-weight: 700; }
.compose-main label span { color: var(--lg-muted, var(--text-muted)); font-size: 13px; font-weight: 400; }
.compose-main input, .compose-main textarea { min-height: 48px; border-radius: 12px; min-width: 0; width: 100%; }
.compose-main textarea { min-height: 240px; line-height: 26px; resize: vertical; }
.compose-aside h2, .ai-panel h2 { font-size: 18px; line-height: 26px; margin: 0; }
.compose-aside p, .ai-panel p { margin: 0; font-size: 14px; line-height: 1.6; }
.panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; }
.ai-panel { display: grid; gap: 10px; padding-top: 18px; margin-top: 6px; border-top: 1px solid var(--lg-border, var(--line)); }
.ai-field, .notice, .publish-warning { padding: 12px; background: var(--lg-soft, var(--surface-muted)); border-radius: 12px; }
.ai-field h3 { margin: 0; font-size: 15px; }
.ai-field p { margin-top: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
.notice { color: var(--lg-text, var(--text)); font-weight: 650; }
.publish-warning ul { margin-bottom: 0; }
.file-input { display: none; }
.preview-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(86px, 1fr)); gap: 8px; }
.preview-item { min-width: 0; }
.preview-item img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 10px; display: block; }
.preview-item button { margin-top: 4px; width: 100%; }
.compose-actions { grid-column: 1 / -1; display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 12px; position: sticky; bottom: 10px; z-index: 3; padding: 10px 12px; border: 1px solid var(--lg-border, var(--line)); border-radius: 14px; background: var(--lg-surface, var(--surface)); }
.publish-btn { min-height: 48px; min-width: 155px; }
.compose-header button, .craft-panel button, .ai-panel button { min-height: 44px; width: fit-content; }
@media (max-width: 760px) {
  .compose-grid { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .compose-grid .card { padding: 16px; }
  .compose-main textarea { min-height: 170px; }
  .compose-actions { position: static; }
}
</style>
