<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { boardApi } from '../api/board'
import { api } from '../api'
import { getRole, getToken } from '../utils/auth'
import AppIcon from '../components/AppIcon.vue'
import BoardDemandForm from '../components/board/BoardDemandForm.vue'
import BoardSearchPending from '../components/board/BoardSearchPending.vue'
import BoardEvaluation from '../components/board/BoardEvaluation.vue'
import { boardVariantTitle, replacementDifference, itemName, itemSpecs, planBudgetOutcome, planBudgetCounts, planSection } from '../board/presentation'
import BoardChecks from '../components/board/BoardChecks.vue'
import BoardPricing from '../components/board/BoardPricing.vue'
import { categoryLabels, clearContinuation, clone, errorText, labelState, money, isReference, priceLabel, optionLabel, reasonLabel, ruleLabels, planIdentity, readContinuation, requestGate, selectionDiff, storeContinuation } from '../board/state'
import { recipePath } from '../studio/studioRecipe'
import '../board/board.css'
import '../board/workspace.css'
import { focusContent } from '../utils/pageFocus'
const router = useRouter()
const gate = requestGate()
const compareGate = requestGate(), comparing = ref(false), saving = ref(false), saveUnknown = ref(sessionStorage.getItem('board-plan-save-unresolved-v1') === 'true')
const demand = ref(null), results = ref(null), selected = ref(null), swapHistory = ref([]), tab = ref('complete'), busy = ref(false), error = ref(''), notice = ref('')
const comparison = ref([]), compared = ref(null), replacements = ref(null), replacementCategory = ref(''), replacementPage = ref(1), pending = ref(null)
const name = ref('我的选板方案'), note = ref(''), saveReady = ref(false), saved = ref(false)
const resume = readContinuation()
const sharedCardBanner = ref(null)
const sendingBackToChat = ref(false)
const isAdminMessagingActor = computed(() => getRole() === 'ADMIN')
try {
  const rawShared = sessionStorage.getItem('skatehub_pm_shared_board_plan')
  if (rawShared && window.location.search.includes('fromCard=1')) {
    sharedCardBanner.value = JSON.parse(rawShared)
    if (sharedCardBanner.value?.name) name.value = `${sharedCardBanner.value.name}（调整版）`
    sessionStorage.removeItem('skatehub_pm_shared_board_plan')
  }
} catch {}

async function sendAdjustedCardBack() {
  if (!sharedCardBanner.value?.conversationId || !selected.value || sendingBackToChat.value) return
  if (!getToken()) { login(); return }
  if (getRole() === 'ADMIN') {
    error.value = '当前为管理员身份，管理员私信不支持回发选板配置单（已提前拦截，未保存孤立方案）；请切换普通会员账号调整并分享。'
    return
  }
  sendingBackToChat.value = true
  error.value = ''
  try {
    const savedResp = await boardApi.save({
      name: name.value.trim() || `${sharedCardBanner.value.name}（调整版）`,
      note: note.value.trim() || '来自选板助手的调整建议',
      demand: demand.value,
      selection: selected.value.selection,
      expectedCalculationVersion: selected.value.calculationVersion
    })
    const planKey = savedResp?.key || savedResp?.planKey
    if (!planKey) throw new Error('保存调整方案失败')
    await api.sendPrivateMessage(sharedCardBanner.value.conversationId, {
      messageType: 'card',
      payload: { cardType: 'board_plan', refId: planKey }
    })
    notice.value = '已将调整版配置单发回原私信会话！'
    const cid = sharedCardBanner.value.conversationId
    sharedCardBanner.value = null
    router.push(`/messages/${cid}`)
  } catch (e) {
    error.value = e?.message || '发回原会话失败，请先核对方案后重试'
  } finally {
    sendingBackToChat.value = false
  }
}
const action = ref(resume ? 'restore' : '')
const searching = computed(() => busy.value && !selected.value && !!demand.value)
const checkingSave = computed(() => busy.value && action.value === 'check')
const failedSave = computed(() => !!(error.value && selected.value && ['check', 'save'].includes(action.value)))
const resultHeading = ref(null), detailPanel = ref(null)
const demandPanel = ref(null), searchNotice = ref(null), searchNoticeDemand = ref(null), firstNoticeAction = ref(null)
const searchNoticeKey = 'skate-board-search-notice-v1'
const acknowledgedSearchNotice = ref(false)
try { acknowledgedSearchNotice.value = sessionStorage.getItem(searchNoticeKey) === 'accepted' } catch {}
let searchNoticeOpener = null
let sourceIdentity = null
function focusAfterRender(id, target) { nextTick(() => { if (gate.current(id)) focusContent(target()) }) }
function focusDetail(id) {
  nextTick(() => {
    const panel = detailPanel.value
    if (!panel || !gate.current(id)) return
    focusContent(panel.querySelector('h3'), false)
    // The back button is above the heading; keep both below the fixed navigation.
    panel.scrollIntoView?.({ block: 'start', behavior: 'instant' })
  })
}

function displayDifference(key, category) {
 const candidates=[...(selected.value?.items || []),...(replacements.value?.list || []).flatMap(p=>p.items || [])]
 const item=candidates.find(i=>i.variantKey===key)
 return item ? itemName(item) : key==='移除' || key==='未选择' ? key : `${categoryLabels[category] || '配件'}规格已变更，重算后查看详情`
}
const bucket = computed(() => results.value?.[tab.value])
const exclusions = computed(() => Object.entries(bucket.value?.excludedCounts || {}).filter(([, count]) => count > 0))
const bucketLabels = { complete: '成品整板', assembly: '配件组装' }
const sectionLabels = { exact: '预算内 · 已知总价', reference: '参考估价在预算内', referenceComplete: '参考估价在预算内', above: '完整报价超预算', pending: '缺价或规格待确认', incompatible: '明确不兼容' }
const planSections = computed(() => {
  const groups = new Map()
  for (const plan of bucket.value?.plans || []) {
    const section = planSection(plan)
    const band = planBudgetOutcome(plan, demand.value.budgetCents) === 'above' ? 'above' : section
    const key = `${band}:${section}`
    if (!groups.has(key)) groups.set(key, { key, section, band, title: sectionLabels[band], plans: [] })
    groups.get(key).plans.push(plan)
  }
  const order = Object.keys(sectionLabels)
  let index = 0
  return [...groups.values()].sort((a, b) => order.indexOf(a.band) - order.indexOf(b.band)).map(group => {
    if (demand.value.preference === 'VALUE' && !['pending', 'incompatible'].includes(group.band)) {
      group.plans.sort((a, b) => a.totalCents - b.totalCents)
    }
    return { ...group, plans: group.plans.map(plan => {
      const price = resultPrice(plan)
      return { plan, index: index++, price, budget: resultBudget(plan, price) }
    }) }
  })
})
const allPlans = computed(() => [...(results.value?.complete?.plans || []), ...(results.value?.assembly?.plans || [])])
const budgetCounts = computed(() => planBudgetCounts(allPlans.value, demand.value?.budgetCents))
const resultTitle = boardVariantTitle
const validCents = value => Number.isSafeInteger(value) && value >= 0
function resultPrice(plan) {
  if (validCents(plan.totalCents)) {
    return { label: priceLabel(plan), amount: money(plan.totalCents), complete: true }
  }
  if (validCents(plan.knownSubtotalCents) && (plan.knownSubtotalCents > 0 || plan.items?.some(item => validCents(item.lineTotalCents)))) {
    return { label: isReference(plan) ? '已知参考小计' : '已知小计', amount: money(plan.knownSubtotalCents), complete: false }
  }
  return { label: '暂无可核报价', amount: '', complete: false }
}
function resultBudget(plan, price) {
  const budget = demand.value.budgetCents
  const outcome = planBudgetOutcome(plan, budget)
  let label = ''
  if (outcome === 'incompatible') label = '明确不兼容'
  else if (outcome === 'referenceWithin' || outcome === 'exactWithin') {
    label = (outcome === 'referenceWithin' ? '预计剩余 ' : '预算剩余 ') + money(budget - plan.totalCents)
  } else if (outcome === 'above') label = '超出预算 ' + money(plan.totalCents - budget)
  else if (outcome === 'subtotalAbove') label = '完整总价未知 · 已知部分至少超预算' + ((plan.knownSubtotalCents - budget) / 100).toFixed(2) + '元'
  else if (!price.complete && price.amount) label = '完整总价未知'
  else if (price.complete) label = '搭配或预算待确认'
  return { outcome, label }
}
function cardTitle(plan, index) {
  const title = resultTitle(plan, index)
  // Seller copy and unspecific graphic lists aren't model identifiers. Keep them in the detail heading.
  return plan.kind === 'COMPLETE' ? title.replace(/（(?:京东自营|[^（）]+等多图案)）$/u, '') || title : title
}
function selectedPriceSummary(plan) {
  const price = resultPrice(plan)
  return price.amount ? `${price.label} ${price.amount}` : price.label
}
function blockingChecks(plan) {
  return (plan?.checks || []).filter(check => ['INCOMPATIBLE', 'INSUFFICIENT_DATA', 'DATA_INSUFFICIENT'].includes(check.state))
}
function candidatePendingSummary(plan) {
  const missingCount = plan?.missing?.length || 0
  const blocked = blockingChecks(plan)
  if (plan?.validationState === 'INCOMPATIBLE' || blocked.some(check => check.state === 'INCOMPATIBLE')) {
    const types = [...new Set(blocked.filter(check => check.state === 'INCOMPATIBLE').map(check => ruleLabels[check.type] || reasonLabel(check.type)))]
    return types.length ? `冲突项：${types.join('、')}` : '存在适配冲突'
  }
  const unknownTypes = [...new Set(blocked.map(check => ruleLabels[check.type] || reasonLabel(check.type)))]
  if (missingCount && unknownTypes.length) return `${missingCount} 项资料待补 · 待核：${unknownTypes.join('、')}`
  if (missingCount) return `${missingCount} 项资料待补`
  if (unknownTypes.length) return `待核检查：${unknownTypes.join('、')}`
  return '无待补项'
}
const studioDetailPath = computed(() => {
  if (selected.value?.kind !== 'ASSEMBLY') return ''
  const parts = Object.fromEntries((selected.value.selection?.items || []).map(item => [item.category, { key: item.variantKey }]))
  return recipePath(parts, demand.value)
})
const within = computed(() => budgetCounts.value.exactWithin + budgetCounts.value.referenceWithin)
const expiredSearch = ref(false)
const drawer = ref(null), comparisonTable = ref(null)
let lastTrigger
function editDemand() {
  if (searchNoticeDemand.value) closeSearchNotice()
  if (saving.value || !demand.value) return
  invalidate()
  selected.value = null
  swapHistory.value = []
  results.value = null
  replacements.value = null
  comparison.value = []
  demand.value = null
  error.value = ''
  notice.value = ''
  expiredSearch.value = true
  if (!saveUnknown.value) clearContinuation()
}
function focusDrawer() {
  nextTick(() => {
    const element = drawer.value
    if (!element) return
    if (!element.open) element.showModal?.()
    element.scrollTop = 0
    element.querySelector('h3')?.focus({ preventScroll: true })
  })
}
function dismissDrawer() {
  if (busy.value || saving.value) return
  drawer.value?.close?.()
  invalidate()
  replacements.value = null
  nextTick(() => lastTrigger?.focus())
}
function originalPart(category) {
  return selected.value.items?.find(i => i.category === category)
}
function changeLabel(part) {
  return part ? [itemName(part), itemSpecText(part)].filter(Boolean).join(' · ') : '未选择'
}
function changePart(category, candidate) {
  return candidate?.items?.find(i => i.category === category)
}
const minimumComplete = computed(() => bucket.value?.minimumFeasiblePlan && !['pending', 'incompatible'].includes(planSection(bucket.value.minimumFeasiblePlan)))
const minimumPrice = computed(() => minimumComplete.value ? resultPrice(bucket.value.minimumFeasiblePlan) : null)
const comparisonKeys = computed(() => new Set(comparison.value.map(planIdentity)))
const emptyBucketMessage = computed(() => {
  if (bucket.value?.state === 'BUDGET_INSUFFICIENT') return '当前预算内没有完整可行方案。不会自动提高预算。'
  if (bucket.value?.state === 'NOT_REQUESTED') return '此类别未参与本次推荐，可修改推荐类型。'
  return '暂无可推荐方案。缺价、缺规格或缺规则会影响结果，资料不足不能视为预算不足。'
})
function isCompared(plan) { return comparisonKeys.value.has(planIdentity(plan)) }
function installationLabel(plan) {
  if (plan.kind !== 'COMPLETE') return '组装 / 需自行安装'
  return isReference(plan) ? '成品整板 / 按原资料分类' : '成品整板 / 厂家安装'
}
function itemSpecText(item) { return itemSpecs(item).map(spec => `${spec.label} ${spec.value}`).join(' · ') }
function replacementLabel(plan) {
  return itemName(plan.items?.find(item => item.category === replacementCategory.value))
}
function clearComparison() { compareGate.invalidate(); comparing.value = false; compared.value = null }
function invalidate() { if (saving.value) return; gate.invalidate(); clearComparison(); busy.value = false; pending.value = null; saveReady.value = false; saved.value = false }
function warnBeforeUnload(event) { if (saving.value) { event.preventDefault(); event.returnValue = '' } }
function acknowledgeUnknown() {
  if (saving.value) return
  sessionStorage.removeItem('board-plan-save-unresolved-v1'); clearContinuation(); saveUnknown.value = false
  close(); results.value = null; notice.value = '已结束本次未知操作。请重新查找方案；不会自动重试旧保存。'
}
onBeforeRouteLeave(() => { if (saving.value) { notice.value = '保存正在处理中，请等待本次结果后离开，勿重复提交。'; return false } return true })
onBeforeUnmount(() => { window.removeEventListener('beforeunload', warnBeforeUnload); invalidate() })
function context() { return { demand: demand.value, selection: selected.value?.selection, name: name.value, note: note.value } }
function login() {
  try { storeContinuation(context()); router.push({ path: '/login', query: { returnTo: '/board-assistant' } }) }
  catch { error.value = '无法保留当前方案，请允许浏览器会话存储后重试' }
}
function fail(e) {
  error.value = errorText(e)
  if (e.data?.evaluation) { selected.value = e.data.evaluation; pending.value = null; saveReady.value = false; replacements.value = null }
  if (e.status === 401 && !getToken() && selected.value) login()
}
async function requestRecommendation(nextDemand) {
  if (busy.value || saving.value || searchNoticeDemand.value) return
  if (acknowledgedSearchNotice.value) return recommend(nextDemand)
  const focused = document.activeElement
  searchNoticeOpener = demandPanel.value?.contains(focused) ? focused : demandPanel.value?.querySelector('button[type="submit"], .btn-primary')
  searchNoticeDemand.value = clone(nextDemand)
  await nextTick()
  const dialog = searchNotice.value
  if (!searchNoticeDemand.value || !dialog || dialog.open) return
  if (dialog.showModal) dialog.showModal()
  else dialog.setAttribute('open', '')
  firstNoticeAction.value?.focus({ preventScroll: true })
}
function closeSearchNotice(restore = true) {
  const opener = searchNoticeOpener
  searchNoticeOpener = null
  if (searchNotice.value?.close) searchNotice.value.close()
  else searchNotice.value?.removeAttribute('open')
  searchNoticeDemand.value = null
  if (restore) nextTick(() => { if (opener?.isConnected) opener.focus({ preventScroll: true }) })
}
function confirmSearchNotice() {
  const nextDemand = searchNoticeDemand.value
  if (!nextDemand || busy.value || saving.value) return
  acknowledgedSearchNotice.value = true
  try { sessionStorage.setItem(searchNoticeKey, 'accepted') } catch {}
  closeSearchNotice(false)
  void recommend(nextDemand)
}
async function recommend(nextDemand) {
  if (saving.value) return
  action.value = 'search'
  expiredSearch.value = false
  if (!saveUnknown.value) clearContinuation()
  clearComparison()
  const id = gate.next(); busy.value = true; error.value = ''; notice.value = ''; saved.value = false; demand.value = clone(nextDemand)
  selected.value = null; swapHistory.value = []; pending.value = null; saveReady.value = false; replacements.value = null; comparison.value = []; compared.value = null; results.value = null
  try { const data = await boardApi.recommend(nextDemand); if (gate.current(id)) { results.value = data; tab.value = nextDemand.recommendationType === 'ASSEMBLY' ? 'assembly' : 'complete'; focusAfterRender(id, () => resultHeading.value) } }
  catch (e) { if (gate.current(id)) fail(e) }
  finally { if (gate.current(id)) busy.value = false }
}
function open(plan) { if (saving.value || !demand.value || expiredSearch.value) return; invalidate(); sourceIdentity = planIdentity(plan); error.value = ''; notice.value = ''; selected.value = clone(plan); swapHistory.value = []; replacements.value = null; replacementCategory.value = ''; const id=gate.next(); focusDetail(id) }
function close() { if (saving.value) return; invalidate(); selected.value = null; swapHistory.value = []; replacements.value = null; error.value = ''; notice.value = ''; const id=gate.next(); focusAfterRender(id, () => [...document.querySelectorAll('[data-plan-id]')].find(el=>el.dataset.planId===sourceIdentity)?.querySelector('button') || resultHeading.value) }
function undoReplacement() {
  if (busy.value || saving.value || !swapHistory.value.length) return
  invalidate()
  error.value = ''
  selected.value = swapHistory.value.pop()
  notice.value = '已撤回上次替换，恢复替换前方案。'
}
function toggleCompare(plan) {
  if (saving.value) return
  const key = planIdentity(plan), index = comparison.value.findIndex(p => planIdentity(p) === key)
  if (index >= 0) comparison.value.splice(index, 1)
  else if (comparison.value.length < 3) comparison.value.push(clone(plan))
  else error.value = '最多比较三套方案，可先移除已选方案'
  clearComparison()
}
async function compare() {
  if (saving.value || comparing.value) return
  const id = compareGate.next(); comparing.value = true; compared.value = null; error.value = ''
  try { const data = await boardApi.compare(comparison.value.map(p => ({ demand: p.demand || demand.value, selection: p.selection }))); if (compareGate.current(id)) { compared.value = data.evaluations; nextTick(() => { if (compareGate.current(id)) focusContent(comparisonTable.value) }) } }
  catch (e) { if (compareGate.current(id)) error.value = errorText(e) }
  finally { if (compareGate.current(id)) comparing.value = false }
}
async function loadReplacements(category, page = 1, trigger = null) {
  if (saving.value || expiredSearch.value || !selected.value) return
  action.value = 'replace'
  if (trigger) lastTrigger = trigger
  const id = gate.next(); busy.value = true; error.value = ''; pending.value = null; saveReady.value = false; replacements.value = null; replacementCategory.value = category; replacementPage.value = page
  const selection = clone(selected.value.selection)
  try { const data = await boardApi.replacements({ demand: demand.value, selection, category, page, size: 10 }); if (gate.current(id)) { replacements.value = data; focusDrawer() } }
  catch (e) { if (gate.current(id)) fail(e) }
  finally { if (gate.current(id)) busy.value = false }
}
function propose(plan) {
  if (saving.value) return
  invalidate(); error.value = ''
  pending.value = { plan, selection: clone(plan.selection), version: plan.calculationVersion, adjustments: plan.proposedAdjustments || [], requiresConfirmation: plan.requiresConfirmation }
  focusDrawer()
}
async function apply(selection = pending.value?.selection, version = pending.value?.version, forSave = false) {
  if (!selection || !demand.value || expiredSearch.value || busy.value || saving.value) return
  action.value = forSave ? 'check' : 'apply'
  const id = gate.next(); busy.value = true; error.value = ''; notice.value = ''; saveReady.value = false; saved.value = false
  try {
    const data = await boardApi.evaluate({ demand: demand.value, selection, ...(version ? { expectedCalculationVersion: version } : {}) })
    if (!gate.current(id)) return
    replacements.value = null; pending.value = null; comparison.value = []; clearComparison()
    if (data.requiresConfirmation) { pending.value = { plan: data, selection: clone(data.selection), version: data.calculationVersion, adjustments: data.proposedAdjustments || [], requiresConfirmation: true }; notice.value = '需要连带调整，请检查建议差异；未自动修改其他配件。'; focusDrawer() }
    else {
      if (!forSave && selected.value) swapHistory.value.push(clone(selected.value))
      selected.value = data
      saveReady.value = forSave && data.validationState !== 'INCOMPATIBLE'
      notice.value = forSave
        ? (saveReady.value ? '已重新核算，请确认后保存。' : '这套搭配不兼容，请更换配件后再保存。')
        : '已重新计算整套方案，请检查结果。'
      if (!forSave) focusDetail(id)
    }
  } catch (e) { if (gate.current(id)) fail(e) }
  finally { if (gate.current(id)) busy.value = false }
}
async function prepareSave() {
  if (!demand.value || !selected.value || expiredSearch.value || saving.value || busy.value || saveUnknown.value) return
  if (saveReady.value || !name.value.trim()) return
  action.value = 'check'
  if (!getToken()) { login(); return }
  await apply(selected.value.selection, selected.value.calculationVersion, true)
}
async function save() {
  if (!demand.value || !selected.value || expiredSearch.value || !saveReady.value || !name.value.trim() || busy.value || saving.value || saveUnknown.value) return
  action.value = 'save'
  if (!getToken()) { login(); return }
  try { storeContinuation(context()); sessionStorage.setItem('board-plan-save-unresolved-v1', 'true') }
  catch { error.value = '无法保留保存状态，本次未发送保存请求，请允许浏览器会话存储后重试'; return }
  // Preserve this write's result; navigation and local mutations are locked until it settles.
  saving.value = true; busy.value = true; error.value = ''; notice.value = ''; saveReady.value = false; saved.value = false
  try {
    const data = await boardApi.save({ name: name.value.trim(), note: note.value, demand: demand.value, selection: selected.value.selection, expectedCalculationVersion: selected.value.calculationVersion })
    if (!data?.key) throw new Error('服务端未返回保存凭据，无法确认保存成功')
    sessionStorage.removeItem('board-plan-save-unresolved-v1'); clearContinuation(); saved.value = true; notice.value = `已保存${data.snapshotState === 'DRAFT' ? '资料不足草稿' : data.snapshotState === 'REFERENCE_ESTIMATE' ? '参考估价方案' : '方案'}，可在我的方案查看。`
  } catch (e) {
    if (e.errorCode || [400,401,403,404].includes(e.status)) { sessionStorage.removeItem('board-plan-save-unresolved-v1'); fail(e) }
    else { saveUnknown.value = true; error.value = ''; notice.value = '' }
  } finally { saving.value = false; busy.value = false }
}
onMounted(async () => {
  window.addEventListener('beforeunload', warnBeforeUnload)
  const restoreSource = resume || (sharedCardBanner.value?.selection && sharedCardBanner.value?.demand
    ? {
        demand: sharedCardBanner.value.demand,
        selection: sharedCardBanner.value.selection,
        name: `${sharedCardBanner.value.name || '板友配置单'}（调整版）`,
        note: ''
      }
    : null)
  if (!restoreSource) return
  demand.value = restoreSource.demand; name.value = restoreSource.name || '我的选板方案'; note.value = restoreSource.note || ''
  const id = gate.next(); busy.value = true
  try {
    const data = await boardApi.evaluate({ demand: restoreSource.demand, selection: restoreSource.selection })
    if (gate.current(id)) {
      selected.value = data
      notice.value = resume
        ? '已恢复选择并按当前目录重算。请重新检查并确认，尚未保存。'
        : '已载入板友分享的配置单原件与需求，可调整后保存并发回原会话。'
    }
  } catch (e) { if (gate.current(id)) fail(e) }
  finally { if (gate.current(id)) busy.value = false }
})
</script>
<template>
  <div class="board-page gear-workspace">
    <header class="board-head">
      <div>
        <p class="muted">
          双翘滑板
        </p>
        <h1>
          选板助手
        </h1>
        <p>
          先定预算，再看整板和组装的差别。
        </p>
      </div>
      <div class="gear-save-actions">
        <RouterLink to="/board-studio"><AppIcon name="skateboard" :size="17" /> 装板工作室</RouterLink>
        <RouterLink to="/profile/board-plans"><AppIcon name="collect" :size="17" /> 我的方案</RouterLink>
      </div>
    </header>
    <dialog v-if="searchNoticeDemand" ref="searchNotice" class="gear-recommend-notice" aria-labelledby="gear-notice-title"
      aria-describedby="gear-notice-copy" @cancel.prevent="closeSearchNotice()" @close="searchNoticeDemand && closeSearchNotice()">
      <header><h2 id="gear-notice-title">温馨提示</h2><p id="gear-notice-copy">看方案时，留意价格和搭配的核对状态。</p></header>
      <ul>
        <li><strong>报价仅供参考</strong><span>库存、运费和到手价请向商家确认。</span></li>
        <li><strong>只比较本次结果</strong><span>这里只展示部分符合条件的方案，最低价仅限本次结果。</span></li>
        <li><strong>小计不等于总价</strong><span>缺价配件不按零元计入。</span></li>
        <li><strong>买前核对规格</strong><span>遇到待核或不兼容的配件，先看方案详情。</span></li>
      </ul>
      <footer>
        <button ref="firstNoticeAction" type="button" @click="closeSearchNotice()">返回修改</button>
        <button type="button" class="btn-primary" @click="confirmSearchNotice">继续查找</button>
      </footer>
    </dialog>
    <div class="gear-workbench">
    <section ref="demandPanel" class="card gear-demand" aria-labelledby="board-demand-title">
      <div v-if="sharedCardBanner" class="board-notice" role="status" style="margin-bottom: 12px">
        正在为板友调整配置单「{{ sharedCardBanner.name }}」
        <button
          v-if="selected && sharedCardBanner.conversationId"
          type="button"
          class="btn-primary"
          style="margin-left: 8px"
          :disabled="sendingBackToChat || isAdminMessagingActor"
          :title="isAdminMessagingActor ? '管理员私信暂不支持回发选板配置单' : ''"
          @click="sendAdjustedCardBack"
        >
          {{ isAdminMessagingActor ? '管理员私信不支持回发' : sendingBackToChat ? '发回中…' : '保存并发回原会话' }}
        </button>
        <p v-if="isAdminMessagingActor" class="muted" style="margin: 6px 0 0">
          管理员私信身份与会员方案所有权严格隔离，无法以管理员私信回发选板卡片；请切换普通会员账号操作。
        </p>
        <button type="button" style="margin-left: 8px" @click="sharedCardBanner = null">知道了</button>
      </div>
      <h2 id="board-demand-title">
        你的需求
      </h2>
      <BoardDemandForm :initial="sharedCardBanner?.demand || resume?.demand" :busy="busy" :searching="searching" :locked="saving" shortcuts @edit="editDemand" @submit="requestRecommendation" />
    </section>
    <div class="gear-content">
    <section v-if="!results && !selected && !busy && !saveUnknown && !error" class="card gear-start">
      <p v-if="expiredSearch" class="board-notice" role="status">需求已变更，上次结果已失效。请重新查找方案。</p>
      <p class="gear-kicker">双翘滑板 / 入门</p>
      <h2>整板，还是自己组装？</h2>
      <p>第一次上板，先看成品整板。想自己挑板面、桥和轮子，再用组装方案比较规格。</p>
      <svg class="gear-deck" aria-hidden="true" viewBox="0 0 620 152" fill="none">
        <g transform="rotate(-5 310 76)">
          <rect x="47" y="20" width="526" height="112" rx="56" fill="var(--lg-primary,#b2f6ba)" stroke="currentColor" stroke-width="2"/>
          <path d="M135 20v112M485 20v112M265 20l-42 112m74-112-42 112M367 20l-42 112m74-112-42 112" stroke="currentColor" opacity=".42"/>
          <g v-for="x in [139,447]" :key="x" :transform="`translate(${x} 0)`">
            <path d="M14 26h19v99H14z" fill="var(--lg-surface,#fff)" stroke="currentColor" stroke-width="2"/>
            <rect v-for="y in [8,117]" :key="y" :y="y" width="47" height="27" rx="9" fill="currentColor"/>
            <rect x="3" y="53" width="41" height="46" rx="9" fill="var(--lg-surface,#fff)" stroke="currentColor" stroke-width="2"/>
            <circle v-for="y in [63,89]" :key="y" cx="23" :cy="y" r="3" fill="currentColor"/>
          </g>
        </g>
      </svg>
      <div class="gear-guide">
        <div><strong>01 · 选用途</strong><p>平地练动作，或日常滑行。</p></div>
        <div><strong>02 · 比价格</strong><p>完整报价和缺价小计分开看。</p></div>
        <div><strong>03 · 看规格</strong><p>确认搭配再保存，最多对比三套。</p></div>
      </div>
    </section>
    <BoardSearchPending v-if="searching" :demand="demand" :restoring="action === 'restore'" />
    <section v-if="saveUnknown" class="board-error">
      <p role="alert">
        本次保存结果未知，可能已经完成。本页已暂停再次保存，请先到我的方案核对记录；不要盲目重试。
      </p>
      <RouterLink to="/profile/board-plans">
        先查看我的方案核对记录
      </RouterLink>
      <button @click="acknowledgeUnknown">
        我已核对记录，结束本次未知操作
      </button>
    </section>
    <div v-if="error && !failedSave && !pending" class="board-error gear-search-error">
      <p role="alert">{{ error }}</p>
      <button v-if="action === 'search' && demand && !results && !selected && !busy" @click="recommend(demand)">
        <AppIcon name="refresh" :size="16" />重新查找
      </button>
    </div>
    <p v-if="notice && !saved && !saving && !saveReady" class="board-notice" role="status">
      {{ notice }}
    </p>
    <section v-if="results && !selected" class="card gear-results">
      <div class="gear-result-header">
        <h2 ref="resultHeading" tabindex="-1">推荐结果</h2>
        <p class="muted">{{ optionLabel(demand.purpose) }}{{ demand.preference === 'UNSURE' ? '' : ' · ' + optionLabel(demand.preference) }} · {{ demand.preference === 'VALUE' ? '同组完整报价从低到高' : '推荐排序' }}</p>
      </div>
      <p class="gear-headline" role="status">
        <strong v-if="!within">预算 {{ money(demand.budgetCents) }} · 预算内暂无完整报价</strong>
        <strong v-else-if="!budgetCounts.exactWithin">预算 {{ money(demand.budgetCents) }} · {{ within }} 套参考方案</strong>
        <strong v-else>预算 {{ money(demand.budgetCents) }} · {{ within }} 套完整报价{{ budgetCounts.referenceWithin ? '（含参考估价）' : '' }}</strong>
      </p>
      <div class="board-tabs" role="tablist" aria-label="方案类别">
        <button v-for="(title, key) in bucketLabels" :id="`board-tab-${key}`" :key="key" role="tab" :aria-selected="tab === key" :aria-controls="`board-bucket-${key}`" @click="tab = key">
          {{ title }}（{{ results[key]?.plans?.length || 0 }}）
        </button>
      </div>
      <div v-if="bucket" :id="`board-bucket-${tab}`" role="tabpanel" :aria-labelledby="`board-tab-${tab}`">
        <p v-if="!['READY', 'OK'].includes(bucket.state)" class="muted">
          {{ labelState(bucket.state) }}
        </p>
        <div v-if="!bucket.plans?.length" class="board-notice">
          <p>
            {{ emptyBucketMessage }}
          </p>
          <ul>
            <li v-for="m in bucket.missing || []" :key="m">
              {{ reasonLabel(m) }}
            </li>
          </ul>
        </div>

        <article v-if="minimumPrice" class="board-item board-result-card gear-minimum-card" :data-plan-id="planIdentity(bucket.minimumFeasiblePlan)">
          <h3>本次搜索内最低可行方案</h3>
          <p class="board-card-price"><span>{{ minimumPrice.label }}</span> <strong>{{ minimumPrice.amount }}</strong></p>
          <p v-if="bucket.shortfallCents > 0" class="board-budget-label" data-budget-outcome="above">
            {{ isReference(bucket.minimumFeasiblePlan) ? '参考预算差额' : '预算差额' }} {{ money(bucket.shortfallCents) }}
          </p>
          <div class="board-actions"><button :disabled="saving" @click="open(bucket.minimumFeasiblePlan)">查看最低方案</button></div>
        </article>
        <section v-for="section in planSections" :key="section.key" class="gear-band" :data-section="section.section" :data-band="section.band">
          <h3 v-if="planSections.length > 1 || ['pending', 'incompatible', 'above'].includes(section.band)">{{ section.title }}（{{ section.plans.length }}）</h3>

          <div class="board-grid">
          <article v-for="{ plan, index: i, price, budget } in section.plans" :key="planIdentity(plan)" :data-plan-id="planIdentity(plan)" class="board-item board-result-card">
            <h4 :title="resultTitle(plan, i)">{{ cardTitle(plan, i) }}</h4>
            <p class="board-card-price" :class="{ 'board-card-no-price': !price.amount }">
              <span>{{ price.label + (price.amount ? ' ' : '') }}</span><strong v-if="price.amount">{{ price.amount }}</strong>
            </p>
            <p v-if="budget.label" class="board-budget-label" :data-budget-outcome="budget.outcome">{{ budget.label }}</p>
            <div class="board-actions">
              <button :disabled="saving" @click="open(plan)">
                查看方案 {{ i + 1 }}
              </button>
              <button :disabled="saving" :aria-pressed="isCompared(plan)" @click="toggleCompare(plan)">
                {{ isCompared(plan) ? '移除对比' : '加入对比' }}
              </button>
            </div>
          </article>
          </div>
        </section>
        <details class="gear-exclusions">
          <summary>查看结果说明</summary>
          <p class="board-budget-summary" data-testid="board-budget-summary">
            <span v-if="budgetCounts.exactWithin">预算内已知总价 {{ budgetCounts.exactWithin }} 套</span>
            <span v-if="budgetCounts.referenceWithin">参考估价在预算内 {{ budgetCounts.referenceWithin }} 套</span>
            <span v-if="budgetCounts.above">完整总价超预算 {{ budgetCounts.above }} 套</span>
            <span v-if="budgetCounts.subtotalAbove">仅已知部分已超预算 {{ budgetCounts.subtotalAbove }} 套</span>
            <span v-if="budgetCounts.unconfirmed">预算待确认 {{ budgetCounts.unconfirmed }} 套</span>
            <span v-if="budgetCounts.incompatible">不兼容 {{ budgetCounts.incompatible }} 套</span>
          </p>
          <p v-if="results.searchTruncated || bucket.searchTruncated">本次检索未列全。</p>
          <p v-for="[reason, count] in exclusions" :key="reason">{{ reasonLabel(reason) }}：{{ count }}</p>
        </details>
      </div>
    </section>
    <section v-if="comparison.length && !selected" class="gear-compare">
      <div class="gear-compare-dock">
      <h2>
        跨类别对比（{{ comparison.length }}/3）
      </h2>
      <button :disabled="busy || comparing || saving" @click="compare">
        <span v-if="comparing" class="gear-spinner" aria-hidden="true" />{{ comparing ? '正在对比…' : '重新计算并对比' }}
      </button>
      <button v-for="(p,i) in comparison" :key="planIdentity(p)" :disabled="saving" @click="toggleCompare(p)">
        移除 {{ i+1 }}
      </button>
      </div>
      <div v-if="compared" ref="comparisonTable" class="board-comparison card" tabindex="-1">
        <table>
          <caption>
            各方案重新计算价格与差异
          </caption>
          <thead>
            <tr>
              <th>
                项目
              </th>
              <th v-for="(p,i) in compared" :key="i">
                {{ resultTitle(p, i) }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>
                类型 / 安装
              </th>
              <td v-for="(p,i) in compared" :key="i">
                {{ installationLabel(p) }}
              </td>
            </tr>
            <tr>
              <th>
                总价 / 状态
              </th>
              <td v-for="(p,i) in compared" :key="i">
                <BoardPricing :evaluation="p" :budget-cents="p.demand?.budgetCents ?? demand?.budgetCents" compact shared-notice show-budget />
                {{ labelState(p.validationState) }}
              </td>
            </tr>
            <tr>
              <th>
                用途 / 限制
              </th>
              <td v-for="(p,i) in compared" :key="i">
                {{ optionLabel(p.demand?.purpose) }}
                <p v-for="r in p.reasons || []" :key="r">
                  {{ reasonLabel(r) }}
                </p>
              </td>
            </tr>
            <tr>
              <th>
                尺寸 / 轮子
              </th>
              <td v-for="(p,i) in compared" :key="i">
                <p v-for="item in p.items || []" :key="item.variantKey">
                  <strong>{{ categoryLabels[item.category] }} · {{ itemName(item) }}</strong> {{ itemSpecText(item) }}
                  <span v-if="compared.length > 1 && compared.some(other => changePart(item.category, other)?.variantKey !== item.variantKey)" class="gear-mark">不同</span>
                </p>
              </td>
            </tr>
            <tr>
              <th>
                待确认事项
              </th>
              <td v-for="(p,i) in compared" :key="i">
                <p v-for="m in p.missing || []" :key="m">
                  {{ reasonLabel(m, isReference(p)) }}
                </p>
                <BoardChecks :checks="p.checks || []" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <section v-if="selected" ref="detailPanel" class="card gear-detail" data-testid="selected-plan">
      <div class="gear-detail-nav">
        <button class="gear-back" :disabled="saving" @click="close">
          <AppIcon name="arrow-left" :size="18" />{{ results ? '返回推荐结果' : '重新选板' }}
        </button>
        <button v-if="swapHistory.length" type="button" data-testid="undo-replacement" :disabled="busy || saving" @click="undoReplacement">
          撤回上次替换
        </button>
        <RouterLink v-if="studioDetailPath" :to="studioDetailPath" data-testid="open-in-studio">在装板工作室查看</RouterLink>
        <span v-if="selected.kind">{{ selected.kind === 'COMPLETE' ? '成品整板' : '配件组装' }}</span>
      </div>
      <BoardEvaluation :evaluation="selected" :budget-cents="demand.budgetCents" :title="resultTitle(selected)" condensed shared-notice />
      <section v-if="selected.kind === 'ASSEMBLY'" class="gear-parts">
        <h3>配件清单</h3>
        <div v-for="item in selected.selection?.items || []" :key="item.category" class="gear-part">
          <div>
            <strong>{{ categoryLabels[item.category] }} · {{ itemName(originalPart(item.category)) }}</strong>
            <p v-if="originalPart(item.category)" class="muted">{{ itemSpecText(originalPart(item.category)) }}</p>
          </div>
          <span>{{ originalPart(item.category)?.lineTotalCents == null ? '缺价' : money(originalPart(item.category).lineTotalCents) }}</span>
          <button :disabled="saving || checkingSave" @click="loadReplacements(item.category, 1, $event.currentTarget)">
            <span v-if="busy && action === 'replace' && replacementCategory === item.category" class="gear-spinner" aria-hidden="true" />替换{{ categoryLabels[item.category] }}
          </button>
        </div>
      </section>
      <dialog v-if="replacements || pending" ref="drawer" class="gear-drawer" aria-labelledby="gear-replace-title" @cancel.prevent="dismissDrawer">
        <div class="gear-dialog-head">
          <h3 id="gear-replace-title" tabindex="-1">{{ pending ? '确认替换差异' : `替换${categoryLabels[replacementCategory]}` }}</h3>
          <button :disabled="busy" @click="dismissDrawer">{{ pending ? '取消替换' : '关闭' }}</button>
        </div>
        <template v-if="!pending">
          <p class="muted">当前 · {{ changeLabel(originalPart(replacementCategory)) }}</p>
          <p v-if="!replacements.list?.length">没有可用替换候选。</p>
          <p v-if="replacements.searchTruncated">仅显示本次搜索范围内的候选。</p>
          <details v-if="Object.values(replacements.excludedCounts || {}).some(count => count > 0)">
            <summary>查看筛除原因</summary>
            <p v-for="(count, reason) in replacements.excludedCounts" :key="reason">{{ reasonLabel(reason) }}：{{ count }}</p>
          </details>
          <article v-for="(p,i) in replacements.list || []" :key="planIdentity(p)" class="gear-candidate">
            <strong>{{ replacementLabel(p) }}</strong>
            <p>{{ replacementDifference(selected, p) }}</p>
            <p class="muted">{{ labelState(p.validationState) }} · {{ candidatePendingSummary(p) }}</p>
            <button :disabled="busy" @click="propose(p)">检查替换 {{ i+1 }}</button>
          </article>
          <div v-if="replacements.total > 10" class="board-actions">
            <button :disabled="replacementPage === 1 || busy" @click="loadReplacements(replacementCategory,replacementPage-1)">上一页候选</button>
            <span>第{{ replacementPage }}页 / {{ replacements.total }}条</span>
            <button :disabled="replacementPage*10 >= replacements.total || busy" @click="loadReplacements(replacementCategory,replacementPage+1)">下一页候选</button>
          </div>
        </template>
        <template v-else>
          <div v-for="diff in selectionDiff(selected.selection,pending.selection)" :key="diff.category" class="gear-change">
            <h4>{{ categoryLabels[diff.category] }}</h4>
            <p>原 · {{ originalPart(diff.category) ? changeLabel(originalPart(diff.category)) : displayDifference(diff.before, diff.category) }}</p>
            <p>新 · {{ changePart(diff.category, pending.plan) ? changeLabel(changePart(diff.category, pending.plan)) : displayDifference(diff.after, diff.category) }}</p>
          </div>
          <strong>{{ replacementDifference(selected, pending.plan) }}</strong>
          <p>{{ labelState(pending.plan.validationState) }}<template v-if="blockingChecks(pending.plan).length"> · {{ candidatePendingSummary(pending.plan) }}</template></p>
          <BoardPricing :evaluation="pending.plan" :budget-cents="demand.budgetCents" compact shared-notice show-budget />
          <button v-if="!pending.requiresConfirmation" class="btn-primary" :disabled="busy || pending.plan.validationState === 'INCOMPATIBLE'" @click="apply()">确认单项替换并重算</button>
          <p v-else>需要连带调整，当前方案尚未修改；请选择有完整选择的建议，确认后才重算。</p>
          <article v-for="(a,i) in pending.adjustments" :key="i">
            <p>{{ reasonLabel(a.message || a.reasonCode) }}</p>
            <p v-for="diff in selectionDiff(selected.selection,a.selection)" :key="diff.category">
              {{ categoryLabels[diff.category] }}：{{ displayDifference(diff.before, diff.category) }} → {{ displayDifference(diff.after, diff.category) }}
            </p>
            <button v-if="a.selection" :disabled="busy" @click="apply(a.selection, null)">确认建议 {{ i+1 }} 并重算</button>
          </article>
          <p v-if="busy" class="muted" role="status"><span class="gear-spinner" aria-hidden="true" /> 正在核算这套搭配…</p>
          <p v-if="error" role="alert">{{ error }}</p>
        </template>
      </dialog>
      <form v-if="!saved" class="board-form board-item gear-plan-save" @submit.prevent="prepareSave">
        <label>
          方案名称
          <input v-model="name" :disabled="saving" required maxlength="80" />
        </label>
        <label>
          备注
          <textarea v-model="note" rows="1" placeholder="选填，例如想试的板面或颜色" :disabled="saving" maxlength="1000" />
        </label>
        <p v-if="selected.validationState === 'INSUFFICIENT_DATA'" class="board-notice">
          资料不足，仅保存为草稿。价格和搭配仍需确认。
        </p>
        <p v-if="failedSave" class="board-error" role="alert">{{ error }}</p>
        <div class="gear-save-bar">
          <p v-if="saving" class="muted" role="status">保存中，请稍候再离开。</p>
          <p v-else-if="saveReady" class="gear-confirm" role="status">
            {{ notice }}<strong>{{ selectedPriceSummary(selected) }}</strong>
          </p>
          <p v-else-if="!saveUnknown" id="board-save-help" class="muted">
            {{ selected.validationState === 'INCOMPATIBLE' ? '搭配不兼容，暂时无法保存。' : '先重新核算价格和搭配，确认后再保存。' }}
          </p>
          <button v-if="saveReady || saving" type="button" class="btn-primary" :disabled="busy || !name.trim()" @click="save">
            <span v-if="saving" class="gear-spinner" aria-hidden="true" /><AppIcon v-else name="check" />{{ saving ? '正在保存…' : '确认保存当前结果' }}
          </button>
          <button v-else class="btn-primary" :aria-describedby="!saveUnknown ? 'board-save-help' : undefined" :disabled="busy || saveUnknown || !!pending || !name.trim() || selected.validationState === 'INCOMPATIBLE'">
            <span v-if="checkingSave" class="gear-spinner" aria-hidden="true" /><AppIcon v-else name="collect" />{{ checkingSave ? '正在核算…' : '保存方案' }}
          </button>
        </div>
      </form>
      <div v-else class="gear-save-bar">
        <p class="board-notice" role="status">{{ notice }}</p>
        <RouterLink to="/profile/board-plans">前往我的方案</RouterLink>
      </div>
    </section>
    </div>
    </div>
  </div>
</template>
