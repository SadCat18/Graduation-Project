<template>
  <!-- 1. Sticker message (builtin or personal) -->
  <div v-if="message.messageType === 'sticker'" class="sticker-msg">
    <img v-if="builtinUrl" :src="builtinUrl" :alt="payload.label || '表情'" class="sticker-img" />
    <img v-else-if="personalUrl" :src="personalUrl" :alt="payload.label || '个人表情'" class="sticker-img" />
    <button v-else-if="personalFailed" type="button" class="sticker-fallback" @click="loadPersonalSticker">表情加载失败，重试</button>
    <span v-else class="sticker-loading">表情加载中…</span>
  </div>

  <!-- 2. Forwarded chat history card -->
  <div v-else-if="message.messageType === 'forward'" class="rich-card forward-card" @click="forwardOpen = true">
    <header class="card-head">
      <span class="card-badge">聊天记录</span>
      <strong>{{ payload.title || '合并转发的聊天记录' }}</strong>
    </header>
    <ul class="forward-preview">
      <li v-for="(item, idx) in (payload.items || []).slice(0, 3)" :key="idx">
        <b>{{ item.senderName }}：</b>{{ item.preview }}
      </li>
    </ul>
    <footer class="card-foot">
      <span>共 {{ payload.count || (payload.items || []).length }} 条记录</span>
      <em>点击查看</em>
    </footer>

    <dialog ref="forwardDialog" class="forward-modal" @click.self="closeForward" @close="forwardOpen = false">
      <div class="forward-sheet" @click.stop>
        <header>
          <h3>{{ payload.title || '聊天记录' }}</h3>
          <button type="button" aria-label="关闭" @click="closeForward">×</button>
        </header>
        <div class="forward-body">
          <div v-for="(item, idx) in (payload.items || [])" :key="idx" class="forward-line">
            <div class="forward-meta">
              <strong>{{ item.senderName }}</strong>
              <small>{{ (item.createTime || '').replace('T', ' ').slice(0, 16) }}</small>
            </div>
            <p>{{ item.content || item.preview }}</p>
            <div v-if="item.attachmentName" class="forward-attach-row">
              <small class="forward-attach">📎 {{ item.attachmentName }}</small>
              <button
                v-if="item.hasAttachment && message.messageId"
                type="button"
                class="card-btn forward-dl-btn"
                :disabled="loadingForwardIdx === idx"
                @click.stop="openForwardedAttachment(item, idx)"
              >
                {{ loadingForwardIdx === idx ? '获取中…' : (item.type === 'image' || item.type === 'sticker' ? '查看图片' : '下载附件') }}
              </button>
            </div>
            <img
              v-if="forwardPreviewUrls[idx]"
              :src="forwardPreviewUrls[idx]"
              :alt="item.attachmentName || '转发图片'"
              class="forward-img-preview"
            />
          </div>
        </div>
      </div>
    </dialog>
  </div>

  <!-- 3. Interactive & SkateHub domain cards -->
  <div v-else-if="message.messageType === 'card'" class="rich-card" :class="'card-' + cardType">
    <!-- Meetup Invite Card -->
    <template v-if="cardType === 'meetup'">
      <header class="card-head">
        <span class="card-badge accent">约滑邀请</span>
        <span class="meetup-status" :class="meetupStatus.toLowerCase()">{{ meetupStatusLabel }}</span>
      </header>
      <strong class="card-title">{{ snap.title || '一起刷街' }}</strong>
      <div class="card-meta-list">
        <span>🕒 {{ snap.time || '待定' }}</span>
        <span>📍 {{ snap.placeName || '待定场地' }}</span>
        <span v-if="snap.note">💬 {{ snap.note }}</span>
      </div>
      <div class="card-actions" v-if="snap.placeId">
        <button type="button" class="card-btn" @click="router.push({ path: '/places', query: { placeId: snap.placeId } })">查看场地地图</button>
      </div>
      <div v-if="!mine && message.messageId" class="meetup-actions">
        <button type="button" class="act-accept" :disabled="acting" @click="respondMeetup('ACCEPTED')">赴约</button>
        <button type="button" class="act-reschedule" :disabled="acting" @click="respondMeetup('RESCHEDULE')">想改时间</button>
        <button type="button" class="act-decline" :disabled="acting" @click="respondMeetup('DECLINED')">下次一定</button>
      </div>
    </template>

    <!-- Board Plan Card -->
    <template v-else-if="cardType === 'board_plan'">
      <header class="card-head">
        <span class="card-badge">选板配置单</span>
        <strong v-if="snap.totalCents != null" class="price-pill">¥{{ (snap.totalCents / 100).toFixed(2) }}</strong>
      </header>
      <strong class="card-title">{{ snap.name || '滑板配置方案' }}</strong>
      <p v-if="snap.purpose || snap.note" class="card-desc">
        {{ [snap.purpose, snap.note].filter(Boolean).join(' · ') }}
      </p>
      <footer class="card-actions">
        <button type="button" class="card-btn primary" @click="openBoardAssistant">帮他调整</button>
        <button type="button" class="card-btn" @click="router.push('/board-assistant')">打开选板中心</button>
      </footer>
    </template>

    <!-- Activity Card -->
    <template v-else-if="cardType === 'activity'">
      <header class="card-head"><span class="card-badge">约板活动</span></header>
      <strong class="card-title">{{ snap.title || '约板活动' }}</strong>
      <div class="card-meta-list">
        <span v-if="snap.activityTime">🕒 {{ String(snap.activityTime).replace('T', ' ').slice(0, 16) }}</span>
        <span v-if="snap.place">📍 {{ snap.place }}</span>
        <span v-if="snap.maxNum">👥 {{ snap.signNum || 0 }} / {{ snap.maxNum }} 人</span>
      </div>
      <footer class="card-actions">
        <button type="button" class="card-btn primary" @click="router.push(payload.refId ? `/activities/${payload.refId}` : '/activities')">查看活动</button>
      </footer>
    </template>

    <!-- Place Card -->
    <template v-else-if="cardType === 'place'">
      <header class="card-head"><span class="card-badge">滑板场地</span></header>
      <strong class="card-title">{{ snap.name || '推荐场地' }}</strong>
      <p v-if="snap.address" class="card-desc">📍 {{ snap.address }}</p>
      <footer class="card-actions">
        <button type="button" class="card-btn primary" @click="router.push(payload.refId ? { path: '/places', query: { placeId: payload.refId } } : '/places')">去场地看看</button>
      </footer>
    </template>

    <!-- Post Card -->
    <template v-else-if="cardType === 'post'">
      <header class="card-head">
        <span class="card-badge">社区帖子</span>
        <small v-if="snap.category">{{ snap.category }}</small>
      </header>
      <strong class="card-title">{{ snap.title || '滑板帖子' }}</strong>
      <p v-if="snap.excerpt" class="card-desc">{{ snap.excerpt }}</p>
      <footer class="card-actions">
        <button type="button" class="card-btn primary" @click="router.push(payload.refId ? `/posts/${payload.refId}` : '/community')">查看帖子</button>
      </footer>
    </template>

    <!-- Training Plan Card -->
    <template v-else-if="cardType === 'training_plan'">
      <header class="card-head"><span class="card-badge">训练计划</span></header>
      <strong class="card-title">{{ snap.planName || '滑板训练计划' }}</strong>
      <p class="card-desc">
        {{ [snap.durationDays ? `${snap.durationDays} 天` : '', snap.difficultyLevel || ''].filter(Boolean).join(' · ') }}
      </p>
      <footer class="card-actions">
        <button type="button" class="card-btn primary" @click="router.push('/training')">查看计划</button>
      </footer>
    </template>

    <!-- Fallback -->
    <template v-else>
      <p class="card-desc">{{ message.content }}</p>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { notify } from '../utils/toast'
import { resolveBuiltinStickerUrl } from '../utils/messageRich'

const props = defineProps({
  message: { type: Object, required: true },
  mine: { type: Boolean, default: false }
})
const emit = defineEmits(['card-action'])

const router = useRouter()
const payload = computed(() => props.message.payload || {})
const cardType = computed(() => payload.value.cardType || '')
const snap = computed(() => payload.value.snapshot || {})
const meetupStatus = computed(() => payload.value.status || 'PENDING')
const meetupStatusLabel = computed(() => ({
  PENDING: '待确认',
  ACCEPTED: '已赴约',
  RESCHEDULE: '想改时间',
  DECLINED: '下次一定'
}[meetupStatus.value] || '待确认'))

const builtinUrl = computed(() => {
  if (props.message.messageType !== 'sticker' || payload.value.source !== 'builtin') return ''
  return resolveBuiltinStickerUrl(payload.value.pack, payload.value.key)
})

const personalUrl = ref('')
const personalFailed = ref(false)
const acting = ref(false)
const forwardOpen = ref(false)
const forwardDialog = ref(null)
const loadingForwardIdx = ref(-1)
const forwardPreviewUrls = reactive({})
let controller = null

function releaseForwardPreviews() {
  for (const key of Object.keys(forwardPreviewUrls)) {
    if (forwardPreviewUrls[key]) URL.revokeObjectURL(forwardPreviewUrls[key])
    delete forwardPreviewUrls[key]
  }
}

async function openForwardedAttachment(item, idx) {
  if (!props.message?.conversationId || !props.message?.messageId || loadingForwardIdx.value >= 0) return
  loadingForwardIdx.value = idx
  try {
    const itemIndex = Number.isInteger(item.itemIndex) ? item.itemIndex : idx
    const blob = await api.forwardItemAttachment(props.message.conversationId, props.message.messageId, itemIndex, item)
    const objUrl = URL.createObjectURL(blob)
    if (item.type === 'image' || item.type === 'sticker') {
      if (forwardPreviewUrls[idx]) URL.revokeObjectURL(forwardPreviewUrls[idx])
      forwardPreviewUrls[idx] = objUrl
    } else {
      const a = document.createElement('a')
      a.href = objUrl
      a.download = item.attachmentName || 'attachment'
      a.click()
      setTimeout(() => URL.revokeObjectURL(objUrl), 1000)
    }
  } catch (e) {
    notify(e?.message || '无法获取转发附件', 'error')
  } finally {
    loadingForwardIdx.value = -1
  }
}

watch(forwardOpen, open => {
  if (open && forwardDialog.value && !forwardDialog.value.open) {
    forwardDialog.value.showModal?.()
  }
})

function closeForward() {
  forwardDialog.value?.close?.()
  forwardOpen.value = false
  releaseForwardPreviews()
}

async function loadPersonalSticker() {
  if (props.message.messageType !== 'sticker' || payload.value.source !== 'personal' || !props.message.messageId) return
  controller?.abort()
  controller = new AbortController()
  personalFailed.value = false
  try {
    const blob = await api.privateAttachment({
      ...props.message,
      messageType: 'sticker'
    }, controller.signal)
    if (!controller.signal.aborted) {
      if (personalUrl.value) URL.revokeObjectURL(personalUrl.value)
      personalUrl.value = URL.createObjectURL(blob)
    }
  } catch {
    if (!controller.signal.aborted) personalFailed.value = true
  }
}

async function respondMeetup(action) {
  if (acting.value) return
  acting.value = true
  try {
    emit('card-action', { message: props.message, action })
  } finally {
    acting.value = false
  }
}

function openBoardAssistant() {
  try {
    sessionStorage.setItem('skatehub_pm_shared_board_plan', JSON.stringify({
      refId: payload.value.refId || null,
      name: snap.value.name || '板友配置单',
      selection: snap.value.selection || null,
      demand: snap.value.demand || null,
      conversationId: props.message.conversationId
    }))
  } catch { /* ignore */ }
  router.push('/board-assistant?fromCard=1')
}

onMounted(loadPersonalSticker)
watch(() => props.message.messageId, loadPersonalSticker)
onBeforeUnmount(() => {
  controller?.abort()
  releaseForwardPreviews()
  if (personalUrl.value) URL.revokeObjectURL(personalUrl.value)
})
</script>

<style scoped>
.sticker-msg {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px;
}
.sticker-img {
  width: 124px;
  height: 124px;
  object-fit: contain;
  display: block;
  transition: transform 0.16s ease;
}
.sticker-img:hover { transform: scale(1.06); }
.sticker-loading, .sticker-fallback {
  font-size: 12px;
  color: var(--text-muted);
  background: transparent;
  border: 0;
  cursor: pointer;
}
.rich-card {
  width: min(296px, 72vw);
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--night-surface, #fff);
  color: var(--text, #18181b);
  border: 1px solid var(--line, #e2e8f0);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.forward-card { cursor: pointer; }
.forward-card:hover { border-color: var(--accent, #0f766e); }
.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.card-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(15, 118, 110, 0.12);
  color: #0f766e;
}
.card-badge.accent { background: rgba(234, 88, 12, 0.14); color: #ea580c; }
.meetup-status {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: #f1f5f9;
  color: #475569;
}
.meetup-status.accepted { background: #dcfce7; color: #15803d; }
.meetup-status.reschedule { background: #fef3c7; color: #b45309; }
.meetup-status.declined { background: #fee2e2; color: #b91c1c; }
.price-pill { font-size: 14px; color: #ea580c; }
.card-title { font-size: 14px; line-height: 1.4; }
.card-desc { margin: 0; font-size: 12px; color: var(--text-muted, #64748b); line-height: 1.5; }
.card-meta-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 12px;
  color: var(--text-muted, #475569);
}
.meetup-actions, .card-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 2px;
}
.meetup-actions button, .card-btn {
  flex: 1;
  min-height: 32px;
  padding: 4px 10px;
  border-radius: 9px;
  border: 1px solid var(--line, #cbd5e1);
  background: transparent;
  color: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.act-accept, .card-btn.primary {
  background: #0f766e;
  border-color: #0f766e;
  color: #fff;
}
.act-reschedule { border-color: #f59e0b; color: #b45309; }
.act-decline { border-color: #ef4444; color: #b91c1c; }
.forward-preview {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
  color: var(--text-muted, #64748b);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.forward-preview li {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card-foot {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--text-muted, #64748b);
  border-top: 1px solid var(--line, #e2e8f0);
  padding-top: 6px;
}
.card-foot em { font-style: normal; color: var(--accent, #0f766e); font-weight: 600; }
.forward-modal {
  border: 0;
  padding: 0;
  border-radius: 16px;
  max-width: min(520px, 92vw);
  width: 100%;
  background: var(--night-surface, #fff);
  color: var(--text, #18181b);
}
.forward-modal::backdrop { background: rgba(15, 23, 42, 0.55); }
.forward-sheet header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--line, #e2e8f0);
}
.forward-sheet header h3 { margin: 0; font-size: 15px; }
.forward-sheet header button { border: 0; background: transparent; font-size: 20px; cursor: pointer; }
.forward-body { max-height: 60dvh; overflow-y: auto; padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; }
.forward-line { padding-bottom: 8px; border-bottom: 1px dashed var(--line, #e2e8f0); }
.forward-meta { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted); margin-bottom: 3px; }
.forward-line p { margin: 0; font-size: 13px; white-space: pre-wrap; }
.forward-attach-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 6px; }
.forward-dl-btn { flex: 0 0 auto; min-height: 26px; padding: 2px 10px; font-size: 11px; }
.forward-img-preview { margin-top: 6px; max-width: 100%; max-height: 220px; border-radius: 8px; object-fit: contain; display: block; }
</style>
