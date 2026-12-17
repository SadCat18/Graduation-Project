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
import { lessonMedia } from '../utils/lessonMedia'

defineOptions({ name: 'SkateProfessionalPage' })

const router = useRouter()
const route = useRoute()
const validTab = value => ['tricks','training','events','equipment'].includes(value) ? value : 'tricks'
const activeTab = ref(validTab(route.query.tab))
function navigateTab(tab) {
  const query = { ...route.query, tab }
  if (tab !== 'tricks') { delete query.trickId; delete query.stage }
  if (tab !== 'training') { delete query.planId; delete query.taskId }
  if (tab !== 'equipment') delete query.equipmentId
  return router.push({ path: '/skate', query })
}
const positiveId = value => typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null
const trickHeading = ref(null), navRef = ref(null)
const uploads = new Map(), checkinFile = ref(null), trainingFile = ref(null)
const practiceFileError = ref(''), trainingFileError = ref('')
const trickFilter = ref(''), trickLevel = ref('')
const trickCoverFailed = ref(false), eventLoading = ref(false), eventError = ref('')
let changeOrigin = '', eventsEpoch = 0

function onTabsKey(event) {
  const index = tabs.findIndex(item => item.key === activeTab.value)
  let target
  if (event.key === 'Home') target = 0
  else if (event.key === 'End') target = tabs.length - 1
  else if (event.key === 'ArrowLeft') target = (index - 1 + tabs.length) % tabs.length
  else if (event.key === 'ArrowRight') target = (index + 1) % tabs.length
  else return
  event.preventDefault()
  const key = tabs[target].key
  navRef.value?.querySelector('#skate-tab-' + key)?.focus()
  if (key !== activeTab.value) navigateTab(key)
}
function suggestedMinutes(value) {
  const minutes = Number(value)
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 600 ? minutes : 30
}
function pickPracticeFile(event, file, message) {
  const picked = event.target.files?.[0]
  event.target.value = ''
  if (!picked) return
  const image = /^image\/(?:jpeg|png|gif|webp|bmp|x-ms-bmp)$/i.test(picked.type)
  const video = /^video\/(?:mp4|webm|quicktime|x-m4v|x-msvideo|avi)$/i.test(picked.type)
  if (!image && !video) { message.value = '请选择常见格式的图片或视频。'; return }
  if (!picked.size || picked.size > (image ? 10 : 300) * 1024 * 1024) {
    message.value = image ? '图片不能超过 10 MB。' : '视频不能超过 300 MB。'
    return
  }
  file.value = picked; message.value = ''
  if (file === checkinFile) checkinForm.mediaUrls = ''
  if (file === trainingFile) trainingForm.mediaUrls = ''
}
const onCheckinFile = event => pickPracticeFile(event, checkinFile, practiceFileError)
const onTrainingFile = event => pickPracticeFile(event, trainingFile, trainingFileError)
async function uploadPracticeFile(file) {
  if (!file) return ''
  return file.type.startsWith('image/') ? api.uploadPostImage(file) : api.uploadVideoFile(file)
}
function validMinutes(value) { return Number.isInteger(value) && value >= 1 && value <= 600 }
function selectStage(key) {
  if (key === route.query.stage) return
  changeOrigin = 'stage'
  return router.replace({path:'/skate', query:{...route.query, tab:'tricks', stage:key}})
}
function focusTrick() {
  focusContent(trickHeading.value)
}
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
    Object.assign(trainingForm, { practiceMinutes: suggestedMinutes(todayTask.value?.targetMinutes), content: '', mediaUrls: '' })
    trainingFile.value = null; trainingFileError.value = ''
  }
})
const isLoggedIn = computed(() => !!getToken())
const learningStages = computed(() => buildLearningStages())
const currentStage = computed(() => learningStages.value.find(stage => stage.key === route.query.stage) || learningStages.value[0])
const shownTricks = computed(() => {
  const text = trickFilter.value.trim().toLowerCase()
  return tricks.value.filter(item => (!trickLevel.value || String(item.difficultyLevel) === trickLevel.value)
    && (!text || String(item.trickName || '').toLowerCase().includes(text)
      || trickChineseName(item.trickName).toLowerCase().includes(text)
      || String(item.category || '').toLowerCase().includes(text)))
})
const visibleTraining = computed(() => activeTab.value === 'training' && currentTraining.value?.userPlan)
const historicalEvents = computed(() => events.value.length > 0 && events.value.every(item => eventStatus(item) === 'ENDED'))
const loginLink = computed(() => ({ path:'/login', query:{ returnTo:route.fullPath } }))
const equipmentHeading = computed(() => equipmentFilter.category || equipmentFilter.suitableLevel ? '当前筛选没有装备' : '暂无装备资料')

function splitTrickName(name) {
  const text = String(name || '').trim()
  const chineseStart = text.search(/[\u4e00-\u9fff]/)
  if (chineseStart === -1) {
    return { english: text, chinese: trickChineseNames[text] || '' }
  }
  return {
    english: text.slice(0, chineseStart).replace(/[（(·\s]+$/u, '').trim() || text,
    chinese: text.slice(chineseStart).replace(/[）)]+$/u, '').trim()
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
  router.push(loginLink.value)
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

function chooseTrick(trickId, inline = false) {
  changeOrigin = inline ? 'inline' : 'detail'
  if (String(route.query.trickId || '') === String(trickId)) { if (!inline) focusTrick(); changeOrigin = ''; return }
  return router.push({ path: '/skate', query: { ...route.query, tab: 'tricks', trickId: String(trickId) } })
}

function applySelectedTrick(trickId) {
  if (selectedTrickId.value === trickId) return
  if (selectedTrickId.value) {
    checkinDrafts.set(selectedTrickId.value, { ...checkinForm })
    if (checkinFile.value) uploads.set(selectedTrickId.value, checkinFile.value)
    else uploads.delete(selectedTrickId.value)
  }
  checkinFile.value = uploads.get(trickId) || null
  practiceFileError.value = ''; trickCoverFailed.value = false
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
  const origin = changeOrigin; changeOrigin = ''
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
  const detail = tab === 'tricks' && route.query.trickId && selectedTrickId.value && origin !== 'stage' ? trickHeading.value
    : tab === 'training' && taskId ? document.getElementById('training-task-' + taskId)
    : tab === 'equipment' && equipmentId ? document.getElementById('equipment-' + equipmentId)
    : null
  if (detail && (origin !== 'inline' || window.innerWidth <= 850)) focusContent(detail)
}

async function submitCheckin() {
  if (actionLoading.value || !requireLogin() || !selectedTrickId.value || !validMinutes(checkinForm.practiceMinutes)) return
  actionLoading.value = true
  error.value = ''
  try {
    const trickId = selectedTrickId.value
    const payload = { ...checkinForm }
    if (checkinFile.value) {
      payload.mediaUrls = await uploadPracticeFile(checkinFile.value)
      if (selectedTrickId.value === trickId) {
        checkinForm.mediaUrls = payload.mediaUrls; checkinFile.value = null
      } else {
        const draft = checkinDrafts.get(trickId)
        if (draft) draft.mediaUrls = payload.mediaUrls
        uploads.delete(trickId)
      }
    }
    const result = await api.submitTrickCheckin(trickId, payload)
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
    await showPlan(plans.value.find(item => item.planId === positiveId(route.query.planId)) || plans.value[0])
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
  if (!taskId || actionLoading.value || !requireLogin() || !validMinutes(trainingForm.practiceMinutes)) return
  actionLoading.value = true
  error.value = ''
  try {
    if (trainingFile.value) {
      trainingForm.mediaUrls = await uploadPracticeFile(trainingFile.value)
      trainingFile.value = null
    }
    const result = await api.completeTrainingTask(taskId, { ...trainingForm })
    trackProductEvent('COMPLETE_TRAINING_TASK', 'TRAINING_TASK', taskId)
    Object.assign(trainingForm, { practiceMinutes: suggestedMinutes(todayTask.value?.targetMinutes), content: '', mediaUrls: '' })
    trainingFile.value = null; trainingFileError.value = ''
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
  const request = ++eventsEpoch
  eventLoading.value = true; eventError.value = ''
  try {
    const data = await api.skateEvents(params)
    if (request === eventsEpoch) events.value = Array.isArray(data?.list) ? data.list : []
  } catch { if (request === eventsEpoch) eventError.value = '赛事资料加载失败，请重试。' }
  finally { if (request === eventsEpoch) eventLoading.value = false }
}
function resetEvents() { Object.assign(eventFilter, {city:'', eventType:'', status:''}); loadEvents() }
function resetEquipment() { Object.assign(equipmentFilter, {category:'', suitableLevel:''}); loadEquipments() }
function eventStatus(item) { return item.effectiveStatus || item.event.status }
function selectPlan(plan) { return router.push({ path:'/skate', query:{tab:'training', planId:String(plan.planId)} }) }

async function signupEvent(item) {
  if (actionLoading.value || !requireLogin()) return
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
  if (actionLoading.value || !requireLogin()) return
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
  if (actionLoading.value || !requireLogin()) return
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
    { key:'basics', label:'上板基础', names:['站姿','regular','goofy','push','蹬地','推行'], themes:['摔倒保护','护具穿戴','第一块滑板'], task:'确认前脚，熟悉站位和上下板。', guide:['先选干燥、平坦且没有车流的位置，戴好护具。','原地上板，双膝微屈；能稳稳上下板，再尝试低速推行。'] },
    { key:'balance', label:'低速滑行与转弯', navLabel:'低速转向', names:['tic tac','kickturn','carving','摆板','踢转','压弯'], themes:['低速控板'], task:'用低速滑行练习重心移动和转向。', guide:['保持低速，先练小角度转向。','目视行进方向，能稳定转向以后再逐渐加大弧度。'] },
    { key:'braking', label:'刹车控制', names:['foot brake','脚刹'], themes:['脚刹','低速控板'], task:'学习脚刹，先轻触地面，再逐步刹停。', guide:['重心留在前脚，后脚轻触地面。','从最低可控速度逐步减速；失稳或不适时暂停练习。'] },
    { key:'ollie', label:'Ollie 基础', names:['ollie','豚跳'], themes:['ollie','豚跳'], task:'把点板、刷板和落地拆开练。', guide:['先确认能稳定滑行、转向和刹停。','从平地分解动作开始，不着急增加高度。'] },
    { key:'street', label:'第一组街式动作', navLabel:'街式入门', names:['shuvit','shove','横转'], themes:['街式动作','横转'], task:'已经能稳定控板，再选择一个低风险的平地动作。', guide:['先在平地练，避开车流和人群。','把落地和控板练稳，再考虑台阶或障碍。'] }
  ]
  return configs.map((stage,index) => ({
    ...stage, order:index + 1,
    tricks: tricks.value.filter(item => {
      const names = splitTrickName(item.trickName)
      return stage.names.includes(names.english.toLowerCase()) || stage.names.includes(names.chinese)
    }).slice(0,3),
    videos: videos.value.filter(item => stage.themes.some(word => String(item.title || '').toLowerCase().includes(word))).slice(0,2)
  }))
}

function askCoachForStage(stage) {
  router.push({
    path: '/ai-coach',
    query: { q: `我正在学习${stage.label}，请给我一个适合当前阶段的滑板练习步骤和安全提醒。` }
  })
}

function openStageVideo(video, stage) {
  if (!video?.videoId) return
  router.push({
    path: `/videos/${video.videoId}`,
    query: { from: 'skate', ...(stage?.key ? { stage: stage.key } : {}) }
  })
}

async function toggleFavorite(item) {
  if (!requireLogin()) return
  if (actionLoading.value) return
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

watch(() => [route.path, route.query.tab, route.query.trickId, route.query.planId, route.query.taskId, route.query.equipmentId, route.query.stage], syncSkateRoute)
onMounted(async () => { await loadAll(); await syncSkateRoute() })
</script>

<template>
  <section class="skate-page">
    <header class="learn-hero">
      <div>
        <p class="eyebrow">SKATEHUB · 学滑板</p>
        <h1>滑板专业</h1>
        <p class="hero-copy">循序练习动作，也可查看训练计划、赛事和装备。</p>
      </div>
      <RouterLink to="/training-guidance" class="btn-soft hero-link">我的训练</RouterLink>
    </header>
    <div ref="navRef" class="tab-strip" role="tablist" aria-label="滑板学习与资料" @keydown="onTabsKey">
      <button v-for="tab in tabs" :id="'skate-tab-' + tab.key" :key="tab.key" type="button"
        :class="['tab-button', { active: activeTab === tab.key }]" :aria-selected="activeTab === tab.key"
        :tabindex="activeTab === tab.key ? 0 : -1" :aria-controls="'skate-panel-' + tab.key" role="tab" @click="navigateTab(tab.key)">
        <AppIcon :name="tab.icon" :size="17" />{{ tab.label }}
      </button>
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="success" class="success" role="status">{{ success }}</p>
    <p v-if="loading" class="muted">正在加载滑板专业模块...</p>

    <div v-for="tab in tabs" :key="'panel-' + tab.key" :id="'skate-panel-' + tab.key" :hidden="activeTab !== tab.key" role="tabpanel"
      :aria-labelledby="'skate-tab-' + tab.key" class="skate-tab-panel">
    <template v-if="activeTab === tab.key">
    <h2 class="module-heading">{{ tab.key === 'tricks' ? '学习路径' : tab.label }}</h2>
    <p v-if="routeNotice" role="status" class="muted">{{ routeNotice }}</p>

    <section v-if="activeTab === 'tricks'" class="learning-path-panel" aria-label="学习路径">
      <label class="learning-stage-picker">练习阶段
        <select :value="currentStage.key" @change="selectStage($event.target.value)">
          <option v-for="stage in learningStages" :key="stage.key" :value="stage.key">{{ stage.order }}. {{ stage.label }}</option>
        </select>
      </label>
      <nav class="learning-rail" aria-label="学习阶段">
        <button v-for="stage in learningStages" :key="stage.key" type="button" :aria-current="currentStage.key === stage.key ? 'step' : undefined" @click="selectStage(stage.key)">
          <span>0{{ stage.order }}</span><strong>{{ stage.navLabel || stage.label }}</strong>
        </button>
      </nav>
      <article class="lesson-preview">
        <p class="eyebrow">第 {{ currentStage.order }} / {{ learningStages.length }} 阶段</p>
        <h3>{{ currentStage.label }}</h3>
        <p>{{ currentStage.task }}</p>
        <div class="stage-actions">
          <a class="btn-primary" :href="currentStage.tricks[0] ? '#action-record' : '/training-guidance'"
            @click.prevent="currentStage.tricks[0] ? chooseTrick(currentStage.tricks[0].trickId) : router.push('/training-guidance')">{{ currentStage.tricks.length ? '开始记录这项练习' : '建立训练计划' }}</a>
          <button type="button" class="stage-coach" @click="askCoachForStage(currentStage)">向 AI 提问</button>
        </div>
        <details v-if="currentStage.guide.length" :key="currentStage.key" class="stage-notes">
          <summary>练习要点（{{ currentStage.guide.length }} 条）</summary>
          <ol class="stage-steps"><li v-for="point in currentStage.guide" :key="point">{{ point }}</li></ol>
        </details>
        <nav v-if="currentStage.videos.length || currentStage.tricks.length" class="stage-links" aria-label="本阶段课程和动作">
          <button v-for="video in currentStage.videos" :key="'video-' + video.videoId" type="button" class="btn-soft" @click="openStageVideo(video, currentStage)">{{ lessonMedia(video.url).direct || lessonMedia(video.url).external ? '看课' : '读课程' }} · {{ video.title }}</button>
          <button v-for="trick in currentStage.tricks" :key="'trick-' + trick.trickId" type="button" class="btn-soft" @click="chooseTrick(trick.trickId)">{{ trick.trickName }}</button>
        </nav>
      </article>
    </section>
    <section v-if="activeTab === 'tricks'" class="module-grid action-workbench" aria-label="动作库">
      <aside class="module-list" aria-label="动作列表">
        <h3 class="action-list-title">动作库 <span>{{ shownTricks.length }} 项</span></h3>
        <div class="trick-filters">
          <label>查找动作<input v-model="trickFilter" type="search" placeholder="名称或分类" /></label>
          <label>难度<select v-model="trickLevel"><option value="">所有难度</option><option v-for="level in [1,2,3,4]" :key="level" :value="String(level)">Lv.{{ level }}</option></select></label>
        </div>
        <div class="trick-scroll">
        <p v-if="!shownTricks.length && !loading" class="muted">没有找到匹配的动作。</p>
        <button
          v-for="trick in shownTricks"
          :key="trick.trickId"
          type="button"
          :class="['list-row', { selected: trick.trickId === selectedTrickId }]"
          :aria-pressed="trick.trickId === selectedTrickId" @click="chooseTrick(trick.trickId, true)"
        >
          <span class="trick-name-stack">
            <strong>{{ trickEnglishName(trick.trickName) }}</strong>
            <small v-if="trickChineseName(trick.trickName)">{{ trickChineseName(trick.trickName) }}</small>
          </span>
          <em>{{ trick.category }} · Lv.{{ trick.difficultyLevel }}</em>
        </button>
        </div>
      </aside>

      <article class="module-panel action-detail">
        <h2 id="action-record" :ref="element => { if (element) trickHeading = element }">
          {{ trickEnglishName(selectedTrick?.trickName) || '选择一个动作' }}
          <small v-if="selectedTrick && trickChineseName(selectedTrick.trickName)" class="trick-heading-cn">{{ trickChineseName(selectedTrick.trickName) }}</small>
        </h2>
        <p class="lesson-description">{{ selectedTrick?.description || '从左侧动作列表开始记录你的练习。' }}</p>
        <img v-if="selectedTrick?.coverUrl && !trickCoverFailed" class="panel-image" :src="selectedTrick.coverUrl" alt="" loading="lazy" decoding="async" @error="trickCoverFailed = true">
        <div class="record-head"><h4>记录练习</h4><RouterLink v-if="!isLoggedIn" class="btn-primary" :to="loginLink">登录后打卡</RouterLink></div>
        <p v-if="!isLoggedIn" role="note">提交动作打卡需要登录，填写前请先登录；本页不会自动保存输入。</p>
        <form class="record-form" @submit.prevent="submitCheckin"><fieldset :disabled="!isLoggedIn || !selectedTrickId || actionLoading">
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
        <label>添加照片或视频（选填）
          <input type="file" accept="image/*,video/*" @change="onCheckinFile">
        </label>
        <p v-if="checkinFile" class="muted">{{ checkinFile.name }} <button type="button" @click="checkinFile = null">移除</button></p>
        <p v-if="practiceFileError" role="alert">{{ practiceFileError }}</p>
        <button class="btn-primary" :disabled="!validMinutes(checkinForm.practiceMinutes)">{{ actionLoading ? '正在提交…' : '提交动作打卡' }}</button>
        </fieldset></form>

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
    </section>

    <section v-if="activeTab === 'training'" id="today-training" class="module-panel training-overview">
      <div class="record-head"><h3>今日训练</h3><RouterLink :to="visibleTraining ? { path:'/training-guidance', query:{ legacy:'1' } } : '/training-guidance'">我的个人训练指导</RouterLink></div>
      <template v-if="visibleTraining">
        <p class="muted">{{ currentTraining.plan?.planName || '当前训练计划' }} · 已完成 {{ currentTraining.userPlan.completedDays }} 天</p>
        <div v-if="todayTask" class="today-card">
          <strong>{{ todayTask.taskTitle }}</strong>
          <p>{{ todayTask.taskContent }}</p>
          <p class="muted">建议 {{ suggestedMinutes(todayTask.targetMinutes) }} 分钟；下方填本次实际时间。</p>
          <form @submit.prevent="completeTodayTask">
            <div class="form-grid">
              <label>实际时长<input v-model.number="trainingForm.practiceMinutes" type="number" min="1" max="600"></label>
              <label>添加照片或视频（选填）<input type="file" accept="image/*,video/*" @change="onTrainingFile"></label>
            </div>
            <p v-if="trainingFile" class="muted">{{ trainingFile.name }} <button type="button" @click="trainingFile = null">移除</button></p>
            <p v-if="trainingFileError" role="alert">{{ trainingFileError }}</p>
            <label>训练总结<textarea v-model="trainingForm.content" placeholder="今天完成了什么，哪里还需要练"></textarea></label>
            <button class="btn-primary" :disabled="actionLoading || !validMinutes(trainingForm.practiceMinutes)">完成今日任务</button>
          </form>
        </div>
        <p v-else class="muted">当前没有可继续的任务。</p>
        <button class="btn-soft" type="button" :disabled="actionLoading" @click="quitCurrentTraining">退出当前训练计划</button>
      </template>
      <p v-else class="muted">还未加入计划，可从下方选一套开始。</p>
    </section>

    <div v-if="activeTab === 'training'" class="module-grid">
      <aside class="module-list">
        <button
          v-for="plan in plans"
          :key="plan.planId"
          type="button"
          :class="['list-row', { selected: selectedPlanDetail?.plan?.planId === plan.planId }]"
          :aria-pressed="selectedPlanDetail?.plan?.planId === plan.planId" @click="selectPlan(plan)"
        >
          <span>{{ plan.planName }}</span>
          <em>{{ plan.durationDays }} 天 · Lv.{{ plan.difficultyLevel }}</em>
        </button>
      </aside>

      <article class="module-panel">
        <h2>{{ selectedPlanDetail?.plan?.planName || '推荐训练计划' }}</h2>
        <p v-if="planLoading" role="status">训练详情加载中…</p>
        <p v-if="planError" role="alert">训练详情加载失败：{{ planError }} <button type="button" @click="showPlan(requestedPlan)">重试训练详情</button></p>
        <section v-if="selectedPlanDetail" class="coverage-notice" aria-label="任务资料覆盖">
          <template v-if="coverage && Number.isInteger(coverage.declaredDays) && coverage.declaredDays > 0 && Array.isArray(coverage.availableDays) && Array.isArray(coverage.missingDays)">
            <strong>计划{{ coverage.declaredDays }}天，已有{{ coverage.availableDays.length }}天任务，{{ coverage.complete === true ? '任务资料完整覆盖' : '剩余资料待补充' }}</strong>
            <p v-if="coverage.missingDays.length">缺少第 {{ coverage.missingDays.join('、') }} 天任务资料。</p>
            <p v-if="coverage.diagnostics?.length">有任务的日序超出计划范围，暂不开放加入。</p>
          </template>
          <strong v-else>任务覆盖资料暂不可确认，不能视为完整计划。</strong>
          <p v-if="coverage?.complete !== true">你可以先看已有任务；登录不会补齐缺少的任务，补齐后才能加入。</p>
        </section>
        <p class="muted">{{ selectedPlanDetail?.plan?.description || '选择一个计划查看每日任务。' }}</p>
        <p v-if="selectedPlanInProgress" class="muted">此计划正在进行中，可在上方继续训练。</p>
        <template v-else-if="selectedPlanDetail?.plan">
          <button class="btn-primary" type="button" :disabled="actionLoading || coverage?.complete !== true" @click="joinPlan(selectedPlanDetail.plan.planId)">加入训练计划</button>
          <p v-if="coverage?.complete !== true" class="muted">任务资料尚未齐全，暂不能加入。</p>
        </template>

        <div class="task-list">
          <div v-for="task in selectedPlanDetail?.tasks || []" :id="'training-task-' + task.taskId" :key="task.taskId" class="task-row">
            <b>第{{ task.dayNo }}天</b>
            <span>{{ task.taskTitle }}</span>
            <em>{{ task.targetMinutes }} 分钟</em>
          </div>
        </div>

      </article>
    </div>

    <div v-if="activeTab === 'events'" class="stack-panel">
      <form class="filter-bar event-filters" @submit.prevent="loadEvents">
        <label>城市<input v-model="eventFilter.city" placeholder="例如成都"></label>
        <select v-model="eventFilter.eventType" aria-label="赛事类型">
          <option value="">全部类型</option>
          <option value="比赛">比赛</option>
          <option value="挑战赛">挑战赛</option>
          <option value="线下约板">线下约板</option>
        </select>
        <select v-model="eventFilter.status" aria-label="赛事状态">
          <option value="">全部状态</option>
          <option value="NOT_STARTED">未开始报名</option>
          <option value="SIGNUP_OPEN">报名中</option>
          <option value="SIGNUP_CLOSED">报名截止</option>
          <option value="ONGOING">进行中</option>
          <option value="ENDED">已结束</option>
        </select>
        <button type="submit">筛选赛事</button>
        <button v-if="eventFilter.city || eventFilter.eventType || eventFilter.status" type="button" @click="resetEvents">清除赛事筛选</button>
      </form>
      <p v-if="eventLoading" role="status">正在更新赛事…</p>
      <p v-else-if="eventError" role="alert">{{ eventError }} <button type="button" @click="loadEvents">重试</button></p>
      <p v-else-if="!loading && !events.length" class="muted">暂无符合筛选条件的赛事。</p>
      <h3 v-else-if="historicalEvents">历史赛事资料</h3>
      <div class="card-grid event-grid">
        <article v-for="item in events" :key="item.event.eventId" class="feature-card">
          <img v-if="item.event.coverUrl" :src="item.event.coverUrl" alt="" loading="lazy" decoding="async">
          <div>
            <span class="pill">{{ statusLabel(eventStatus(item)) }}</span>
            <h3>{{ item.event.eventTitle }}</h3>
            <p>{{ item.event.city }} · {{ item.event.location }}</p>
            <p class="muted">{{ formatTime(item.event.startTime) }} · 已报名 {{ item.signedCount || 0 }}/{{ item.event.maxParticipants || '不限' }}</p>
            <div class="action-row">
              <button v-if="item.canCancel ?? (item.signupStatus === 'SIGNED' && eventStatus(item) !== 'ENDED')" type="button" :disabled="actionLoading" @click="cancelEvent(item)">取消报名</button>
              <button v-if="item.canSignup ?? (!item.signupStatus && eventStatus(item) === 'SIGNUP_OPEN')" class="btn-primary" type="button" :disabled="actionLoading" @click="signupEvent(item)">报名</button>
              <button v-if="item.canCheckin ?? (item.signupStatus === 'SIGNED' && eventStatus(item) !== 'ENDED')" type="button" :disabled="actionLoading" @click="checkinEvent(item)">签到</button>
            </div>
          </div>
        </article>
      </div>
    </div>

    <div v-if="activeTab === 'equipment'" class="stack-panel">
      <form class="filter-bar" @submit.prevent="loadEquipments">
        <select v-model="equipmentFilter.category" aria-label="装备分类">
          <option value="">全部分类</option>
          <option v-for="item in equipmentCategories" :key="item.key" :value="item.key">{{ item.label }}</option>
        </select>
        <select v-model="equipmentFilter.suitableLevel" aria-label="适合水平">
          <option value="">全部水平</option>
          <option value="新手">新手</option>
          <option value="新手/进阶">新手/进阶</option>
          <option value="进阶">进阶</option>
        </select>
        <button type="submit">筛选装备</button>
        <button v-if="equipmentFilter.category || equipmentFilter.suitableLevel" type="button" @click="resetEquipment">清除筛选</button>
      </form>

      <p v-if="equipmentLoading" role="status">装备加载中…</p>
      <p v-if="equipmentError" role="alert">装备加载失败：{{ equipmentError }} <button type="button" @click="loadEquipments">重试装备</button></p>
      <p v-if="categoriesLoading" role="status">装备分类加载中…</p>
      <p v-if="categoriesError" role="alert">装备分类加载失败：{{ categoriesError }} <button type="button" @click="loadCategories">重试装备分类</button></p>
      <div v-if="!loading && !equipmentLoading && !equipmentError && !equipments.length" class="equipment-empty" role="status">
        <h3>{{ equipmentHeading }}</h3><p>换一个分类或展开适合的水平，再试试看。</p>
      </div>
      <div class="card-grid gear-list">
        <article v-for="item in equipments" :id="'equipment-' + item.equipment.equipmentId" :key="item.equipment.equipmentId" class="feature-card equipment-card">
          <EquipmentTypeArt :category="item.equipment.category" :name="item.equipment.equipmentName" />
          <div>
            <span class="pill">{{ item.equipment.category }} · 选购指南</span>
            <h3>{{ item.equipment.equipmentName }}</h3>
            <p class="gear-price">{{ item.equipment.priceRange ? '参考范围：' + item.equipment.priceRange + ' 元' : '暂无参考价' }} <small>不是实时售价</small></p>
            <p>{{ item.equipment.description }}</p>
            <p class="muted">{{ guideSpecText(item.equipment.specParams) }}</p>
            <div class="action-row">
              <button type="button" :disabled="actionLoading" :aria-pressed="item.favorited" @click="toggleFavorite(item)">
                {{ item.favorited ? '取消收藏' : '收藏装备' }}
              </button>
              <template v-if="safeSource(item.equipment.buyUrl)">
                <a class="external-link" :href="safeSource(item.equipment.buyUrl)" target="_blank" rel="noopener noreferrer"
                  :aria-describedby="sourceLinkLabel(item.equipment.buyUrl) === '站点首页' ? 'equipment-source-' + item.equipment.equipmentId : undefined">{{ sourceLinkLabel(item.equipment.buyUrl) }}</a>
                <small v-if="sourceLinkLabel(item.equipment.buyUrl) === '站点首页'" :id="'equipment-source-' + item.equipment.equipmentId" class="source-note">无商品报价</small>
              </template>
            </div>
          </div>
        </article>
      </div>
    </div>
    </template>
    </div>
  </section>
</template>


<style scoped>
.skate-page{display:grid;gap:16px;width:min(100%,1280px);margin:0 auto 32px;color:var(--lg-text,#162621);min-width:0}
.learn-hero{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;padding:8px 0 3px;flex-wrap:wrap}
.eyebrow{margin:0 0 7px;color:var(--lg-accent,#217261);font-weight:740;font-size:12px;line-height:18px;letter-spacing:.12em}
.skate-page .muted,.hero-copy{color:var(--lg-muted,#536862)}
.learn-hero h1{font-size:clamp(32px,3.2vw,44px);letter-spacing:-.04em;line-height:1.12;margin:0}
.hero-copy{margin:8px 0 0;font-size:16px;line-height:26px}
.hero-link,.stage-actions a,.record-head a{display:inline-flex;align-items:center;text-decoration:none;min-height:44px}
.hero-link{padding:8px 16px;border:1px solid var(--lg-border,#d9e2dc);border-radius:23px;background:var(--lg-surface,#fff);color:var(--lg-text,#162621)}
.skate-page .btn-primary{min-height:44px;padding:8px 16px;color:var(--lg-on-primary,#fff);background:var(--lg-primary,#245c4b);border-radius:18px;border:1px solid transparent;box-shadow:none}
.tab-strip{display:flex;flex-wrap:wrap;gap:5px;padding:5px;border:1px solid var(--lg-border,#d9e2dc);border-radius:25px;width:fit-content;background:var(--lg-glass,var(--lg-surface,#fff));backdrop-filter:blur(18px);box-shadow:0 4px 12px #12362815}
.tab-button{display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:7px 14px;border:0;border-radius:22px;background:transparent;color:var(--lg-muted,#536862);box-shadow:none;font-weight:620}
.tab-button.active{background:var(--lg-primary,#245c4b);color:var(--lg-on-primary,#fff)}
.skate-tab-panel{min-width:0;display:grid;gap:14px}
.skate-tab-panel[hidden]{display:none}
.module-heading{margin:4px 0 0;font-size:25px;line-height:32px}
.learning-path-panel,.module-grid{display:grid;grid-template-columns:minmax(210px,283px) minmax(0,1fr);gap:20px;align-items:start}
.learning-rail,.lesson-preview,.module-panel,.module-list,.stack-panel{background:var(--lg-surface,#fff);border:1px solid var(--lg-border,#d9e2dc);border-radius:19px;min-width:0;box-shadow:none}
.learning-rail{display:grid;gap:3px;padding:8px}
.learning-rail button{display:flex;align-items:center;gap:12px;text-align:left;min-height:47px;padding:9px 11px;background:transparent;box-shadow:none;border:none;border-radius:12px;color:var(--lg-text,#162621);font-weight:620}
.learning-rail button:is(:hover,[aria-current]){background:var(--lg-tone,var(--lg-soft,#edf5ee))}
.learning-rail button span{font-size:13px;font-variant-numeric:tabular-nums;color:var(--lg-accent,#217261)}
.lesson-preview{padding:23px 28px;background:var(--lg-soft,#edf5ee)}
.lesson-preview h3{font-size:33px;letter-spacing:-.03em;line-height:40px;margin:0 0 7px}
.lesson-preview p:not(.eyebrow){margin:0;line-height:26px}
.stage-steps{margin:12px 0 16px;padding-left:22px;font-size:15px;line-height:25px}
.stage-links,.stage-actions,.record-head,.action-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.stage-actions{margin-top:15px}
.stage-links button,.stage-actions button,.record-head a:not(.btn-primary),.external-link{min-height:44px;text-align:left;line-height:20px;padding:8px 12px;border:1px solid var(--lg-border,#d9e2dc);border-radius:13px;box-shadow:none;background:var(--lg-surface,#fff);color:var(--lg-text,#162621)}
.module-list{padding:9px;display:grid;gap:5px}
.trick-filters{padding:2px 7px 9px;display:grid;gap:7px}
.trick-filters label{margin:0}
.trick-scroll{max-height:min(52dvh,480px);overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;padding:3px 5px}
.trick-scroll p{padding:8px}
.list-row{display:grid;width:100%;gap:2px;text-align:left;min-height:60px;border:0;border-radius:12px;padding:8px 10px;background:transparent;color:var(--lg-text,#162621);box-shadow:none}
.list-row.selected,.list-row:hover{background:var(--lg-tone,var(--lg-soft,#edf5ee))}
.list-row.selected{box-shadow:inset 3px 0 var(--lg-accent,#217261)}
.trick-name-stack{display:flex;gap:7px;align-items:baseline;flex-wrap:wrap}
.trick-name-stack small,.trick-heading-cn,.list-row em,.task-row em{font-size:13px;color:var(--lg-muted,#536862);font-style:normal}
.trick-heading-cn{font-size:15px;margin-left:8px}
.module-panel,.stack-panel{padding:22px}
.module-panel h2,.module-panel h3,.stack-panel h3{margin:0 0 8px;line-height:1.35}
.lesson-description{font-size:16px;line-height:26px;max-width:60ch;margin:7px 0 15px}
.panel-image{width:100%;max-height:213px;object-fit:cover;border-radius:14px;margin-bottom:13px;display:block}
.record-head{justify-content:space-between;border-top:1px solid var(--lg-border,#d9e2dc);padding-top:12px;margin-top:8px}
.record-head h3,.record-head h4{margin:0}
.record-form fieldset{border:0;padding:0;min-width:0;margin:0}
.form-grid,.filter-bar{display:grid;grid-template-columns:repeat(auto-fit,minmax(136px,1fr));gap:10px;align-items:end}
.filter-bar label{margin:0}
.skate-page label{display:grid;gap:5px;margin:11px 0;font-size:14px;line-height:20px}
.skate-page :is(input,textarea,select){min-width:0;max-width:100%;color:var(--lg-text,#162621);background:var(--lg-surface,#fff);border-color:var(--lg-border,#d9e2dc)}
.skate-page :is(input,select,.filter-bar button){min-height:44px}
.skate-page textarea{min-height:86px}
.history-block{margin-top:19px;border-top:1px solid var(--lg-border,#d9e2dc);padding-top:16px}
.timeline-item,.task-row{border-top:1px solid var(--lg-border,#d9e2dc);padding:10px 3px;font-variant-numeric:tabular-nums}
.timeline-item span{display:block;font-size:13px;color:var(--lg-muted,#536862)}
.task-list{margin-top:13px}.task-row{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:8px;align-items:center}
.today-card{background:var(--lg-soft,#edf5ee);padding:16px 18px;border-radius:15px;margin:13px 0}
.today-card p{margin:4px 0 8px}
.training-overview{scroll-margin-top:98px}
.training-overview .record-head{margin-top:0;padding-top:0;border:0}
.coverage-notice,.equipment-empty{padding:13px;background:var(--lg-soft,#edf5ee);border-radius:13px;margin:10px 0}
.coverage-notice p{margin:4px 0}
.card-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:16px}
.feature-card{min-width:0;background:var(--lg-surface,#fff);border:1px solid var(--lg-border,#d9e2dc);border-radius:16px;overflow:hidden}
.feature-card>img{width:100%;aspect-ratio:2.15;object-fit:cover}
.feature-card>div{padding:14px}
.feature-card p{margin:6px 0;line-height:23px}
.pill{display:inline-flex;width:fit-content;padding:4px 8px;border-radius:18px;color:var(--lg-accent,#217261);background:var(--lg-soft,#edf5ee);font-size:13px;line-height:20px;margin-bottom:6px}
.gear-list{grid-template-columns:repeat(2,minmax(0,1fr))}
.equipment-card{display:grid;grid-template-columns:86px minmax(0,1fr);align-items:start;padding:10px;column-gap:8px}
.equipment-card :deep(.equipment-type-art){padding:6px 3px;background:var(--lg-soft,#edf5ee);color:var(--lg-muted,#536862);border-radius:12px}
.equipment-card :deep(svg){height:52px}
.equipment-card :deep(figcaption){font-size:10px;line-height:15px}
.equipment-card>div{padding:0 5px 3px}
.gear-price{color:var(--lg-text,#162621);font-weight:640}
.gear-price small{color:var(--lg-muted,#536862);font-weight:500}
.source-note{font-size:13px;color:var(--lg-muted,#536862)}
.external-link{display:inline-flex;align-items:center;font-size:13px;text-decoration:none;margin-left:0}
/* One visual priority: the selected practice is stronger than tabs and supporting links. */
.learn-hero{align-items:center}
.learn-hero .eyebrow{display:none}
.learn-hero h1{font-size:clamp(28px,3vw,42px)}
.hero-copy{margin:4px 0 0}
.stage-notes{margin-top:10px;border-top:1px solid var(--lg-border,#d9e2dc)}
.stage-notes summary{display:list-item;min-height:44px;padding:11px 0;cursor:pointer;color:var(--lg-text,#162621);font-weight:620}
.stage-notes[open] summary{padding-bottom:4px}
.stage-notes .stage-steps{margin:3px 0 12px}
.stage-links{gap:6px}
.stage-links button,.stage-actions .stage-coach{background:transparent;border-color:transparent;padding-inline:4px 8px;color:var(--lg-accent,#217261);overflow-wrap:anywhere;white-space:normal}
.stage-links button:hover,.stage-actions .stage-coach:hover{background:var(--lg-tone,var(--lg-soft,#edf5ee))}
.action-list-title{margin:4px 7px;display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:17px}
.action-list-title span{font-size:13px;color:var(--lg-muted,#536862);font-weight:550}
.stack-panel{background:transparent;border:0;padding:0}
.stack-panel>.filter-bar{padding:12px;background:var(--lg-surface,#fff);border:1px solid var(--lg-border,#d9e2dc);border-radius:14px}
.equipment-card :is(button,a){min-height:44px}
.skate-page :is(h2,h3)[tabindex="-1"]:focus{outline:none}
.skate-page .learning-stage-picker{display:none}
@media(max-width:850px){.learning-path-panel,.module-grid{grid-template-columns:minmax(0,1fr)}.card-grid,.gear-list{grid-template-columns:repeat(2,minmax(0,1fr))}.learning-rail{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:600px){
  .skate-page{gap:12px;padding-bottom:22px}
  .learn-hero{gap:8px;padding:4px 0 0;display:grid;grid-template-columns:minmax(0,1fr) auto}
  .hero-copy{display:none}
  .hero-link{padding-inline:11px;font-size:13px}
  .tab-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:3px;width:100%;border-radius:16px;box-shadow:none}
  .tab-button{justify-content:center;padding:6px 2px;gap:0;font-size:13px;white-space:nowrap;border-radius:11px}
  .tab-button svg{display:none}
  .skate-tab-panel{gap:10px}
  .module-heading{font-size:21px;line-height:27px;margin:0}
  .learning-path-panel,.module-grid{gap:12px}
  .learning-rail{padding:5px;border-radius:13px;gap:2px 3px}
  .learning-rail button{display:grid;grid-template-columns:auto minmax(0,1fr);gap:5px;min-height:44px;padding:5px;font-size:13px;line-height:18px}
  .learning-rail button span{font-size:11px}
  .learning-rail button strong{font-weight:650}
  .lesson-preview,.module-panel{padding:13px 15px}
  .lesson-preview h3{font-size:25px;line-height:32px;margin-bottom:4px}
  .stage-actions{margin-top:9px}
  .stage-links button{min-height:44px}
  .card-grid,.gear-list{grid-template-columns:minmax(0,1fr);margin-top:10px}
  .trick-filters{grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)}
  .skate-page :is(input:not([type=checkbox]),select,textarea){font-size:16px}
  .trick-scroll{max-height:min(31dvh,224px);overscroll-behavior:auto}
  .task-row{grid-template-columns:49px minmax(0,1fr)}.task-row em{grid-column:2}
  .form-grid,.filter-bar{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.filter-bar label{margin:0}
  .event-filters>label{grid-column:1/-1}
  .event-grid .feature-card>img{aspect-ratio:3.3;display:block}
  .event-grid .action-row button{scroll-margin-bottom:84px;min-height:44px}
  .equipment-card{grid-template-columns:66px minmax(0,1fr)}
  .equipment-card :deep(svg){height:40px}
}
@media(max-width:360px){
  .skate-page .learning-stage-picker{display:grid;align-items:center;grid-template-columns:auto minmax(0,1fr);gap:8px;margin:0}
  .learning-rail{display:none}
}
@media(prefers-reduced-transparency:reduce){.tab-strip{backdrop-filter:none;background:var(--lg-surface,#fff)}}
</style>
