<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api'
import { trainingApi, USER_TRAINING as root, pathKey } from '../api/training'
import { useTrainingWork, clone } from '../training/work'
import { can, chinaDate, displayText, label } from '../training/display'
import { draftPayload, newTrainingDraft } from '../training/setupDraft'
import TrainingSetup from '../components/training/TrainingSetup.vue'
import TrainingFeedback from '../components/training/TrainingFeedback.vue'
import TrainingStats from '../components/training/TrainingStats.vue'
import TrainingSources from '../components/training/TrainingSources.vue'
import TrainingReview from '../components/training/TrainingReview.vue'
import TrainingChanges from '../components/training/TrainingChanges.vue'
import TrainingStatus from '../components/training/TrainingStatus.vue'
import '../training/training.css'
const work = useTrainingWork(root)
const libraryTraining = ref(null)
const libraryUnavailable = ref(false)
const libraryRecords = ref(null), libraryRecordsUnavailable = ref(false), libraryRecordsLimit = ref(10)
function readLibraryRecords() {
  libraryRecordsUnavailable.value = false
  return work.read('libraryRecords', async () => {
    try {
      const records = await api.trainingRecords()
      return Array.isArray(records) ? { records } : { unavailable: true }
    } catch { return { unavailable: true } }
  }, ({ records, unavailable }) => {
    libraryRecords.value = records ?? null
    libraryRecordsUnavailable.value = !!unavailable
  })
}
const continueLibrary = '/skate?tab=training#today-training'
const shortDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return value
  const date = new Date(value + 'T12:00:00+08:00')
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'short' }).format(date)
}
function refreshLibrary() {
  libraryUnavailable.value = false
  return work.read('library', async () => {
    try { return { data: await api.currentTrainingPlan() } }
    catch { return { unavailable: true } }
  }, ({ data, unavailable }) => {
    libraryTraining.value = data?.userPlan ? data : null
    libraryUnavailable.value = !!unavailable
  })
}
const plan = ref(null), task = ref(null), templates = ref([]), templateDetail = ref(null), chosenTemplate = ref(null), preview = ref(null), previewPayload = ref(null)
const desiredPlanId = ref(null)
const setupDraft = ref(newTrainingDraft()), previewHeading = ref(null)
const livePayload = computed(() => draftPayload(setupDraft.value, templates.value))
const sameSetup = (a,b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b)
const validPreview = computed(() => preview.value && sameSetup(livePayload.value, previewPayload.value) ? preview.value : null)
const route = useRoute()
const validTabs = ['today', 'records', 'suggestions', 'adjustments', 'plans', 'setup']
const initialTab = validTabs.includes(String(route.query?.tab || '')) ? String(route.query.tab) : 'today'
const tab = ref(initialTab), today = ref(null), viewDate = ref(''), stats = ref(null), review = ref(null), selectedSuggestion = ref(null)
const pages = reactive({ plans: null, records: null, suggestions: null, adjustments: null })
const question = ref(''), aiContext = ref(null), aiReply = ref(null), stateAction = ref(''), resumeLevel = ref(''), safetyAcknowledged = ref(false)
const tabs = { today: '今天练什么', records: '我的记录', suggestions: '计划建议', adjustments: '调整历史', plans: '计划历史', setup: '按我的时间排练习' }
const locked = computed(() => work.writing.value || !!work.busy.aiExplain)
const writeLocked = computed(() => !work.ready.value || locked.value || !!work.pending.value)
const hasOperationStatus = computed(() => !!(work.notice.value || work.writing.value || work.pending.value || work.failure.value || Object.values(work.errors).some(Boolean)))
const planPath = () => `${root}/plans/${pathKey(plan.value.id)}`
const currentDate = computed(() => plan.value?.today?.date || chinaDate())
const allowedFeedback = computed(() => can(plan.value, 'FEEDBACK') && can(task.value, 'FEEDBACK'))
const reviewTask = computed(() => {
  const instanceId = review.value?.record?.instanceId
  return instanceId ? (plan.value?.tasks || []).find(item => item.id === instanceId) || null : null
})
function returnToReviewTask() {
  const target = reviewTask.value
  if (!target || locked.value) return
  tab.value = 'today'
  void selectTask(target)
}
function clearAi() { work.cancel('aiContext'); work.cancel('aiExplain'); aiContext.value = null; aiReply.value = null }
watch(question, clearAi)
watch(work.ready, ready => { if (!ready) { libraryTraining.value = null; libraryUnavailable.value = false; libraryRecords.value = null; libraryRecordsUnavailable.value = false; libraryRecordsLimit.value = 10; desiredPlanId.value = null; plan.value = null; task.value = null; review.value = null; stats.value = null; today.value = null; templateDetail.value = null; templates.value = []; changeSetup(); setupDraft.value = newTrainingDraft(); chosenTemplate.value = null; for (const key in pages) pages[key] = null; aiContext.value = null; aiReply.value = null } })
function installPlan(data) {
  for (const key of ['records','suggestions','adjustments']) pages[key] = null
  desiredPlanId.value = data?.id ?? null
  plan.value = data; task.value = null; selectedSuggestion.value = null; stats.value = data?.stats || null; today.value = data?.today || null; viewDate.value = data?.today?.date || data?.settings?.startDate || ''
  stateAction.value = ''; resumeLevel.value = ''; safetyAcknowledged.value = false; clearAi()
}
async function loadPage(name, page = 1) {
  const path = name === 'plans' ? `${root}/plans` : plan.value ? `${planPath()}/${name}` : null
  if (!path) return
  await work.read(name, () => trainingApi.get(path, { page, size: 10 }), data => { pages[name] = data })
}
function panels() { if (!plan.value) return; const path = planPath(); work.read('stats', () => trainingApi.get(`${path}/statistics`), data => { stats.value = data }); loadPage('suggestions'); if (['records','adjustments'].includes(tab.value)) loadPage(tab.value) }
async function refresh() {
  if (locked.value) return
  if (!work.ready.value) await work.init()
  if (!work.ready.value) return
  work.invalidate(); clearAi()
  work.read('templates', () => trainingApi.get(`${root}/templates`), data => { templates.value = data })
  const path = plan.value ? planPath() : `${root}/current`
  await Promise.all([work.read('plan', () => trainingApi.get(path), data => { installPlan(data); panels() }), refreshLibrary()])
  if (tab.value === 'plans') loadPage('plans')
  if (tab.value === 'records') readLibraryRecords()
}
function setTab(value) {
  if (locked.value) return
  work.invalidate(); tab.value = value; task.value = null; stateAction.value = ''; clearAi()
  if (value === 'today' && !libraryTraining.value) refreshLibrary()
  if (value === 'records') { libraryRecordsLimit.value = 10; readLibraryRecords() }
  if (value === 'setup' && chosenTemplate.value && !templateDetail.value) selectTemplate(chosenTemplate.value)
  if (['plans','records','suggestions','adjustments'].includes(value)) loadPage(value)
}
async function openPlan(value) {
  if (locked.value) return
  desiredPlanId.value = value.id
  work.invalidate(); review.value = null; plan.value = null; task.value = null; stats.value = null; today.value = null; for (const key of ['records','suggestions','adjustments']) pages[key] = null; tab.value = 'today'; clearAi()
  await work.read('plan', () => trainingApi.get(`${root}/plans/${pathKey(value.id)}`), data => { installPlan(data); panels() })
}
async function selectTask(value) {
  if (locked.value) return
  work.invalidate(); task.value = null; review.value = null; clearAi()
  const path = `${planPath()}/tasks/${pathKey(value.id)}`
  await work.read('task', () => trainingApi.get(path), data => { task.value = data })
}
function changeSetup() { preview.value = null; previewPayload.value = null; work.cancel('preview') }
function selectTemplate(value) {
  work.cancel('template')
  chosenTemplate.value = value; templateDetail.value = null
  if (value) work.read('template', () => trainingApi.get(`${root}/templates/${pathKey(value.id)}`, { version: value.version }), data => { templateDetail.value = data })
}
function previewPlan(data) {
  if (!sameSetup(livePayload.value, data)) return
  changeSetup()
  work.read('preview', () => trainingApi.preview(`${root}/plans/preview`, data), async value => {
    if (!sameSetup(livePayload.value, data)) return
    preview.value = value; previewPayload.value = clone(data)
    await nextTick()
    if (tab.value === 'setup' && validPreview.value) previewHeading.value?.focus()
  })
}
function applyWrite(data, intent) {
  const nextPlan = data.plan || data, bound = intent.path.match(/\/plans\/([^/]+)\//)
  if ((bound && desiredPlanId.value != null && decodeURIComponent(bound[1]) !== String(desiredPlanId.value)) || (plan.value && nextPlan?.id === plan.value.id && nextPlan.version < plan.value.version)) { work.notice.value = '原操作已由服务端确认，当前查看的计划已有变化，请刷新对应计划核对。'; return }
  work.invalidate(); clearAi()
  if (intent.path.endsWith('/feedback')) { installPlan(data.plan); question.value = ''; review.value = data; tab.value = 'today' }
  else if (intent.path.endsWith('/decision')) { installPlan(data.plan); tab.value = 'suggestions' }
  else { installPlan(data); preview.value = null; previewPayload.value = null; tab.value = 'today' }
  panels()
}
function retryWrite() { if (locked.value || work.busy.plan) return; work.retry(applyWrite) }
function createPlan() { if (tab.value === 'setup' && validPreview.value && !writeLocked.value) work.write('建立训练计划', `${root}/plans`, previewPayload.value, applyWrite) }
function feedback(data) { if (allowedFeedback.value) work.write(`提交${task.value.title}的本次练习`, `${planPath()}/feedback`, { ...data, expectedVersion: plan.value.version }, applyWrite) }
function chooseState(action) { stateAction.value = action; resumeLevel.value = ''; safetyAcknowledged.value = false }
function stateSubmit() {
  if (!can(plan.value, stateAction.value)) return
  const body = { action: stateAction.value, expectedVersion: plan.value.version }
  if (stateAction.value === 'RESUME') { if (!resumeLevel.value || !safetyAcknowledged.value) return; body.selfLevel = resumeLevel.value; body.safetyAcknowledged = safetyAcknowledged.value }
  work.write(`${label(stateAction.value)}训练计划`, `${planPath()}/state`, body, applyWrite)
}
function decision(value) { if (can(selectedSuggestion.value,value)) work.write(`${label(value)}调整建议`, `${planPath()}/suggestions/${pathKey(selectedSuggestion.value.id)}/decision`, { expectedVersion: plan.value.version, decision: value }, applyWrite) }
function openRecord(record) {
  if (locked.value) return
  work.invalidate(); clearAi(); review.value = null; question.value = ''
  work.read('record', () => trainingApi.get(`${planPath()}/records/${pathKey(record.id)}`), data => { review.value = data })
}
function loadToday() {
  if (!plan.value || !viewDate.value || viewDate.value < plan.value.settings.startDate) return
  const path = `${planPath()}/today`, date = viewDate.value
  today.value = null
  work.read('today', () => trainingApi.get(path, { date }), data => { today.value = data })
}
function previewAi() {
  if (!review.value?.record || !question.value.trim() || locked.value) return
  clearAi()
  const body = { recordId: review.value.record.id, question: question.value.trim() }, path = `${planPath()}/ai-context`
  work.read('aiContext', () => trainingApi.preview(path, body), data => { aiContext.value = data })
}
function explainAi() {
  const context = aiContext.value
  if (!context || locked.value || !context.contextHash) return
  const path = `${planPath()}/ai-explain`, body = { recordId: context.recordId, question: context.question, contextHash: context.contextHash, confirmed: true }
  work.read('aiExplain', () => trainingApi.explain(path, body), data => { aiReply.value = data; aiContext.value = null }, () => { aiContext.value = null })
}
onMounted(async () => { await work.init(); await refresh() })
</script>
<template>
  <section class="training-page training-studio">
    <header class="training-studio-head"><h1>我的训练</h1><RouterLink to="/skate?tab=training" class="training-library-link">训练计划库</RouterLink></header>
    <TrainingStatus v-if="hasOperationStatus" :work="work" :blocked="locked || !!work.busy.plan" @retry="retryWrite" @refresh="refresh" />
    <nav class="training-tabs" aria-label="训练区域">
      <button v-for="key in ['today','records']" :key="key" type="button" :aria-current="tab === key ? 'page' : undefined" :disabled="locked || !work.ready.value" @click="setTab(key)">{{ tabs[key] }}</button>
      <details class="training-more"><summary>更多选项</summary>
        <div class="training-more-menu">
          <button v-for="key in ['setup','suggestions','adjustments','plans']" :key="key" type="button" :aria-current="tab === key ? 'page' : undefined" :disabled="locked || !work.ready.value" @click="setTab(key); $event.currentTarget.closest('details').open = false">{{ tabs[key] }}</button>
        </div>
      </details>
    </nav>
    <p v-if="Object.values(work.busy).some(Boolean)" role="status">正在加载训练…</p>
    <section v-if="work.ready.value && tab === 'today' && libraryTraining" class="card training-legacy" aria-label="已加入的课程计划">
      <p class="training-eyebrow">课程计划 · 已完成 {{ libraryTraining.userPlan.completedDays }} 天</p>
      <h2>{{ libraryTraining.plan?.planName || '已加入的课程计划' }}</h2>
      <p v-if="libraryTraining.nextTask">下一节：{{ libraryTraining.nextTask.taskTitle }}</p>
      <RouterLink :to="continueLibrary" class="training-library-link">{{ libraryTraining.nextTask ? '继续训练' : '查看课程进度' }}</RouterLink>
    </section>
    <aside v-else-if="work.ready.value && tab === 'today' && libraryUnavailable" class="card training-legacy" aria-label="课程计划暂时无法读取">
      <p>暂时无法读取已加入的课程计划。</p><RouterLink :to="continueLibrary">去训练计划库查看</RouterLink>
    </aside>
    <section v-if="work.ready.value && tab === 'today' && !plan && !work.busy.plan && !work.busy.library && !work.errors.plan && !libraryTraining && !libraryUnavailable" class="card training-empty">
      <h2>暂无进行中的训练</h2>
      <p>可以先跟着入门课程练，也可以按空闲时间排一个计划。</p>
      <RouterLink class="training-library-link" to="/skate?tab=training">选一套课程</RouterLink>
      <button class="training-secondary-action" type="button" @click="setTab('setup')">{{ tabs.setup }}</button>
    </section>
    <p v-if="work.ready.value && tab === 'today' && !plan && libraryTraining && !work.busy.plan && !work.errors.plan" class="training-personal-link"><button class="training-secondary-action" type="button" @click="setTab('setup')">想按自己的时间练？建立个人计划</button></p>
    <section v-if="tab === 'setup'" class="training-setup-grid">
      <div class="card training-setup-card">
        <p class="training-eyebrow">01 · 选内容和时间</p><h2>建立个人训练计划</h2>
        <p v-if="!work.busy.templates && !work.errors.templates && !templates.length">还没有可用的训练模板，请稍后刷新。</p>
        <p v-if="plan && ['IN_PROGRESS','PAUSED'].includes(plan.status)">你有一套未结束的计划，可以预览排期。是否能建立新计划，以最终提示为准。</p>
        <TrainingSetup v-model="setupDraft" :templates="templates" :disabled="writeLocked || work.busy.preview" @change="changeSetup" @template="selectTemplate" @preview="previewPlan" />
      </div>
      <section class="card training-preview-card" aria-label="排期预览">
        <p class="training-eyebrow">02 · 核对排期</p>
        <template v-if="validPreview">
          <h3 ref="previewHeading" tabindex="-1">排期预览（尚未建立）</h3>
          <p>{{ validPreview.goal }} · {{ label(validPreview.selfLevel) }} · 中国时间</p>
          <ol class="preview-days">
            <li v-for="item in validPreview.tasks || []" :key="item.id" class="training-item">
              <strong>{{ item.title }}</strong>
              <p v-for="segment in item.segments || []" :key="segment.id">{{ shortDate(segment.date) }} · {{ segment.minutes }} 分钟</p>
            </li>
          </ol>
          <p>确认后才会建立计划。</p><button class="btn-primary" :disabled="writeLocked" @click="createPlan">确认建立计划</button>
          <details v-if="validPreview.limitations"><summary>教学与安全说明</summary><p>{{ validPreview.limitations }}</p></details>
        </template>
        <template v-else><h3>看看哪天练什么</h3><p>选好每周能练的日子，再预览安排。</p></template>
        <details v-if="templateDetail"><summary>查看模板与训练来源</summary><h3>{{ templateDetail.title }}</h3><p>{{ templateDetail.limitations }}</p><TrainingSources :sources="templateDetail.sources || []" /><details v-for="item in templateDetail.tasks || []" :key="item.id"><summary>教学内容：{{ item.title }}</summary><ol><li v-for="(step,index) in item.steps || []" :key="index">{{ step }}</li></ol><TrainingSources :sources="item.sources || []" /></details></details>
      </section>
    </section>
    <section v-if="plan && tab !== 'setup' && tab !== 'plans'" class="training-plan-summary" aria-label="当前训练计划">
      <div><h2>{{ plan.goal }}</h2><p>个人排期 · 计划版本 {{ plan.version }}</p></div>
      <strong class="plan-state">{{ label(plan.status) }}</strong>
      <div v-if="plan.safetyAlerts?.length || plan.contentAvailable === false || plan.blockedReasons?.length" class="training-plan-alerts">
      <p v-for="(alert,index) in plan.safetyAlerts || []" :key="index" class="training-warning">安全提醒：{{ displayText(alert) }}</p><p v-if="plan.contentAvailable === false" class="training-warning">所用教学内容当前不可用，请查看安全提醒与历史快照。</p><p v-for="reason in plan.blockedReasons || []" :key="reason">{{ label(reason) }}</p>
      </div>
    </section>
    <section v-if="plan && tab === 'today'" class="card task-board">
      <header class="task-board-title"><h2>今日练习</h2><time v-if="today" :datetime="today.date">{{ today.date }}</time></header>
      <p v-if="today?.notStarted">计划尚未开始，将于 {{ today.startsOn }} 开始；不算漏练。</p><p v-if="today?.paused">计划已暂停；暂停期间不算漏练。</p><p v-else-if="!today?.notStarted && today?.restDay">这天是休息日，不算漏练。</p><p v-if="today && !today.notStarted && !today.tasks?.length">该日没有训练任务。</p>
      <p v-if="today?.overdue?.length" class="training-warning">有 {{ today.overdue.length }} 项此前已安排但未完成的任务。不要自行叠加训练量，可查看建议。</p><div v-for="item in today?.overdue || []" :key="item.id">{{ item.title }} · {{ item.date }} · {{ label(item.status) }}</div>
      <div v-if="today?.tasks?.length" class="training-task-list is-today" aria-label="当日任务"><button v-for="item in today.tasks" :key="item.id" type="button" :disabled="locked" @click="selectTask(item)"><strong>今日任务：{{ item.title }}</strong><small>{{ label(item.status) }}</small></button></div>
      <details class="task-date-control"><summary>查看其他日期</summary><div><label>查看日期（中国时间）<input v-model="viewDate" type="date" :min="plan.settings.startDate" :disabled="locked" /></label><button type="button" :disabled="locked || viewDate < plan.settings.startDate" @click="loadToday">查看该日安排</button></div></details>
      <h3 class="training-all-tasks">全部练习项目</h3>
      <div class="training-task-list"><button v-for="item in plan.tasks || []" :key="item.id" type="button" :disabled="locked" @click="selectTask(item)"><strong>查看任务：{{ item.title }}</strong><small>{{ label(item.status) }} · {{ label(item.selfAssessment) }}</small></button></div>
      <section v-if="task" aria-label="任务教学与反馈" class="training-item"><h3>{{ task.title }}</h3><p>{{ task.goal }}</p><p>执行：{{ label(task.status) }}；动作自评：{{ label(task.selfAssessment) }}</p><p>前置：{{ (task.prerequisites || []).map(key => plan.tasks.find(item => item.definitionId === key)?.title || key).join('、') || '无额外前置' }}</p><ol><li v-for="(step,index) in task.steps || []" :key="index">{{ step }}</li></ol><p>{{ task.suggestedPractice }} · 资料建议 {{ task.suggestedMinutes }} 分钟</p><p v-for="(note,index) in task.safetyNotes || []" :key="index" class="training-warning">{{ note }}</p><p>{{ task.limitations }}</p><p>继续下一节前：{{ task.advanceCondition }}</p><TrainingSources :sources="task.sources || []" /><details><summary>查看困难对应的固定指导</summary><p v-for="(text,key) in task.guidance || {}" :key="key">{{ label(key) }}：{{ text }}</p></details><p v-for="reason in task.blockedReasons || []" :key="reason">{{ label(reason) }}</p><p v-for="segment in task.segments || []" :key="segment.id">安排 {{ segment.date }} · {{ segment.minutes }} 分钟 · {{ label(segment.status) }}（只读）</p><TrainingFeedback :key="`${task.id}-${plan.version}`" :task="task" :date="currentDate" :disabled="writeLocked || !allowedFeedback" @submit="feedback" /></section>
    </section>
    <section v-if="['plans','records','suggestions','adjustments'].includes(tab)" class="card">
      <h2>{{ tabs[tab] }}</h2>
      <section v-if="tab === 'records' && work.ready.value" aria-label="课程练习记录">
        <h3>课程练习记录</h3>
        <p v-if="libraryRecordsUnavailable" role="alert">暂时无法读取课程练习记录。 <button type="button" @click="readLibraryRecords">重试</button></p>
        <p v-else-if="libraryRecords?.length === 0">暂无课程练习记录。</p>
        <article v-for="record in (libraryRecords || []).slice(0, libraryRecordsLimit)" :key="record.recordId" class="training-item">
          <p><strong>{{ record.practiceMinutes }} 分钟</strong><span v-if="record.createTime"> · {{ String(record.createTime).slice(0, 10) }}</span></p>
          <p v-if="record.content">{{ record.content }}</p>
        </article>
        <p v-if="libraryRecords?.length"><RouterLink to="/skate?tab=training">返回课程计划库</RouterLink></p>
        <button v-if="(libraryRecords?.length || 0) > libraryRecordsLimit" type="button" @click="libraryRecordsLimit += 10">查看更多课程记录</button>
        <h3 v-if="plan">个人排期记录</h3>
      </section>
      <p v-if="!['plans','records'].includes(tab) && !plan">请先选择当前或历史计划。</p>
      <p v-if="pages[tab] && !pages[tab].list?.length">暂无此类记录。</p>
      <article v-for="item in pages[tab]?.list || []" :key="item.id" class="training-item">
        <template v-if="tab === 'plans'"><h3>{{ item.goal }} · {{ label(item.status) }}</h3><p>{{ item.createdAt }} · {{ item.timezone }}</p><button :disabled="locked" @click="openPlan(item)">查看历史计划</button></template>
        <template v-else-if="tab === 'records'"><h3>{{ item.taskSnapshot?.title || '练习记录' }}</h3><p>{{ item.practiceDate }} · {{ item.actualMinutes }} 分钟 · {{ label(item.completion) }} · {{ label(item.selfAssessment) }}</p><p>记录时间 {{ item.createdAt }}，不可直接修改。</p><button :disabled="locked" @click="openRecord(item)">查看练习回顾</button></template>
        <template v-else-if="tab === 'suggestions'"><h3>{{ label(item.type) }} · {{ label(item.status) }}</h3><p>依据 {{ label(item.ruleId) }} · 规则版本 {{ item.ruleVersion }} · 计划版本 {{ item.basePlanVersion }}</p><p>触发原因：{{ (item.triggerReasons || []).map(label).join('、') }}</p><p v-for="reason in item.blockedReasons || []" :key="reason">{{ label(reason) }}</p><button :disabled="locked" @click="selectedSuggestion = item">查看建议前后差异</button></template>
        <template v-else><h3>{{ label(item.operation) }}</h3><p>{{ item.createdAt }} · 计划版本 {{ item.fromVersion }} → {{ item.toVersion }} · 处理人 {{ item.actorId }}</p><TrainingChanges :value="item" :tasks="plan?.tasks || []" /></template>
      </article>
      <div v-if="pages[tab]" class="training-actions"><button :disabled="locked || work.busy[tab] || pages[tab].page <= 1" @click="loadPage(tab,pages[tab].page-1)">上一页</button><span>第 {{ pages[tab].page }} 页 · 共 {{ pages[tab].total }} 条</span><button :disabled="locked || work.busy[tab] || pages[tab].page * pages[tab].size >= pages[tab].total" @click="loadPage(tab,pages[tab].page+1)">下一页</button><button :disabled="locked" @click="loadPage(tab,pages[tab].page)">重读本页</button></div>
    </section>
    <section v-if="selectedSuggestion" class="card"><h2>确认建议：{{ label(selectedSuggestion.type) }}</h2><TrainingChanges :value="selectedSuggestion" :tasks="plan?.tasks || []" /><p v-for="reason in selectedSuggestion.blockedReasons || []" :key="reason">{{ label(reason) }}</p><button :disabled="writeLocked || !can(selectedSuggestion,'ACCEPT')" @click="decision('ACCEPT')">接受此建议</button><button :disabled="writeLocked || !can(selectedSuggestion,'REJECT')" @click="decision('REJECT')">拒绝此建议</button><button :disabled="locked" @click="selectedSuggestion = null">关闭建议预览</button></section>
    <section v-if="review" class="card"><TrainingReview :value="review" /><p>固定回顾已经可用。AI解释是独立操作，失败不影响已保存反馈。</p><label>这个动作遇到困难：想问的问题<textarea v-model="question" maxlength="1000" :disabled="locked" /></label><button :disabled="locked || !question.trim()" @click="previewAi">预览带入的问题与资料</button>
      <section v-if="aiContext" aria-label="AI上下文预览"><h3>请确认后再请求AI解释</h3><p>问题：{{ aiContext.question }}</p><p>上下文：{{ displayText(aiContext.contextSummary) }}</p><p>计划版本 {{ aiContext.planVersion }}</p><p v-for="(alert,index) in aiContext.safetyAlerts || []" :key="index" class="training-warning">{{ displayText(alert) }}</p><TrainingSources :sources="aiContext.references || []" /><p v-if="aiContext.contentAvailable === false || !aiContext.references?.length">缺少当前可用依据，不能伪造引用。</p><div class="training-actions"><button :disabled="locked || !aiContext.contextHash || aiContext.contentAvailable === false || !aiContext.references?.length" @click="explainAi">确认请求AI解释</button><button v-if="reviewTask && (aiContext.contentAvailable === false || !aiContext.references?.length)" type="button" data-testid="ai-return-task" :disabled="locked" @click="returnToReviewTask">返回原任务</button></div></section>
      <section v-if="aiReply" aria-label="AI解释"><p>{{ aiReply.reply }}</p><p>{{ displayText(aiReply.limitations) }}</p><TrainingSources :sources="aiReply.references || []" /></section>
    </section>
    <details v-if="plan && tab !== 'setup' && tab !== 'plans'" class="card training-admin">
      <summary>训练统计与计划管理</summary>
      <p>{{ plan.template?.title }} · 模板版本 {{ plan.template?.version }}</p>
      <p>用户自评：{{ label(plan.selfLevel) }}；每周 {{ plan.settings?.trainingDays?.join('、') }}，单次 {{ plan.settings?.sessionMinutes }} 分钟。</p>
      <TrainingStats :stats="stats" />
      <div class="training-actions"><button v-for="action in ['PAUSE','RESUME','QUIT']" :key="action" :disabled="writeLocked || !can(plan,action)" @click="chooseState(action)">{{ label(action) }}计划</button></div>
      <form v-if="stateAction" class="training-form" @submit.prevent="stateSubmit"><p>确认{{ label(stateAction) }}当前计划？历史记录将保留，不会自动叠加漏练量。</p><template v-if="stateAction === 'RESUME'"><label>恢复前重新自评<select v-model="resumeLevel" required><option value="">请明确选择</option><option v-for="level in ['BEGINNER','FOUNDATION','INTERMEDIATE']" :key="level" :value="level">{{ label(level) }}</option></select></label><label><input v-model="safetyAcknowledged" type="checkbox" required />我已重新自评并了解安全提醒（不表示症状消失或医疗许可）</label></template><button :disabled="writeLocked">确认{{ label(stateAction) }}</button><button type="button" :disabled="locked" @click="stateAction = ''">取消状态操作</button></form>
    </details>
    <div class="training-secondary">
      <button v-if="!hasOperationStatus" type="button" :disabled="locked || !!work.busy.plan" @click="refresh">刷新训练资料</button>
      <RouterLink to="/ai-coach">向 AI 提问</RouterLink>
    </div>
    <p class="muted">教学来自已维护文字；自查是用户自报，不能作为视频动作理解、医学诊断或专业能力认证。</p>
  </section>
</template>

<style scoped>
.training-studio{max-width:1280px;padding:6px 0 30px;gap:18px;color:var(--lg-text,#152622)}
.training-studio-head{display:flex;align-items:center;gap:8px;justify-content:space-between;padding:4px 0}
.training-studio-head h1{font-size:clamp(28px,3.1vw,40px);line-height:1.15;letter-spacing:-.03em}
.training-eyebrow{margin:0 0 5px;color:var(--lg-accent,#22715c);font-size:12px;line-height:18px;font-weight:740;letter-spacing:.12em}
.training-library-link,.training-tabs button{display:inline-flex;align-items:center;min-height:44px;padding:7px 14px;border:1px solid var(--lg-border,#d9e4de);border-radius:13px;color:var(--lg-text,#152622);background:var(--lg-surface,#fff);text-decoration:none;font:inherit}
.training-tabs{padding:5px;display:flex;gap:5px;width:fit-content;border-radius:18px;border:1px solid var(--lg-border,#d9e4de);background:var(--lg-glass,var(--lg-surface,#fff));backdrop-filter:blur(16px)}
.training-tabs button{box-shadow:none;background:transparent;border-color:transparent;text-align:left}
.training-more{position:relative;align-self:center}
.training-more summary{min-height:44px;display:flex;align-items:center;gap:.35rem;padding:7px 12px;cursor:pointer;border-radius:12px}
.training-more summary::after{content:'⌄'}
.training-more-menu{position:absolute;z-index:2;inset-inline-end:0;min-width:190px;display:grid;padding:6px;background:var(--lg-surface,#fff);border:1px solid var(--lg-border,#d9e4de);border-radius:14px;box-shadow:0 6px 20px #0002}
.training-more-menu button{justify-content:flex-start}
.training-secondary-action{margin-inline-start:.5rem}
.training-personal-link .training-secondary-action{margin:0}
.training-tabs button[aria-current]{background:var(--lg-primary,#205b49);color:var(--lg-on-primary,#fff)}
.training-studio .card{padding:18px 22px;background:var(--lg-surface,#fff);border:1px solid var(--lg-border,#d9e4de);border-radius:20px;box-shadow:none}
.training-studio .card h2{margin:0 0 10px;font-size:24px;line-height:32px}
.training-studio .card h3{font-size:20px;line-height:28px;margin:0 0 7px;scroll-margin-top:95px}
.training-studio .card p{line-height:26px;margin:4px 0 10px}
.training-setup-grid{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(320px,1fr);gap:20px;align-items:start}
.training-preview-card{align-self:start}
.preview-days{padding:0;list-style:none;margin:12px 0}
.preview-days li p {color:var(--lg-muted,#52665d);font-variant-numeric:tabular-nums}
.training-empty{min-height:185px;background:var(--lg-soft,#edf5ed)!important}
.training-studio .training-warning{background:var(--lg-soft,#edf5ed);color:var(--lg-text,#152622)}
.training-library-link{flex:none}
.training-plan-summary{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:13px 16px;border-radius:15px;background:var(--lg-soft,#edf5ed);overflow-wrap:anywhere}
.training-plan-summary h2,.task-board-title h2{margin:0;font-size:21px;line-height:1.25}
.training-plan-summary p{margin:4px 0 0;color:var(--lg-muted,#52665d);font-size:13px}
.plan-state{font-size:13px;color:var(--lg-accent,#22715c);font-weight:680}
.training-plan-alerts{flex-basis:100%}
.task-board-title{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.task-board-title time{font-size:13px;color:var(--lg-muted,#52665d);white-space:nowrap}
.task-date-control{margin:0 0 8px!important}
.task-date-control summary,.training-admin>summary{display:list-item;color:var(--lg-accent,#22715c);min-height:44px;padding-block:10px;font-weight:650}
.task-date-control>div{display:flex;align-items:flex-end;flex-wrap:wrap;gap:8px}
.training-task-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:4px 0 14px}
.training-task-list button{min-height:60px;text-align:left;display:grid;gap:3px;background:var(--lg-surface,#fff);color:var(--lg-text,#152622);box-shadow:none;border:1px solid var(--lg-border,#d9e4de);padding:8px 10px;overflow-wrap:anywhere}
.training-task-list.is-today button{background:var(--lg-soft,#edf5ed)}
.training-task-list small,.training-secondary{color:var(--lg-muted,#52665d)}
.training-studio .card .training-all-tasks{font-size:17px;line-height:24px;margin-top:10px}
.training-secondary{display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid var(--lg-border,#d9e4de);padding-top:4px}
.training-secondary :is(a,button){min-height:44px;display:inline-flex;align-items:center;color:var(--lg-accent,#22715c);background:transparent;border:0;box-shadow:none;padding:5px;font:inherit}
.training-studio :is(h2,h3)[tabindex="-1"]:focus{outline:none}
@media(max-width:900px){.training-setup-grid{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){
  .training-studio{gap:11px}
  .training-studio .card{padding:13px 14px}
  .training-tabs{display:grid;width:100%;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px}
  .training-tabs button{padding-inline:5px;font-size:13px;justify-content:center;white-space:nowrap}
  .training-task-list{grid-template-columns:minmax(0,1fr)}
  .training-studio :deep(:is(input:not([type=checkbox]),select,textarea)){font-size:16px}
}
@media(prefers-reduced-transparency:reduce){.training-tabs{background:var(--lg-surface,#fff);backdrop-filter:none}}
</style>
