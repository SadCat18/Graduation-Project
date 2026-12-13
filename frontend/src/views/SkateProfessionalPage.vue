<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EquipmentTypeArt from '../components/EquipmentTypeArt.vue'
import AppIcon from '../components/AppIcon.vue'
import { api } from '../api'
import { usePublicCategories } from '../utils/publicCategories'
import { sourceLinkLabel } from '../utils/publicDisplay'
import { safeSource } from '../board/state'
import { guideSpecText } from '../board/presentation'
import { getToken } from '../utils/auth'
import { focusContent } from '../utils/pageFocus'

defineOptions({ name: 'SkateProfessionalPage' })

const router = useRouter()
const route = useRoute()
const validTab = value => ['tricks','training','events','equipment'].includes(value) ? value : 'tricks'
const activeTab = ref(validTab(route.query.tab))
function navigateTab(tab) {
  const query = { ...route.query, tab }
  if (tab !== 'tricks') delete query.trickId
  if (tab !== 'training') { delete query.planId; delete query.taskId }
  if (tab !== 'equipment') delete query.equipmentId
  return router.push({ path: '/skate', query })
}
const positiveId = value => typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null
const moduleHeading = ref(null), trickHeading = ref(null)
const routeNotice = ref('')
const trickHistoryLoading = ref(false), trickHistoryError = ref('')
let routeSequence = 0, trickHistorySequence = 0
const checkinDrafts = new Map()
const loading = ref(false)
const actionLoading = ref(false)
const error = ref('')
const success = ref('')

const tricks = ref([])
const trickHistory = ref([])
const selectedTrickId = ref(null)
const plans = ref([])
const selectedPlanDetail = ref(null)
const currentTraining = ref(null)
const events = ref([])
const equipments = ref([])
const equipmentLoading = ref(false), equipmentError = ref('')
let equipmentSequence = 0
const { options: equipmentCategories, loading: categoriesLoading, error: categoriesError, load: loadCategories } = usePublicCategories('equipment')
const planLoading = ref(false), planError = ref(''), requestedPlan = ref(null)
let planSequence = 0
const coverage = computed(() => selectedPlanDetail.value?.scheduleCoverage)
const selectedPlanInProgress = computed(() => !!selectedPlanDetail.value?.plan &&
  currentTraining.value?.userPlan?.planId === selectedPlanDetail.value.plan.planId)
const videos = ref([])

const checkinForm = reactive({
  practiceMinutes: 30,
  masterStatus: 'PRACTICING',
  content: '',
  mediaUrls: '',
  isPublic: '0'
})

const trainingForm = reactive({
  practiceMinutes: 30,
  content: '',
  mediaUrls: ''
})

const eventFilter = reactive({
  city: '',
  eventType: '',
  status: ''
})

const equipmentFilter = reactive({
  category: '',
  suitableLevel: ''
})

const tabs = [
  { key: 'tricks', label: '动作打卡', icon: 'target' },
  { key: 'training', label: '训练计划', icon: 'activity' },
  { key: 'events', label: '赛事活动', icon: 'trophy' },
  { key: 'equipment', label: '装备库', icon: 'box' }
]
const loadedModules = reactive({
  tricks: false,
  training: false,
  events: false,
  equipment: false
})

const trickChineseNames = {
  Ollie: '豚跳',
  Shuvit: '横转',
  Kickflip: '尖翻',
  'Hippy Jump': '人板分离跳',
  Manual: '后轮平衡',
  'Nose Manual': '前轮平衡',
  'Tic Tac': '摆板滑行',
  'No Comply 180': '单脚下地 180',
  Carving: '压弯',
  Powerslide: '甩尾刹停',
  'Fakie Shuvit': '倒滑横转',
  'Fakie Ollie': '倒滑豚跳',
  'Mini Ramp Pump': '小 U 池泵速',
  Nollie: '前脚豚跳',
  'Frontside 180': '正脚 180',
  'Backside 180': '背脚 180',
  'Pop Shuvit': '豚跳横转',
  Heelflip: '跟翻',
  'Varial Kickflip': '变向尖翻',
  '50-50 Grind': '双桥磨',
  Boardslide: '横板滑杆',
  '5-0 Grind': '后桥磨',
  'Drop In': '压板入池',
  'Rock to Fakie': '岩回倒滑',
  Pump: '泵速'
}

const selectedTrick = computed(() => tricks.value.find(item => item.trickId === selectedTrickId.value))
const todayTask = computed(() => currentTraining.value?.nextTask || null)
watch(() => [currentTraining.value?.userPlan?.userPlanId, todayTask.value?.taskId], ([planId, taskId], [previousPlanId, previousTaskId]) => {
  if (planId !== previousPlanId || taskId !== previousTaskId) {
    Object.assign(trainingForm, { practiceMinutes: 30, content: '', mediaUrls: '' })
  }
})
const isLoggedIn = computed(() => !!getToken())
const learningStages = computed(() => buildLearningStages())

function splitTrickName(name) {
  const text = String(name || '').trim()
  const chineseStart = text.search(/[\u4e00-\u9fff]/)
  if (chineseStart === -1) {
    return { english: text, chinese: trickChineseNames[text] || '' }
  }
  return {
    english: text.slice(0, chineseStart).trim() || text,
    chinese: text.slice(chineseStart).trim()
  }
}

function trickEnglishName(name) {
  return splitTrickName(name).english
}

function trickChineseName(name) {
  return splitTrickName(name).chinese
}

function showSuccess(message) {
  success.value = message
  window.clearTimeout(showSuccess.timer)
  showSuccess.timer = window.setTimeout(() => {
    success.value = ''
  }, 2600)
}

function requireLogin() {
  if (isLoggedIn.value) return true
  router.push('/login')
  return false
}

async function loadAll() {
  loading.value = true
  error.value = ''
  try {
    await Promise.all([loadTricks(), loadVideos(), loadCurrentTraining()])
    loadedModules.tricks = true
  } catch (e) {
    error.value = e?.message || '滑板专业模块加载失败'
  } finally {
    loading.value = false
  }
}

async function activateTab(tabKey) {
  if (!tabs.some(tab => tab.key === tabKey)) return
  activeTab.value = tabKey
  if (loadedModules[tabKey]) return

  const loaders = {
    training: loadPlans,
    events: loadEvents,
    equipment: () => Promise.all([loadEquipments(), loadCategories()])
  }
  const loader = loaders[tabKey]
  if (!loader) return

  loading.value = true
  error.value = ''
  try {
    await loader()
    loadedModules[tabKey] = true
  } catch (e) {
    error.value = e?.message || '模块加载失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

async function loadTricks() {
  tricks.value = await api.skateTricks()
}

async function loadTrickHistory(trickId) {
  const sequence = ++trickHistorySequence
  const token = getToken()
  const current = () => sequence === trickHistorySequence && token === getToken() && selectedTrickId.value === trickId
  trickHistory.value = []
  trickHistoryError.value = ''
  trickHistoryLoading.value = !!token && !!trickId
  if (!token || !trickId) return
  try {
    const result = await api.skateTrickCheckins(trickId)
    if (current()) trickHistory.value = result
  } catch (_) {
    if (current()) trickHistoryError.value = '打卡记录读取失败，请重试'
  } finally {
    if (current()) trickHistoryLoading.value = false
  }
}

function chooseTrick(trickId) {
  return router.push({ path: '/skate', query: { ...route.query, tab: 'tricks', trickId: String(trickId) } })
}

function applySelectedTrick(trickId) {
  if (selectedTrickId.value === trickId) return
  if (selectedTrickId.value) checkinDrafts.set(selectedTrickId.value, { ...checkinForm })
  selectedTrickId.value = trickId
  // Visibility is deliberately reset for a different action unless that action has a draft.
  Object.assign(checkinForm, checkinDrafts.get(trickId) || {
    practiceMinutes: 30, masterStatus: 'PRACTICING', content: '', mediaUrls: '', isPublic: '0'
  })
  void loadTrickHistory(trickId)
}

async function syncSkateRoute() {
  if (route.path !== '/skate') return
  const sequence = ++routeSequence
  const tab = validTab(route.query.tab)
  routeNotice.value = ''
  await activateTab(tab)
  if (sequence !== routeSequence || route.path !== '/skate') return
  if (tab === 'tricks' && loadedModules.tricks) {
    const requested = route.query.trickId
    const id = positiveId(requested)
    const selected = requested == null ? (selectedTrickId.value || tricks.value[0]?.trickId || null)
      : (tricks.value.find(t => t.trickId === id)?.trickId ?? null)
    if (requested != null && !selected) routeNotice.value = '找不到这个动作，请在动作列表中重新选择。'
    applySelectedTrick(selected)
  }
  if (tab === 'training' && route.query.planId != null) {
    const id = positiveId(route.query.planId)
    const plan = plans.value.find(p => p.planId === id)
    if (plan && selectedPlanDetail.value?.plan?.planId !== id) await showPlan(plan)
    if (sequence !== routeSequence || route.path !== '/skate') return
    if (!plan) routeNotice.value = '该训练计划不可用。'
  }
  await nextTick()
  if (sequence !== routeSequence || route.path !== '/skate') return
  const taskId = positiveId(route.query.taskId)
  const equipmentId = positiveId(route.query.equipmentId)
  const detail = tab === 'tricks' && selectedTrickId.value ? trickHeading.value
    : tab === 'training' && taskId ? document.getElementById('training-task-' + taskId)
    : tab === 'equipment' && equipmentId ? document.getElementById('equipment-' + equipmentId)
    : null
  focusContent(detail || moduleHeading.value)
}

async function submitCheckin() {
  if (!requireLogin() || !selectedTrickId.value) return
  actionLoading.value = true
  error.value = ''
  try {
    const trickId = selectedTrickId.value
    const result = await api.submitTrickCheckin(trickId, { ...checkinForm })
    if (selectedTrickId.value === trickId) {
      checkinForm.content = ''
      checkinForm.mediaUrls = ''
      await loadTrickHistory(trickId)
    } else if (checkinDrafts.has(trickId)) {
      Object.assign(checkinDrafts.get(trickId), { content: '', mediaUrls: '' })
    }
    showSuccess(`打卡成功，经验 +${result?.expAwarded || 0}`)
  } catch (e) {
    error.value = e?.message || '动作打卡失败'
  } finally {
    actionLoading.value = false
  }
}

async function loadPlans() {
  plans.value = await api.skateTrainingPlans()
  if (!selectedPlanDetail.value && plans.value.length) {
    await showPlan(plans.value[0])
  }
}

async function showPlan(plan) {
  const sequence = ++planSequence
  requestedPlan.value = plan; selectedPlanDetail.value = null; planLoading.value = true; planError.value = ''
  try {
    const detail = await api.skateTrainingPlanDetail(plan.planId)
    if (!detail?.plan || !Array.isArray(detail.tasks)) throw new Error('训练资料格式不可用')
    if (sequence === planSequence) selectedPlanDetail.value = detail
  } catch (e) { if (sequence === planSequence) planError.value = e?.message || '训练详情加载失败' }
  finally { if (sequence === planSequence) planLoading.value = false }
}

async function loadCurrentTraining() {
  if (!isLoggedIn.value) {
    currentTraining.value = null
    return
  }
  try {
    const data = await api.currentTrainingPlan()
    currentTraining.value = data?.userPlan ? data : null
  } catch (_) {
    currentTraining.value = null
  }
}

async function joinPlan(planId) {
  if (actionLoading.value || coverage.value?.complete !== true || selectedPlanInProgress.value || !requireLogin()) return
  actionLoading.value = true
  error.value = ''
  try {
    await api.joinTrainingPlan(planId)
    trackProductEvent('START_TRAINING_PLAN', 'TRAINING_PLAN', planId)
    await loadCurrentTraining()
    showSuccess('已加入训练计划')
  } catch (e) {
    error.value = e?.message || '加入训练计划失败'
  } finally {
    actionLoading.value = false
  }
}

async function quitCurrentTraining() {
  const userPlanId = currentTraining.value?.userPlan?.userPlanId
  if (!userPlanId || actionLoading.value || !requireLogin()) return
  if (!window.confirm('确定退出当前训练计划？退出后将不再显示该计划的今日任务。')) return
  actionLoading.value = true
  error.value = ''
  try {
    await api.quitTrainingPlan(userPlanId)
    await loadCurrentTraining()
    showSuccess('已退出当前训练计划')
  } catch (e) {
    error.value = e?.message || '退出训练计划失败'
  } finally {
    actionLoading.value = false
  }
}

function trackProductEvent(eventType, targetType, targetId) {
  api.trackProductEvent({ eventType, targetType, targetId, sourcePage: 'skate-professional' }).catch(() => {})
}

async function completeTodayTask() {
  const taskId = todayTask.value?.taskId
  if (!taskId || actionLoading.value || !requireLogin()) return
  actionLoading.value = true
  error.value = ''
  try {
    const result = await api.completeTrainingTask(taskId, { ...trainingForm })
    trackProductEvent('COMPLETE_TRAINING_TASK', 'TRAINING_TASK', taskId)
    Object.assign(trainingForm, { practiceMinutes: 30, content: '', mediaUrls: '' })
    await loadCurrentTraining()
    const planText = result?.completedPlan ? `，完整计划经验 +${result?.planExpAwarded || 0}` : ''
    showSuccess(`训练完成，任务经验 +${result?.taskExpAwarded || 0}${planText}`)
  } catch (e) {
    error.value = e?.message || '训练任务提交失败'
  } finally {
    actionLoading.value = false
  }
}

async function loadEvents() {
  const params = { page: 1, size: 30 }
  if (eventFilter.city.trim()) params.city = eventFilter.city.trim()
  if (eventFilter.eventType) params.eventType = eventFilter.eventType
  if (eventFilter.status) params.status = eventFilter.status
  const data = await api.skateEvents(params)
  events.value = data?.list || []
}

async function signupEvent(item) {
  if (!requireLogin()) return
  actionLoading.value = true
  error.value = ''
  try {
    const result = await api.signupSkateEvent(item.event.eventId)
    await loadEvents()
    showSuccess(`赛事报名成功，经验 +${result?.expAwarded || 0}`)
  } catch (e) {
    error.value = e?.message || '赛事报名失败'
  } finally {
    actionLoading.value = false
  }
}

async function cancelEvent(item) {
  if (!requireLogin()) return
  actionLoading.value = true
  error.value = ''
  try {
    await api.cancelSkateEvent(item.event.eventId)
    await loadEvents()
    showSuccess('已取消赛事报名')
  } catch (e) {
    error.value = e?.message || '取消报名失败'
  } finally {
    actionLoading.value = false
  }
}

async function checkinEvent(item) {
  if (!requireLogin()) return
  actionLoading.value = true
  error.value = ''
  try {
    const result = await api.checkinSkateEvent(item.event.eventId)
    await loadEvents()
    showSuccess(`赛事签到成功，经验 +${result?.expAwarded || 0}`)
  } catch (e) {
    error.value = e?.message || '赛事签到失败'
  } finally {
    actionLoading.value = false
  }
}

async function loadEquipments() {
  const params = { page: 1, size: 30 }
  if (equipmentFilter.category) params.category = equipmentFilter.category
  if (equipmentFilter.suitableLevel) params.suitableLevel = equipmentFilter.suitableLevel
  const sequence = ++equipmentSequence
  equipmentLoading.value = true; equipmentError.value = ''
  try {
    const data = await api.skateEquipments(params)
    if (!Array.isArray(data?.list)) throw new Error('装备资料格式不可用')
    if (sequence === equipmentSequence) equipments.value = data.list
  } catch (e) { if (sequence === equipmentSequence) equipmentError.value = e?.message || '装备加载失败' }
  finally { if (sequence === equipmentSequence) equipmentLoading.value = false }
}

async function loadVideos() {
  try {
    videos.value = await api.videos()
  } catch (_) {
    videos.value = []
  }
}

function buildLearningStages() {
  const configs = [
    { key: 'basics', title: 'Board basics', label: '上板基础', keywords: ['新手', '入门', '站姿', 'Regular', 'Goofy', 'push', '滑行'], task: '确认站姿，完成 20 分钟推行练习' },
    { key: 'balance', title: 'Balance and turning', label: '平衡与转弯', keywords: ['平衡', '转弯', 'carving', 'manual'], task: '练习重心转移和大弧线转向' },
    { key: 'braking', title: 'Braking', label: '刹车控制', keywords: ['刹车', '停止', 'brake', 'stop'], task: '在低速下完成 10 次稳定刹停' },
    { key: 'ollie', title: 'Ollie foundation', label: 'Ollie 基础', keywords: ['ollie', '豚跳', 'pop'], task: '拆分 Pop、刷脚和落地三个动作' },
    { key: 'street', title: 'First street tricks', label: '第一组街式动作', keywords: ['shove', 'kickflip', '街式', '台阶'], task: '选择一个低风险街式动作进入练习' }
  ]
  return configs.map((stage, index) => {
    const matchedTricks = tricks.value.filter(trick => matchesKeywords(`${trick.trickName || ''} ${trick.category || ''} ${trick.description || ''}`, stage.keywords)).slice(0, 3)
    const matchedVideos = videos.value.filter(video => matchesKeywords(`${video.title || ''} ${video.intro || ''}`, stage.keywords)).slice(0, 2)
    return {
      ...stage,
      order: index + 1,
      tricks: matchedTricks,
      videos: matchedVideos
    }
  })
}

function matchesKeywords(text, keywords) {
  const normalized = String(text || '').toLowerCase()
  return keywords.some(keyword => normalized.includes(String(keyword).toLowerCase()))
}

function askCoachForStage(stage) {
  router.push({
    path: '/ai-coach',
    query: { q: `我正在学习${stage.label}，请给我一个适合当前阶段的滑板练习步骤和安全提醒。` }
  })
}

function openStageVideo(video) {
  if (!video?.videoId) return
  router.push({
    path: `/videos/${video.videoId}`,
    query: { from: 'skate' }
  })
}

async function toggleFavorite(item) {
  if (!requireLogin()) return
  actionLoading.value = true
  error.value = ''
  try {
    if (item.favorited) {
      await api.unfavoriteEquipment(item.equipment.equipmentId)
      showSuccess('已取消收藏')
    } else {
      const result = await api.favoriteEquipment(item.equipment.equipmentId)
      showSuccess(`收藏成功，经验 +${result?.expAwarded || 0}`)
    }
    await loadEquipments()
  } catch (e) {
    error.value = e?.message || '装备收藏失败'
  } finally {
    actionLoading.value = false
  }
}

function formatTime(value) {
  if (!value) return '待定'
  return String(value).replace('T', ' ').slice(0, 16)
}

function statusLabel(status) {
  return {
    NOT_STARTED: '未开始报名',
    SIGNUP_OPEN: '报名中',
    SIGNUP_CLOSED: '报名截止',
    ONGOING: '进行中',
    ENDED: '已结束'
  }[status] || status || '未知'
}

watch(() => [route.path, route.query.tab, route.query.trickId, route.query.planId, route.query.taskId, route.query.equipmentId], syncSkateRoute)
onMounted(async () => { await loadAll(); await syncSkateRoute() })
</script>

<template>
  <section class="skate-page">
    <div class="skate-hero">
      <div>
        <p class="eyebrow">SkateHub 练习场</p>
        <h1>滑板专业</h1>
        <p class="hero-copy">从基础滑行到动作打卡，也能找到训练计划、装备和赛事资料。</p>
        <RouterLink to="/board-assistant">进入选板助手 · 预算、搭配检查与方案对比</RouterLink>
      </div>
      <div class="hero-stats">
        <span><strong>{{ tricks.length }}</strong> 动作</span>
        <span><strong>{{ loadedModules.training ? plans.length : '—' }}</strong> 计划</span>
        <span><strong>{{ loadedModules.events ? events.length : '—' }}</strong> 活动</span>
        <span><strong>{{ loadedModules.equipment ? equipments.length : '—' }}</strong> 装备</span>
      </div>
    </div>

    <section class="learning-path-panel">
      <div class="section-head">
        <div>
          <p class="eyebrow">新手入门</p>
          <h2>学习路径</h2>
          <p class="muted">按阶段连接动作、训练任务、教学视频与 AI 滑板老师。</p>
        </div>
      </div>
      <div class="learning-stage-grid">
        <article v-for="stage in learningStages" :key="stage.key" class="learning-stage-card">
          <span class="stage-index">0{{ stage.order }}</span>
          <h3>{{ stage.label }}</h3>
          <p>{{ stage.task }}</p>
          <p class="muted">此阶段暂无独立进度</p>
          <div class="stage-links">
            <button v-for="trick in stage.tricks" :key="trick.trickId" class="btn-soft trick-name-chip" @click="chooseTrick(trick.trickId)">
              <span>{{ trickEnglishName(trick.trickName) }}</span>
              <small v-if="trickChineseName(trick.trickName)">{{ trickChineseName(trick.trickName) }}</small>
            </button>
            <button v-for="video in stage.videos" :key="video.videoId" class="btn-soft" @click="openStageVideo(video)">{{ video.title }}</button>
            <span v-if="!stage.tricks.length && !stage.videos.length" class="muted">暂无匹配内容，可先按任务练习。</span>
          </div>
          <button class="btn-primary" @click="askCoachForStage(stage)">问 AI Coach</button>
        </article>
      </div>
    </section>

    <div class="tab-strip" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        :class="['tab-button', { active: activeTab === tab.key }]"
        :aria-selected="activeTab === tab.key" role="tab" @click="navigateTab(tab.key)"
      >
        <AppIcon :name="tab.icon" :size="17" />
        {{ tab.label }}
      </button>
    </div>

    <p v-if="error" class="error">{{ error }}</p>
    <p v-if="success" class="success">{{ success }}</p>
    <p v-if="loading" class="muted">正在加载滑板专业模块...</p>

    <h2 ref="moduleHeading" class="module-heading">{{ tabs.find(tab => tab.key === activeTab)?.label }}</h2>
    <p v-if="routeNotice" role="status" class="muted">{{ routeNotice }}</p>

    <div v-if="activeTab === 'tricks'" class="module-grid">
      <aside class="module-list">
        <button
          v-for="trick in tricks"
          :key="trick.trickId"
          type="button"
          :class="['list-row', { selected: trick.trickId === selectedTrickId }]"
          @click="chooseTrick(trick.trickId)"
        >
          <span class="trick-name-stack">
            <strong>{{ trickEnglishName(trick.trickName) }}</strong>
            <small v-if="trickChineseName(trick.trickName)">{{ trickChineseName(trick.trickName) }}</small>
          </span>
          <em>{{ trick.category }} · Lv.{{ trick.difficultyLevel }}</em>
        </button>
      </aside>

      <article class="module-panel">
        <img v-if="selectedTrick?.coverUrl" class="panel-image" :src="selectedTrick.coverUrl" alt="" loading="lazy" decoding="async">
        <h2 ref="trickHeading">
          {{ trickEnglishName(selectedTrick?.trickName) || '选择一个动作' }}
          <small v-if="selectedTrick && trickChineseName(selectedTrick.trickName)" class="trick-heading-cn">{{ trickChineseName(selectedTrick.trickName) }}</small>
        </h2>
        <p class="muted">{{ selectedTrick?.description || '从左侧动作列表开始记录你的练习。' }}</p>

        <p v-if="!isLoggedIn" role="note">提交动作打卡需要登录，填写前请先登录；本页不会自动保存输入。</p>
        <div class="form-grid">
          <label>练习时长（分钟）
            <input v-model.number="checkinForm.practiceMinutes" type="number" min="1" max="600">
          </label>
          <label>掌握状态
            <select v-model="checkinForm.masterStatus">
              <option value="NOT_STARTED">未开始</option>
              <option value="PRACTICING">练习中</option>
              <option value="BASIC">基本掌握</option>
              <option value="SKILLED">熟练掌握</option>
            </select>
          </label>
          <label>是否公开
            <select v-model="checkinForm.isPublic">
              <option value="0">仅自己可见</option>
              <option value="1">公开到社区</option>
            </select>
          </label>
        </div>
        <label>练习心得
          <textarea v-model="checkinForm.content" placeholder="今天的落地、重心或失败点"></textarea>
        </label>
        <label>媒体地址
          <input v-model="checkinForm.mediaUrls" placeholder="/upload/xxx.mp4 或图片地址">
        </label>
        <button class="btn-primary" type="button" :disabled="actionLoading || !selectedTrickId" @click="submitCheckin">提交动作打卡</button>

        <div class="history-block">
          <h3>历史练习记录</h3>
          <p v-if="!isLoggedIn" class="muted">登录后可查看自己的动作历史。</p>
          <p v-else-if="trickHistoryLoading" role="status" class="muted">打卡记录加载中…</p>
          <p v-else-if="trickHistoryError" role="alert">{{ trickHistoryError }} <button type="button" @click="loadTrickHistory(selectedTrickId)">重试</button></p>
          <p v-else-if="!trickHistory.length" class="muted">还没有这个动作的打卡记录。</p>
          <div v-for="item in trickHistory.slice(0, 4)" :key="item.checkinId" class="timeline-item">
            <strong>{{ ({ NOT_STARTED: '未开始', PRACTICING: '练习中', BASIC: '基本掌握', SKILLED: '熟练掌握' })[item.masterStatus] || '待确认' }}</strong>
            <span>{{ item.practiceMinutes }} 分钟 · {{ formatTime(item.createTime) }}</span>
            <p>{{ item.content || '没有填写心得' }}</p>
          </div>
        </div>
      </article>
    </div>

    <div v-if="activeTab === 'training'" class="module-grid">
      <aside class="module-list">
        <button
          v-for="plan in plans"
          :key="plan.planId"
          type="button"
          :class="['list-row', { selected: selectedPlanDetail?.plan?.planId === plan.planId }]"
          @click="showPlan(plan)"
        >
          <span>{{ plan.planName }}</span>
          <em>{{ plan.durationDays }} 天 · Lv.{{ plan.difficultyLevel }}</em>
        </button>
      </aside>

      <article class="module-panel">
        <RouterLink to="/training-guidance">进入我的训练指导 · 建立个人计划、记录与回顾</RouterLink>
        <h2>{{ selectedPlanDetail?.plan?.planName || '推荐训练计划' }}</h2>
        <p v-if="planLoading" role="status">训练详情加载中…</p>
        <p v-if="planError" role="alert">训练详情加载失败：{{ planError }} <button type="button" @click="showPlan(requestedPlan)">重试训练详情</button></p>
        <section v-if="selectedPlanDetail" class="coverage-notice" aria-label="任务资料覆盖">
          <template v-if="coverage && Number.isInteger(coverage.declaredDays) && coverage.declaredDays > 0 && Array.isArray(coverage.availableDays) && Array.isArray(coverage.missingDays)">
            <strong>计划{{ coverage.declaredDays }}天，已有{{ coverage.availableDays.length }}天任务，{{ coverage.complete === true ? '任务资料完整覆盖' : '剩余资料待补充' }}</strong>
            <p v-if="coverage.missingDays.length">缺少第 {{ coverage.missingDays.join('、') }} 天任务资料。</p>
            <p v-for="(diagnostic, index) in coverage.diagnostics || []" :key="index">资料异常：{{ diagnostic.code }} · day {{ diagnostic.dayNo ?? '未知' }}</p>
          </template>
          <strong v-else>任务覆盖资料暂不可确认，不能视为完整计划。</strong>
          <p>以下为现有真实任务；缺日是资料待补充，登录不会补齐缺少的任务。</p>
        </section>
        <p class="muted">{{ selectedPlanDetail?.plan?.description || '选择一个计划查看每日任务。' }}</p>
        <p v-if="selectedPlanInProgress" class="muted">此计划正在进行中，可在下方继续训练。</p>
        <template v-else-if="selectedPlanDetail?.plan">
          <button class="btn-primary" type="button" :disabled="actionLoading || coverage?.complete !== true" @click="joinPlan(selectedPlanDetail.plan.planId)">加入训练计划</button>
          <p v-if="coverage?.complete !== true" class="muted">任务资料尚未齐全，暂不能加入。</p>
        </template>

        <div class="task-list">
          <div v-for="task in selectedPlanDetail?.tasks || []" :id="'training-task-' + task.taskId" :key="task.taskId" class="task-row">
            <b>Day {{ task.dayNo }}</b>
            <span>{{ task.taskTitle }}</span>
            <em>{{ task.targetMinutes }} 分钟</em>
          </div>
        </div>

        <div class="current-plan">
          <h3>今日训练</h3>
          <template v-if="currentTraining?.userPlan">
            <p class="muted">
              {{ currentTraining.plan?.planName || '当前训练计划' }} · 已完成 {{ currentTraining.userPlan.completedDays }} 天
            </p>
            <button class="btn-soft" type="button" :disabled="actionLoading" @click="quitCurrentTraining">退出当前训练计划</button>
            <div v-if="todayTask" class="today-card">
              <strong>{{ todayTask.taskTitle }}</strong>
              <p>{{ todayTask.taskContent }}</p>
              <div class="form-grid">
                <label>实际时长
                  <input v-model.number="trainingForm.practiceMinutes" type="number" min="1" max="600">
                </label>
                <label>媒体地址
                  <input v-model="trainingForm.mediaUrls" placeholder="训练图片或视频地址">
                </label>
              </div>
              <label>训练总结
                <textarea v-model="trainingForm.content" placeholder="今天完成了什么，哪里还需要练"></textarea>
              </label>
              <button class="btn-primary" type="button" :disabled="actionLoading" @click="completeTodayTask">完成今日任务</button>
            </div>
            <p v-else class="muted">当前没有可继续的任务，可查看计划资料或退出计划。</p>
          </template>
          <p v-else class="muted">加入一个计划后，这里会显示今天要练什么。</p>
        </div>
      </article>
    </div>

    <div v-if="activeTab === 'events'" class="stack-panel">
      <div class="filter-bar">
        <input v-model="eventFilter.city" placeholder="城市">
        <select v-model="eventFilter.eventType">
          <option value="">全部类型</option>
          <option value="比赛">比赛</option>
          <option value="挑战赛">挑战赛</option>
          <option value="线下约板">线下约板</option>
        </select>
        <select v-model="eventFilter.status">
          <option value="">全部状态</option>
          <option value="NOT_STARTED">未开始报名</option>
          <option value="SIGNUP_OPEN">报名中</option>
          <option value="SIGNUP_CLOSED">报名截止</option>
          <option value="ONGOING">进行中</option>
          <option value="ENDED">已结束</option>
        </select>
        <button type="button" @click="loadEvents">筛选赛事</button>
      </div>

      <p v-if="!loading && !error && !events.length" class="muted">暂无符合筛选条件的赛事。</p>
      <div class="card-grid">
        <article v-for="item in events" :key="item.event.eventId" class="feature-card">
          <img v-if="item.event.coverUrl" :src="item.event.coverUrl" alt="" loading="lazy" decoding="async">
          <div>
            <span class="pill">{{ statusLabel(item.effectiveStatus || item.event.status) }}</span>
            <h3>{{ item.event.eventTitle }}</h3>
            <p>{{ item.event.city }} · {{ item.event.location }}</p>
            <p class="muted">{{ formatTime(item.event.startTime) }} · 已报名 {{ item.signedCount || 0 }}/{{ item.event.maxParticipants || '不限' }}</p>
            <div class="action-row">
              <button v-if="item.canCancel ?? (item.signupStatus === 'SIGNED' && item.event.status !== 'ENDED')" type="button" @click="cancelEvent(item)">取消报名</button>
              <button v-if="item.canSignup ?? (!item.signupStatus && item.event.status === 'SIGNUP_OPEN')" class="btn-primary" type="button" @click="signupEvent(item)">报名</button>
              <button v-if="item.canCheckin ?? (item.signupStatus === 'SIGNED' && item.event.status !== 'ENDED')" type="button" @click="checkinEvent(item)">签到</button>
            </div>
          </div>
        </article>
      </div>
    </div>

    <div v-if="activeTab === 'equipment'" class="stack-panel">
      <div class="filter-bar">
        <select v-model="equipmentFilter.category" aria-label="装备分类">
          <option value="">全部分类</option>
          <option v-for="item in equipmentCategories" :key="item.key" :value="item.key">{{ item.label }}</option>
        </select>
        <select v-model="equipmentFilter.suitableLevel">
          <option value="">全部水平</option>
          <option value="新手">新手</option>
          <option value="新手/进阶">新手/进阶</option>
          <option value="进阶">进阶</option>
        </select>
        <button type="button" @click="loadEquipments">筛选装备</button>
      </div>

      <p v-if="equipmentLoading" role="status">装备加载中…</p>
      <p v-if="equipmentError" role="alert">装备加载失败：{{ equipmentError }} <button type="button" @click="loadEquipments">重试装备</button></p>
      <p v-if="categoriesLoading" role="status">装备分类加载中…</p>
      <p v-if="categoriesError" role="alert">装备分类加载失败：{{ categoriesError }} <button type="button" @click="loadCategories">重试装备分类</button></p>
      <div class="card-grid">
        <article v-for="item in equipments" :id="'equipment-' + item.equipment.equipmentId" :key="item.equipment.equipmentId" class="feature-card equipment-card">
          <EquipmentTypeArt :category="item.equipment.category" :name="item.equipment.equipmentName" />
          <div>
            <span class="pill">{{ item.equipment.category }} · 选购指南</span>
            <h3>{{ item.equipment.equipmentName }}</h3>
            <p class="muted">类别知识与选购示例，不是已核价商品SKU。{{ item.equipment.priceRange ? `资料参考范围：${item.equipment.priceRange}；实际商品价格请查看来源。` : '' }}</p>
            <p>{{ item.equipment.description }}</p>
            <p class="muted">{{ guideSpecText(item.equipment.specParams) }}</p>
            <div class="action-row">
              <button type="button" :class="{ 'btn-primary': !item.favorited }" @click="toggleFavorite(item)">
                {{ item.favorited ? '取消收藏' : '收藏装备' }}
              </button>
              <a v-if="safeSource(item.equipment.buyUrl)" class="external-link" :href="safeSource(item.equipment.buyUrl)" target="_blank" rel="noopener noreferrer">{{ sourceLinkLabel(item.equipment.buyUrl) }}</a>
            </div>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.skate-page {
  display: grid;
  gap: 20px;
}

.skate-hero {
  min-height: 220px;
  padding: 30px;
  border: 1px solid rgba(18, 21, 19, 0.12);
  border-radius: 18px;
  background: linear-gradient(120deg, rgba(18, 21, 19, 0.88), rgba(38, 45, 40, 0.72)),
    url('https://images.pexels.com/photos/1984121/pexels-photo-1984121.jpeg?auto=compress&cs=tinysrgb&w=1800') center/cover;
  color: #fff;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: 20px;
  overflow: hidden;
}

.eyebrow {
  margin: 0 0 8px;
  color: #b7d25a;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-size: 12px;
}

.skate-hero h1 {
  margin: 0;
  font-size: 42px;
  line-height: 1.05;
}

.hero-copy {
  max-width: 640px;
  margin: 12px 0 0;
  color: rgba(255, 255, 255, 0.82);
}

.hero-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(90px, 1fr));
  gap: 10px;
}

.hero-stats span {
  padding: 12px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 12px;
  background: rgba(var(--night-paper-rgb, 255, 255, 255), 0.16);
}

.hero-stats strong {
  display: block;
  font-size: 24px;
}

.learning-path-panel {
  display: grid;
  gap: 14px;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--night-surface, #fff);
}

.learning-stage-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}

.learning-stage-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 300px;
  padding: 16px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 12px;
  background: var(--night-surface-muted, #f8fafc);
}

.learning-stage-card h3,
.learning-stage-card p {
  margin: 0;
}

.learning-stage-card h3 {
  min-height: 58px;
  font-size: 20px;
  line-height: 1.35;
}

.learning-stage-card > p {
  min-height: 62px;
  color: var(--text);
  line-height: 1.55;
}

.learning-stage-card > .btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 42px;
  margin-top: auto;
}

.stage-index {
  width: fit-content;
  padding: 3px 8px;
  border-radius: 999px;
  background: #151917;
  color: #fff;
  font-size: 12px;
  font-weight: 800;
}

.stage-links {
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 6px;
  min-height: 80px;
  margin-bottom: 2px;
}

.stage-links .btn-soft {
  min-height: 30px;
  padding: 4px 8px;
  font-size: 12px;
}

.stage-links .trick-name-chip {
  display: inline-grid;
  gap: 2px;
  justify-items: start;
  min-height: 40px;
  line-height: 1.2;
  text-align: left;
}

.trick-name-chip small,
.trick-name-stack small,
.trick-heading-cn {
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
}

.tab-strip {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.tab-button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.tab-button.active {
  background: #151917;
  color: #fff;
}

.module-grid {
  display: grid;
  grid-template-columns: 290px minmax(0, 1fr);
  gap: 18px;
}

.module-list,
.module-panel,
.stack-panel {
  border: 1px solid var(--line);
  border-radius: 16px;
  background: rgba(var(--night-paper-rgb, 255, 255, 255), 0.78);
  box-shadow: var(--shadow-sm);
}

.module-list {
  padding: 10px;
  display: grid;
  align-content: start;
  gap: 8px;
  contain: layout style;
}

.list-row {
  width: 100%;
  display: grid;
  gap: 3px;
  text-align: left;
  border-radius: 12px;
  background: var(--night-surface, #fff);
}

.trick-name-stack {
  display: grid;
  gap: 2px;
}

.trick-name-stack strong {
  font-size: 15px;
  line-height: 1.25;
}

.trick-heading-cn {
  display: block;
  margin-top: 4px;
  font-size: 14px;
}

.list-row.selected {
  border-color: rgba(8, 122, 109, 0.42);
  background: rgba(226, 248, 244, 0.9);
}

.list-row em,
.task-row em {
  color: var(--text-muted);
  font-size: 12px;
  font-style: normal;
}

.module-panel,
.stack-panel {
  padding: 18px;
}

.panel-image {
  width: 100%;
  height: 220px;
  object-fit: cover;
  border-radius: 14px;
  margin-bottom: 16px;
}

.form-grid,
.filter-bar {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px;
  align-items: end;
}

label {
  display: grid;
  gap: 6px;
  margin: 12px 0;
  color: var(--text-soft);
  font-size: 13px;
}

.history-block,
.current-plan {
  margin-top: 22px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
}

.timeline-item,
.today-card,
.task-row {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 12px;
  background: var(--night-surface, #fff);
  margin-top: 10px;
}

.timeline-item span {
  display: block;
  color: var(--text-muted);
  font-size: 12px;
}

.task-list {
  margin-top: 14px;
  display: grid;
  gap: 8px;
}

.task-row {
  display: grid;
  grid-template-columns: 70px 1fr auto;
  gap: 10px;
  align-items: center;
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 14px;
  margin-top: 16px;
}

.feature-card {
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--night-surface, #fff);
  box-shadow: var(--shadow-sm);
}

.feature-card img {
  width: 100%;
  height: 150px;
  object-fit: cover;
}

.equipment-card > img {
  background: var(--night-theme-warn-surface, #f5f2ea);
  object-fit: contain;
}

.feature-card > div {
  padding: 14px;
}

.pill {
  display: inline-flex;
  width: fit-content;
  padding: 4px 8px;
  border-radius: 999px;
  color: var(--night-success, #065f46);
  background: rgba(209, 250, 229, 0.85);
  font-size: 12px;
}

.action-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 12px;
}

.external-link {
  padding: 7px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--night-surface, #fff);
}

@media (max-width: 780px) {
  .skate-hero {
    grid-template-columns: 1fr;
    padding: 22px;
  }

  .skate-hero h1 {
    font-size: 34px;
  }

  .module-grid {
    grid-template-columns: 1fr;
  }

  .learning-stage-grid {
    grid-template-columns: 1fr;
  }

  .task-row {
    grid-template-columns: 1fr;
  }
}
</style>
