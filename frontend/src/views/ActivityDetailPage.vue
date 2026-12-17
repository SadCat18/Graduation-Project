<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import { api } from '../api'
import { ACTIVITY_STATUS_LABEL, SIGN_STATUS_LABEL, normalizeActivityStatus } from '../constants/activity'
import { getToken } from '../utils/auth'
import { canCancelSignActivity, canSignActivity, getActivityStatusLabel, isActivityExpired } from '../utils/activityExpiry'
import { formatChinaTime, hasDifferentTime } from '../utils/chinaTime'
import { activityAddressLabel, mapSearchLink } from '../utils/venueRegion'
import './explore.css'

const route = useRoute()
const router = useRouter()

const detail = ref(null)
const now = ref(Date.now())
let timer, disposed = false
const ended = computed(() => isActivityExpired(detail.value, now.value))
const recapLabels = { REVIEW_PLACE: '评价场地', WRITE_RECAP_POST: '写图文回顾' }
const editorialRecapKeys = ['WRITE_RECAP_POST', 'SHARE_MEDIA']
const recapActions = computed(() => {
  const actions = Array.isArray(detail.value?.postEventActions) ? detail.value.postEventActions : []
  const recap = actions.some(action => editorialRecapKeys.includes(action?.key)) || (!actions.length && detail.value?.canReviewAfterEvent)
  return [...actions.filter(action => action && !editorialRecapKeys.includes(action.key)), ...(recap ? [{ key: 'WRITE_RECAP_POST' }] : [])]
})
// Translate the stock service hints; retain organizer-specific text as supplied.
const safetyHints = new Map([
  ['Share your live location with a trusted contact before leaving for the spot.', '出发前，可与信任的人共享实时位置。'],
  ['After the session, confirm arrival home or mark that you left safely.', '活动结束后，记得确认已到家或安全离开。'],
  ['When you reach the spot, confirm arrival so friends know you are safe.', '到了集合点，记得向朋友报平安。'],
  ['Check rain, wind, ground moisture, and lighting before skating.', '先看风雨、灯光和路面是否湿滑。'],
  ['Bring helmet, wrist guards, and water, especially for new tricks.', '练新动作前，带好头盔、护腕和饮用水。'],
  ['Keep one emergency contact reachable during the activity.', '确保能联系到一位紧急联系人。']
])
function safetyText(value, fallback) {
  const hint = typeof value === 'string' ? value.trim() : ''
  return safetyHints.get(hint) || hint || fallback
}
function backToList() {
  const back = router.options?.history?.state?.back
  if (/^\/activities(?:[?#]|$)/.test(back || '')) router.back()
  else router.push({ path: '/activities', query: route.query })
}
const loading = ref(false)
const actionLoading = ref(false)
const error = ref('')
const actionMessage = ref('')
const actionError = ref('')

const activityId = computed(() => Number(route.params.id))
const activityIntro = computed(() => (detail.value?.activityDesc || '').trim())
const activityContent = computed(() => (detail.value?.content || '').trim())
const hasSeparateContent = computed(() => activityContent.value && activityContent.value !== activityIntro.value)
const displayIntro = computed(() => activityIntro.value || activityContent.value)
const isLoggedIn = computed(() => !!getToken())
const signStatusText = computed(() => {
  if (!isLoggedIn.value) return ended.value ? '活动已结束' : '登录后查看参与状态'
  if (detail.value?.signStatus == null) return '尚未报名'
  if (detail.value?.isCheckin === '1') return '已签到'
  return SIGN_STATUS_LABEL[detail.value.signStatus] || '状态未知'
})
const actionLabels = { checkin:'现场签到', login:'登录后报名', join:'报名参加', cancel:'退出报名' }
const primaryAction = computed(() => {
  const item = detail.value
  if (!item) return ''
  if (!isLoggedIn.value) return canSignActivity(item, now.value) ? 'login' : ''
  if (item.canCheckin && item.signed) return 'checkin'
  if (item.canJoin && canSignActivity(item, now.value)) return 'join'
  if (item.canCancelSign && canCancelSignActivity(item, now.value)) return 'cancel'
  return ''
})

function displayAddress(item) {
  return activityAddressLabel(item) || '未设置地点'
}

function displayStatus(item) {
  const status = normalizeActivityStatus(item?.activityStatus ?? item?.status)
  return getActivityStatusLabel(item, now.value) || ACTIVITY_STATUS_LABEL[status] || '状态待确认'
}

async function loadData() {
  if (!Number.isSafeInteger(activityId.value) || activityId.value < 1) {
    error.value = '活动参数错误'
    return
  }
  loading.value = true
  error.value = ''
  try {
    if (isLoggedIn.value) {
      try {
        detail.value = await api.myActivityDetail(activityId.value)
      } catch (e) {
        if (e?.response?.status === 401 || e?.response?.status === 403) {
          detail.value = await api.activityDetail(activityId.value)
        } else {
          throw e
        }
      }
    } else {
      detail.value = await api.activityDetail(activityId.value)
    }
    if (!disposed) trackProductEvent('VIEW_ACTIVITY')
  } catch (e) {
    error.value = e?.message || '活动详情加载失败'
  } finally {
    loading.value = false
  }
}

function trackProductEvent(eventType, targetType = 'ACTIVITY', targetId = activityId.value) {
  if (!isLoggedIn.value) return
  api.trackProductEvent({ eventType, targetType, targetId, sourcePage: 'activity-detail' }).catch(() => {})
}

async function runAction(action) {
  if (actionLoading.value || disposed) return
  if (!isLoggedIn.value) {
    router.push('/login')
    return
  }
  actionLoading.value = true
  actionError.value = ''
  actionMessage.value = ''
  try {
    await action()
    if (!disposed) await loadData()
  } catch (e) {
    actionError.value = e?.message || '操作失败，请稍后重试'
  } finally {
    actionLoading.value = false
  }
}

async function handlePrimaryAction() {
  now.value = Date.now()
  if (!primaryAction.value || actionLoading.value) return
  if (!isLoggedIn.value) {
    router.push('/login')
    return
  }
  if (primaryAction.value === 'join') {
    await runAction(async () => {
      await api.signActivity(activityId.value)
      trackProductEvent('SIGN_ACTIVITY')
      actionMessage.value = '报名已提交，等待发起人确认。'
    })
    return
  }
  if (primaryAction.value === 'checkin') {
    await runAction(async () => {
      await api.checkinActivity(activityId.value)
      trackProductEvent('CHECKIN_ACTIVITY')
      actionMessage.value = '签到成功，活动结束后可以写复盘或评价场地。'
    })
    return
  }
  if (primaryAction.value === 'cancel') {
    await runAction(async () => {
      await api.cancelSignActivity(activityId.value)
      actionMessage.value = '已退出报名。'
    })
  }
}

async function confirmSafety(type) {
  await runAction(async () => {
    if (type === 'arrival') {
      await api.confirmActivityArrival(activityId.value)
      trackProductEvent('CONFIRM_ARRIVAL')
      actionMessage.value = '已确认到达。'
      return
    }
    await api.confirmActivityReturn(activityId.value)
    trackProductEvent('CONFIRM_RETURN')
    actionMessage.value = '已确认安全离开。'
  })
}

function goPostEventAction(action) {
  if (!action) return
  if (action.key === 'REVIEW_PLACE' && action.targetId) {
    router.push(`/places/${action.targetId}`)
    return
  }
  if (editorialRecapKeys.includes(action.key)) {
    const fromActivity = Number.isSafeInteger(activityId.value) && activityId.value > 0 ? String(activityId.value) : undefined
    router.push({ path: '/community/publish', query: { category: '活动讨论', fromActivity, ...((route.query.expiry === 'expired' && fromActivity) ? { eventExpiry: 'expired' } : {}) } })
    return
  }
  router.push('/community')
}

onMounted(() => {
  void loadData()
  timer = window.setInterval(() => { now.value = Date.now() }, 30000)
})
onBeforeUnmount(() => { disposed = true; window.clearInterval(timer) })
</script>

<template>
  <div class="explore-page detail-wrap">
    <header class="ex-heading">
      <div>
        <p class="ex-kicker">去滑板 / 同城约板</p>
        <h1>{{ detail?.title || '活动详情' }}</h1>
      </div>
      <button @click="backToList">返回活动列表</button>
    </header>
    <p v-if="loading" class="muted" role="status">正在读取活动…</p>
    <p v-if="error" class="ex-alert" role="alert">{{ error }} <button @click="loadData">重试</button></p>
    <div v-if="detail && !loading && !error" class="ex-columns detail-layout">
      <section class="ex-panel ex-stack detail-facts">
        <div class="ex-row">
          <span class="ex-tag">{{ displayStatus(detail) }}</span>
          <span class="muted">{{ [detail.activityType, detail.publisherName].filter(Boolean).join(' · ') }}</span>
        </div>
        <h2><AppIcon name="notice" :size="18" /> {{ formatChinaTime(detail.activityTime) }}</h2>
        <div class="ex-row">
          <p><AppIcon name="location" :size="18" /> {{ displayAddress(detail) }}</p>
          <a v-if="mapSearchLink(detail)" class="ex-link" :href="mapSearchLink(detail)" target="_blank" rel="noopener noreferrer">在高德搜索 ↗</a>
        </div>
        <p v-if="hasDifferentTime(detail.activityTime, activityIntro, activityContent)" class="ex-note" role="status">
          说明中提到的时间与登记时间不同，请与发起人确认集合时间。
        </p>
        <p v-if="detail.placeId"><RouterLink class="ex-link" :to="`/places/${detail.placeId}`">查看场地详情 ↗</RouterLink></p>
      </section>
      <section class="ex-panel ex-stack detail-participation">
        <div class="ex-row"><h2>参与状态</h2><span>{{ detail.signNum || 0 }} / {{ detail.maxNum || '不限' }} 人</span></div>
        <p>{{ signStatusText }}</p>
        <p v-if="!ended && detail.full" class="muted">活动名额已满</p>
        <p v-else-if="!ended && detail.spotsLeft != null" class="muted">剩余 {{ detail.spotsLeft }} 个名额</p>
        <button v-if="primaryAction" class="btn-primary" :disabled="actionLoading" @click="handlePrimaryAction">
          {{ actionLoading ? '处理中…' : actionLabels[primaryAction] }}
        </button>
        <p v-if="actionMessage" class="ex-note" role="status">{{ actionMessage }}</p>
        <p v-if="actionError" class="ex-alert" role="alert">{{ actionError }}</p>
      </section>
      <section class="ex-panel ex-stack detail-copy">
        <h2>活动说明</h2>
        <p class="ex-copy">{{ displayIntro || '暂无活动说明' }}</p>
        <template v-if="hasSeparateContent">
          <h3>补充信息</h3>
          <p class="ex-copy">{{ activityContent }}</p>
        </template>
        <p v-else-if="!displayIntro" class="muted">发起人未保存单独的完整说明。</p>
      </section>
      <section v-if="detail.safetyCompanion" class="ex-panel ex-stack detail-safety">
        <h2>安全陪伴</h2>
        <div v-if="isLoggedIn && (detail.canConfirmArrival || detail.canConfirmReturn || detail.arrivalConfirmed === '1' || detail.returnConfirmed === '1')" class="ex-actions">
          <button v-if="detail.canConfirmArrival" :disabled="actionLoading" @click="confirmSafety('arrival')">我已到达</button>
          <span v-else-if="detail.arrivalConfirmed === '1'" class="ex-tag">已确认到达</span>
          <button v-if="detail.canConfirmReturn" :disabled="actionLoading" @click="confirmSafety('return')">我已安全离开</button>
          <span v-else-if="detail.returnConfirmed === '1'" class="ex-tag">已安全离开</span>
        </div>
        <ul>
          <li>{{ safetyText(detail.safetyCompanion.shareLocationHint, '出发前把集合地点告诉信任的人。') }}</li>
          <li>{{ safetyText(detail.safetyCompanion.arrivalConfirmationHint, ended ? '离开时记得报平安。' : '到场时记得报平安。') }}</li>
          <li>{{ safetyText(detail.safetyCompanion.weatherReminder, '先看天气、灯光和路面是否湿滑。') }}</li>
          <li>{{ safetyText(detail.safetyCompanion.protectiveGearReminder, '带好头盔、护具和饮用水。') }}</li>
          <li v-if="detail.safetyCompanion.emergencyContactHint">{{ safetyText(detail.safetyCompanion.emergencyContactHint) }}</li>
        </ul>
        <p v-if="detail.safetyCompanion.nightSession" class="muted">夜间活动请提前确认返程路线。</p>
      </section>
      <section v-if="recapActions.length" class="ex-panel ex-stack detail-recap">
        <h2>活动后续</h2>
        <div class="ex-actions">
          <button v-for="action in recapActions" :key="action.key" @click="goPostEventAction(action)">
            {{ recapLabels[action.key] || '去社区看看' }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.detail-wrap .ex-heading { align-items: start; }
.detail-wrap .ex-heading > div { flex: 1 1 320px; }
.detail-wrap .ex-heading h1 { font-size: clamp(28px,3vw,36px); }
.detail-layout { grid-template-areas: 'facts participation' 'copy safety' 'recap safety'; }
.detail-facts { grid-area: facts; }
.detail-participation { grid-area: participation; }
.detail-copy { grid-area: copy; }
.detail-safety { grid-area: safety; }
.detail-recap { grid-area: recap; }
@media (max-width: 980px) {
  .detail-layout { grid-template-areas: 'facts' 'participation' 'copy' 'safety' 'recap'; gap: 12px; }
}
.detail-wrap ul { display: grid; gap: 8px; padding-left: 21px; }
</style>
