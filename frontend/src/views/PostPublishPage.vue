<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import SocialModal from '../components/SocialModal.vue'
import PostEquipmentPicker from '../components/PostEquipmentPicker.vue'
import { api } from '../api'
import { draftKey } from '../utils/communityDraft'
import { usePublicCategories } from '../utils/publicCategories'
import { getAuthChangedEventName, getName, getRole, getToken } from '../utils/auth'
import { communityEquipmentId, communityPostLocation, markCommunityListStale, pickCommunityQuery, pickPostContext } from '../utils/communityNavigation.mjs'
import { canSelectPostImage, cleanPolishResult, existingPostImages, imageAccept, postFields, postLimits, postSnapshot, postText, validPostCategory, visiblePostLength } from '../utils/postAuthoring'
import { normalizeMediaUrl } from '../utils/url'

const router = useRouter()
const route = useRoute()

const editing = route.params.id !== undefined
const entryEquipment = editing ? '' : communityEquipmentId(route.query.equipmentId)
const editPostId = typeof route.params.id === 'string' && /^[1-9]\d*$/.test(route.params.id) && Number.isSafeInteger(Number(route.params.id)) ? Number(route.params.id) : null
const ownerToken = getToken()
const role = getRole()
const storageKey = ownerToken ? draftKey(editing ? `post-edit:${editPostId}` : entryEquipment ? `post-equipment:${entryEquipment}` : 'post', role, getName()) : ''
let disposed = false
const sessionCurrent = () => !disposed && ownerToken && ownerToken === getToken()
const startReady = ref(!editing)
const editError = ref('')
const accessDenied = ref(false)
const original = ref(null)
let rawOriginal = null
const savedImages = ref([])
const previewOpen = ref(false)
const equipmentPickerOpen = ref(false)
const equipmentLookup = ref({ id: '', state: '', name: '' })
let equipmentSequence = 0
let lastSelectedGear

function detailTarget(id = editPostId) {
  const target = communityPostLocation(id, route.query)
  return target && editing ? { ...target, query: pickPostContext(route.query) } : target
}
const fromActivity = computed(() => {
  const id = route.query.fromActivity
  if (editing || typeof id !== 'string' || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return null
  return { path: '/activities/' + id, query: route.query.eventExpiry === 'expired' ? { expiry: 'expired' } : {} }
})
function backToCommunity() {
  const link = editing ? detailTarget() : fromActivity.value
  if (link && router.options?.history?.state?.back === router.resolve(link).fullPath) router.back()
  else router.push(link || { path: '/community', query: pickCommunityQuery(route.query) })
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
const aiFields = postFields
const fieldLabels = { title: '标题', category: '分类', content: '正文' }
const fieldActions = { title: '应用 AI 标题', category: '采用推荐分类', content: '应用 AI 正文' }
let requestVersion = 0
const maxImageCount = postLimits.imageCount
const { options: categoryOptions, metadata: categoryMetadata, loading: categoriesLoading, error: categoriesError, load: fetchCategories } = usePublicCategories('create')


const postForm = reactive({
  title: '',
  category: entryEquipment ? '装备讨论' : '技巧交流',
  content: '',
  equipmentId: entryEquipment || null
})

const attachedEquipment = computed(() =>
  equipmentLookup.value.id === postForm.equipmentId ? equipmentLookup.value : { state: 'loading', name: '' })
const unconfirmedEquipment = computed(() => Boolean(postForm.equipmentId &&
  !(editing && postForm.equipmentId === original.value?.equipmentId) && attachedEquipment.value.state !== 'ready'))

async function loadEquipmentAttachment() {
  const request = ++equipmentSequence
  const id = postForm.equipmentId
  if (!id) {
    equipmentLookup.value = { id, state: '', name: '' }
    return
  }
  if (id === communityEquipmentId(lastSelectedGear?.equipmentId)) {
    equipmentLookup.value = { id, state: 'ready', name: lastSelectedGear.equipmentName }
    return
  }
  if (editing && id === original.value?.equipmentId) {
    equipmentLookup.value = { id, state: rawOriginal.equipmentName ? 'ready' : 'unavailable', name: rawOriginal.equipmentName || '' }
    return
  }
  equipmentLookup.value = { id, state: 'loading', name: '' }
  try {
    const { equipment } = await api.skateEquipmentDetail(Number(id))
    if (communityEquipmentId(equipment?.equipmentId) !== id || !equipment.equipmentName) throw new Error()
    if (!disposed && request === equipmentSequence) equipmentLookup.value = { id, state: 'ready', name: equipment.equipmentName }
  } catch {
    if (!disposed && request === equipmentSequence) equipmentLookup.value = { id, state: 'unavailable', name: '' }
  }
}

function selectEquipment(equipment) {
  if (uploading.value || !sessionCurrent()) return
  lastSelectedGear = equipment
  postForm.equipmentId = communityEquipmentId(equipment.equipmentId) || null
  loadEquipmentAttachment()
  equipmentPickerOpen.value = false
}

const hasRestoredDraft = ref(false)
const draftMessage = ref('')
const initialNew = postSnapshot(postForm)
const media = computed(() => [
  ...savedImages.value.map((url, index) => ({ url: normalizeMediaUrl(url), existing: true, index })),
  ...previewUrls.value.map((url, index) => ({ url, existing: false, index }))
])
const hasChanges = computed(() => !editing || selectedImages.value.length > 0 || (
  original.value && JSON.stringify(postSnapshot(postForm, savedImages.value)) !== JSON.stringify(original.value)
))
let stopDraft = false

function readDraft() {
  if (!storageKey || !sessionCurrent()) return null
  try {
    const raw = sessionStorage.getItem(storageKey)
    return raw && raw.length < 210000 ? JSON.parse(raw) : null
  } catch (_) { return null }
}
function restoreDraft(saved) {
  if (!saved) return
  if (editing && saved.baseline !== JSON.stringify(original.value)) {
    let compatible = false
    try {
      const old = JSON.parse(saved.baseline)
      compatible = JSON.stringify(postSnapshot(old, old.images)) === JSON.stringify(original.value)
    } catch (_) { /* an unreadable baseline is not safe to restore */ }
    if (!compatible) {
      draftMessage.value = '已加载已发布版本。旧草稿来自不同内容，没有套用。'
      return
    }
  }
  const text = editing ? saved.text : saved
  if (!text) return
  for (const field of postFields) if (typeof text[field] === 'string') postForm[field] = text[field]
  if (Object.hasOwn(text, 'equipmentId')) postForm.equipmentId = communityEquipmentId(text.equipmentId) || null
  if (editing && Array.isArray(saved.images)) {
    const remaining = [...saved.images]
    savedImages.value = original.value.images.filter(image => {
      const pos = remaining.indexOf(image)
      if (pos < 0) return false
      remaining.splice(pos, 1)
      return true
    })
  }
  hasRestoredDraft.value = true
}
function finishDraft() {
  stopDraft = true
  if (!storageKey || !sessionCurrent()) return
  try { sessionStorage.removeItem(storageKey) } catch (_) { /* no storage */ }
}
if (!editing) restoreDraft(readDraft())
watch(() => postForm.equipmentId, loadEquipmentAttachment, { immediate: true })
watch(() => postSnapshot(postForm, savedImages.value), snapshot => {
  if (!storageKey || !sessionCurrent() || !startReady.value || stopDraft) return
  try {
    const baseline = original.value || initialNew
    if (JSON.stringify(snapshot) === JSON.stringify(baseline)) sessionStorage.removeItem(storageKey)
    else sessionStorage.setItem(storageKey, JSON.stringify(editing ? { baseline: JSON.stringify(baseline), text: snapshot, images: snapshot.images } : snapshot))
  } catch (_) { /* editor remains usable when storage is unavailable */ }
}, { flush: 'sync' })

async function loadCategories() {
  const initial = postForm.category
  await fetchCategories()
  const requested = pickCommunityQuery(route.query).category
  const candidate = categoryMetadata.value?.aliasMap?.[requested] || requested
  if (!editing && !entryEquipment && !hasRestoredDraft.value && !postForm.title.trim() && !postForm.content.trim() && postForm.category === initial &&
      categoryOptions.value.some(option => option.key === candidate)) postForm.category = candidate
}
async function loadExistingPost() {
  if (!editing) return
  accessDenied.value = false
  editError.value = ''
  if (!editPostId || role !== 'USER' || !sessionCurrent()) {
    accessDenied.value = true
    editError.value = '只能编辑自己发布的帖子。'
    return
  }
  try {
    const [post, account] = await Promise.all([api.postDetail(editPostId), api.profile()])
    if (!sessionCurrent()) return
    if (!post?.postId || String(post.postId) !== String(editPostId) || !account?.userId || String(account.userId) !== String(post.userId)) {
      accessDenied.value = true
      editError.value = '只能编辑自己发布的帖子。'
      return
    }
    rawOriginal = post
    original.value = postSnapshot(post, existingPostImages(post.images))
    for (const field of postFields) postForm[field] = original.value[field]
    postForm.equipmentId = original.value.equipmentId
    savedImages.value = [...original.value.images]
    restoreDraft(readDraft())
    startReady.value = true
  } catch (err) {
    if (sessionCurrent()) editError.value = err?.message || '读取已发布帖子失败，请重试。'
  }
}
function handleAccountChange() {
  if (sessionCurrent()) return
  ++requestVersion
  polishing.value = previewOpen.value = false
  equipmentPickerOpen.value = false
  startReady.value = false
  accessDenied.value = true
  editError.value = '登录账号已变化。重新打开编辑页面后再继续。'
  aiResult.value = aiSource.value = aiOriginal.value = null
  clearImageSelection()
}
onMounted(() => {
  loadCategories()
  loadExistingPost()
  window.addEventListener('storage', handleAccountChange)
  window.addEventListener(getAuthChangedEventName(), handleAccountChange)
})

const canRunAiPolish = computed(() => postText(postForm.title) || postText(postForm.content))
const draftSnapshot = () => Object.fromEntries(aiFields.map(field => [field, postForm[field]]))
const stalePolish = computed(() => !!aiSource.value && aiFields.some(field => postForm[field] !== aiSource.value[field]))
const canUndo = computed(() => latestApply.value && aiFields.some(field =>
  latestApply.value.before[field] !== latestApply.value.after[field] && postForm[field] === latestApply.value.after[field]))
const suggestions = computed(() => aiFields.filter(field => aiResult.value?.[field]))
const unapplied = computed(() => suggestions.value.filter(field => aiResult.value[field] !== postText(postForm[field])))
const categoryValid = computed(() => (editing && original.value?.category === postForm.category) ||
  (validPostCategory(postForm.category) && postText(postForm.category).length <= postLimits.category))
const keepsShortBody = computed(() => editing && original.value?.content === postForm.content && visiblePostLength(postForm.content) < postLimits.minContent)
const publishWarnings = computed(() => buildPublishWarnings(postForm.title, postForm.content))

function buildPublishWarnings(title, content) {
  const text = `${title || ''} ${content || ''}`.trim()
  const compact = text.replace(/\s+/g, '')
  const warnings = []
  const linkCount = (text.match(/https?:\/\/|www\./gi) || []).length
  if (!keepsShortBody.value && visiblePostLength(content) > 0 && visiblePostLength(content) < postLimits.minContent) warnings.push('正文未满 8 个非空白字符，补充后才能提交。')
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
  const pickedFiles = rawFiles.filter(canSelectPostImage)
  uploadMessage.value = rawFiles.length === pickedFiles.length ? '' : '已跳过不支持的图片或大于 10 MB 的文件。支持 JPG、PNG、GIF、WebP、BMP。'
  if (!pickedFiles.length) {
    if (fileInputRef.value) fileInputRef.value.value = ''
    return
  }

  const mergedFiles = [...selectedImages.value]
  for (const file of pickedFiles) {
    if (mergedFiles.length + savedImages.value.length >= maxImageCount) { uploadMessage.value = '最多选择 9 张图片，其余没有加入。'; break }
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
  if (polishing.value || uploading.value || !startReady.value || !sessionCurrent()) return
  if (!canRunAiPolish.value) {
    aiMessage.value = '请先填写标题或正文，再使用 AI 润色。'
    return
  }
  if (postForm.content.trim().length > postLimits.polishContent) {
    aiMessage.value = 'AI 一次可润色 10,000 字；原稿未修改，可自行发布更长的正文。'
    return
  }
  if (!categoryValid.value || postText(postForm.title).length > postLimits.title) {
    aiMessage.value = '请先检查标题和分类的长度及格式。'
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
      title: postText(source.title),
      content: postText(source.content),
      category: postText(source.category)
    })
    if (version !== requestVersion || !sessionCurrent()) return
    aiSource.value = source
    aiOriginal.value = source
    aiResult.value = cleanPolishResult(source, result, categoryOptions.value.map(option => option.key))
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
function applyAiAll() { applyAiFields(unapplied.value) }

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

function removeMedia(item) {
  if (item.existing) savedImages.value.splice(item.index, 1)
  else removeSelectedImage(item.index)
}

async function publishPost() {
  if (uploading.value || polishing.value || !startReady.value || !sessionCurrent() || !hasChanges.value) return
  publishError.value = ''
  if (unconfirmedEquipment.value) {
    publishError.value = '还未能确认关联的装备。请重试、换一件或移除关联。'
    return
  }
  if (!postText(postForm.title)) {
    publishError.value = '请填写帖子标题。'
    document.getElementById('post-title')?.focus()
    return
  }
  if (postText(postForm.title).length > postLimits.title || postText(postForm.content).length > postLimits.content) {
    publishError.value = '标题或正文超过长度限制，请缩短后再提交。'
    return
  }
  if (!keepsShortBody.value && visiblePostLength(postForm.content) < postLimits.minContent) {
    publishError.value = '正文至少需要 8 个非空白字符。AI 润色不会代你补写。'
    document.getElementById('post-content')?.focus()
    return
  }
  if (!categoryValid.value) { publishError.value = '分类最多 20 字，仅支持中文、字母、数字、空格、短横线和下划线。'; return }
  uploading.value = true
  try {
    const selected = await uploadSelectedImages()
    if (!sessionCurrent()) return
    const mediaChanged = !editing || selected.length || JSON.stringify(savedImages.value) !== JSON.stringify(original.value.images)
    const images = mediaChanged ? [...savedImages.value, ...selected].join(',') : (rawOriginal.images ?? null)
    if ((images?.length || 0) > postLimits.images) throw new Error('配图地址总长度超限，请减少配图后再试。')
    const value = field => editing && postForm[field] === original.value[field] ? (rawOriginal[field] ?? null) : postText(postForm[field])
    const payload = { title: value('title'), category: value('category'), content: value('content'), images }
    if (editing ? postForm.equipmentId !== original.value.equipmentId : postForm.equipmentId) {
      payload.equipmentId = postForm.equipmentId ? Number(postForm.equipmentId) : null
    }
    const saved = editing ? await api.updatePost(editPostId, payload) : await api.createPost(payload)
    if (!sessionCurrent()) return
    if (!editing) api.trackProductEvent({ eventType: 'PUBLISH_POST', targetType: 'POST', targetId: saved?.postId, sourcePage: 'post-publish' }).catch(() => {})
    finishDraft()
    markCommunityListStale()
    const destination = detailTarget(editing ? editPostId : saved?.postId)
    if (destination && editing && router.options?.history?.state?.back === router.resolve(destination).fullPath) router.back()
    else if (destination) await router.replace(destination)
    else backToCommunity()
  } catch (e) {
    if (sessionCurrent()) publishError.value = e?.message || '未能提交。草稿仍在，可以重试。'
  } finally {
    uploading.value = false
  }
}

onBeforeUnmount(() => {
  disposed = true
  equipmentSequence++
  ++requestVersion
  window.removeEventListener('storage', handleAccountChange)
  window.removeEventListener(getAuthChangedEventName(), handleAccountChange)
  clearPreviewUrls()
})
</script>

<template>
  <div class="publish-shell">
    <PostEquipmentPicker :visible="equipmentPickerOpen" :selected-id="postForm.equipmentId || ''"
      @close="equipmentPickerOpen = false" @select="selectEquipment" />
    <SocialModal :visible="polishing" title="AI 正在润色帖子" @close="stopWaiting">
      <p role="status">只检查你已填写的内容。原稿不会被自动修改。</p>
      <button type="button" class="btn-soft" @click="stopWaiting">停止等待，返回编辑</button>
    </SocialModal>
    <SocialModal :visible="previewOpen" title="帖子预览" wide @close="previewOpen = false">
      <p class="muted">这里预览公开内容；作者和时间由发布后页面显示。</p>
      <div class="preview-paper">
        <span v-if="postText(postForm.category)" class="preview-category">{{ postForm.category }}</span>
        <h3>{{ postText(postForm.title) || '尚未填写标题' }}</h3>
        <div v-if="postForm.equipmentId" class="preview-gear"><AppIcon name="box" :size="17" /> 关联装备：{{ attachedEquipment.name || '装备资料暂不可用' }}</div>
        <p v-if="postText(postForm.content)">{{ postForm.content }}</p>
        <div v-if="media.length" class="preview-post-images">
          <img v-for="(item, index) in media" :key="`${item.url}-${index}`" :src="item.url" :alt="`预览配图 ${index + 1}`" />
        </div>
      </div>
    </SocialModal>

    <section :inert="polishing || undefined" :aria-busy="polishing" class="compose-work">
      <header class="compose-header">
        <button type="button" class="btn-soft compose-back" :disabled="uploading" @click="backToCommunity"><AppIcon name="arrow-right" :size="16" />{{ editing ? '返回帖子' : fromActivity ? '返回活动' : '返回社区' }}</button>
        <div>
          <p class="compose-kicker">社区 / 创作</p>
          <h1>{{ editing ? '编辑帖子' : fromActivity ? '写图文回顾' : '发布社区帖子' }}</h1>
          <p class="compose-intro">{{ editing ? '确认保存后，改动才会显示在公开页面。' : '分享练习、装备经验或滑行路线。发布需要填写标题和正文。' }}</p>
        </div>
      </header>
      <div v-if="!startReady" class="card compose-state" :role="editError ? 'alert' : 'status'">
        <p>{{ editError || '正在读取已发布的帖子…' }}</p>
        <button v-if="editError && !accessDenied" type="button" class="btn-soft" @click="loadExistingPost">重新读取</button>
      </div>
      <form v-else class="compose-grid" @submit.prevent="publishPost">
        <section class="compose-main card" aria-labelledby="post-writing-title">
          <div class="section-title"><h2 id="post-writing-title">帖子内容</h2><p>公开页面会按分类、标题、正文和配图展示。</p></div>
          <div class="field-row">
            <div class="compose-field">
              <label for="post-title">标题 <span>必填 · {{ postForm.title.length }}/{{ postLimits.title }}</span></label>
              <input id="post-title" v-model="postForm.title" :maxlength="postLimits.title" :disabled="uploading" placeholder="帖子标题（如：新手 Ollie 训练心得）" required />
            </div>
            <div class="compose-field">
              <label for="post-category">分类 <span>可选 · 最多 {{ postLimits.category }} 字</span></label>
              <input id="post-category" v-model="postForm.category" :maxlength="postLimits.category" :disabled="uploading" list="post-category-suggestions" placeholder="分类（可自由输入）" />
              <datalist id="post-category-suggestions"><option v-for="item in categoryOptions" :key="item.key" :value="item.key">{{ item.label }}</option></datalist>
              <p v-if="categoriesLoading" class="muted" role="status">分类建议加载中…</p>
              <p v-if="categoriesError" role="alert">分类建议暂时没加载成功。<button type="button" class="btn-soft" @click="loadCategories">重试分类建议</button></p>
            </div>
          </div>
          <div class="compose-field body-field">
            <label for="post-content">正文 <span>{{ postForm.content.length }}/20,000</span></label>
            <textarea id="post-content" v-model="postForm.content" :maxlength="postLimits.content" :disabled="uploading" aria-describedby="post-body-rule" placeholder="写下你的滑板内容..." />
            <p id="post-body-rule" class="muted">{{ keepsShortBody ? '这是旧帖原文。保持原样不受最低字数限制；修改正文时需至少填 8 个非空白字符。' : '提交时必填，至少 8 个非空白字符。' }}</p>
          </div>
          <section class="compose-gear" aria-label="关联装备">
            <div class="compose-gear-info">
              <AppIcon name="box" :size="20" />
              <div>
                <strong>{{ attachedEquipment.name || '关联装备' }}</strong>
                <p class="muted" v-if="!postForm.equipmentId">可选。方便滑友找到同款讨论。</p>
                <p v-else-if="attachedEquipment.state === 'loading'" class="muted" role="status">正在核对装备…</p>
                <p v-else-if="attachedEquipment.state === 'unavailable'" class="muted" role="status">{{ unconfirmedEquipment ? '装备资料暂不可用。重试、换一件或移除关联后再提交。' : '关联的装备已下架，可保留原关联或移除。' }}</p>
                <p v-else class="muted">这件装备会显示在帖子里。</p>
              </div>
            </div>
            <div class="compose-gear-buttons">
              <button v-if="unconfirmedEquipment && attachedEquipment.state === 'unavailable'" type="button" class="btn-soft" :disabled="uploading" @click="loadEquipmentAttachment">重试</button>
              <button type="button" class="btn-soft" :disabled="uploading" @click="equipmentPickerOpen = true">{{ postForm.equipmentId ? '更换装备' : '选择装备' }}</button>
              <button v-if="postForm.equipmentId" type="button" class="btn-soft" :disabled="uploading" @click="postForm.equipmentId = null">移除关联</button>
            </div>
          </section>
          <details v-if="publishWarnings.length" class="publish-warning">
            <summary>发布前有 {{ publishWarnings.length }} 条提醒</summary>
            <ul><li v-for="warning in publishWarnings" :key="warning">{{ warning }}</li></ul>
          </details>
        </section>

        <aside class="compose-aside" aria-label="配图和编辑工具">
          <section class="card craft-panel">
            <div class="panel-head"><h2>配图</h2><span class="muted">{{ media.length }}/{{ maxImageCount }}</span></div>
            <p class="muted">支持 JPG、PNG、GIF、WebP、BMP，每张不超过 10 MB。</p>
            <input ref="fileInputRef" class="file-input" type="file" :accept="imageAccept" multiple @change="onSelectImages" />
            <button type="button" class="btn-soft" :disabled="uploading || media.length >= maxImageCount" @click="triggerSelectImages"><AppIcon name="upload" :size="15" /> 选择本地图片</button>
            <p v-if="uploadMessage" role="status">{{ uploadMessage }}</p>
            <div v-if="media.length" class="preview-grid">
              <div v-for="(item, index) in media" :key="`${item.url}-${index}`" class="preview-item">
                <img :src="item.url" :alt="item.existing ? `已发布的第 ${index + 1} 张图片` : `待发布的第 ${index + 1} 张图片`" />
                <button type="button" :disabled="uploading" :aria-label="`移除第 ${index + 1} 张图片`" @click="removeMedia(item)">移除</button>
              </div>
            </div>
            <button v-if="selectedImages.length" type="button" class="btn-soft" :disabled="uploading" @click="clearImageSelection">清空新增图片</button>
          </section>
          <section class="card craft-panel">
            <h2>AI 润色与草稿</h2>
            <p class="muted">只润色已填写的标题或正文，不补写空白项。是否采用由你决定。</p>
            <button ref="polishButton" type="button" class="btn-soft" :disabled="polishing || uploading" @click="runAiPolish">
              <AppIcon name="refresh" :size="15" />{{ stalePolish ? '重新润色' : 'AI 润色' }}
            </button>
            <button v-if="canUndo" type="button" class="btn-soft" :disabled="uploading" @click="undoAi">撤销上次采用</button>
            <p v-if="aiMessage" class="muted" role="status">{{ aiMessage }}</p>
            <p v-if="hasRestoredDraft" class="draft-restored" role="status">已恢复此标签页的文字草稿。</p>
            <p v-if="draftMessage" class="muted" role="status">{{ draftMessage }}</p>
            <p class="draft-note">文字暂存于此标签页。刷新或离开后，本地新增配图要重新选择。</p>
          </section>
        </aside>

        <section v-if="aiResult" class="ai-panel card" aria-labelledby="post-ai-results">
          <header class="panel-head">
            <div><h2 id="post-ai-results" ref="resultHeading" tabindex="-1">AI 润色建议</h2><p class="muted">逐项比较原稿与建议。只采用你确认的改动，不会自动发布。</p></div>
            <button v-if="suggestions.length" type="button" class="btn-soft" :disabled="stalePolish || uploading || !unapplied.length" @click="applyAiAll">应用全部结果</button>
          </header>
          <p v-if="stalePolish" class="notice" role="status">原稿已修改，这批建议已过期。重新润色可生成与当前草稿匹配的建议。</p>
          <p v-if="!suggestions.length" class="muted" role="status">没有可采用的改动，原稿不变。</p>
          <div v-for="field in suggestions" :key="field" class="ai-field">
            <div class="panel-head"><h3>{{ fieldLabels[field] }}</h3><button type="button" class="btn-soft" :disabled="stalePolish || uploading || !unapplied.includes(field)" @click="applyAiFields([field])">{{ unapplied.includes(field) ? fieldActions[field] : '已采用' }}</button></div>
            <div class="compare-grid">
              <div><span>生成时的原稿</span><p :class="{ 'comparison-empty': !postText(aiOriginal?.[field]) }">{{ aiOriginal?.[field] || '未填写' }}</p></div>
              <div><span>AI 建议</span><p>{{ aiResult[field] }}</p></div>
            </div>
          </div>
          <details v-if="aiResult.summary || aiResult.riskTips.length" class="ai-reference">
            <summary>摘要和提醒（仅供编辑参考，不会发布）</summary>
            <p v-if="aiResult.summary"><strong>摘要：</strong>{{ aiResult.summary }}</p>
            <ul v-if="aiResult.riskTips.length"><li v-for="(tip, index) in aiResult.riskTips" :key="index">{{ tip }}</li></ul>
          </details>
        </section>

        <footer class="compose-actions">
          <p v-if="publishError" class="error" role="alert">{{ publishError }}</p>
          <p v-else class="muted">{{ editing ? '保存前可先预览，未保存的改动不会更新公开页面。' : '确认发布后，帖子会在社区公开显示。' }}</p>
          <div class="publish-controls">
            <button type="button" class="btn-soft" :disabled="uploading || polishing" @click="previewOpen = true">预览帖子</button>
            <button class="btn-primary publish-btn" type="submit" :disabled="uploading || polishing || !hasChanges">{{ uploading ? '提交中…' : editing ? '保存修改' : '确认发布帖子' }}</button>
          </div>
        </footer>
      </form>
    </section>
  </div>
</template>

<style scoped>
.compose-gear { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px 14px; padding: 10px 12px; border: 1px solid var(--lg-border, var(--line)); border-radius: 13px; background: var(--lg-soft, var(--surface-muted)); }
.compose-gear-info, .compose-gear-buttons, .preview-gear { display: flex; align-items: center; gap: 8px; }
.compose-gear-info { flex: 1 1 190px; min-width: 0; }
.compose-gear-info svg { flex-shrink: 0; color: var(--lg-accent, var(--accent)); }
.compose-gear-info p { margin: 2px 0 0; font-size: 12px; }
.compose-gear-info div { overflow-wrap: anywhere; }
.compose-gear-buttons { flex-wrap: wrap; }
.compose-gear-buttons button { min-height: 44px; }
.preview-gear { margin: 8px 0; padding: 8px 10px; border-radius: 10px; background: var(--lg-soft, var(--surface-muted)); }
.publish-shell { max-width: 1112px; margin-inline: auto; padding-bottom: 8px; }
.compose-header { display: grid; grid-template-columns: auto minmax(0,1fr); align-items: start; gap: 16px 22px; margin: 0 0 22px; }
.compose-header h1 { font-size: clamp(29px, 3.6vw, 42px); line-height: 1.16; letter-spacing: -.035em; margin: 0; }
.compose-header p { margin: 7px 0 0; color: var(--lg-muted, var(--text-muted)); }
.compose-header .compose-kicker { margin: 0 0 6px; color: var(--lg-accent, var(--accent)); font-size: 13px; font-weight: 700; }
.compose-back { gap: 7px; margin-top: 2px; }
.compose-back svg { transform: rotate(180deg); }
.compose-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(224px, 260px); gap: 16px 20px; align-items: start; }
.compose-grid .card, .compose-state { min-width: 0; padding: 20px; border-radius: 20px; background: var(--lg-surface, var(--surface)); box-shadow: none; }
.compose-state p { margin: 0 0 12px; }
.compose-main, .craft-panel, .compose-aside { display: grid; gap: 14px; }
.section-title h2, .compose-aside h2, .ai-panel h2 { font-size: 18px; line-height: 25px; margin: 0; }
.section-title p, .compose-aside p, .ai-panel p { margin: 0; font-size: 14px; line-height: 1.55; color: var(--lg-muted, var(--text-muted)); }
.section-title p { margin-top: 4px; }
.field-row { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(148px, 1fr); gap: 14px; }
.compose-field { display: grid; align-content: start; gap: 6px; min-width: 0; }
.compose-field p { margin: 0; font-size: 13px; }
.compose-field label { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 2px 8px; color: var(--lg-text, var(--text)); font-size: 14px; font-weight: 700; }
.compose-field label span { color: var(--lg-muted, var(--text-muted)); font-size: 12px; font-weight: 500; }
.compose-field input, .compose-field textarea { min-height: 46px; border-radius: 11px; min-width: 0; width: 100%; font-size: 16px; }
.compose-field textarea { min-height: 246px; line-height: 26px; resize: vertical; }
.compose-aside .craft-panel { gap: 10px; }
.compose-aside .draft-note { padding-top: 9px; margin-top: 2px; border-top: 1px solid var(--lg-border, var(--line)); font-size: 12px; }
.compose-aside .draft-restored { color: var(--lg-accent, var(--accent)); font-weight: 650; }
.panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px; }
.ai-panel { grid-column: 1 / -1; display: grid; gap: 12px; }
.ai-panel h2 + p { margin-top: 3px; }
.ai-panel .notice { padding: 9px 11px; color: var(--lg-text, var(--text)); }
.ai-field { padding: 12px; border: 1px solid var(--lg-border, var(--line)); border-radius: 13px; min-width: 0; }
.ai-field h3 { margin: 0; font-size: 15px; }
.compare-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 8px; margin-top: 8px; }
.compare-grid > div, .notice, .publish-warning, .ai-reference, .preview-paper { padding: 11px; min-width: 0; background: var(--lg-soft, var(--surface-muted)); border-radius: 11px; }
.compare-grid > div:nth-child(2) { background: var(--lg-tone, var(--surface-muted)); }
.compare-grid span { color: var(--lg-muted, var(--text-muted)); font-size: 12px; }
.compare-grid p, .ai-reference li, .preview-paper p { color: var(--lg-text, var(--text)); margin: 4px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.compare-grid .comparison-empty { color: var(--lg-muted, var(--text-muted)); }
.ai-reference summary, .publish-warning summary { cursor: pointer; font-weight: 650; }
.ai-reference ul, .publish-warning ul { margin-bottom: 0; }
.ai-reference p { margin-top: 6px; }
.file-input { display: none; }
.preview-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(75px, 1fr)); gap: 8px; }
.preview-item { min-width: 0; }
.preview-item img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px; display: block; }
.preview-item button { margin-top: 4px; width: 100%; }
.compose-actions { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px 16px; padding: 11px 13px; border: 1px solid var(--lg-border, var(--line)); border-radius: 14px; background: var(--lg-surface, var(--surface)); }
.compose-actions p { margin: 0; font-size: 13px; }
.publish-controls { display: flex; margin-left: auto; flex-wrap: wrap; gap: 8px; }
.publish-btn { min-width: 140px; }
.compose-header button, .craft-panel button, .ai-panel button, .publish-controls button { min-height: 44px; }
.preview-paper { margin-top: 10px; padding: 15px; }
.preview-paper h3 { margin: 5px 0 8px; font-size: clamp(22px, 4.5vw, 32px); overflow-wrap: anywhere; }
.preview-category { font-size: 13px; color: var(--lg-accent, var(--accent)); }
.preview-post-images { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr)); gap: 8px; margin-top: 12px; }
.preview-post-images img { width: 100%; max-height: 230px; object-fit: contain; border-radius: 10px; }
@media (max-width: 760px) {
  .compose-header { grid-template-columns: minmax(0, 1fr); gap: 9px; margin-bottom: 15px; }
  .compose-back { justify-self: start; }
  .compose-grid { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .compose-grid .card, .compose-state { padding: 14px; }
  .compose-field textarea { min-height: 176px; }
  .field-row, .compare-grid { grid-template-columns: minmax(0,1fr); gap: 10px; }
  .publish-controls { width: 100%; }
  .publish-controls button { flex: 1 1 auto; min-width: 0; }
}
</style>
