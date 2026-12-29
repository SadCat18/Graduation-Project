<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import { api } from '../api'
import { getAuthChangedEventName, getName, getToken } from '../utils/auth'
import { lessonMedia } from '../utils/lessonMedia'

const router = useRouter()
const route = useRoute()

const quickQuestionPool = [
  '新手如何选择第一块滑板？',
  'Ollie 总是跳不起来怎么办？',
  '摔倒时怎么保护手腕和膝盖？',
  '我适合参加什么同城活动？',
  '滑板轴承应该怎么保养？',
  '怎么判断自己是 Regular 还是 Goofy？',
  '练习前怎么热身比较好？',
  'Kickflip 前需要先会哪些动作？',
  '雨后路面还能滑吗？',
  '一个人练滑板怎么安排计划？',
  '滑板场新手应该避开什么区域？',
  '拍动作视频用什么角度更容易看清？'
]

const quickQuestions = ref([])
const quickQuestionBatchKey = ref(0)
const quickRefreshing = ref(false)
let quickQuestionQueue = []
let quickRefreshTimer = null

const categoryRules = [
  { label:'计划', match:['计划','安排'] },
  { label:'场地', match:['活动','滑板场'] },
  { label:'拍摄', match:['视频','角度'] },
  { label:'安全', match:['摔倒','护具','热身','雨后'] },
  { label:'动作', match:['Ollie','Kickflip','跳','脚刹'] },
  { label:'装备', match:['轴承','选择第一块'] },
  { label:'入门', match:['新手','Regular','Goofy'] }
]
const referenceLabels = { TRICK:'动作库', VIDEO:'教学资料', TRAINING_PLAN:'训练计划', TRAINING_TASK:'练习任务', POST:'社区帖子', EQUIPMENT:'装备指南', ACTIVITY:'同城活动', FAQ:'安全提示' }
const draftLimit = 4000
const composerInput = ref(null), sendButton = ref(null)
let composerViewportFrame
const lessonId = computed(() => typeof route.query.lesson === 'string' && /^[1-9]\d{0,14}$/.test(route.query.lesson) ? route.query.lesson : '')
const incomingQuestion = () => typeof route.query.q === 'string' ? route.query.q.trim().slice(0,500) : ''
let messageRequest = 0, relatedRequest = 0, sessionRequest = 0, disposed = false, resettingOwner = false
let draftUser = getToken() && getName() ? getName() : ''
function draftKey(sessionId) {
  return draftUser ? 'skate_coach_draft:' + encodeURIComponent(draftUser) + ':' + encodeURIComponent(sessionId || 'new') : ''
}
function readDraft(sessionId) {
  const key = draftKey(sessionId)
  try { return key ? sessionStorage.getItem(key) || '' : '' } catch { return '' }
}
function writeDraft(sessionId, value) {
  const key = draftKey(sessionId)
  if (!key || resettingOwner) return
  try {
    if (value.trim()) sessionStorage.setItem(key, value.slice(0,draftLimit))
    else sessionStorage.removeItem(key)
  } catch { /* Session storage is optional; the current input remains available. */ }
}
async function focusComposer() {
  await nextTick()
  composerInput.value?.focus({ preventScroll:true })
}

const sessions = ref([])
const sessionsLoading = ref(false)
const sessionsRefreshing = ref(false)
const sessionsError = ref('')
const activeSessionId = ref('')
const currentTitle = ref('新对话')
const messages = ref([welcomeMessage()])
const messagesLoading = ref(false)
const messagesError = ref('')
const historyMessageError = ref(false)
const inputValue = ref('')
const sending = ref(false)
const slowReply = ref(false)
let slowReplyTimer
// Keep the recoverable draft until a real answer arrives. A sent question is
// represented by its chat bubble only, never duplicated in the disabled field.
const composerText = computed({
  get: () => sending.value ? '' : inputValue.value,
  set: value => { if (!sending.value) inputValue.value = value }
})
function stopWaiting() {
  window.clearTimeout(slowReplyTimer)
  slowReply.value = false
  sending.value = false
}
const mobilePanel = ref('chat')
const isMobile = ref(false)
const chatBodyRef = ref(null)
const relatedContent = ref(emptyRelated())
const deletingSession = ref('')
const latestAnswer = ref(null)

const activeSession = computed(() =>
  sessions.value.find(item => item.sessionId === activeSessionId.value) || null
)

const hasRelatedContent = computed(() =>
  relatedContent.value.posts.length ||
  relatedContent.value.videos.length ||
  relatedContent.value.activities.length
)

const showStarterQuestions = computed(() => !messagesLoading.value && !messagesError.value && !messages.value.some(item => item.role === 'user'))
const visibleMessages = computed(() => showStarterQuestions.value
  ? messages.value
  : messages.value.filter(item => !item.id.startsWith('welcome-')))
watch(inputValue, value => writeDraft(activeSessionId.value,value), { flush:'sync' })

function welcomeMessage() {
  return {
    id: `welcome-${Date.now()}`,
    role: 'assistant',
    content: '今天想练什么？你可以说说现在会什么、卡在哪里，或直接从下面选一个问题。',
    suggestions: [],
    createTime: ''
  }
}

function emptyRelated() {
  return { posts: [], videos: [], activities: [] }
}

function quickQuestionLabel(question) {
  return categoryRules.find(item => item.match.some(keyword => question.includes(keyword)))?.label || '提问'
}

function shuffleQuestions(list) {
  return [...list].sort(() => Math.random() - 0.5)
}

function refillQuickQuestionQueue(excludedQuestions = []) {
  const excludedSet = new Set(excludedQuestions)
  const preferredPool = quickQuestionPool.filter(item => !excludedSet.has(item))
  quickQuestionQueue = shuffleQuestions(preferredPool.length ? preferredPool : quickQuestionPool)
}

function trackProductEvent(eventType, targetType = 'AI_COACH', targetId = null) {
  api.trackProductEvent({ eventType, targetType, targetId, sourcePage: 'ai-coach' }).catch(() => {})
}

function pickQuickQuestions() {
  const nextQuestions = []
  while (nextQuestions.length < 4 && quickQuestionPool.length) {
    if (!quickQuestionQueue.length) {
      refillQuickQuestionQueue([...quickQuestions.value, ...nextQuestions])
    }
    const nextQuestion = quickQuestionQueue.shift()
    if (!nextQuestion || nextQuestions.includes(nextQuestion)) continue
    nextQuestions.push(nextQuestion)
  }
  quickQuestions.value = nextQuestions
  quickQuestionBatchKey.value += 1
}

function refreshQuickQuestions() {
  if (sending.value || messagesLoading.value || quickRefreshing.value || document.hidden) return
  quickRefreshing.value = true
  pickQuickQuestions()
  window.clearTimeout(quickRefreshTimer)
  quickRefreshTimer = window.setTimeout(() => {
    quickRefreshing.value = false
  }, 360)
}

function extractFirstJsonObjectText(text) {
  const start = text.indexOf('{')
  if (start < 0) return ''
  let inString = false
  let escaped = false
  let depth = 0
  for (let index = start; index < text.length; index += 1) {
    const current = text[index]
    if (escaped) {
      escaped = false
      continue
    }
    if (current === '\\' && inString) {
      escaped = true
      continue
    }
    if (current === '"') {
      inString = !inString
      continue
    }
    if (inString) continue
    if (current === '{') {
      depth += 1
    } else if (current === '}') {
      depth -= 1
      if (depth === 0) return text.slice(start, index + 1)
    }
  }
  return ''
}

function normalizeCoachDisplayContent(content) {
  const text = String(content || '').trim()
  if (!text || !text.includes('"reply"')) return text
  const jsonText = extractFirstJsonObjectText(text)
  if (!jsonText) return text
  try {
    const parsed = JSON.parse(jsonText)
    return typeof parsed?.reply === 'string' && parsed.reply.trim()
      ? parsed.reply.trim()
      : text
  } catch (error) {
    return text
  }
}

function formatCoachContent(content) {
  const normalized = String(content || '').replace(/\r\n/g, '\n').trim()
  if (!normalized) return []

  let stepIndex = 0
  return normalized
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map((line) => {
      const segment = line.match(/^(\d{1,3}\s*[-–—~～至]\s*\d{1,3}\s*(?:分钟|秒))\s*[｜|:：]\s*(.+)$/)
      if (segment) return { type: 'interval', text: segment[2], index: segment[1] }
      const numbered = line.match(/^(\d+)(?:、|\.(?!\d))\s*(.+)$/)
      const bullet = line.match(/^[-•]\s*(.+)$/)
      const text = numbered?.[2] || bullet?.[1] || line
      const isSafety = /^(?:安全提醒|注意|提醒|请先停|一旦明显|出现疼痛)/.test(text)
      const looksLikeStep = !!numbered || !!bullet || /^(先|再|然后|最后|第一|第二|第三|第四)/.test(text)

      if (isSafety) return { type: 'tip', text, index: '!' }
      if (looksLikeStep) {
        stepIndex += 1
        return { type: 'step', text, index: numbered?.[1] || stepIndex }
      }
      return { type: 'text', text, index: '' }
    })
}

function isCoachHistoryApiUnavailable(error) {
  const status = error?.response?.status
  const message = String(error?.response?.data?.message || error?.message || '').toLowerCase()
  return status === 404 || message.includes('no static resource')
}

function formatSessionTime(value) {
  if (!value) return '刚刚更新'
  return String(value).replace('T', ' ').slice(0, 16)
}

function formatActivityTime(value) {
  if (!value) return '时间待定'
  return String(value).replace('T', ' ').slice(0, 16)
}

function alignEditingComposer() {
  const input = composerInput.value
  if (window.innerWidth > 520 || !input || document.activeElement !== input) return
  window.cancelAnimationFrame(composerViewportFrame)
  composerViewportFrame = window.requestAnimationFrame(() => {
    if (document.activeElement !== input || !input.isConnected) return
    const viewport = window.visualViewport
    if (viewport && viewport.scale > 1.05) return // Respect manual zoom.
    const visibleBottom = (viewport?.offsetTop || 0) + (viewport?.height || window.innerHeight)
    const dock = document.querySelector('.mobile-bottom-nav')?.getBoundingClientRect()
    const lowerEdge = dock?.height ? Math.min(dock.top, visibleBottom) : visibleBottom
    const controlsBottom = Math.max(input.getBoundingClientRect().bottom, sendButton.value?.getBoundingClientRect().bottom || 0)
    const overlap = Math.ceil(controlsBottom + 8 - lowerEdge)
    if (overlap > 0) window.scrollBy({ top:overlap, behavior:'instant' })
  })
}
function syncViewport() {
  isMobile.value = window.innerWidth <= 960
  if (!isMobile.value) {
    mobilePanel.value = 'chat'
  }
  alignEditingComposer()
}

function canSendText(text) {
  const length = String(text || '').trim().length
  return !sending.value && !messagesLoading.value && !sessionsLoading.value && !deletingSession.value && length > 0 && length <= draftLimit
}

function createMessage(role, content, extra = {}) {
  return {
    id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    content,
    suggestions: Array.isArray(extra.suggestions) ? extra.suggestions : [],
    references: Array.isArray(extra.references) ? extra.references : [],
    createTime: extra.createTime || ''
  }
}

function applyRelatedContent(result) {
  relatedContent.value = {
    posts: Array.isArray(result?.relatedPosts) ? result.relatedPosts : [],
    videos: Array.isArray(result?.relatedVideos) ? result.relatedVideos : [],
    activities: Array.isArray(result?.relatedActivities) ? result.relatedActivities : []
  }
}

function resetConversation() {
  messageRequest++; relatedRequest++; latestAnswer.value = null; messagesLoading.value = false
  activeSessionId.value = ''
  currentTitle.value = '新对话'
  messages.value = [welcomeMessage()]
  messagesError.value = ''; historyMessageError.value = false
  inputValue.value = readDraft('')
  relatedContent.value = emptyRelated()
}

function confirmDeleteSession(sessionId) {
  if (sending.value || messagesLoading.value || deletingSession.value) return
  if (!window.confirm('确定删除这段对话？删除后无法恢复。')) return
  deleteSession(sessionId)
}

async function deleteSession(sessionId) {
  deletingSession.value = sessionId
  const owner = draftUser
  try {
    await api.aiCoachDeleteSession(sessionId)
    if (disposed || owner !== draftUser) return
    writeDraft(sessionId, '')
    if (activeSessionId.value === sessionId) {
      resetConversation()
    }
    await loadSessions(false)
  } catch (error) {
    if (!disposed && owner === draftUser) alert('未能删除这段对话，请稍后再试。')
  } finally {
    if (owner === draftUser) deletingSession.value = ''
  }
}

async function scrollToAnswer(restoreFocus = false) {
  await nextTick()
  if (!chatBodyRef.value || !latestAnswer.value) return
  const node = chatBodyRef.value.querySelector('[data-latest-answer="true"]')
  if (!node) return
  if (restoreFocus && (document.activeElement === document.body || document.activeElement === node.closest('.coach-studio')?.querySelector('h1'))) {
    node.focus({ preventScroll:true })
  }
  chatBodyRef.value.scrollTop += node.getBoundingClientRect().top - chatBodyRef.value.getBoundingClientRect().top - 12
}
async function scrollToBottom() {
  await nextTick()
  if (!chatBodyRef.value) return
  chatBodyRef.value.scrollTop = chatBodyRef.value.scrollHeight
}

async function loadSessions(keepCurrent = true, background = false) {
  const request = ++sessionRequest
  sessionsLoading.value = !background
  sessionsRefreshing.value = background
  sessionsError.value = ''
  try {
    const result = await api.aiCoachSessions()
    if (disposed || request !== sessionRequest) return
    sessions.value = Array.isArray(result) ? result : []

    if (activeSession.value) currentTitle.value = activeSession.value.title || currentTitle.value
    if (!keepCurrent) return
    if (!activeSessionId.value) {
      const preferred = sessions.value.find(item => String(item.sessionId) === route.query.session)
      if (preferred) await openSession(preferred.sessionId, true)
      else if (route.query.session) {
        historyMessageError.value = true
        messagesError.value = '这段历史会话已不可用。'
      } else if (sessions.value.length && !inputValue.value.trim() && !lessonId.value && !incomingQuestion()) await openSession(sessions.value[0].sessionId)
    }
  } catch (error) {
    if (disposed || request !== sessionRequest) return
    sessionsError.value = isCoachHistoryApiUnavailable(error)
      ? '历史会话暂不可用，不能确认是否有历史记录。'
      : '历史会话加载失败，请检查网络后重试。'
  } finally {
    if (request === sessionRequest) {
      sessionsLoading.value = false
      sessionsRefreshing.value = false
    }
  }
}

async function checkHistory() {
  if (sending.value || sessionsLoading.value) return
  if (isMobile.value) mobilePanel.value = 'sessions'
  await loadSessions(false)
}

async function openSession(sessionId, restoreFocus = false) {
  if (sending.value || !sessionId || (sessionId === activeSessionId.value && !messagesError.value)) return
  const request = ++messageRequest
  relatedRequest++; latestAnswer.value = null
  activeSessionId.value = sessionId
  inputValue.value = readDraft(sessionId)
  currentTitle.value = sessions.value.find(item => item.sessionId === sessionId)?.title || '历史对话'
  messagesLoading.value = true
  messagesError.value = ''; historyMessageError.value = false
  relatedContent.value = emptyRelated()
  if (isMobile.value) {
    mobilePanel.value = 'chat'
  }

  try {
    const result = await api.aiCoachSessionMessages(sessionId)
    if (disposed || request !== messageRequest) return
    currentTitle.value = result?.title || currentTitle.value
    messages.value = (result?.messages || []).map(item => ({
      id: `${item.role}-${item.createTime || Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      role: String(item.role || '').toUpperCase() === 'ASSISTANT' ? 'assistant' : 'user',
      content: item.content || '',
      createTime: item.createTime || '',
      suggestions: Array.isArray(item.suggestions) ? item.suggestions : [],
      references: Array.isArray(item.references) ? item.references : []
    }))
    if (!messages.value.length) messages.value = [welcomeMessage()]
    const answerIndex = messages.value.findLastIndex(item => item.role === 'assistant' && !item.id.startsWith('welcome-'))
    const question = messages.value.slice(0, answerIndex).findLast(item => item.role === 'user')?.content
    const answer = messages.value[answerIndex]
    if (question && answer) {
      latestAnswer.value = answer.id
      void loadRelatedContentAsync(question, normalizeCoachDisplayContent(answer.content), sessionId)
    }
  } catch (error) {
    if (disposed || request !== messageRequest) return
    historyMessageError.value = true
    messagesError.value = isCoachHistoryApiUnavailable(error)
      ? '这段历史消息暂不可用。'
      : '历史消息加载失败，请检查网络后重试。'
    messages.value = []
  } finally {
    if (request === messageRequest) {
      messagesLoading.value = false
      if (latestAnswer.value) await scrollToAnswer(restoreFocus)
    }
  }
}

async function sendMessage(text = inputValue.value) {
  const content = String(text || '').trim()
  if (!canSendText(content)) return

  const before = activeSessionId.value, request = ++messageRequest
  relatedRequest++; latestAnswer.value = null
  const userMessage = createMessage('user',content)
  messages.value.push(userMessage)
  sending.value = true
  slowReplyTimer = window.setTimeout(() => { slowReply.value = true }, 8000)
  messagesError.value = ''; historyMessageError.value = false
  relatedContent.value = emptyRelated()
  await scrollToBottom()

  try {
    if (disposed || request !== messageRequest) return
    const result = await api.aiCoachChat({
      message: content,
      sessionId: before || undefined
    })
    if (disposed || request !== messageRequest) return
    const reply = typeof result?.reply === 'string' ? result.reply.trim() : ''
    if (!reply) throw new Error('AI_RESPONSE_EMPTY')
    inputValue.value = '' // Clear the original session draft only after a usable answer.
    trackProductEvent('ASK_AI_COACH')

    if (result?.sessionId) activeSessionId.value = result.sessionId
    if (!before) currentTitle.value = '当前对话'

    messages.value.push(
      createMessage(
        'assistant',
        reply,
        { suggestions: result?.suggestions || [], references: result?.references || [] }
      )
    )

    latestAnswer.value = messages.value.at(-1)?.id
    applyRelatedContent(result || {})
    void loadRelatedContentAsync(content, reply, activeSessionId.value)
    // A slow sidebar must not hold the reply, composer or next question hostage.
    void loadSessions(false, true)
  } catch {
    if (disposed || request !== messageRequest) return
    messages.value = messages.value.filter(item => item.id !== userMessage.id)
    messagesError.value = '暂时没收到回复，问题已保留。先看看历史会话，避免重复发送。'
  } finally {
    if (!disposed && request === messageRequest) {
      stopWaiting()
      if (messagesError.value) await scrollToBottom()
      else await scrollToAnswer()
    }
  }
}

async function loadRelatedContentAsync(question, reply, sessionId) {
  const request = ++relatedRequest
  try {
    const result = await api.aiCoachRelatedContent({ question, reply })
    if (!disposed && request === relatedRequest && sessionId === activeSessionId.value && result) {
      applyRelatedContent(result)
    }
  } catch (error) {
    // Related content is optional; the chat answer should not fail because of it.
  }
}

function chooseQuestion(question) {
  if (!canSendText(question)) return
  const current = inputValue.value.trim()
  const next = current && current !== question ? current + '\n' + question : question
  if (next.length <= draftLimit) inputValue.value = next
  focusComposer()
}

function startNewConversation() {
  if (sending.value || messagesLoading.value) return
  if (activeSessionId.value || historyMessageError.value) resetConversation()
  mobilePanel.value = 'chat'
  focusComposer()
}

async function handleEnter(event) {
  if (event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  await sendMessage()
}

function goPostDetail(postId) {
  if (!postId) return
  router.push(`/community/post/${postId}`)
}

function goActivity(activity) {
  const id = Number(activity?.activityId)
  if (Number.isSafeInteger(id) && id > 0) router.push('/activities/' + id)
}

function openVideo(video) {
  const videoId = Number(video?.videoId)
  if (Number.isSafeInteger(videoId) && videoId > 0) router.push({
    path:'/videos/' + videoId, query:{ from:'ai-coach', ...(activeSessionId.value ? {session:activeSessionId.value} : {}) }
  })
}
function resourceLabel(reference) { return referenceLabels[reference.sourceType] || '站内资料' }
function validReference(reference) {
  if (reference.sourceType === 'FAQ') return false
  if (reference.sourceType === 'VIDEO') return reference.routePath === '/videos/' + reference.sourceId && /^[1-9]\d*$/.test(reference.sourceId)
  return typeof reference.routePath === 'string' && /^\/(?:skate(?:\?|$)|videos\/\d+(?:\?|$)|community\/post\/\d+(?:\?|$)|activities\/\d+(?:\?|$))/.test(reference.routePath)
}

function showSources(item) {
  return item.role === 'assistant' && !(messagesError.value && item === messages.value.at(-1))
}

function primaryPractice(references = []) {
  const available = references.filter(validReference)
  return available.find(reference => /[?&]taskId=\d+(?:&|$)/.test(reference.routePath)) ||
    available.find(reference => /[?&]trickId=\d+(?:&|$)/.test(reference.routePath))
}
function extraReferences(references = []) {
  const main = primaryPractice(references)
  return references.filter(reference => reference !== main)
}

async function openReference(reference) {
  if (!validReference(reference)) return
  // Keep the originating conversation on the Back entry, even if the list reorders.
  const session = activeSessionId.value
  if (session && session !== route.query.session) {
    await router.replace({ query: { session, ...(lessonId.value ? { lesson: lessonId.value } : {}) } })
    if (disposed || session !== activeSessionId.value) return
  }
  if (reference.sourceType === 'VIDEO' && reference.sourceId) return openVideo({videoId:reference.sourceId})
  router.push(reference.routePath)
}

function onCoachAuthChanged() {
  resettingOwner = true
  sessionRequest++; draftUser = getToken() && getName() ? getName() : ''
  sessions.value = []; sessionsLoading.value = false; sessionsRefreshing.value = false
  stopWaiting()
  deletingSession.value = ''
  resetConversation()
  resettingOwner = false
  if (draftUser) void loadSessions()
}

onMounted(async () => {
  syncViewport()
  window.addEventListener('resize', syncViewport)
  window.visualViewport?.addEventListener('resize', alignEditingComposer)
  window.addEventListener(getAuthChangedEventName(), onCoachAuthChanged)
  pickQuickQuestions()
  inputValue.value = readDraft('')
  const prompt = incomingQuestion()
  if (prompt && !inputValue.value.includes(prompt)) {
    const separator = inputValue.value ? '\n\n' : ''
    inputValue.value = (inputValue.value + separator + prompt).slice(0,draftLimit)
  }
  await loadSessions()
})
onBeforeUnmount(() => {
  disposed = true
  window.clearTimeout(slowReplyTimer)
  window.removeEventListener('resize', syncViewport)
  window.visualViewport?.removeEventListener('resize', alignEditingComposer)
  window.cancelAnimationFrame(composerViewportFrame)
  window.removeEventListener(getAuthChangedEventName(), onCoachAuthChanged)
  window.clearTimeout(quickRefreshTimer)
})
</script>

<template>
  <div class="coach-studio">
    <header class="coach-hero">
      <div><h1>AI 滑板老师</h1>
        <p class="hero-text">从站姿到落地，聊聊你卡在哪一步。</p>
      </div>
      <RouterLink class="coach-lesson-link" to="/skate?tab=tricks">学习路径 <AppIcon name="arrow-right" :size="16" /></RouterLink>
      <div class="mobile-switch" role="group" aria-label="切换教练工作区">
        <button type="button" class="btn-soft" :class="{ active: mobilePanel === 'sessions' }" :aria-pressed="mobilePanel === 'sessions'" @click="mobilePanel = 'sessions'">
          会话列表
        </button>
        <button type="button" class="btn-soft" :class="{ active: mobilePanel === 'chat' }" :aria-pressed="mobilePanel === 'chat'" @click="mobilePanel = 'chat'">
          当前对话
        </button>
      </div>
    </header>

    <div class="coach-layout">
      <aside v-show="!isMobile || mobilePanel === 'sessions'" class="card session-card">
        <div class="section-head session-head">
          <h2>历史会话</h2>
          <button type="button" class="btn-primary new-session-btn" :disabled="sending || messagesLoading" @click="startNewConversation">
            <AppIcon name="plus" :size="14" />
            新建对话
          </button>
        </div>

        <div v-if="sessionsLoading" class="coach-loading" role="status">
          正在加载历史会话…
          <span v-for="i in 3" :key="i" class="coach-line" aria-hidden="true"></span>
        </div>
        <div v-else-if="sessionsError">
          <p role="alert" class="error">{{ sessionsError }}</p>
          <button type="button" class="btn-soft" :disabled="sending" @click="loadSessions()">重新加载会话</button>
        </div>

        <div v-else-if="!sessions.length && sending" class="session-pending">
          <AppIcon name="comment" :size="17" />
          <span>当前对话</span>
        </div>
        <div v-else-if="!sessions.length && sessionsRefreshing" class="coach-loading" role="status">
          正在更新会话…
          <span class="coach-line" aria-hidden="true"></span>
        </div>
        <div v-else-if="!sessions.length && activeSessionId" class="session-empty">
          <p>这段对话还没出现在列表里。</p>
          <button type="button" class="btn-soft" @click="checkHistory">刷新会话</button>
        </div>
        <div v-else-if="!sessions.length" class="session-empty">
          <p>你还没有历史会话。</p>
          <button v-if="isMobile" type="button" class="btn-soft" @click="startNewConversation">开始第一段对话</button>
        </div>

        <div v-else class="session-list">
          <div
            v-for="item in sessions"
            :key="item.sessionId"
            :class="['session-item', { active: item.sessionId === activeSessionId }]"
          >
            <button type="button" class="session-item-main" :aria-current="item.sessionId === activeSessionId ? 'true' : undefined" :disabled="sending" @click="openSession(item.sessionId)">
              <span class="session-title">{{ item.title || '未命名会话' }}</span>
              <span class="session-time">{{ formatSessionTime(item.updateTime) }}</span>
            </button>
            <button
              type="button"
              class="session-delete-btn"
              :disabled="sending || messagesLoading || !!deletingSession"
              :title="'删除 ' + (item.title || '这段对话')"
              @click.stop="confirmDeleteSession(item.sessionId)"
            >
              <AppIcon name="x" :size="13" />
            </button>
          </div>
        </div>
      </aside>

      <section v-show="!isMobile || mobilePanel === 'chat'" class="chat-column">
        <div class="card chat-card">
          <div class="section-head chat-head">
            <div>
              <h2>{{ !activeSessionId && sending ? '当前对话' : currentTitle }}</h2>
              <p v-if="activeSession?.updateTime" class="muted">最近更新：{{ formatSessionTime(activeSession.updateTime) }}</p>
            </div>
          </div>

          <p v-if="lessonId" class="lesson-context"><RouterLink :to="'/videos/' + lessonId">回看原课程</RouterLink></p>
          <div ref="chatBodyRef" class="chat-body" role="log" aria-label="对话内容" aria-live="polite">

            <div v-if="messagesLoading" class="coach-loading" role="status">
              正在载入历史消息…
              <span v-for="i in 3" :key="i" class="coach-line" aria-hidden="true"></span>
            </div>
            <p v-if="historyMessageError" class="error" role="alert">{{ messagesError }}</p>
            <button v-if="historyMessageError && activeSessionId && !messagesLoading" type="button" class="btn-soft" @click="openSession(activeSessionId)">重新加载历史消息</button>

            <template v-if="!messagesLoading">
              <div
                v-for="item in visibleMessages"
                :key="item.id"
                :data-latest-answer="item.id === latestAnswer"
                :tabindex="item.id === latestAnswer ? -1 : undefined"
                :class="['message-row', `message-${item.role}`]"
              >
                <div class="avatar-chip" aria-hidden="true">
                  <AppIcon :name="item.role === 'assistant' ? 'skateboard' : 'user'" :size="16" />
                </div>
                <div class="message-card">
                  <div class="message-meta">
                    <div class="message-role">{{ item.role === 'assistant' ? 'AI 滑板老师' : '我' }}</div>
                    <span v-if="item.createTime" class="message-time">{{ formatSessionTime(item.createTime) }}</span>
                  </div>
                  <p v-if="item.role === 'user'" class="message-content">{{ item.content }}</p>
                  <div v-else class="message-content coach-answer">
                    <p
                      v-for="(block, index) in formatCoachContent(normalizeCoachDisplayContent(item.content))"
                      :key="`${item.id}-answer-${index}`"
                      :class="['coach-answer-line', `is-${block.type}`]"
                    >
                      <span v-if="block.type !== 'text'" class="answer-index">{{ block.index }}</span>
                      <span>{{ block.text }}</span>
                    </p>
                  </div>
                  <button v-if="showSources(item) && primaryPractice(item.references)" type="button"
                    class="coach-practice" @click="openReference(primaryPractice(item.references))">
                    去练习：{{ primaryPractice(item.references).title }}
                  </button>
                  <details v-if="showSources(item) && extraReferences(item.references).length" class="coach-references">
                    <summary class="coach-references-title">查看参考资料（{{ extraReferences(item.references).length }}）</summary>
                    <div class="coach-reference-list">
                      <component
                        v-for="reference in extraReferences(item.references)"
                        :is="validReference(reference) ? 'button' : 'span'"
                        :key="`${reference.sourceType}-${reference.sourceId}-${reference.title}`"
                        :type="validReference(reference) ? 'button' : undefined"
                        class="coach-reference-card"
                        @click="openReference(reference)"
                      >
                        <span class="coach-reference-type">{{ resourceLabel(reference) }} <AppIcon v-if="validReference(reference)" name="arrow-right" :size="13" /></span>
                        <span class="coach-reference-title">{{ reference.title }}</span>
                      </component>
                    </div>
                  </details>
                  <details v-if="item.role === 'assistant' && item.suggestions?.length" class="suggestion-wrap">
                    <summary class="suggestion-title">继续问</summary>
                    <div class="suggestion-list">
                      <button
                        v-for="suggestion in item.suggestions"
                        :key="suggestion"
                        type="button"
                        class="btn-soft suggestion-chip"
                        :disabled="sending || sessionsLoading || !!deletingSession"
                        @click="chooseQuestion(suggestion)"
                      >
                        {{ suggestion }}
                      </button>
                    </div>
                  </details>
                </div>
              </div>

              <div v-if="sending" class="coach-wait" role="status" aria-atomic="true">
                <div class="coach-wait-bubble">
                  <svg aria-hidden="true" focusable="false" class="wait-track" width="64" height="38" viewBox="0 0 64 38" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
                    <path class="wait-ground" d="M4 32h56" />
                    <path class="wait-line" d="M3 25h8m-5-4h9M52 29h8" />
                    <g class="wait-deck">
                      <path d="M12 17q4 4 10 4h20q6 0 10-4l1 2q-4 5-11 5H22q-7 0-11-5Z" stroke-width="1.6" fill="var(--lg-mark)" />
                      <path d="M22 24v2m20-2v2" stroke-width="2"/>
                      <circle cx="22" cy="28.5" r="2.5" stroke-width="1.8" />
                      <circle cx="42" cy="28.5" r="2.5" stroke-width="1.8" />
                    </g>
                  </svg>
                  <span>{{ slowReply ? '这次回复比平时慢，问题已保留。' : '正在准备回答…' }}</span>
                </div>
              </div>
            </template>
        <details v-if="hasRelatedContent && !(messages.at(-1)?.references?.length)" class="related-card" aria-label="延伸阅读">
          <summary class="related-head">更多站内内容</summary>

          <div v-if="relatedContent.posts.length" class="related-block">
            <div class="related-label">相关帖子</div>
            <button
              v-for="post in relatedContent.posts"
              :key="post.postId"
              type="button"
              class="related-item"
              @click="goPostDetail(post.postId)"
            >
              <span class="related-title">{{ post.title }}</span>
              <span class="related-meta">{{ post.category || '社区帖子' }} / {{ formatSessionTime(post.createTime) }}</span>
            </button>
          </div>

          <div v-if="relatedContent.videos.length" class="related-block">
            <div class="related-label">相关教学</div>
            <button
              v-for="video in relatedContent.videos"
              :key="video.videoId"
              type="button"
              class="related-item"
              @click="openVideo(video)"
            >
              <span class="related-title">{{ video.title }}</span>
              <span class="related-meta">{{ lessonMedia(video.url).direct || lessonMedia(video.url).external ? '教学视频' : '文字课程' }}</span>
            </button>
          </div>

          <div v-if="relatedContent.activities.length" class="related-block">
            <div class="related-label">相关活动</div>
            <button
              v-for="activity in relatedContent.activities"
              :key="activity.activityId"
              type="button"
              class="related-item"
              @click="goActivity(activity)"
            >
              <span class="related-title">{{ activity.title }}</span>
              <span class="related-meta">
                {{ activity.city || '未设置城市' }}{{ activity.district ? ` / ${activity.district}` : '' }}
                / {{ formatActivityTime(activity.activityTime) }}
              </span>
              <span v-if="activity.activityType" class="related-desc">{{ activity.activityType }}</span>
            </button>
          </div>
        </details>
            <div v-if="messagesError && !historyMessageError" class="coach-recovery">
              <p class="error" role="alert">{{ messagesError }}</p>
              <button type="button" class="btn-soft" :disabled="sessionsLoading" @click="checkHistory">查看历史会话</button>
            </div>
          </div>

          <div class="composer">
            <details v-if="showStarterQuestions" :key="isMobile" :open="!isMobile" class="quick-start">
              <summary>试试这些问题</summary>
            <TransitionGroup
              name="quick-suggestion"
              tag="div"
              class="quick-strip"
              :class="{ 'is-refreshing': quickRefreshing }"
            >
              <button
                v-for="question in quickQuestions"
                :key="`${quickQuestionBatchKey}-${question}`"
                type="button"
                class="btn-soft quick-pill"
                :disabled="sending || messagesLoading || sessionsLoading"
                @click="chooseQuestion(question)"
              >
                <small class="quick-pill-tag">{{ quickQuestionLabel(question) }}</small>
                <span>{{ question }}</span>
              </button>
              <button
                key="refresh-action"
                type="button"
                :class="['btn-soft', 'refresh-pill', { 'is-refreshing': quickRefreshing }]"
                :disabled="sending || messagesLoading || sessionsLoading || quickRefreshing"
                @click="refreshQuickQuestions"
              >
                <AppIcon name="refresh" :size="13" />
                换一批
              </button>
            </TransitionGroup>
            </details>

            <textarea
              ref="composerInput"
              aria-label="向 AI 滑板老师提问"
              :maxlength="draftLimit"
              v-model="composerText"
              :disabled="sending || messagesLoading"
              :placeholder="sending ? '回复后可以继续追问' : '说说你在练什么，哪里卡住了'"
              @focus="alignEditingComposer"
              @keydown.enter="handleEnter"
            />
            <div class="composer-bar">
              <p v-if="!sending && inputValue" class="muted">Enter 发送 · Shift + Enter 换行<span v-if="!messagesError"> · 草稿</span></p>
              <div class="composer-actions">
                <button
                  type="button"
                  ref="sendButton"
                  class="btn-primary send-btn"
                  :disabled="!canSendText(inputValue) || messagesLoading"
                  @click="sendMessage()"
                >
                  <AppIcon name="comment" :size="15" />
                  {{ sending ? '等待回复' : '发送问题' }}
                </button>
              </div>
            </div>
          </div>
        </div>


      </section>
    </div>
  </div>
</template>


<style scoped>
.coach-studio{max-width:1280px;margin:0 auto 24px;color:var(--lg-text,#152622);display:grid;gap:14px;min-width:0}
.coach-hero{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;padding:8px 0 2px}
.coach-hero h1{font-size:36px;line-height:44px;letter-spacing:-.04em;margin:0}
.hero-text{max-width:55ch;font-size:16px;line-height:26px;margin:3px 0 0;color:var(--lg-muted,#50635c)}
.coach-lesson-link{min-height:44px;display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:22px;background:var(--lg-glass,var(--lg-surface,#fff));border:1px solid var(--lg-edge);color:var(--lg-text);-webkit-backdrop-filter:var(--lg-filter);backdrop-filter:var(--lg-filter);box-shadow:var(--lg-shadow);text-decoration:none}
.coach-layout{display:grid;grid-template-columns:252px minmax(0,1fr);gap:18px;align-items:stretch;height:max(480px,calc(100dvh - 206px));min-width:0}
.coach-layout .card{background:var(--lg-surface,#fff);border:1px solid var(--lg-border,#dce6de);border-radius:20px;box-shadow:none;min-width:0}
.coach-layout .muted{color:var(--lg-muted,#50635c);font-size:13px;line-height:20px;margin:3px 0}
.session-card{display:flex;flex-direction:column;gap:11px;padding:14px;min-height:0}
.section-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;min-width:0}
.section-head h2,.section-head h3{margin:0;font-size:19px;line-height:27px;letter-spacing:-.02em;overflow-wrap:anywhere}
.session-head{flex-direction:column;padding:3px;margin:0}
.coach-layout .card.session-card{background:var(--lg-glass);border-color:var(--lg-edge);-webkit-backdrop-filter:var(--lg-filter);backdrop-filter:var(--lg-filter);box-shadow:var(--lg-shadow)}
.coach-layout .btn-primary{min-height:44px;padding:7px 14px;display:inline-flex;justify-content:center;align-items:center;gap:6px;white-space:normal;border:0;border-radius:15px;background:var(--lg-primary,#205b49);color:var(--lg-on-primary,#fff);box-shadow:none}
.new-session-btn{width:100%;margin-top:4px}
.coach-studio .coach-layout .btn-primary:hover:not(:disabled){background:var(--lg-coal);color:var(--lg-primary)}
[data-color-mode="dark"] .coach-studio .coach-layout .btn-primary:hover:not(:disabled){background:var(--lg-primary-hover);color:var(--lg-on-primary)}
.coach-layout .btn-primary:disabled{background:var(--lg-soft);color:var(--lg-muted);opacity:1}
.coach-layout .btn-primary:disabled svg{opacity:.8}
.coach-layout .btn-primary:focus-visible{outline-color:var(--lg-focus)}
.session-list{display:grid;align-content:start;gap:4px;padding:0 1px 5px;overflow:auto;overscroll-behavior:contain}
.session-item{display:grid;gap:3px;grid-template-columns:minmax(0,1fr) 40px;align-items:center;border-radius:13px;padding:2px}
.session-item.active{background:var(--lg-tone,var(--lg-soft,#edf5ee))}
.session-item-main,.session-delete-btn,.related-item{background:transparent;box-shadow:none;border:0;border-radius:10px;color:var(--lg-text,#152622)}
.session-item-main{display:grid;text-align:left;gap:2px;min-height:52px;padding:6px 8px;min-width:0}
.session-title{font-size:14px;line-height:20px;font-weight:650;overflow-wrap:anywhere}
.session-time,.message-time{font-size:12px;line-height:18px;color:var(--lg-muted,#50635c);font-variant-numeric:tabular-nums}
.session-delete-btn{display:grid;place-items:center;width:40px;height:44px;padding:0}
.session-delete-btn:hover{background:var(--lg-soft,#edf5ee)}
.session-empty{padding:12px 6px;font-size:14px;color:var(--lg-muted)}
.session-pending{display:flex;gap:8px;align-items:center;padding:11px;border-radius:12px;background:var(--lg-tone);color:var(--lg-accent);font-size:14px;font-weight:650}
.coach-loading{display:grid;gap:10px;font-size:14px;color:var(--lg-muted);padding:12px 6px}
.coach-line{display:block;background:var(--lg-tone);height:12px;border-radius:8px}
.coach-line:nth-child(2){width:74%;animation-delay:.18s}
.coach-line:last-child{width:60%;animation-delay:.32s}
.session-empty p{margin:0 0 6px}
.chat-column{min-width:0;min-height:0}
.chat-card{
  --coach-inset:16px;
  --coach-avatar-size:34px;
  --coach-avatar-gap:9px;
  --coach-answer-rail:calc(var(--coach-avatar-size) + var(--coach-avatar-gap));
  --coach-answer-width:44rem;
  height:100%;display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;padding:0;overflow:hidden
}
/* Match the rails even with non-overlay scrollbars. The text length cap
   belongs to the bubble, not the transcript row. */
.chat-head,.lesson-context,.chat-body,.composer{
  padding-inline:var(--coach-inset);
  scrollbar-gutter:stable both-edges;
  scrollbar-width:thin;
}
.chat-head,.lesson-context,.composer{overflow:hidden}
.chat-head{align-items:center;min-height:62px;margin:0;border-bottom:1px solid var(--lg-border,#dce6de);padding-block:11px}
.chat-head>div,.coach-answer-line>span:last-child{min-width:0}
.chat-head h2{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.chat-head .muted{margin:0}
.lesson-context{padding-block:8px;margin:0;font-size:13px;line-height:20px;background:var(--lg-soft,#edf5ee);border-bottom:1px solid var(--lg-border,#dce6de)}
.lesson-context a{color:var(--lg-accent,#217261)}
.chat-body{padding-block:12px;overflow:auto;overscroll-behavior:contain;min-height:0;grid-row:3}
.chat-body .coach-loading{width:auto;max-width:var(--coach-answer-width);margin-inline:var(--coach-answer-rail) 0;padding-inline:0}
.message-row{margin:0 0 16px;display:grid;grid-template-columns:var(--coach-avatar-size) minmax(0,1fr);gap:var(--coach-avatar-gap)}
.message-row.message-user{grid-template-columns:minmax(0,1fr) var(--coach-avatar-size)}
.message-user .message-card{border-top-right-radius:5px}
.message-assistant .message-card{border-top-left-radius:5px}
.message-user .avatar-chip{grid-column:2;grid-row:1}
.message-user .message-card{grid-column:1;grid-row:1;justify-self:end;max-width:min(100%,38rem);background:var(--lg-tone,var(--lg-soft,#edf5ee))}
.avatar-chip{width:var(--coach-avatar-size);height:var(--coach-avatar-size);margin-top:5px;border-radius:12px;display:grid;place-items:center;background:var(--lg-soft,#edf5ee);color:var(--lg-accent,#217261)}
.message-card {min-width: 0; width:fit-content;max-width:min(100%,var(--coach-answer-width));padding:11px 13px;background:var(--lg-soft,#edf5ee);border-radius:15px}
.message-meta{display:flex;gap:7px;align-items:baseline;flex-wrap:wrap;margin-bottom:5px}
.message-role{font-size:13px;font-weight:680;color:var(--lg-muted,#50635c)}
.message-content {margin:0;white-space:pre-wrap;overflow-wrap: anywhere;font-size:16px;line-height:26px}
.coach-answer-line {display:flex;align-items:baseline;gap:7px;overflow-wrap: anywhere;margin:0 0 9px}
.coach-answer-line:last-child{margin:0}
.coach-answer-line.is-interval{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:5px 11px}
.is-interval .answer-index{background:var(--lg-surface);padding:2px 8px;font-size:13px;line-height:21px;border-radius:8px}
.coach-answer-line.is-interval+.coach-answer-line.is-interval{border-top:1px solid var(--lg-border);padding-top:9px}
.coach-answer-line.is-tip{background:var(--lg-surface,#fff);border-radius:10px;padding:5px 8px}
.answer-index{flex:0 0 19px;text-align:center;font-weight:720;color:var(--lg-accent,#217261)}
.coach-references,.suggestion-wrap{margin-top:10px;border-top:1px solid var(--lg-border,#dce6de);padding-top:8px}
.coach-practice{margin-top:12px;min-height:44px;max-width:100%;padding:7px 13px;border-radius:10px;background:var(--lg-primary,#195b49);color:var(--lg-on-primary,#fff);border:0;text-align:left;white-space:normal;overflow-wrap:anywhere}
.coach-references-title,.suggestion-title,.related-head{cursor:pointer;min-height:32px}
.coach-references-title,.suggestion-title{display:list-item;color:var(--lg-muted,#50635c);font-size:13px;line-height:20px;margin-bottom:4px}
.coach-reference-list,.suggestion-list,.quick-strip{display:flex;gap:6px;flex-wrap:wrap}
.coach-reference-card,.suggestion-chip,.quick-pill,.refresh-pill{border:1px solid var(--lg-border,#dce6de);background:var(--lg-surface,#fff);border-radius:11px;box-shadow:none;min-height:44px;max-width:100%;color:var(--lg-text,#152622);padding:5px 9px;text-align:left;font-size:13px;line-height:20px;white-space:normal;overflow-wrap:anywhere}
.coach-reference-card{display:grid;align-content:center;gap:1px;min-width:0}
.coach-reference-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr));gap:7px}
.coach-reference-type{display:flex;align-items:center;gap:5px}
span.coach-reference-card{background:none;border-color:transparent}
button.coach-reference-card:hover:not(:disabled),.related-item:hover:not(:disabled){border-color:var(--lg-accent);color:var(--lg-accent)}
.coach-reference-card:focus-visible,.related-item:focus-visible{outline-offset:1px}
.coach-reference-type,.quick-pill-tag{color:var(--lg-accent,#217261);font-size:12px;font-weight:700}
.coach-reference-title{font-weight:620}
.coach-wait,.coach-recovery{margin:0 0 8px;font-size:14px;line-height:22px}
.coach-wait{margin-inline-start:var(--coach-answer-rail)}
.coach-wait-bubble{display:flex;align-items:center;gap:9px;width:fit-content;max-width:100%;min-height:64px;padding:10px 16px 10px 10px;border:1px solid var(--lg-border);border-radius:5px 20px 20px;background:var(--lg-glass);-webkit-backdrop-filter:var(--lg-filter);backdrop-filter:var(--lg-filter);box-shadow:inset 0 1px var(--lg-edge);font-weight:620}
[data-color-mode="dark"] .coach-wait-bubble{background:var(--lg-surface)}
.wait-track{display:block;flex:none;color:var(--lg-accent)}
.wait-ground{opacity:.35;stroke-width:1.3}
.wait-line{opacity:.65;stroke-width:1.5}
.wait-deck{transform-origin:32px 24px}
.coach-recovery{padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;background:var(--lg-soft);border-radius:14px}
.coach-recovery p{margin:0}
.coach-recovery button{font-size:14px}
@media(prefers-reduced-motion:no-preference){
  .coach-wait-bubble,.message-row[data-latest-answer="true"] .message-card{animation:coach-arrive .24s var(--motion-ease)}
  .wait-deck{animation:coach-ollie 2.2s ease-in-out infinite}
  .wait-line{animation:coach-speed 1.1s ease-in-out infinite}
  .coach-line{animation:coach-pulse 1.5s ease-in-out infinite}
  .coach-lesson-link svg{transition:transform .22s var(--motion-ease)}
  .coach-lesson-link:hover svg{transform:translateX(3px)}
  .quick-suggestion-enter-active{transition:opacity .22s,transform .26s var(--motion-ease)}
  .quick-suggestion-enter-from{opacity:0;transform:translateY(4px)}
}
@keyframes coach-arrive{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
@keyframes coach-ollie{
  0%,15%,88%,100%{transform:translate(0,0)}
  30%{transform:translate(-2px,-1px) rotate(-13deg)}
  47%{transform:translateY(-9px) rotate(-4deg)}
  61%{transform:translate(2px,-6px) rotate(5deg)}
  72%{transform:translate(3px,0)}
}
@keyframes coach-speed{0%,100%{opacity:.2;transform:translateX(2px)}50%{opacity:.8;transform:translateX(-2px)}}
@keyframes coach-pulse{0%,100%{opacity:.46}50%{opacity:1}}
.composer{grid-row:4;border-top:1px solid var(--lg-border,#dce6de);padding-block:11px;display:grid;gap:8px;background:var(--lg-surface,#fff);min-width:0}
.composer textarea{display:block;min-height:64px;height:64px;max-height:180px;resize:vertical;width:100%;max-width:100%;padding:9px 11px;font-size:16px;line-height:24px;box-sizing:border-box;background:var(--lg-surface,#fff);color:var(--lg-text,#152622);border:1px solid var(--lg-border,#dce6de);border-radius:12px}
.composer textarea:disabled{background:var(--lg-soft);color:var(--lg-muted);opacity:1}
.composer textarea:disabled::placeholder{color:var(--lg-muted)}
.composer-actions{margin-left:auto}
.composer-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px}
.quick-start summary{font-size:13px;color:var(--lg-muted,#50635c);cursor:pointer}
.quick-start[open] .quick-strip{margin-top:5px}
.quick-pill{display:grid;align-content:center}
@media(min-width:521px){
  .quick-strip{max-height:116px;overflow:auto}
  .composer{grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:12px}
  .quick-start{grid-column:1/-1}
  .composer-bar{display:contents}
  .composer-bar .muted{grid-row:3;grid-column:1/-1;margin:0}
  .composer-actions{grid-column:2;grid-row:2}
  .composer textarea{grid-row:2}
  .composer{row-gap:0}
  .composer-bar .muted,.quick-start{padding-block:3px}
}
.refresh-pill{display:flex;align-items:center;justify-content:center;gap:4px}
.related-card{max-width:var(--coach-answer-width);margin:0;margin-inline-start:var(--coach-answer-rail);background:var(--lg-surface,#fff);border:1px solid var(--lg-border,#dce6de);border-radius:14px;padding:14px;min-width:0}
.related-block{margin-top:12px}
.related-head{margin:0}
.related-head h3{font-size:16px}
.related-label{font-size:13px;font-weight:690;color:var(--lg-muted,#50635c)}
.related-item{display:grid;gap:2px;width:100%;min-height:44px;text-align:left;padding:7px 0;border-radius:0;border-bottom:1px solid var(--lg-border,#dce6de);overflow-wrap:anywhere}
.related-title{font-size:14px;font-weight:650}
.related-meta,.related-desc{font-size:13px;line-height:20px;color:var(--lg-muted,#50635c)}
[data-color-mode="dark"] .coach-studio .mobile-switch button.active{border-color:var(--lg-primary-border)}
.mobile-switch{display:none}
@media(min-width:961px) and (max-width:980px){.coach-layout{height:max(480px,calc(100dvh - 294px))}}
@media(max-width:960px){.coach-studio{padding-bottom:38px}.coach-layout{grid-template-columns:minmax(0,1fr);height:max(420px,calc(100dvh - 330px))}.mobile-switch{display:flex;gap:6px}.mobile-switch button.active{background:var(--lg-primary,#205b49);color:var(--lg-on-primary,#fff)}}
@media(max-width:520px){
  .coach-layout{height:max(365px,calc(100dvh - 239px))}
  .chat-head{min-height:48px;padding-block:8px}
  .chat-head h2{font-size:16px;line-height:22px}
  .coach-wait-bubble{font-size:13px;gap:5px;padding:8px 9px}
  .wait-track{width:51px}
  .coach-answer-line.is-interval{grid-template-columns:minmax(0,1fr)}
  .is-interval .answer-index{justify-self:start}
  .coach-hero{gap:7px;align-items:center}
  .coach-hero h1{font-size:25px;line-height:32px}
  .hero-text{display:none}
  .mobile-switch{gap:3px;padding:3px;border:1px solid var(--lg-border,#dce6de);border-radius:12px}
  .coach-studio .mobile-switch button.active{background:var(--lg-primary);color:var(--lg-on-primary);border-color:var(--lg-primary-border,transparent)}
  .mobile-switch button{font-size:12px;padding:5px 7px;min-height:44px;white-space:nowrap;box-shadow:none}
  .chat-card{--coach-inset:10px;--coach-avatar-size:0px;--coach-avatar-gap:0px}
  .avatar-chip{display:none}
  .message-row,.message-row.message-user{grid-template-columns:minmax(0,1fr)}
  .quick-start{grid-column:1/-1}
  .quick-start summary{min-height:44px;padding:9px 1px;cursor:pointer;color:var(--lg-accent,#217261);font-weight:630}
  .quick-strip{max-height:96px;overflow:auto}
  .coach-lesson-link{display:none}
  .composer{grid-template-columns:minmax(0,1fr) auto;align-items:center}
  .composer-bar .muted,.composer-actions .send-btn svg{display:none}
  .composer-actions .send-btn{padding:7px 10px;white-space:nowrap}
}
@media(prefers-reduced-transparency:reduce){.coach-lesson-link,.coach-wait-bubble,.coach-layout .card.session-card{-webkit-backdrop-filter:none;backdrop-filter:none;background:var(--lg-surface,#fff)}}
</style>
