<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import BoardStage from '../components/studio/BoardStage.vue'
import StudioDialog from '../components/studio/StudioDialog.vue'
import StudioGuideForm from '../components/studio/StudioGuideForm.vue'
import StudioSelectionPanel from '../components/studio/StudioSelectionPanel.vue'
import StudioSlotStrip from '../components/studio/StudioSlotStrip.vue'
import { money, priceLabel, reasonLabel, safeSource } from '../board/state'
import { checkGroups } from '../board/presentation'
import { studioChannels } from '../studio/catalog'
import { categories, studioLabels } from '../studio/studioDemo'
import { useBoardStudio } from '../studio/useBoardStudio'

const {
  selection, view, activeCategory, lockedCategories, canUndo, buildName, status,
  message, actionError, evaluation, evaluationLoading, guidedState, guidedResults, guidedLoading,
  guidedError, opening, saving, savedPlan, demand, demoCandidates,
  setPart, removePart, setView, setActiveCategory, toggleLock, undo, reset,
  startDemo, startBlank, save, share, retryEvaluation, requestGuide, applyGuide, beginBrowse
} = useBoardStudio()

const viewOptions = [
  { key: 'assembled', label: '整板' }, { key: 'top', label: '俯视' },
  { key: 'exploded', label: '拆解' }, { key: 'side', label: '侧面' }
]
const slots = categories.map(key => ({ key, label: studioLabels[key] }))
const dialogTitles = { picker: '挑选配件', guide: '帮我搭配', channels: '第三方购买渠道', save: '保存搭配', share: '分享搭配' }
const dialog = ref('')
const queryMedia = typeof window !== 'undefined' ? window.matchMedia('(max-width: 860px)') : null
const mobile = ref(Boolean(queryMedia?.matches))
const render3D = ref(false)
const savedName = ref('')
const shareAddress = ref('')
const clipboardNotice = ref('')
const pickerHeader = ref(null)
const catalogSize = computed(() => Object.keys(selection.value).length)
const isDemo = computed(() => status.value === 'demo')
const busy = computed(() => Boolean(opening.value || saving.value))
const savedCurrent = computed(() => Boolean(savedPlan.value && savedName.value === buildName.value))
const previewBadge = computed(() => opening.value ? '正在载入搭配' : isDemo.value ? '示范板 · 未保存'
  : savedCurrent.value ? '我的搭配 · 已保存' : '我的草稿 · 未保存')
const lockedNames = computed(() => slots.filter(slot => lockedCategories.value.has(slot.key))
  .map(slot => selection.value[slot.key]?.label || slot.label))
const deckWidth = computed(() => {
  const raw = selection.value.DECK?.specs?.widthInch
  const width = Number(raw?.value ?? raw)
  return width > 0 && width < 30 ? width + '″ 板宽' : ''
})
const briefParts = computed(() => slots.filter(slot => selection.value[slot.key])
  .map(slot => ({ ...slot, part: selection.value[slot.key] })))
const groupedChannels = computed(() => briefParts.value.map(item => ({
  ...item, rows: studioChannels(item.part).map(row => ({ ...row, href: safeSource(row.href) }))
})))
const coverageLabel = computed(() => {
  if (isDemo.value) return '示范件不含报价'
  if (evaluationLoading.value) return '正在核对适配和报价…'
  const data = evaluation.value
  if (!data) return '未核算整板报价'
  if (data.priceComplete === true && Number.isSafeInteger(data.totalCents)) return priceLabel(data) + ' ' + money(data.totalCents)
  if (Number.isSafeInteger(data.knownSubtotalCents) && data.items?.some(item => Number.isSafeInteger(item.lineTotalCents))) {
    return priceLabel(data) + ' ' + money(data.knownSubtotalCents) + ' · 有未计价配件'
  }
  return '暂无可核报价'
})
const validationStates = {
  VERIFIED: '已核对现有适配规则', REFERENCE_ESTIMATE: '已核对现有规则 · 报价仅作参考',
  INCOMPATIBLE: '有明确安装冲突，请先调整', INSUFFICIENT_DATA: '有规格、适配或价格资料待确认'
}
const evaluationChecks = computed(() => evaluation.value
  ? checkGroups(Array.isArray(evaluation.value.checks) ? evaluation.value.checks : []).filter(check => check.explanation)
  : [])
const missingData = computed(() => Array.isArray(evaluation.value?.missing)
  ? [...new Set(evaluation.value.missing.map(value => reasonLabel(value, evaluation.value.pricingMode === 'REFERENCE')))] : [])

function updateMedia() {
  mobile.value = Boolean(queryMedia?.matches)
  if (!mobile.value && dialog.value === 'picker') dialog.value = ''
}
onMounted(() => queryMedia?.addEventListener?.('change', updateMedia))
onBeforeUnmount(() => queryMedia?.removeEventListener?.('change', updateMedia))
function pickCategory(category) {
  setActiveCategory(category)
  if (mobile.value) dialog.value = 'picker'
}
function openPicker() {
  if (mobile.value) dialog.value = 'picker'
  else pickerHeader.value?.focus()
}
function blank() {
  startBlank()
  openPicker()
}
function openShare() {
  shareAddress.value = share() || ''
  clipboardNotice.value = ''
  if (shareAddress.value) dialog.value = 'share'
}
async function copyAddress() {
  try {
    await navigator.clipboard.writeText(shareAddress.value)
    clipboardNotice.value = '链接已复制。'
  } catch {
    clipboardNotice.value = '无法自动复制。请长按或选中文本后手动复制。'
  }
}
async function confirmSave() {
  if (await save()) { savedName.value = buildName.value; dialog.value = '' }
}
async function tryGuide(result) {
  if (await applyGuide(result)) dialog.value = ''
}
</script>

<template>
  <section class="board-studio" aria-labelledby="board-studio-title" data-testid="board-studio">
    <header class="studio-intro">
      <div>
        <p class="studio-kicker">SKATEHUB <span aria-hidden="true">/</span> BOARD STUDIO</p>
        <h1 id="board-studio-title">装板工作室</h1>
        <p class="studio-intro-copy">从示范板开始。想换哪里，就点哪里。</p>
      </div>
      <div class="studio-segment lg-glass" role="group" aria-label="搭配方式">
        <button type="button" :aria-pressed="dialog !== 'guide'" @click="openPicker">自己搭配</button>
        <button type="button" data-testid="studio-guide-open" :aria-pressed="dialog === 'guide'" :disabled="busy" @click="dialog = 'guide'">帮我搭配</button>
      </div>
    </header>

    <div class="studio-work">
      <section class="studio-visual" aria-label="滑板预览">
        <div class="studio-stage-grid" aria-hidden="true"></div>
        <div class="studio-stage-top">
          <span class="studio-stage-status" data-testid="studio-preview-status">{{ previewBadge }}</span>
          <span v-if="deckWidth" class="studio-measure">{{ deckWidth }}</span>
        </div>
        <div class="studio-stage-shell">
          <BoardStage :selection="selection" :view="view" :active-category="activeCategory" :interactive="render3D"
            @select="pickCategory" />
          <p v-if="!catalogSize" class="studio-stage-empty">工作台已清空，从任意配件开始。</p>
        </div>
        <div class="studio-stage-bottom">
          <div class="studio-segment studio-views lg-glass" role="group" aria-label="预览视角">
            <button v-for="option in viewOptions" :key="option.key" type="button"
              :aria-pressed="view === option.key" @click="setView(option.key)">{{ option.label }}</button>
          </div>
          <button class="studio-button studio-live-toggle" data-testid="studio-live-toggle" type="button"
            :aria-pressed="render3D" :aria-label="render3D ? '关闭实时 3D' : '开启实时 3D'" @click="render3D = !render3D">
            <AppIcon name="box" :size="15" />
            <span class="studio-live-full" aria-hidden="true">{{ render3D ? '关闭实时 3D' : '开启实时 3D' }}</span>
            <span class="studio-live-short" aria-hidden="true">3D</span>
          </button>
        </div>
      </section>

      <section v-if="!mobile" class="studio-selector" aria-labelledby="studio-picker-title">
        <header class="studio-selector-header">
          <h2 id="studio-picker-title" ref="pickerHeader" tabindex="-1">挑选配件</h2>
          <span>按部位切换</span>
        </header>
        <StudioSelectionPanel :slots="slots" :category="activeCategory" :selection="selection" :locked-categories="lockedCategories"
          :demo-candidates="demoCandidates" :demo="isDemo" :busy="busy"
          @select="setActiveCategory" @pick="setPart" @lock="toggleLock" @remove="removePart" />
      </section>
      <section v-else class="studio-selector studio-mobile-picker" aria-labelledby="studio-picker-title">
        <header class="studio-selector-header">
          <h2 id="studio-picker-title">挑选配件</h2>
          <button type="button" class="studio-button" aria-haspopup="dialog" data-testid="studio-picker-open" @click="openPicker">
            换配件 <AppIcon name="arrow-right" :size="15" />
          </button>
        </header>
        <StudioSlotStrip :slots="slots" :active="activeCategory" :selection="selection" :locked="lockedCategories" @select="pickCategory" />
        <p v-if="selection[activeCategory]" class="studio-mobile-current">{{ selection[activeCategory].label }}</p>
      </section>
    </div>

    <div class="studio-action-bar lg-glass">
      <div class="studio-action-summary">
        <strong>{{ isDemo ? '示范搭配' : '我的搭配' }} <span aria-hidden="true">·</span> {{ catalogSize }} 类配件</strong>
        <span>{{ coverageLabel }}</span>
      </div>
      <div class="studio-actions" aria-label="搭配操作">
        <button v-if="canUndo" class="studio-button" type="button" :disabled="busy" @click="undo">撤销</button>
        <button class="studio-button" type="button" :disabled="busy" @click="reset">还原</button>
        <button class="studio-button" type="button" :disabled="busy || !catalogSize" @click="dialog = 'channels'">渠道</button>
        <button v-if="isDemo" class="studio-button studio-primary" data-testid="studio-begin" type="button" :disabled="busy" @click="startDemo">用这套开始</button>
        <button v-else class="studio-button studio-primary" data-testid="studio-save" type="button" :disabled="busy || !catalogSize"
          @click="dialog = 'save'">{{ saving ? '正在保存…' : '保存搭配' }}</button>
      </div>
    </div>
    <div class="studio-tool-row">
      <button class="studio-text-button" type="button" :disabled="busy" @click="blank">从空白开始</button>
      <button class="studio-text-button" type="button" :disabled="busy || !catalogSize" @click="openShare">分享搭配</button>
      <RouterLink class="studio-text-button" :to="{ path: '/parts', query: { from: 'studio' } }" @click="beginBrowse">浏览配件库 <AppIcon name="arrow-right" :size="14" /></RouterLink>
      <RouterLink v-if="savedCurrent" class="studio-text-button" to="/profile/board-plans">前往我的方案 <AppIcon name="arrow-right" :size="14" /></RouterLink>
    </div>
    <p v-if="message" class="studio-live-message" role="status">{{ message }}</p>
    <p v-if="actionError" class="studio-live-message studio-error" role="alert">{{ actionError }}</p>
    <details v-if="evaluation" class="studio-checks">
      <summary>{{ validationStates[evaluation.validationState] || '查看核对结果' }}</summary>
      <p v-if="!evaluationChecks.length && !missingData.length">系统仅展示目前能够核对的结果。</p>
      <ul v-if="evaluationChecks.length">
        <li v-for="check in evaluationChecks" :key="check.state + ':' + check.explanation">
          {{ reasonLabel(check.explanation, evaluation.pricingMode === 'REFERENCE') }}
        </li>
      </ul>
      <ul v-if="missingData.length" aria-label="待确认项目"><li v-for="text in missingData" :key="text">{{ text }}</li></ul>
      <button class="studio-text-button" type="button" :disabled="busy || evaluationLoading" @click="retryEvaluation()">重新核对</button>
    </details>
    <button v-else-if="!isDemo && catalogSize && !evaluationLoading && actionError" type="button" class="studio-text-button"
      :disabled="busy" @click="retryEvaluation()">重新核对</button>
    <p class="studio-site-note">模型按现有规格示意。报价及库存以第三方渠道为准，本网站不交易。</p>

    <StudioDialog :open="Boolean(dialog)" :title="dialogTitles[dialog] || '装板工作室'" heading-id="studio-dialog-title" :data-testid="dialog ? 'studio-' + dialog + '-dialog' : undefined"
      :drawer="dialog === 'picker'" @close="dialog = ''">
      <StudioSelectionPanel v-if="dialog === 'picker'" :slots="slots" :category="activeCategory" :selection="selection"
        :locked-categories="lockedCategories" :demo-candidates="demoCandidates" :demo="isDemo" :busy="busy"
        @select="setActiveCategory" @pick="setPart" @lock="toggleLock" @remove="removePart" />
      <StudioGuideForm v-else-if="dialog === 'guide'" :demand="demand" :locked-names="lockedNames" :results="guidedResults"
        :state="guidedState" :error="guidedError" :loading="guidedLoading" :applying="opening"
        @recommend="requestGuide" @apply="tryGuide" />
      <div v-else-if="dialog === 'channels'" class="studio-channel-sheet">
        <p>这里只展示有资料依据的链接。规格资料不是购买链接；库存、销售单位和费用请在商家页面确认。</p>
        <ul class="studio-channel-parts">
          <li v-for="item in groupedChannels" :key="item.key">
            <span class="studio-channel-category">{{ item.label }}</span>
            <strong>{{ item.part.label }}</strong>
            <p v-if="!item.rows.length">暂无核实的购买渠道。</p>
            <ul v-else class="studio-channel-rows">
              <li v-for="(row, i) in item.rows" :key="row.kind + ':' + (row.href || i)" class="studio-channel-row">
                <a v-if="row.href" :href="row.href" target="_blank" rel="noopener noreferrer">
                  {{ row.label }}<AppIcon name="arrow-right" :size="14" /><span class="studio-sr">（在新标签页打开）</span>
                </a>
                <span v-else>{{ row.label }}</span>
                <span v-if="row.domain || row.price || row.packaging">{{ [row.domain, row.price, row.packaging].filter(Boolean).join(' · ') }}</span>
                <span v-if="row.checkedAt">核对时间：{{ row.checkedAt }}</span>
                <span v-if="row.note">{{ row.note }}</span>
              </li>
            </ul>
          </li>
        </ul>
      </div>
      <form v-else-if="dialog === 'save'" class="studio-save-dialog" @submit.prevent="confirmSave">
        <p>保存到「我的方案」，不会改写以前保存的记录。</p>
        <label for="studio-build-name">搭配名称</label>
        <input id="studio-build-name" v-model.trim="buildName" type="text" required maxlength="80" :disabled="busy" />
        <p v-if="actionError" role="alert" class="studio-error">{{ actionError }}</p>
        <button type="submit" class="studio-button studio-primary" data-testid="studio-save-confirm" :disabled="busy">{{ saving ? '正在保存…' : '保存到我的方案' }}</button>
      </form>
      <div v-else-if="dialog === 'share'" class="studio-share-sheet">
        <p>链接只包含所选配件，不包含你的名字、备注或账号资料。配件下架后可能无法载入该件。</p>
        <label for="studio-share-link">搭配链接</label>
        <input id="studio-share-link" type="url" :value="shareAddress" readonly @focus="$event.target.select()" />
        <button class="studio-button studio-primary" type="button" @click="copyAddress">复制链接</button>
        <p v-if="clipboardNotice" role="status">{{ clipboardNotice }}</p>
      </div>
    </StudioDialog>
  </section>
</template>

<style scoped>
.board-studio { --studio-radius: 20px; color: var(--lg-text); padding-block: 20px 12px; min-width: 0; }
.studio-intro { display: flex; justify-content: space-between; align-items: end; gap: 12px; margin-block-end: 18px; }
.studio-kicker { margin: 0; color: var(--lg-accent); font: 700 11px/1.4 ui-monospace, Consolas, monospace; letter-spacing: .13em; }
.studio-kicker span { opacity: .7; }
.studio-intro h1 { margin: 7px 0 4px; font-size: clamp(30px, 3.2vw, 42px); font-weight: 800; letter-spacing: -.045em; line-height: 1.12; }
.studio-intro-copy { margin: 0; font-size: 14px; color: var(--lg-muted); line-height: 1.55; }
.studio-segment { display: inline-flex; flex: none; align-items: center; padding: 3px; gap: 3px; border-radius: 13px; }
.studio-segment button {
  padding: 0 12px; min-width: 44px; min-height: 44px; border: 1px solid transparent; border-radius: 9px;
  background: transparent; color: var(--lg-text); font-size: 13px; white-space: nowrap;
}
.studio-segment button[aria-pressed="true"],.studio-segment button:not(:disabled):hover {
  color: var(--lg-accent); background: var(--lg-soft);
}
.studio-segment button[aria-pressed="true"] { font-weight: 680; }
.studio-work { --studio-work-height: clamp(480px, 62vh, 560px); display: grid; grid-template-columns: minmax(0, 1.48fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.studio-visual,.studio-selector { box-sizing: border-box; min-width: 0; height: var(--studio-work-height); border: 1px solid var(--lg-border); border-radius: var(--studio-radius); }
.studio-visual {
  display: flex; flex-direction: column; position: relative; isolation: isolate; overflow: hidden;
  background: radial-gradient(ellipse at 50% 44%, color-mix(in srgb, var(--lg-accent) 20%, var(--lg-tone)), var(--lg-tone) 65%, var(--lg-soft));
}
.studio-stage-grid {
  position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background-image: linear-gradient(90deg, var(--lg-input-border) 1px, transparent 1px), linear-gradient(var(--lg-input-border) 1px, transparent 1px);
  background-size: 31px 31px; opacity: .21;
  mask-image: radial-gradient(ellipse at 51% 45%, #000 4%, transparent 74%);
}
.studio-stage-top,.studio-stage-bottom { z-index: 3; display: flex; align-items: center; justify-content: space-between; gap: 5px 12px; padding: 14px 16px; }
.studio-stage-top { position: absolute; inset: 0 0 auto; pointer-events: none; }
.studio-stage-bottom { position: relative; align-items: center; flex-wrap: wrap; padding-top: 5px; }
.studio-live-short { display: none; }
.board-studio :deep(.studio-live-toggle[aria-pressed='true']) { color: var(--lg-accent); border-color: var(--lg-accent); }
.studio-stage-status {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px;
  color: var(--lg-accent); background: var(--lg-glass); border: 1px solid var(--lg-border);
  border-radius: 8px; font-size: 12px; font-weight: 650; line-height: 1.4;
}
.studio-stage-status::before { content: ''; width: 5px; height: 5px; flex: none; background: var(--lg-accent); border-radius: 50%; }
.studio-measure { color: var(--lg-muted); font-size: 11px; line-height: 1.4; }
.studio-measure { font-variant-numeric: tabular-nums; }
.studio-stage-shell { flex: 1 1 0; min-width: 0; min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
.studio-stage-shell > * { grid-area: 1 / 1; }
.studio-stage-empty {
  z-index: 3; justify-self: center; align-self: center; margin: 0; padding: 6px 10px;
  text-align: center; color: var(--lg-muted); background: var(--lg-glass); border-radius: 9px; pointer-events: none;
}
.studio-selector { display: flex; flex-direction: column; overflow: hidden; padding: 15px 17px; background: var(--lg-surface); }
.studio-selector > :deep(.studio-selection-panel) { flex: 1; min-height: 0; }
.studio-selector :deep(.studio-selector-scroller) { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 2px 4px 4px 1px; }
.studio-selector-header { display: flex; flex: none; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 5px; min-height: 44px; }
.studio-selector-header h2 { margin: 0; font-size: 22px; letter-spacing: -.025em; line-height: 1.25; }
.studio-selector-header h2:focus-visible { outline: 2px solid var(--lg-focus); outline-offset: 4px; }
.studio-selector-header > span,.studio-mobile-current { color: var(--lg-muted); font-size: 13px; }
.studio-mobile-current { margin: 8px 0 0; line-height: 1.35; overflow-wrap: anywhere; }
.board-studio :deep(.studio-button) {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  min-width: 44px; min-height: 44px; padding: 6px 10px; border: 1px solid var(--lg-border);
  border-radius: 11px; background: var(--lg-surface); color: var(--lg-text);
  font-size: 13px; font-weight: 620; line-height: 1.3; white-space: nowrap;
}
.board-studio :deep(.studio-button:not(:disabled):hover) { color: var(--lg-accent); border-color: var(--lg-accent); }
.board-studio :deep(.studio-primary),.board-studio :deep(.studio-primary:not(:disabled):hover) {
  background: var(--lg-primary); color: var(--lg-on-primary); border-color: var(--lg-primary-border, var(--lg-accent));
}
.board-studio :deep(.studio-primary:not(:disabled):hover) { background: var(--lg-primary-hover, var(--lg-primary)); }
.board-studio :deep(button:disabled) { opacity: .56; cursor: not-allowed; }
.studio-action-bar { display: flex; justify-content: space-between; align-items: center; gap: 7px 14px; flex-wrap: wrap; min-height: 64px; padding: 9px 13px; margin-top: 13px; border-radius: 15px; }
.studio-action-summary { min-width: 0; display: flex; align-items: baseline; gap: 3px 10px; flex-wrap: wrap; }
.studio-action-summary strong { font-size: 14px; line-height: 1.2; }
.studio-action-summary > span { color: var(--lg-muted); font-size: 12px; line-height: 1.35; }
.studio-actions,.studio-tool-row { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; }
.studio-tool-row { margin-block-start: 4px; gap: 0 13px; }
.studio-text-button {
  display: inline-flex; align-items: center; justify-content: start; gap: 4px; min-height: 44px;
  margin: 0; padding: 2px 3px; background: transparent; border: 0;
  color: var(--lg-accent); font-size: 13px; text-decoration: none; text-underline-offset: 3px;
}
.studio-text-button:not(:disabled):hover { text-decoration: underline; }
.studio-live-message,.studio-site-note { margin: 3px 1px 0; color: var(--lg-muted); font-size: 13px; line-height: 1.5; }
.studio-live-message:not(.studio-error) { color: var(--lg-accent); }
.studio-error { color: var(--lg-text); border-inline-start: 3px solid var(--lg-accent); padding-inline-start: 8px; }
.studio-checks { margin: 7px 0; padding: 4px 12px; border-radius: 12px; border: 1px solid var(--lg-border); background: var(--lg-surface); font-size: 13px; }
.studio-checks summary { display: list-item; cursor: pointer; padding-block: 11px; font-weight: 680; }
.studio-checks ul { margin: 4px 0; padding-inline-start: 18px; }
.studio-site-note { margin-top: 7px; }
.studio-channel-sheet p,.studio-save-dialog p,.studio-share-sheet p { margin: 0; color: var(--lg-muted); font-size: 14px; line-height: 1.55; }
.studio-channel-parts,.studio-channel-rows { display: grid; padding: 0; list-style: none; margin: 8px 0 0; }
.studio-channel-parts > li { padding: 9px 0; border-bottom: 1px solid var(--lg-border); overflow-wrap: anywhere; }
.studio-channel-parts strong { display: block; }
.studio-channel-category,.studio-channel-parts p,.studio-channel-row > span:not(:first-child) { color: var(--lg-muted); font-size: 12px; }
.studio-channel-row { display: grid; gap: 1px; font-size: 14px; }
.studio-channel-row a { display: inline-flex; align-items: center; gap: 4px; width: fit-content; min-height: 44px; color: var(--lg-accent); text-decoration: underline; text-underline-offset: 3px; }
.studio-channel-row svg { flex: none; }
.studio-save-dialog,.studio-share-sheet { display: grid; gap: 8px; }
.studio-save-dialog label,.studio-share-sheet label { font-size: 13px; font-weight: 650; }
.studio-save-dialog input,.studio-share-sheet input {
  width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; border: 1px solid var(--lg-input-border);
  border-radius: 10px; background: var(--lg-surface); color: var(--lg-text); font-size: 16px;
}
.studio-save-dialog > button,.studio-share-sheet > button { justify-self: start; margin-top: 2px; }
.studio-sr { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; white-space: nowrap; }

@media (max-width: 980px) {
  .studio-action-bar { position: sticky; bottom: calc(66px + env(safe-area-inset-bottom, 0px)); z-index: 5; }
}
@media (max-width: 860px) {
  .board-studio { --studio-radius: 16px; padding-block: 9px 6px; }
  .studio-intro { align-items: start; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
  .studio-intro h1 { font-size: clamp(27px, 7vw, 34px); }
  .studio-intro-copy { font-size: 13px; }
  .studio-kicker { font-size: 10px; }
  .studio-work { grid-template-columns: minmax(0, 1fr); gap: 9px; }
  .studio-visual, .studio-selector { height: auto; }
  .studio-stage-shell { flex: 0 0 auto; height: clamp(238px, 32vh, 350px); height: clamp(238px, 32dvh, 350px); }
  .studio-stage-top,.studio-stage-bottom { padding: 8px 9px; gap: 4px; }
  .studio-stage-bottom { padding-top: 4px; }
  .studio-segment button { padding-inline: 7px; font-size: 12px; }
  .studio-selector { padding: 8px 12px 12px; }
  .studio-selector-header { margin-bottom: 1px; }
  .studio-selector-header h2 { font-size: 18px; }
  .studio-action-bar { padding: 7px 9px; gap: 6px; min-height: 56px; }
  .studio-action-summary { display: grid; gap: 0; }
  .board-studio :deep(.studio-button) { padding-inline: 7px; }
}
@media (max-width: 415px) {
  .studio-intro { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 4px; }
  .studio-intro > div:first-child { display: contents; }
  .studio-intro .studio-kicker { grid-column: 1; grid-row: 1; align-self: end; }
  .studio-intro h1 { grid-column: 1; grid-row: 2; margin: 0; }
  .studio-intro-copy { grid-column: 1 / -1; grid-row: 3; }
  .studio-intro .studio-segment { grid-column: 2; grid-row: 1 / 3; align-self: center; }
  .studio-action-summary { flex-basis: 100%; grid-template-columns: auto 1fr; align-items: baseline; gap: 6px; }
  .studio-action-bar { align-items: stretch; }
  .studio-actions { width: 100%; }
  .studio-actions .studio-primary { margin-inline-start: auto; }
}
@media (max-width: 365px) {
  .studio-kicker { font-size: 9px; letter-spacing: .065em; }
  .studio-live-full { display: none; }
  .studio-live-short { display: inline; }
  .studio-action-bar { position: relative; bottom: auto; }
}
</style>
