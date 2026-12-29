<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import BoardStage from '../components/studio/BoardStage.vue'
import StudioDialog from '../components/studio/StudioDialog.vue'
import StudioGuideForm from '../components/studio/StudioGuideForm.vue'
import StudioSelectionPanel from '../components/studio/StudioSelectionPanel.vue'
import { money, priceLabel, reasonLabel, safeSource } from '../board/state'
import { checkGroups } from '../board/presentation'
import { studioChannels, studioPartName } from '../studio/catalog'
import { categories, studioLabels } from '../studio/studioDemo'
import { useBoardStudio } from '../studio/useBoardStudio'

const {
  selection, view, activeCategory, lockedCategories, canUndo, buildName, status,
  message, actionError, evaluation, evaluationLoading, guidedState, guidedResults, guidedMeta, guidedLoading,
  guidedError, opening, saving, savedPlan, demand, demoCandidates,
  setPart, removePart, setView, setActiveCategory, toggleLock, undo, reset,
  startDemo, startBlank, save, share, openInAssistant, retryEvaluation, requestGuide, applyGuide, beginBrowse
} = useBoardStudio()

const viewOptions = [
  { key: 'assembled', label: '整板' }, { key: 'top', label: '俯视' },
  { key: 'exploded', label: '拆解' }, { key: 'side', label: '侧面' }
]
const slots = categories.map(key => ({ key, label: studioLabels[key] }))
const dialogTitles = { guide: '帮我搭配', channels: '配件与渠道', options: '搭配选项', checks: '适配详情', save: '保存搭配', share: '分享搭配' }
const dialog = ref('')
const editor = ref(false)
const editorButton = ref(null)
const queryMedia = typeof window !== 'undefined' ? window.matchMedia('(max-width: 860px)') : null
const mobile = ref(Boolean(queryMedia?.matches))
const render3D = ref(false)
const previewUnavailable = ref(false)
const stage = ref(null)
const savedName = ref('')
const shareAddress = ref('')
const clipboardNotice = ref('')
const catalogSize = computed(() => Object.keys(selection.value).length)
const isDemo = computed(() => status.value === 'demo')
const busy = computed(() => Boolean(opening.value || saving.value))
const savedCurrent = computed(() => Boolean(savedPlan.value && savedName.value === buildName.value))
const previewBadge = computed(() => opening.value ? '载入中…' : isDemo.value ? '示范板'
  : savedCurrent.value ? '已保存' : '我的草稿')
const lockedNames = computed(() => slots.filter(slot => lockedCategories.value.has(slot.key))
  .map(slot => studioPartName(selection.value[slot.key]) || slot.label))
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

function updateMedia() { mobile.value = Boolean(queryMedia?.matches) }
function closePicker() {
  editor.value = false
  nextTick(() => editorButton.value?.focus({ preventScroll: true }))
}
function editorEscape(event) {
  if (event.key !== 'Escape' || event.defaultPrevented || mobile.value || !editor.value || dialog.value ||
      document.querySelector('dialog:modal')) return
  event.preventDefault()
  closePicker()
}
onMounted(() => {
  queryMedia?.addEventListener?.('change', updateMedia)
  document.addEventListener('keydown', editorEscape)
})
onBeforeUnmount(() => {
  queryMedia?.removeEventListener?.('change', updateMedia)
  document.removeEventListener('keydown', editorEscape)
})
function pickCategory(category) {
  setActiveCategory(category)
  editor.value = true
}
function openPicker() { if (editor.value) closePicker(); else editor.value = true }
function openSave() {
  if (isDemo.value) startDemo()
  dialog.value = 'save'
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
  editor.value = true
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
      <span class="studio-sr" role="status" data-testid="studio-preview-status">{{ previewBadge }}</span>
    </header>

    <div class="studio-work" :class="{ 'is-editing': editor }">
      <section class="studio-visual" aria-label="滑板预览">
        <div class="studio-stage-shell">
          <BoardStage ref="stage" :selection="selection" :view="view" :active-category="activeCategory" :interactive="render3D"
            :picking="editor" @available="previewUnavailable = !$event" @select="pickCategory" />
        </div>
      </section>
      <StudioDialog :open="editor" title="挑选配件" heading-id="studio-picker-title" id="studio-picker-drawer" data-testid="studio-picker-dialog"
        :panel="!mobile" :drawer="mobile" @close="closePicker">
        <div class="studio-edit-tools">
          <button type="button" class="studio-text-button" data-testid="studio-guide-open" aria-haspopup="dialog" :disabled="busy" @click="dialog = 'guide'">
            帮我搭配
          </button>
          <RouterLink class="studio-text-button" aria-label="浏览配件库" :to="{ path: '/parts', query: { from: 'studio' } }" @click="beginBrowse">配件库 <AppIcon name="arrow-right" :size="14" /></RouterLink>
          <button v-if="canUndo" class="studio-icon studio-editor-undo" type="button" title="撤销" aria-label="撤销" :disabled="busy" @click="undo">
            <svg width="19" height="19" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4 3 10l6 6M3 10h11a7 7 0 0 1 7 7v2"/></svg>
          </button>
          <button class="studio-icon studio-edit-more" type="button" title="更多搭配选项" aria-label="更多搭配选项" aria-haspopup="dialog" :disabled="busy" @click="dialog = 'options'"><AppIcon name="more" :size="20" /></button>
        </div>
        <p v-if="actionError && !dialog" class="studio-live-message studio-error" role="alert">
          {{ actionError }}
          <button v-if="!isDemo && catalogSize && !evaluation && !evaluationLoading" type="button" class="studio-text-button"
            :disabled="busy" @click="retryEvaluation()">重试</button>
        </p>
        <StudioSelectionPanel :slots="slots" :category="activeCategory" :selection="selection"
          :locked-categories="lockedCategories" :demo-candidates="demoCandidates" :demo="isDemo" :busy="busy"
          @select="setActiveCategory" @pick="setPart" @lock="toggleLock" @remove="removePart" />
        <template #footer>
          <div class="studio-edit-actions">
            <button class="studio-text-button" type="button" :disabled="busy || !catalogSize" aria-haspopup="dialog" @click="dialog = 'channels'">
              配件与渠道
            </button>
            <button v-if="evaluation?.validationState === 'INCOMPATIBLE'" class="studio-text-button studio-error" type="button"
              aria-haspopup="dialog" @click="dialog = 'checks'">查看冲突</button>
            <button class="studio-button studio-primary" data-testid="studio-save" type="button" :disabled="busy || !catalogSize"
              @click="openSave">{{ saving ? '正在保存…' : '保存搭配' }}</button>
          </div>
        </template>
      </StudioDialog>
    </div>

    <div class="studio-toolbar">
      <div class="studio-preview-controls">
        <div class="studio-view-control">
          <select aria-label="预览视角" :value="view" @change="setView($event.target.value)">
            <option v-for="option in viewOptions" :key="option.key" :value="option.key">{{ option.label }}</option>
          </select>
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
        <button class="studio-button studio-live-toggle" data-testid="studio-live-toggle" type="button"
          :aria-pressed="render3D && !previewUnavailable" :aria-label="previewUnavailable ? '重试 3D' : render3D ? '关闭实时 3D' : '开启实时 3D'" @click="togglePreview">
          <AppIcon :name="previewUnavailable ? 'refresh' : 'box'" :size="16" />
          {{ previewUnavailable ? '重试 3D' : '3D' }}
        </button>
      </div>
      <button ref="editorButton" class="studio-button studio-primary studio-open" data-testid="studio-picker-open" type="button"
        aria-haspopup="dialog" aria-controls="studio-picker-drawer" :aria-expanded="editor" :disabled="busy" @click="openPicker">
        {{ editor ? '看整板' : isDemo ? '开始装板' : '换配件' }} <AppIcon :name="editor ? 'check' : 'arrow-right'" :size="16" />
      </button>
    </div>

    <p v-if="message" :class="message.startsWith('未载入') ? 'studio-live-message' : 'studio-sr'" role="status">{{ message }}</p>
    <StudioDialog :open="Boolean(dialog)" :title="dialogTitles[dialog] || '装板工作室'" heading-id="studio-dialog-title" :data-testid="dialog ? 'studio-' + dialog + '-dialog' : undefined"
      @close="dialog = ''">
      <StudioGuideForm v-if="dialog === 'guide'" :demand="demand" :locked-names="lockedNames" :results="guidedResults"
        :meta="guidedMeta" :state="guidedState" :error="guidedError" :loading="guidedLoading" :applying="opening"
        @recommend="requestGuide" @apply="tryGuide" />
      <div v-else-if="dialog === 'options'" class="studio-option-list">
        <button type="button" class="studio-text-button" data-testid="studio-to-assistant" :disabled="busy || !catalogSize" @click="dialog = ''; openInAssistant()"><AppIcon name="search" />在选板助手核价与保存</button>
        <button type="button" class="studio-text-button" :disabled="busy || !catalogSize" @click="openShare"><AppIcon name="share" />分享搭配</button>
        <button v-if="evaluation" type="button" class="studio-text-button" :disabled="busy" @click="dialog = 'checks'">
          <AppIcon name="check" />{{ validationStates[evaluation.validationState] || '查看适配' }}
        </button>
        <RouterLink v-if="savedCurrent" class="studio-text-button" aria-label="前往我的方案" to="/profile/board-plans"><AppIcon name="collect" />我的方案</RouterLink>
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
        <p v-if="coverageLabel">{{ coverageLabel }}</p>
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
.board-studio { --studio-radius: 26px; color: var(--lg-text); padding-block: 15px 22px; min-width: 0; }
.studio-intro { margin-block-end: 14px; }
.studio-intro h1 { margin: 0; font-size: clamp(24px, 2.1vw, 30px); font-weight: 720; letter-spacing: -.045em; line-height: 1.2; }
.studio-work { position: relative; --studio-editor-width: clamp(342px, 35%, 435px); }
.studio-visual {
  position: relative; isolation: isolate; overflow: hidden;
  height: clamp(450px, 62vh, 625px);
  height: clamp(450px, 62svh, 625px);
  border-radius: var(--studio-radius);
  background: radial-gradient(ellipse 59% 60% at 50% 42%, #f7f9f3, #e2e8e0 69%, #d9e1d9);
}
:global(.app-shell[data-color-mode="dark"] .board-studio .studio-visual) {
  background: radial-gradient(ellipse 59% 63% at 50% 42%, #303c33, #1b2420 58%, #151a18 100%);
}
.studio-visual::after {
  content: ""; position: absolute; inset: 0; border-radius: inherit;
  pointer-events: none; box-shadow: inset 0 1px 0 #ffffff14, inset 0 -1px 0 #0b170d10;
}
.studio-stage-shell {
  position: absolute; inset: 0;
  display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  transition: inset-inline-end .24s cubic-bezier(.2,.76,.23,1);
}
.studio-stage-shell > * { grid-area: 1 / 1; }
.studio-work.is-editing .studio-stage-shell { inset-inline-end: calc(var(--studio-editor-width) + 24px); }
.studio-toolbar,.studio-preview-controls,.studio-edit-tools,.studio-edit-actions { display: flex; align-items: center; min-width: 0; }
.studio-toolbar { justify-content: space-between; gap: 8px; margin-block-start: 14px; }
.studio-preview-controls { gap: 4px; background: var(--lg-soft); border-radius: 13px; padding-inline: 3px; }
.studio-view-control { position: relative; display: grid; }
.studio-view-control select {
  appearance: none; -webkit-appearance: none;
  min-height: 44px; min-width: 71px; padding: 0 25px 0 10px;
  border: 0; border-radius: 10px; background: transparent;
  color: var(--lg-text); font-size: 14px; font-weight: 600; cursor: pointer;
}
.studio-view-control select option { color: var(--lg-text); background: var(--lg-surface); }
.studio-view-control svg { position: absolute; inset: calc(50% - 6px) 9px auto auto; pointer-events: none; color: var(--lg-muted); }
.studio-view-control select:hover { color: var(--lg-accent); }
.studio-edit-tools,.studio-edit-actions { gap: 6px; }
.studio-edit-tools { margin: 0 -2px 2px; }
.studio-edit-tools .studio-text-button,.studio-edit-actions .studio-text-button { padding-inline: 6px; }
.studio-edit-tools .studio-edit-more { margin-inline-start: auto; }
.studio-edit-tools .studio-editor-undo { margin-inline-start: auto; }
.studio-edit-tools .studio-editor-undo + .studio-edit-more { margin-inline-start: 0; }
.studio-edit-actions .studio-primary { margin-inline-start: auto; }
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
.studio-toolbar .studio-live-toggle {
  background: transparent; border-color: transparent; font-size: 14px;
  color: var(--lg-muted); padding-inline: 7px; border-radius: 10px;
}
.studio-toolbar .studio-live-toggle:not(:disabled):hover { border-color: transparent; background: var(--lg-surface); }
.studio-toolbar .studio-live-toggle[aria-pressed="true"] { color: var(--lg-accent); background: var(--lg-surface); }
.studio-toolbar .studio-open { gap: 8px; padding-inline: 18px; min-height: 46px; font-size: 14px; border-radius: 13px; }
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
  .board-studio { --studio-radius: 20px; padding-block: 10px 12px; }
  .studio-intro { margin-bottom: 12px; }
  .studio-intro h1 { font-size: clamp(21px, 5.5vw, 27px); }
  .studio-visual { height: clamp(262px, 48svh, 420px); }
  .studio-work.is-editing .studio-stage-shell { inset: 0 0 auto; height: clamp(82px, calc(34dvh - 137px), 207px); }
  .studio-toolbar { margin-block-start: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .studio-stage-shell { transition: none; }
}
</style>
