<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { gearAdmin } from '../../api/gearAdmin'
import { optionLabel, safeSource } from '../../board/state'
import { specFields } from '../../board/adminFields'
import BoardFields from '../../components/board/BoardFields.vue'
import BoardEvaluation from '../../components/board/BoardEvaluation.vue'

const kinds = { CORRECTION: '更正资料', NEW_MODEL: '新增装备', PRICE_UPDATE: '更新参考价' }
const statuses = { PENDING: '待审核', APPROVED: '已发布', REJECTED: '未采纳', ALL: '全部' }
const origins = { ADMIN: '后台录入', RIDER: '滑友提交', OFFICIAL: '资料源采集' }
const categoryLabels = { DECK: '板面', TRUCK: '桥', WHEEL: '轮子', BEARING: '轴承', GRIP: '砂纸', HARDWARE: '桥钉', RISER: '垫片', COMPLETE: '整板' }
const units = { PIECE: '件', TRUCK: '只桥', WHEEL: '个轮子', BEARING: '个轴承', SHEET: '张', BOLT_NUT_PAIR: '套螺栓螺母', RISER: '片', COMPLETE: '整板' }
const filters = ref('PENDING'), page = ref(1), total = ref(0), rows = ref([])
const detail = ref(null), createOpen = ref(false), loading = ref(false), saving = ref(false)
const error = ref(''), notice = ref(''), sourceStatus = ref(null), sourceUnavailable = ref(false), sourcesLoading = ref(false)
const query = ref(''), hits = ref([]), lookupState = ref(''), searching = ref(false), heading = ref(null)
const preview = ref(null), preparedChanges = ref(null), inspected = ref(false), note = ref(''), rejects = ref(false)
const trialBudget = ref(''), productKey = ref('')
const use = reactive({ product: false, variant: false, quote: false, knowledge: false })
const product = ref({}), variant = ref({}), quote = ref({}), knowledge = ref({})
let request = 0, lookupRequest = 0, live = true
const proposal = computed(() => detail.value?.update?.proposal)
const category = computed(() => (use.product ? product.value.category : detail.value?.current?.product?.category) || '')
const currencyUnit = computed(() => ({ DECK: 'PIECE', GRIP: 'SHEET', HARDWARE: 'BOLT_NUT_PAIR' })[category.value] || category.value)
const variantsForQuote = computed(() => {
  const existing = (detail.value?.current?.variants || []).filter(item => item.active && !item.historicalOnly)
  return use.variant && variant.value.key && !existing.some(item => item.key === variant.value.key)
    ? [...existing, { key: variant.value.key, label: variant.value.label || variant.value.key }] : existing
})
const localDate = () => {
  const bits = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts()
  const part = name => bits.find(p => p.type === name)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}
const manual = reactive({ kind: 'CORRECTION', targetProductKey: '', targetEquipmentId: '', title: '', details: '', sourceUrl: '', observedDate: localDate() })
const quoteUse = computed(() => preview.value?.quoteUse === 'REFERENCE' ? '发布后用于参考估算，不代表实时价格。'
  : preview.value?.quoteUse === 'DISPLAY_ONLY' ? '仅展示带日期的来源记录，不参与当前估算。' : '')
const sourceUrl = computed(() => safeSource(proposal.value?.sourceUrl))
const sourceHost = computed(() => sourceUrl.value ? new URL(sourceUrl.value).hostname : '')
const sourceSummary = computed(() => sourcesLoading.value ? '正在读取'
  : sourceUnavailable.value ? '暂时看不到来源状态'
    : !sourceStatus.value?.enabled ? '采集未启用'
      : !sourceStatus.value.configured ? '尚未配置资料源' : '已启用 · 仅生成待审核线索')
const knownKeys = ['equipmentName', 'category', 'brand', 'suitableLevel', 'description', 'specParams']
const productKeys = ['key', 'category', 'brand', 'model', 'description']
const pick = (row, keys) => Object.fromEntries(keys.filter(key => row?.[key] !== undefined).map(key => [key, row[key]]))
const memo = (path, fallback) => ({ equipmentName:'装备名称', category:'类别', brand:'品牌', model:'型号', description:'资料说明',
  label:'规格名称', specs:'规格参数', amountCents:'参考价格', packageQuantity:'每包装件数', packageUnit:'包装单位',
  sources:'资料来源', referenceUrl:'资料链接', referenceObservedDate:'资料日期', collectedDate:'采集日期', validUntil:'截止时间',
  suitableLevel:'适合人群', specParams:'规格说明', active:'状态', legacyEquipmentId:'关联装备编号', knowledgeLink:'装备关联' })[path] || fallback
const displayChange = change => change.path.split('.').at(-1)
function displayValue(value, field) {
  if (value == null || value === '') return '未填写'
  if (field === 'amountCents') return `¥${(value / 100).toFixed(2)}`
  if (field === 'category') return categoryLabels[value] || value
  if (field === 'packageUnit') return units[value] || value
  if (field === 'active') return value ? '用于服务' : '不参与计算'
  if (field === 'sources' && Array.isArray(value)) return value.map(source => `${source.title || source.url}${source.collectedDate ? ' · ' + source.collectedDate : ''}`).join('\n')
  if (typeof value === 'boolean') return value ? '是' : '否'
  return typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)
}
function shortTime(value) {
  const date = new Date(value || '')
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date) : ''
}
function cleanError(err) { return err?.message || '请求没有完成，请重试。' }
function clearPreview() { preview.value = null; preparedChanges.value = null; inspected.value = false }
async function focusHeading() { await nextTick(); if (live) heading.value?.focus() }
async function load(next = 1) {
  const seq = ++request
  loading.value = true; error.value = ''
  try {
    const data = await gearAdmin.queue({ status: filters.value, page: next, size: 12 })
    if (!live || seq !== request) return
    rows.value = data.list || []; total.value = data.total || 0; page.value = next
  } catch (err) { if (seq === request && live) error.value = cleanError(err) }
  finally { if (seq === request && live) loading.value = false }
}
async function sources() {
  if (sourcesLoading.value) return
  sourcesLoading.value = true; sourceUnavailable.value = false
  try { const result = await gearAdmin.sources(); if (live) sourceStatus.value = result }
  catch { if (live) { sourceUnavailable.value = true; sourceStatus.value = null } }
  finally { if (live) sourcesLoading.value = false }
}
function hydrateContext(current, props) {
  product.value = { ...pick(current?.product, productKeys), linkKnowledge: false }
  if (!current?.product && props.kind === 'NEW_MODEL') product.value.key = props.targetProductKey || ''
  variant.value = { key: '', label: '', specs: {} }
  quote.value = { key: '', variantKey: '', amount: '', packageQuantity: '', validUntil: '', promotionEndDate: '', referenceUse: true }
  knowledge.value = pick(current?.knowledge, knownKeys)
  Object.assign(use, { knowledge: !!current?.knowledge && props.kind === 'CORRECTION', product: props.kind === 'NEW_MODEL',
    variant: false, quote: props.kind === 'PRICE_UPDATE' })
}
async function open(id, chosen = '') {
  if (saving.value) return
  const seq = ++request
  loading.value = true; error.value = ''; notice.value = ''; clearPreview()
  try {
    const data = await gearAdmin.detail(id, chosen || undefined)
    if (!live || seq !== request) return
    if (!data.update?.proposal) throw new Error('暂时找不到这条更新线索')
    detail.value = data; createOpen.value = false; productKey.value = chosen || data.update.proposal.targetProductKey || ''
    hydrateContext(data.current, data.update.proposal)
    note.value = ''; rejects.value = false; hits.value = []; query.value = ''; lookupState.value = ''
    await focusHeading()
  } catch (err) { if (seq === request && live) error.value = cleanError(err) }
  finally { if (seq === request && live) loading.value = false }
}
function back() {
  if (saving.value) return
  ++request; ++lookupRequest; detail.value = null; createOpen.value = false; searching.value = false
  clearPreview(); note.value = ''; rejects.value = false; error.value = ''; hits.value = []
  load(page.value); focusHeading()
}
function openCreate() {
  if (saving.value) return
  ++request; ++lookupRequest; detail.value = null; loading.value = false; createOpen.value = true; notice.value = ''; error.value = ''
  Object.assign(manual, { kind: 'CORRECTION', targetProductKey: '', targetEquipmentId: '', title: '', details: '', sourceUrl: '', observedDate: localDate() })
  hits.value = []; lookupState.value = ''; query.value = ''; focusHeading()
}
async function searchTargets() {
  if (searching.value || !query.value.trim()) return
  const seq = ++lookupRequest
  searching.value = true; hits.value = []; lookupState.value = ''
  try { const result = await gearAdmin.targets(query.value.trim()); if (live && seq === lookupRequest) { hits.value = result; if (!hits.value.length) lookupState.value = '没有找到匹配型号。' } }
  catch (err) { if (live && seq === lookupRequest) lookupState.value = cleanError(err) }
  finally { if (live && seq === lookupRequest) searching.value = false }
}
function selectTarget(key) {
  if (detail.value) return open(proposal.value.id, key)
  manual.targetProductKey = key; hits.value = []; query.value = ''; lookupState.value = ''
}
async function create() {
  if (saving.value) return
  saving.value = true; error.value = ''
  try {
    const data = await gearAdmin.create({ ...manual, targetProductKey: manual.targetProductKey || null,
      targetEquipmentId: manual.targetEquipmentId === '' ? null : Number(manual.targetEquipmentId) })
    if (!live) return
    if (!data?.id) throw new Error('未能确认保存')
    saving.value = false
    await open(data.id)
    if (live) notice.value = '已加入待审核，网站上的资料未改变。'
  } catch (err) { if (live) error.value = cleanError(err) }
  finally { if (live) saving.value = false }
}
function selectVariant(key) {
  const row = detail.value?.current?.variants?.find(item => item.key === key)
  variant.value = row ? { key: row.key, label: row.label, specs: { ...row.specs } } : { key: '', label: '', specs: {} }
  clearPreview()
}
function selectQuote(key) {
  const row = detail.value?.current?.quotes?.find(item => item.key === key)
  quote.value = row ? { key: row.key, variantKey: row.variantKey, amount: row.amountCents == null ? '' : (row.amountCents / 100).toFixed(2),
    packageQuantity: row.packageQuantity ?? '', validUntil: '', promotionEndDate: '', referenceUse: true }
    : { key: '', variantKey: '', amount: '', packageQuantity: '', validUntil: '', promotionEndDate: '', referenceUse: true }
  clearPreview()
}
function fillSuggestion() {
  const data = detail.value?.suggestedChanges || {}
  const p = data.product || data.products?.[0], v = data.variant || data.variants?.[0]
  if (p && proposal.value.kind !== 'PRICE_UPDATE') {
    Object.assign(product.value, pick(p, productKeys)); use.product = true
    if (p.key && !productKey.value) productKey.value = p.key
  }
  if (v && proposal.value.kind !== 'PRICE_UPDATE') {
    variant.value = { ...pick(v, ['key', 'label']), specs: { ...(v.specs || {}) } }; use.variant = true
  }
  const q = data.quote || data.quotes?.[0]
  if (q && Number.isSafeInteger(q.amountCents)) {
    quote.value = { ...quote.value, ...pick(q, ['key','variantKey','packageQuantity','validUntil','promotionEndDate']),
      amount: (q.amountCents / 100).toFixed(2), referenceUse: false }; use.quote = true
  }
  clearPreview()
}
function cents(value) {
  const raw = String(value).trim()
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw new Error('金额须为非负数字，最多两位小数')
  const [yuan, fraction = ''] = raw.split('.')
  const amount = Number(yuan) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(amount)) throw new Error('金额超出可用范围')
  return amount
}
function changes() {
  const out = {}
  if (productKey.value) out.productKey = productKey.value
  if (use.product) out.product = { ...product.value }
  if (use.variant) out.variant = { key: variant.value.key, label: variant.value.label, specs: pick(variant.value.specs, (specFields[category.value] || []).map(f=>f.key)) }
  if (use.knowledge) out.knowledge = { ...knowledge.value }
  if (use.quote) {
    const q = quote.value
    if (!Number.isSafeInteger(Number(q.packageQuantity)) || Number(q.packageQuantity) < 1) throw new Error('请按来源核实每包装件数')
    if (!currencyUnit.value) throw new Error('请先选择型号')
    out.quote = { key: q.key, variantKey: q.variantKey, amountCents: cents(q.amount), packageQuantity: Number(q.packageQuantity),
      packageUnit: currencyUnit.value, referenceUse: q.referenceUse, ...(q.validUntil ? { validUntil: q.validUntil } : {}),
      ...(q.promotionEndDate ? { promotionEndDate: q.promotionEndDate } : {}) }
  }
  return out
}
async function previewUpdate() {
  if (saving.value || !proposal.value) return
  clearPreview(); saving.value = true; error.value = ''; notice.value = ''
  try {
    const payload = changes()
    const cloned = JSON.parse(JSON.stringify(payload))
    const result = await gearAdmin.preview(proposal.value.id, { changes: cloned,
      ...(trialBudget.value === '' ? {} : { trialBudgetCents: cents(trialBudget.value) }) })
    if (live && JSON.stringify(changes()) === JSON.stringify(cloned)) { preview.value = result; preparedChanges.value = cloned }
  } catch (err) { if (live) error.value = cleanError(err) }
  finally { if (live) saving.value = false }
}
async function decide(decision) {
  if (saving.value || !proposal.value || (decision === 'APPROVE' && (!inspected.value || !preview.value?.token))) return
  saving.value = true; error.value = ''; notice.value = ''
  try {
    const payload = { decision, note: note.value.trim() || null }
    if (decision === 'APPROVE') {
      if (JSON.stringify(changes()) !== JSON.stringify(preparedChanges.value)) throw new Error('编辑内容已变，请重新预览')
      Object.assign(payload, { previewToken: preview.value.token, changes: preparedChanges.value })
    }
    const result = await gearAdmin.review(proposal.value.id, payload)
    if (live) {
      detail.value = { ...detail.value, update: result }
      clearPreview()
      notice.value = decision === 'APPROVE' ? '已发布此次资料变更，历史选板方案未改写。' : '已标记为不采纳，公开资料没有改变。'
      await focusHeading()
    }
  } catch (err) { if (live) { error.value = cleanError(err); if (err.status === 409) clearPreview() } }
  finally { if (live) saving.value = false }
}
onMounted(() => { load(); sources() })
onBeforeUnmount(() => { live = false; ++request; ++lookupRequest })
</script>

<template>
  <section class="gear-review" aria-label="装备更新工作台">
    <header class="review-head">
      <div><p class="eyebrow">资料维护</p><h2 ref="heading" tabindex="-1">{{ proposal ? '审核装备更新' : createOpen ? '录入装备更新' : '更新线索' }}</h2>
        <p v-if="!createOpen && !proposal" class="quiet">滑友补充、后台录入和定期采集都先进入待审核；确认后才更新网站。</p></div>
      <button v-if="createOpen || proposal" type="button" :disabled="saving" @click="back">返回线索列表</button>
      <button v-else type="button" class="btn-primary" :disabled="loading" @click="openCreate">录入更新</button>
    </header>
    <p v-if="loading || saving" role="status" class="quiet">{{ saving ? '正在处理…' : '正在读取…' }}</p>
    <p v-if="error" role="alert" class="issue">{{ error }}</p>
    <p v-if="notice" role="status" class="success">{{ notice }}</p>

    <template v-if="!createOpen && !proposal">
      <details class="surface source-summary"><summary>定期采集 <strong>{{ sourceSummary }}</strong></summary>
        <p class="quiet">只接已配置的公开或授权来源。不自动更新选板报价。</p>
        <ul v-if="sourceStatus?.lastRun?.length"><li v-for="run in sourceStatus.lastRun" :key="run.feedKey">
          {{ run.feedKey }} · {{ shortTime(run.checkedAt) }} · {{ run.ok ? '处理 ' + run.candidatesProcessed + ' 条候选' : '未完成' }}
          <span v-if="run.message"> · {{ run.message }}</span>
        </li></ul>
        <button type="button" :disabled="sourcesLoading" @click="sources">刷新来源状态</button>
      </details>
      <div class="filters">
        <button v-for="(label, key) in statuses" :key="key" type="button" :aria-pressed="filters === key" @click="filters = key; load(1)">{{ label }}</button>
        <span class="quiet">共 {{ total }} 条</span>
      </div>
      <p v-if="!rows.length && !loading && !error" class="empty">目前没有{{ filters === 'ALL' ? '' : statuses[filters] + '的' }}线索。</p>
      <ul v-else class="entries surface">
        <li v-for="row in rows" :key="row.proposal.id">
          <button class="item" type="button" @click="open(row.proposal.id)">
            <span><strong>{{ row.proposal.title }}</strong><small>{{ kinds[row.proposal.kind] }} · {{ origins[row.origin] || '其他来源' }} · {{ row.proposal.observedDate }}</small></span>
            <span :data-state="row.proposal.status" class="status">{{ statuses[row.proposal.status] }}</span>
          </button>
        </li>
      </ul>
      <div v-if="total > 12" class="actions"><button type="button" :disabled="loading || page === 1" @click="load(page - 1)">上一页</button>
        <span>第 {{ page }} / {{ Math.ceil(total / 12) }} 页</span><button type="button" :disabled="loading || page * 12 >= total" @click="load(page + 1)">下一页</button></div>
    </template>

    <template v-if="(createOpen && manual.kind !== 'NEW_MODEL') || (proposal?.status === 'PENDING' && !proposal.targetProductKey && proposal.kind !== 'NEW_MODEL')">
      <form class="surface lookup" @submit.prevent="searchTargets" role="search">
        <label>找型号<input v-model="query" type="search" placeholder="输入品牌、型号或编号" maxlength="100" /></label>
        <button type="submit" :disabled="searching || !query.trim()">{{ searching ? '查找中…' : '查找' }}</button>
        <span v-if="productKey || manual.targetProductKey" class="quiet">已选 {{ proposal ? productKey : manual.targetProductKey }}</span>
        <p v-if="lookupState" class="quiet" role="status">{{ lookupState }}</p>
        <ul v-if="hits.length"><li v-for="hit in hits" :key="hit.key">
          <button type="button" @click="selectTarget(hit.key)">{{ hit.brand }} {{ hit.model }} · {{ categoryLabels[hit.category] }} <small>{{ hit.key }}</small></button>
        </li></ul>
      </form>
    </template>

    <form v-if="createOpen" class="surface editor" @submit.prevent="create">
      <div class="fields">
        <label>更新类型<select v-model="manual.kind"><option v-for="(label, key) in kinds" :key="key" :value="key">{{ label }}</option></select></label>
        <label v-if="manual.kind !== 'NEW_MODEL'">装备资料编号<small>没有选型号时，填写对应装备页的编号</small><input v-model="manual.targetEquipmentId" type="number" min="1" step="1" /></label>
        <label>资料标题<input v-model="manual.title" required maxlength="120" /></label>
        <label>采集日期<input v-model="manual.observedDate" type="date" required :max="localDate()" /></label>
        <label class="wide">来源链接<input v-model="manual.sourceUrl" type="url" required maxlength="1024" placeholder="品牌规格页或对应商品页" /></label>
        <label class="wide">要更新的内容<textarea v-model="manual.details" required maxlength="3000" rows="4" /></label>
      </div>
      <button class="btn-primary" type="submit" :disabled="saving">保存为待审核</button>
    </form>

    <template v-if="proposal">
      <article class="surface evidence">
        <div class="actions"><span class="status" :data-state="proposal.status">{{ statuses[proposal.status] }}</span>
          <span class="quiet">{{ kinds[proposal.kind] }} · {{ origins[detail.update.origin] }} · 资料日期 {{ proposal.observedDate }}</span></div>
        <h3>{{ proposal.title }}</h3><p class="proposal-copy">{{ proposal.details }}</p>
        <a v-if="sourceUrl" :href="sourceUrl" target="_blank" rel="noopener noreferrer">打开原始来源 · {{ sourceHost }} ↗</a>
        <p v-if="proposal.reviewNote" class="quiet">审核说明：{{ proposal.reviewNote }}</p>
        <RouterLink v-if="proposal.publishedEquipmentId" :to="{ path: '/skate', query: { tab: 'equipment', equipmentId: proposal.publishedEquipmentId } }">查看已发布装备</RouterLink>
      </article>
      <div v-if="proposal.status === 'PENDING'" class="surface editor">
        <div class="review-head"><div><h3>核对要发布的字段</h3><p class="quiet">只勾选有来源支持的部分。无法核实的规格留空。</p></div>
          <button v-if="detail.suggestedChanges && (detail.suggestedChanges.product || detail.suggestedChanges.products?.length || detail.suggestedChanges.variant || detail.suggestedChanges.quote)" type="button" @click="fillSuggestion">填入采集候选</button></div>
        <fieldset :disabled="saving" class="edit-fieldset" @input="clearPreview" @change="clearPreview">
          <legend>发布内容</legend>
          <label v-if="proposal.kind !== 'PRICE_UPDATE'"><input v-model="use.knowledge" type="checkbox" /> 装备库资料</label>
          <label v-if="proposal.kind !== 'PRICE_UPDATE'"><input v-model="use.product" type="checkbox" /> 品牌与型号</label>
          <label v-if="proposal.kind !== 'PRICE_UPDATE'"><input v-model="use.variant" type="checkbox" /> 具体规格</label>
          <label><input v-model="use.quote" type="checkbox" /> 资料参考价</label>
        </fieldset>
        <form class="edit-form" @submit.prevent="previewUpdate" @input="clearPreview" @change="clearPreview">
          <fieldset v-if="use.knowledge" :disabled="saving" class="fields">
            <legend>装备库资料</legend>
            <label>装备名称<input v-model="knowledge.equipmentName" required maxlength="120" /></label>
            <label>类别<input v-model="knowledge.category" required maxlength="30" /></label>
            <label>品牌<input v-model="knowledge.brand" maxlength="60" /></label>
            <label>适合人群<input v-model="knowledge.suitableLevel" maxlength="40" /></label>
            <label class="wide">资料说明<textarea v-model="knowledge.description" required rows="3" maxlength="4000" /></label>
            <label class="wide">规格说明<textarea v-model="knowledge.specParams" rows="2" maxlength="4000" /></label>
          </fieldset>
          <fieldset v-if="use.product" :disabled="saving" class="fields">
            <legend>型号</legend>
            <label>产品编号<input v-model.trim="product.key" :readonly="!!detail.current?.product" required pattern="[A-Za-z0-9]([A-Za-z0-9._]|-)*" maxlength="200" /></label>
            <label>类别<select v-model="product.category" :disabled="!!detail.current?.product" required><option disabled value="">请选择</option><option v-for="(label, key) in categoryLabels" :key="key" :value="key">{{ label }}</option></select></label>
            <label>品牌<input v-model="product.brand" required maxlength="120" /></label><label>型号<input v-model="product.model" required maxlength="255" /></label>
            <label class="wide">说明<textarea v-model="product.description" rows="2" maxlength="4000" /></label>
            <label v-if="detail.current?.knowledge || use.knowledge" class="wide checkbox"><input v-model="product.linkKnowledge" type="checkbox" /> 确认这个型号与装备资料是同一项</label>
          </fieldset>
          <fieldset v-if="use.variant" :disabled="saving" class="fields">
            <legend>具体规格</legend>
            <label v-if="detail.current?.variants?.length" class="wide">现有规格<select :value="detail.current.variants.some(v=>v.key===variant.key) ? variant.key : ''" @change="selectVariant($event.target.value)">
              <option value="">添加新规格</option><option v-for="item in detail.current.variants" :key="item.key" :value="item.key">{{ item.label }} · {{ item.key }}</option></select></label>
            <label>规格编号<input v-model.trim="variant.key" required pattern="[A-Za-z0-9]([A-Za-z0-9._]|-)*" maxlength="200" /></label>
            <label>规格名称<input v-model="variant.label" required maxlength="255" /></label>
            <BoardFields v-if="specFields[category]" v-model="variant.specs" :fields="specFields[category]" class="wide" />
          </fieldset>
          <fieldset v-if="use.quote" :disabled="saving" class="fields">
            <legend>参考价</legend>
            <label v-if="detail.current?.quotes?.length" class="wide">补充或更新报价<select :value="detail.current.quotes.some(q=>q.key===quote.key) ? quote.key : ''" @change="selectQuote($event.target.value)">
              <option value="">添加一条价格记录</option><option v-for="item in detail.current.quotes" :key="item.key" :value="item.key">{{ item.displayPrice || item.key }} · {{ item.collectedDate || '未记录日期' }} · {{ item.key }}</option></select></label>
            <label>报价编号<input v-model.trim="quote.key" required pattern="[A-Za-z0-9]([A-Za-z0-9._]|-)*" maxlength="200" /></label>
            <label>价格对应规格<select v-model="quote.variantKey" required><option disabled value="">请选择具体规格</option><option v-for="item in variantsForQuote" :key="item.key" :value="item.key">{{ item.label }}</option></select></label>
            <label>售价（元）<input v-model="quote.amount" inputmode="decimal" required placeholder="例如 129.00" /></label>
            <label>每包装数量{{ units[currencyUnit] ? '（' + units[currencyUnit] + '）' : '' }}<input v-model="quote.packageQuantity" type="number" min="1" max="1000" step="1" required /></label>
            <label>明确截止日<input v-model="quote.promotionEndDate" type="date" :disabled="!!quote.validUntil" /></label>
            <label>精确截止时间（选填）<input v-model.trim="quote.validUntil" placeholder="如 2026-12-31T23:59:59+08:00" :disabled="!!quote.promotionEndDate" /></label>
            <label class="wide checkbox"><input v-model="quote.referenceUse" type="checkbox" /> 在已知有效期内纳入估算</label>
            <p class="wide quiet">没有有效期或已到期的报价只存为带日期的来源记录，不计入当前预算。</p>
          </fieldset>
          <div class="actions"><button class="btn-primary" type="submit" :disabled="saving || !Object.values(use).some(Boolean)">预览变更</button>
            <label class="budget">同时试算预算（元，选填）<input v-model="trialBudget" inputmode="decimal" placeholder="例如 600" /></label></div>
        </form>
        <section v-if="preview" class="preview">
          <h3>发布前核对</h3><p v-if="quoteUse" class="quiet">{{ quoteUse }}</p>
          <ul v-if="preview.errors?.length" class="issue"><li v-for="(issue, index) in preview.errors" :key="index">{{ issue.path }}：{{ issue.detail }}</li></ul>
          <dl class="diff" v-if="preview.changes?.length"><div v-for="item in preview.changes" :key="item.path">
            <dt>{{ memo(displayChange(item), item.path) }}</dt>
            <dd><span>当前</span><pre>{{ displayValue(item.before, displayChange(item)) }}</pre></dd>
            <dd><span>发布后</span><pre>{{ displayValue(item.after, displayChange(item)) }}</pre></dd></div></dl>
          <details v-if="preview.trial"><summary>查看新版目录试算</summary>
            <p class="quiet">按尚未发布的目录试算，价格仅供参考。</p>
            <template v-for="key in ['complete','assembly']" :key="key">
              <h4>{{ key === 'complete' ? '整板' : '组装' }} · {{ optionLabel(preview.trial[key]?.state) }}</h4>
              <BoardEvaluation v-for="(plan, idx) in preview.trial[key]?.plans || []" :key="idx" :evaluation="plan" condensed />
            </template>
          </details>
          <label v-if="preview.token" class="checkbox"><input v-model="inspected" type="checkbox" /> 我已核对原始来源及发布差异</label>
        </section>
        <label v-if="preview?.token || rejects">审核说明（提交者可见）{{ rejects ? '（必填）' : '（选填）' }}<textarea v-model="note" maxlength="500" rows="2" /></label>
        <div class="actions decision">
          <button v-if="preview?.token" type="button" class="btn-primary" :disabled="saving || !inspected" @click="decide('APPROVE')">确认发布</button>
          <button v-if="!rejects" type="button" :disabled="saving" @click="rejects = true">不采纳</button>
          <template v-else><button type="button" :disabled="saving || !note.trim()" @click="decide('REJECT')">确认不采纳</button>
            <button type="button" :disabled="saving" @click="rejects = false">返回审核</button></template>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.gear-review{display:grid;gap:16px;line-height:1.55;min-width:0;color:var(--admin-text,var(--lg-text))}
.gear-review h2,.gear-review h3,.gear-review p{margin:0}.gear-review :is(h2,h3){line-height:1.2;letter-spacing:-.02em}.gear-review h2{font-size:clamp(24px,3vw,34px)}
.eyebrow{color:var(--admin-accent,var(--lg-accent));font-size:12px;font-weight:750;letter-spacing:.11em;margin-bottom:5px!important}
.quiet,.item small{color:var(--admin-muted,var(--lg-muted));font-size:13px}.review-head{display:flex;align-items:start;justify-content:space-between;gap:12px;flex-wrap:wrap}.review-head .quiet{margin-top:6px}
.surface{border:1px solid var(--admin-line,var(--lg-border));background:var(--admin-surface,var(--lg-surface));border-radius:15px;padding:clamp(12px,2.4vw,20px);min-width:0}
.gear-review :is(button,input,select,textarea){font:inherit;font-size:14px}.gear-review button:not(.item){padding:8px 12px;min-height:44px;border-radius:9px}
.gear-review :is(button,a,input,select,textarea):focus-visible{outline:2px solid var(--lg-focus);outline-offset:2px}
.gear-review :is(button,[role=status]){overflow-wrap:anywhere}.gear-review button:disabled{opacity:.54;cursor:not-allowed}
.filters,.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.filters button[aria-pressed=true]{background:var(--admin-tint,var(--lg-tone));border-color:var(--lg-input-border);font-weight:700}
.entries{list-style:none;padding:0;margin:0}.entries li+li{border-top:1px solid var(--admin-line,var(--lg-border))}
.item{display:flex;align-items:center;justify-content:space-between;gap:12px;text-align:left;width:100%;min-height:60px;padding:11px 15px;border:0;border-radius:0;background:transparent;color:inherit}
.item:hover,.item:focus-visible{background:var(--admin-soft,var(--lg-soft))}.item strong,.item small{display:block}.item>span:first-child{min-width:0}
.status{display:inline-block;padding:4px 8px;border-radius:999px;font-size:12px;color:var(--admin-muted);background:var(--admin-soft);white-space:nowrap}
.status[data-state=PENDING]{color:var(--admin-warning);background:var(--admin-warning-bg)}.status[data-state=APPROVED]{color:var(--admin-success);background:var(--admin-success-bg)}
.source-summary summary strong{float:right;font-size:12px;color:var(--admin-muted)}.source-summary summary,.preview summary{cursor:pointer}
.source-summary p,.source-summary button{margin-top:8px}.empty{padding:22px;text-align:center;color:var(--admin-muted)}
.evidence,.editor,.edit-form,.preview{display:grid;gap:13px}.proposal-copy{white-space:pre-wrap;overflow-wrap:anywhere}
.editor :is(fieldset,label){min-width:0}.editor fieldset{margin:0;padding:12px;border:1px solid var(--admin-line,var(--lg-border));border-radius:11px}.editor legend{padding:0 5px;font-weight:700}.edit-fieldset{display:flex;flex-wrap:wrap;gap:9px 14px}
.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.fields .wide{grid-column:1/-1}
.gear-review label{display:grid;gap:4px;font-size:13px;font-weight:650}.gear-review label small{color:var(--admin-muted);font-weight:400}
.gear-review :is(input:not([type=checkbox]),select,textarea){width:100%;padding:8px 10px;border:1px solid var(--lg-input-border,var(--admin-line));border-radius:8px;background:var(--admin-surface,var(--lg-surface));color:inherit}
.gear-review :is(input:not([type=checkbox]),select){min-height:40px}.gear-review textarea{resize:vertical}
.gear-review .checkbox,.edit-fieldset>label{display:flex;align-items:center;gap:8px;font-weight:500}.gear-review input[type=checkbox]{margin:0 3px 0 0;min-width:16px;min-height:16px}
.budget{max-width:185px}.lookup{display:flex;align-items:end;gap:9px;flex-wrap:wrap}.lookup label{flex:1 1 160px}.lookup ul{display:grid;flex:1 0 100%;gap:6px;list-style:none;padding:0;margin:0}.lookup li button{text-align:left;width:100%}
.preview{padding:12px;border:1px solid var(--admin-line,var(--lg-border));border-radius:10px;background:var(--admin-soft,var(--lg-soft))}
.diff{margin:0;display:grid;gap:6px}.diff>div{display:grid;grid-template-columns:minmax(100px,.65fr) minmax(0,1fr) minmax(0,1.3fr);gap:8px;padding:8px;background:var(--admin-surface,var(--lg-surface));border-radius:7px}
.diff dt{font-size:13px;font-weight:650;overflow-wrap:anywhere}.diff dd{margin:0;min-width:0}.diff dd>span{display:block;color:var(--admin-muted);font-size:12px}
.diff pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0 0;font:inherit;font-size:12px;max-height:110px;overflow:auto}
.issue,.success{margin:0;padding:9px 12px;border-radius:8px;background:var(--admin-danger-bg);color:var(--admin-danger);overflow-wrap:anywhere}.issue:is(ul){padding-left:28px}
.success{background:var(--admin-success-bg);color:var(--admin-success)}.decision{padding-top:4px}
@media(max-width:590px){.fields{grid-template-columns:1fr}.diff>div{grid-template-columns:repeat(2,minmax(0,1fr))}.diff dt{grid-column:1/-1}.gear-review{gap:12px}}
</style>
