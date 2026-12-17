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
import { studioChannels, studioPartName } from '../studio/catalog'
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
const dialogTitles = { picker: '挑选配件', guide: '帮我搭配', channels: '配件与渠道', options: '搭配选项', checks: '适配详情', save: '保存搭配', share: '分享搭配' }
const dialog = ref('')
const queryMedia = typeof window !== 'undefined' ? window.matchMedia('(max-width: 860px)') : null
const mobile = ref(Boolean(queryMedia?.matches))
const render3D = ref(false)
const previewUnavailable = ref(false)
const stage = ref(null)
const savedName = ref('')
const shareAddress = ref('')
const clipboardNotice = ref('')
const pickerHeader = ref(null)
const catalogSize = computed(() => Object.keys(selection.value).length)
const isDemo = computed(() => status.value === 'demo')
const busy = computed(() => Boolean(opening.value || saving.value))
const savedCurrent = computed(() => Boolean(savedPlan.value && savedName.value === buildName.value))
const previewBadge = computed(() => opening.value ? '载入中…' : isDemo.value ? '示范板'
  : savedCurrent.value ? '已保存' : '我的草稿')
const lockedNames = computed(() => slots.filter(slot => lockedCategories.value.has(slot.key))
  .map(slot => studioPartName(selection.value[slot.key]) || slot.label))
const deckWidth = computed(() => {
  const raw = selection.value.DECK?.specs?.widthInch
  const width = Number(raw?.value ?? raw)
  return width > 0 && width < 30 ? '板宽 ' + width + '″' : ''
})
const briefParts = computed(() => slots.filter(slot => selection.value[slot.key])
  .map(slot => ({ ...slot, part: selection.value[slot.key] })))
const groupedChannels = computed(() => briefParts.value.map(item => ({
  ...item, rows: studioChannels(item.part).map(row => ({ ...row, href: safeSource(row.href) }))
})))
const coverageLabel = computed(() => {
  const data = evaluation.value
  if (!data || isDemo.value || evaluationLoading.value) return ''
  if (data.priceComplete === true && Number.isSafeInteger(data.totalCents)) return priceLabel(data) + ' ' + money(data.totalCents)
  if (Number.isSafeInteger(data.knownSubtotalCents) && data.items?.some(item => Number.isSafeInteger(item.lineTotalCents))) {
    return priceLabel(data) + ' ' + money(data.knownSubtotalCents)
  }
  return ''
})
const validationStates = {
  VERIFIED: '适配详情', REFERENCE_ESTIMATE: '适配详情',
  INCOMPATIBLE: '配件冲突，查看详情', INSUFFICIENT_DATA: '查看适配'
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
function togglePreview() {
  if (previewUnavailable.value) {
    previewUnavailable.value = false
    stage.value?.retry()
  } else render3D.value = !render3D.value
}
function blank() {
  dialog.value = ''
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
      <h1 id="board-studio-title">装板工作室</h1>
      <div class="studio-utilities">
        <RouterLink class="studio-text-button studio-browse" aria-label="浏览配件库" :to="{ path: '/parts', query: { from: 'studio' } }" @click="beginBrowse">配件库 <AppIcon name="arrow-right" :size="14" /></RouterLink>
        <button type="button" class="studio-button studio-guide" data-testid="studio-guide-open" aria-haspopup="dialog" :disabled="busy" @click="dialog = 'guide'">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M10 4Q11 13 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 4ZM19 1Q19.5 5 23 5Q19.5 5.5 19 9Q18.5 5.5 15 5Q18.5 5 19 1Z"/></svg>
          帮我搭配
        </button>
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
          <BoardStage ref="stage" :selection="selection" :view="view" :active-category="activeCategory" :interactive="render3D"
            @available="previewUnavailable = !$event" @select="pickCategory" />
        </div>
        <div class="studio-stage-bottom">
          <div class="studio-segment studio-views lg-glass" role="group" aria-label="预览视角">
            <button v-for="option in viewOptions" :key="option.key" type="button"
              :aria-pressed="view === option.key" @click="setView(option.key)">{{ option.label }}</button>
          </div>
          <button class="studio-button studio-live-toggle" data-testid="studio-live-toggle" type="button"
            :aria-pressed="render3D && !previewUnavailable" :aria-label="previewUnavailable ? '重试 3D' : render3D ? '关闭实时 3D' : '开启实时 3D'" @click="togglePreview">
            <AppIcon :name="previewUnavailable ? 'refresh' : 'box'" :size="16" />
            {{ previewUnavailable ? '重试' : '' }}3D
          </button>
        </div>
      </section>

      <section v-if="!mobile" class="studio-selector" aria-labelledby="studio-picker-title">
        <h2 id="studio-picker-title" class="studio-sr" ref="pickerHeader" tabindex="-1">挑选配件</h2>
        <StudioSelectionPanel :slots="slots" :category="activeCategory" :selection="selection" :locked-categories="lockedCategories"
          :demo-candidates="demoCandidates" :demo="isDemo" :busy="busy"
          @select="setActiveCategory" @pick="setPart" @lock="toggleLock" @remove="removePart" />
      </section>
      <section v-else class="studio-selector studio-mobile-picker" aria-labelledby="studio-picker-title">
        <h2 id="studio-picker-title" class="studio-sr">挑选配件</h2>
        <StudioSlotStrip :slots="slots" :active="activeCategory" :selection="selection" :locked="lockedCategories" @select="pickCategory" />
        <button type="button" class="studio-mobile-current" aria-haspopup="dialog" data-testid="studio-picker-open" @click="openPicker">
          <strong v-if="selection[activeCategory]">{{ studioPartName(selection[activeCategory]) }}</strong>
          <strong v-else>{{ studioLabels[activeCategory] }}</strong>
          <span>换配件 <AppIcon name="arrow-right" :size="16" /></span>
        </button>
      </section>
    </div>

    <div class="studio-action-bar">
      <div class="studio-action-summary">
        <button class="studio-text-button" type="button" :disabled="busy || !catalogSize" aria-haspopup="dialog" @click="dialog = 'channels'">
          <AppIcon name="posts" :size="17" /> 配件与渠道
        </button>
        <span v-if="coverageLabel">{{ coverageLabel }}</span>
        <button v-if="evaluation" class="studio-text-button" type="button"
          :class="{ 'studio-error': evaluation.validationState === 'INCOMPATIBLE' }" aria-haspopup="dialog" @click="dialog = 'checks'">
          {{ validationStates[evaluation.validationState] || '查看适配' }}
        </button>
        <RouterLink v-if="savedCurrent" class="studio-text-button" aria-label="前往我的方案" to="/profile/board-plans">我的方案</RouterLink>
      </div>
      <div class="studio-actions" role="group" aria-label="搭配操作">
        <button v-if="canUndo" class="studio-icon" type="button" title="撤销" aria-label="撤销" :disabled="busy" @click="undo">
          <svg width="19" height="19" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4 3 10l6 6M3 10h11a7 7 0 0 1 7 7v2"/></svg>
        </button>
        <button class="studio-icon" type="button" title="分享搭配" aria-label="分享搭配" aria-haspopup="dialog" :disabled="busy || !catalogSize" @click="openShare"><AppIcon name="share" :size="18" /></button>
        <button class="studio-icon" type="button" title="更多选项" aria-label="更多搭配选项" aria-haspopup="dialog" :disabled="busy" @click="dialog = 'options'"><AppIcon name="more" :size="20" /></button>
        <button v-if="isDemo" class="studio-button studio-primary" data-testid="studio-begin" type="button" :disabled="busy" @click="startDemo">用这套开始</button>
        <button v-else class="studio-button studio-primary" data-testid="studio-save" type="button" :disabled="busy || !catalogSize"
          @click="dialog = 'save'">{{ saving ? '正在保存…' : '保存搭配' }}</button>
      </div>
    </div>
    <p v-if="message" :class="message.startsWith('未载入') ? 'studio-live-message' : 'studio-sr'" role="status">{{ message }}</p>
    <p v-if="actionError && !dialog" class="studio-live-message studio-error" role="alert">
      {{ actionError }}
      <button v-if="!isDemo && catalogSize && !evaluation && !evaluationLoading" type="button" class="studio-text-button"
        :disabled="busy" @click="retryEvaluation()">重试</button>
    </p>

    <StudioDialog :open="Boolean(dialog)" :title="dialogTitles[dialog] || '装板工作室'" heading-id="studio-dialog-title" :data-testid="dialog ? 'studio-' + dialog + '-dialog' : undefined"
      :drawer="dialog === 'picker'" @close="dialog = ''">
      <StudioSelectionPanel v-if="dialog === 'picker'" :slots="slots" :category="activeCategory" :selection="selection"
        :locked-categories="lockedCategories" :demo-candidates="demoCandidates" :demo="isDemo" :busy="busy"
        @select="setActiveCategory" @pick="setPart" @lock="toggleLock" @remove="removePart" />
      <StudioGuideForm v-else-if="dialog === 'guide'" :demand="demand" :locked-names="lockedNames" :results="guidedResults"
        :state="guidedState" :error="guidedError" :loading="guidedLoading" :applying="opening"
        @recommend="requestGuide" @apply="tryGuide" />
      <div v-else-if="dialog === 'options'" class="studio-option-list">
        <button type="button" class="studio-text-button" :disabled="busy" @click="dialog = ''; reset()"><AppIcon name="refresh" />还原示范板</button>
        <button type="button" class="studio-text-button" :disabled="busy" @click="blank"><AppIcon name="plus" />从空白开始</button>
      </div>
      <div v-else-if="dialog === 'checks' && evaluation" class="studio-checks">
        <p v-if="!evaluationChecks.length && !missingData.length">暂无更多适配信息</p>
        <ul v-if="evaluationChecks.length">
          <li v-for="check in evaluationChecks" :key="check.state + ':' + check.explanation">
            {{ reasonLabel(check.explanation, evaluation.pricingMode === 'REFERENCE') }}
          </li>
        </ul>
        <ul v-if="missingData.length" aria-label="待确认项目"><li v-for="text in missingData" :key="text">{{ text }}</li></ul>
        <button class="studio-text-button" type="button" :disabled="busy || evaluationLoading" @click="dialog = ''; retryEvaluation()">重新检查</button>
      </div>
      <div v-else-if="dialog === 'channels'" class="studio-channel-sheet">
        <ul class="studio-channel-parts">
          <li v-for="item in groupedChannels" :key="item.key">
            <span class="studio-channel-category">{{ item.label }}</span>
            <strong>{{ studioPartName(item.part) }}</strong>
            <p v-if="!item.rows.length">暂无购买渠道</p>
            <ul v-else class="studio-channel-rows">
              <li v-for="(row, i) in item.rows" :key="row.kind + ':' + (row.href || i)" class="studio-channel-row">
                <a v-if="row.href" :href="row.href" target="_blank" rel="noopener noreferrer">
                  {{ row.label }}<AppIcon name="arrow-right" :size="14" /><span class="studio-sr">（在新标签页打开）</span>
                </a>
                <span v-else>{{ row.label }}</span>
                <span v-if="row.domain || row.price || row.packaging">{{ [row.domain, row.price, row.packaging].filter(Boolean).join(' · ') }}</span>
                <span v-if="row.checkedAt">{{ row.checkedAt }}</span>
                <span v-if="row.note">{{ row.note }}</span>
              </li>
            </ul>
          </li>
        </ul>
      </div>
      <form v-else-if="dialog === 'save'" class="studio-save-dialog" @submit.prevent="confirmSave">
        <label for="studio-build-name">搭配名称</label>
        <input id="studio-build-name" v-model.trim="buildName" type="text" required maxlength="80" :disabled="busy" />
        <p v-if="actionError" role="alert" class="studio-error">{{ actionError }}</p>
        <button type="submit" class="studio-button studio-primary" data-testid="studio-save-confirm" :disabled="busy">{{ saving ? '正在保存…' : '保存到我的方案' }}</button>
      </form>
      <div v-else-if="dialog === 'share'" class="studio-share-sheet">
        <label for="studio-share-link">搭配链接</label>
        <input id="studio-share-link" type="url" :value="shareAddress" readonly @focus="$event.target.select()" />
        <button class="studio-button studio-primary" type="button" @click="copyAddress">复制链接</button>
        <p v-if="clipboardNotice" role="status">{{ clipboardNotice }}</p>
      </div>
    </StudioDialog>
  </section>
</template>

<style scoped>
.board-studio { --studio-radius: 22px; color: var(--lg-text); padding-block: 16px; min-width: 0; }
.studio-intro,.studio-utilities,.studio-actions,.studio-action-bar,.studio-action-summary { display: flex; align-items: center; }
.studio-intro { justify-content: space-between; gap: 8px; margin-block-end: 18px; }
.studio-intro h1 { margin: 0; font-size: clamp(25px, 2.4vw, 34px); font-weight: 730; letter-spacing: -.04em; line-height: 1.2; }
.studio-utilities { gap: 18px; }
.studio-segment { display: inline-flex; flex: none; align-items: center; padding: 3px; gap: 3px; border-radius: 13px; }
.studio-segment button {
  padding: 0 12px; min-width: 44px; min-height: 44px; border: 1px solid transparent; border-radius: 9px;
  background: transparent; color: var(--lg-text); font-size: 13px; white-space: nowrap;
}
.studio-segment button[aria-pressed="true"],.studio-segment button:not(:disabled):hover {
  color: var(--lg-accent); background: var(--lg-soft);
}
.studio-segment button[aria-pressed="true"] { font-weight: 680; }
.studio-work { --studio-work-height: clamp(480px, 62vh, 560px); display: grid; grid-template-columns: minmax(0, 1.75fr) minmax(364px, 1fr); gap: clamp(18px, 2vw, 30px); align-items: start; }
.studio-visual,.studio-selector { box-sizing: border-box; min-width: 0; height: var(--studio-work-height); border-radius: var(--studio-radius); }
.studio-visual {
  display: flex; flex-direction: column; position: relative; isolation: isolate; overflow: hidden;
  background: radial-gradient(ellipse at 50% 44%, color-mix(in srgb, var(--lg-accent) 20%, var(--lg-tone)), var(--lg-tone) 65%, var(--lg-soft));
}
.studio-stage-grid {
  position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background-image: linear-gradient(90deg, var(--lg-input-border) 1px, transparent 1px), linear-gradient(var(--lg-input-border) 1px, transparent 1px);
  background-size: 38px 38px; opacity: .11;
  mask-image: radial-gradient(ellipse at 51% 45%, #000 4%, transparent 74%);
}
.studio-stage-top,.studio-stage-bottom { z-index: 3; display: flex; align-items: center; justify-content: space-between; gap: 5px 12px; padding: 14px 16px; }
.studio-stage-top { position: absolute; inset: 0 0 auto; pointer-events: none; }
.studio-stage-bottom { position: relative; align-items: center; flex-wrap: wrap; padding-top: 5px; }
.board-studio :deep(.studio-live-toggle[aria-pressed='true']) { color: var(--lg-accent); border-color: var(--lg-accent); }
.studio-stage-status,.studio-measure { color: var(--lg-muted); font-size: 13px; font-weight: 550; line-height: 1.5; }
.studio-measure { font-variant-numeric: tabular-nums; }
.studio-stage-shell { flex: 1 1 0; min-width: 0; min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
.studio-stage-shell > * { grid-area: 1 / 1; }
.studio-selector { display: flex; flex-direction: column; overflow: hidden; border-radius: 0; }
.studio-selector > :deep(.studio-selection-panel) { flex: 1; min-height: 0; }
.studio-selector :deep(.studio-selector-scroller) { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 2px 4px 4px 1px; }
.studio-mobile-current {
  width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; text-align: left;
  padding: 9px 4px; border: 0; background: transparent; color: var(--lg-text); min-height: 54px; font-size: 14px;
}
.studio-mobile-current strong { min-width: 0; overflow-wrap: anywhere; line-height: 1.4; }
.studio-mobile-current span { display: inline-flex; align-items: center; gap: 4px; color: var(--lg-accent); flex: none; }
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
.studio-action-bar { justify-content: space-between; flex-wrap: wrap; gap: 0 12px; margin-top: 16px; }
.studio-action-summary { gap: 0 14px; min-width: 0; flex-wrap: wrap; }
.studio-action-summary > span { color: var(--lg-muted); font-size: 13px; }
.studio-actions { margin-inline-start: auto; }
.studio-actions .studio-primary { margin-inline-start: 6px; padding-inline: 20px; }
.studio-icon { display: grid; place-items: center; inline-size: 44px; block-size: 44px; padding: 0; color: var(--lg-muted); border: 0; background: transparent; border-radius: 50%; }
.studio-icon:hover { color: var(--lg-text); background: var(--lg-soft); }
.studio-option-list { display: grid; gap: 6px; }
.studio-option-list .studio-text-button { padding-inline: 10px; gap: 10px; color: var(--lg-text); font-size: 15px; border-radius: 10px; }
.studio-option-list .studio-text-button:hover { background: var(--lg-soft); }
.studio-text-button {
  display: inline-flex; align-items: center; justify-content: start; gap: 4px; min-height: 44px;
  margin: 0; padding: 2px 3px; background: transparent; border: 0;
  color: var(--lg-accent); font-size: 13px; text-decoration: none; text-underline-offset: 3px;
}
.studio-text-button:not(:disabled):hover { text-decoration: underline; }
.studio-live-message { margin: 3px 1px 0; color: var(--lg-muted); font-size: 13px; line-height: 1.5; }
.studio-live-message:not(.studio-error) { color: var(--lg-accent); }
.studio-error { color: var(--lg-text); border-inline-start: 3px solid var(--lg-accent); padding-inline-start: 8px; }
.studio-checks { font-size: 14px; line-height: 1.65; }
.studio-checks ul { margin: 4px 0; padding-inline-start: 18px; }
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

@media (max-width: 860px) {
  .board-studio { --studio-radius: 18px; padding-block: 9px 6px; }
  .studio-intro { margin-bottom: 12px; }
  .studio-intro h1 { font-size: clamp(21px, 5.8vw, 27px); }
  .studio-utilities { gap: 9px; }
  .studio-work { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .studio-visual,.studio-selector { height: auto; }
  .studio-stage-shell { flex: 0 0 auto; height: clamp(226px, 38vh, 375px); height: clamp(226px, 38dvh, 375px); }
  .studio-stage-top,.studio-stage-bottom { padding: 10px 12px; gap: 4px; }
  .studio-stage-bottom { padding-top: 0; }
  .studio-measure,.studio-stage-status { font-size: 12px; }
  .studio-segment button { padding-inline: 6px; font-size: 12px; }
  .studio-action-bar { margin-top: 8px; gap: 0 6px; }
  .studio-action-summary { gap: 0 8px; }
  .board-studio :deep(.studio-button) { padding-inline: 9px; }
}
@media (max-width: 365px) {
  .studio-utilities { gap: 5px; }
  .studio-browse svg,.studio-guide svg { display: none; }
  .studio-stage-bottom { padding-inline: 7px; }
  .studio-segment { gap: 0; }
  .studio-actions .studio-primary { margin-inline-start: 2px; }
}
</style>
