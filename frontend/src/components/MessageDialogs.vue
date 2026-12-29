<template>
  <!-- 1. New Conversation Modal (+ 发起新私信) -->
  <div v-if="newChatOpen" class="pm-modal-backdrop" role="dialog" aria-modal="true" aria-label="发起新私信" @click.self="emit('close-new-chat')">
    <div class="pm-modal-card">
      <header class="pm-modal-head">
        <h3>发起新私信</h3>
        <button type="button" class="x-btn" aria-label="关闭" @click="emit('close-new-chat')">×</button>
      </header>
      <div class="pm-modal-body">
        <input v-model="contactKw" type="search" class="pm-input" placeholder="搜索关注或互关的滑友…" @input="loadContacts" />
        <p v-if="loadingContacts" class="pm-muted">加载联系人中…</p>
        <p v-else-if="!contacts.length" class="pm-muted">暂无匹配的关注滑友，去社区关注更多板友吧。</p>
        <ul v-else class="pm-contact-list">
          <li v-for="c in contacts" :key="c.userId">
            <div class="pm-contact-info">
              <strong>{{ c.username }}</strong>
              <small>{{ [c.skateStyle, c.mutual ? '互相关注' : '已关注'].filter(Boolean).join(' · ') }}</small>
            </div>
            <button type="button" class="pm-btn primary" @click="emit('start-chat', c.userId)">发私信</button>
          </li>
        </ul>
      </div>
    </div>
  </div>

  <!-- 2. Card Composer Modal (约滑邀请 / 选板方案 / 站内活动 / 场地 / 帖子 / 训练计划) -->
  <div v-if="cardModalOpen" class="pm-modal-backdrop" role="dialog" aria-modal="true" aria-label="发送互动卡片" @click.self="emit('close-card-modal')">
    <div class="pm-modal-card wide">
      <header class="pm-modal-head">
        <h3>发送滑板互动卡片</h3>
        <button type="button" class="x-btn" aria-label="关闭" @click="emit('close-card-modal')">×</button>
      </header>
      <div class="pm-tabs">
        <button v-for="t in cardTabs" :key="t.key" type="button" :class="{ active: cardTab === t.key }" @click="switchCardTab(t.key)">{{ t.label }}</button>
      </div>
      <div class="pm-modal-body">
        <form v-if="cardTab === 'meetup'" class="pm-form" @submit.prevent="submitMeetup">
          <label>约滑主题<input v-model="meetupForm.title" class="pm-input" maxlength="60" placeholder="例如：周五滨江夜滑练 Ollie" required /></label>
          <label>约滑时间<input v-model="meetupForm.time" class="pm-input" maxlength="40" placeholder="例如：本周五 19:30" required /></label>
          <label>滑板场地<input v-model="meetupForm.placeName" class="pm-input" maxlength="80" placeholder="例如：滨江滑板公园" required /></label>
          <label>补充说明<input v-model="meetupForm.note" class="pm-input" maxlength="120" placeholder="可选：带平地鞋 / 护具" /></label>
          <div class="pm-form-foot">
            <button type="button" class="pm-btn" @click="emit('close-card-modal')">取消</button>
            <button type="submit" class="pm-btn primary">发送约滑邀请</button>
          </div>
        </form>

        <div v-else class="pm-card-picker">
          <p v-if="loadingCardItems" class="pm-muted">加载中…</p>
          <p v-else-if="!cardItems.length" class="pm-muted">暂无可分享的记录。</p>
          <ul v-else class="pm-contact-list">
            <li v-for="item in cardItems" :key="item.refId">
              <div class="pm-contact-info">
                <strong>{{ item.title }}</strong>
                <small>{{ item.sub }}</small>
              </div>
              <button type="button" class="pm-btn primary" @click="sendDomainCard(item.refId)">发送卡片</button>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </div>

  <!-- 3. Enhanced Search & 4-Tab Media Drawer -->
  <div v-if="searchDrawerOpen" class="pm-drawer-backdrop" role="dialog" aria-modal="true" aria-label="会话搜索与媒体" @click.self="emit('close-search-drawer')">
    <aside class="pm-drawer">
      <header class="pm-modal-head">
        <h3>查找聊天记录与媒体</h3>
        <button type="button" class="x-btn" aria-label="关闭" @click="emit('close-search-drawer')">×</button>
      </header>
      <div class="pm-tabs">
        <button v-for="t in searchTypes" :key="t.key" type="button" :class="{ active: searchType === t.key }" @click="searchType = t.key; runSearch()">{{ t.label }}</button>
      </div>
      <div class="pm-search-bar">
        <input v-model="searchKw" type="search" class="pm-input" placeholder="输入关键词搜索…" @keydown.enter.prevent="runSearch" />
        <select v-model="searchSender" class="pm-select" @change="runSearch">
          <option value="all">全部成员</option>
          <option value="mine">我发出的</option>
          <option value="other">对方发出的</option>
        </select>
        <button type="button" class="pm-btn primary" @click="runSearch">搜索</button>
      </div>
      <div class="pm-modal-body">
        <p v-if="searching" class="pm-muted">搜索中…</p>
        <p v-else-if="!searchResults.length" class="pm-muted">没有找到匹配记录。</p>
        <ul v-else class="pm-search-results">
          <li v-for="hit in searchResults" :key="hit.messageId" @click="emit('jump-message', hit.messageId)">
            <div class="hit-top">
              <strong>{{ hit.mine ? '我' : counterparty }}</strong>
              <small>{{ String(hit.createTime || '').replace('T', ' ').slice(0, 16) }}</small>
            </div>
            <p class="hit-content">{{ hit.content }}</p>
            <span class="hit-jump">定位到上下文 →</span>
          </li>
        </ul>
      </div>
    </aside>
  </div>

  <!-- 4. Right-Side Skater Profile & Shared Context Drawer -->
  <div v-if="profileDrawerOpen" class="pm-drawer-backdrop" role="dialog" aria-modal="true" aria-label="板友资料与共同上下文" @click.self="emit('close-profile-drawer')">
    <aside class="pm-drawer">
      <header class="pm-modal-head">
        <h3>会话资料与设置</h3>
        <button type="button" class="x-btn" aria-label="关闭" @click="emit('close-profile-drawer')">×</button>
      </header>
      <div v-if="profileCard" class="pm-modal-body profile-body">
        <div class="profile-hero">
          <strong>{{ profileCard.remarkName || profileCard.username }}</strong>
          <small v-if="profileCard.remarkName">原名：{{ profileCard.username }}</small>
          <div class="profile-tags">
            <span v-if="profileCard.skateStyle" class="tag">{{ profileCard.skateStyle }}</span>
            <span v-if="profileCard.level" class="tag">Lv.{{ profileCard.level }}</span>
            <span v-if="profileCard.mutualFollow" class="tag accent">互相关注</span>
          </div>
          <p v-if="profileCard.bio" class="pm-muted">{{ profileCard.bio }}</p>
        </div>

        <section class="profile-sec">
          <h4>备注与分组</h4>
          <input v-model="remarkDraft" class="pm-input" maxlength="40" placeholder="设置备注名（仅自己可见）" />
          <input v-model="groupDraft" class="pm-input" maxlength="24" placeholder="分组标签（如：滨江板友 / 搭子）" />
          <button type="button" class="pm-btn primary" @click="saveRemark">保存备注与分组</button>
        </section>

        <section v-if="profileCard.sharedActivities?.length" class="profile-sec">
          <h4>共同报名的活动</h4>
          <ul class="mini-list">
            <li v-for="act in profileCard.sharedActivities" :key="act.activityId">{{ act.title }} · {{ act.place }}</li>
          </ul>
        </section>

        <section v-if="profileCard.recentPlaces?.length" class="profile-sec">
          <h4>推荐约滑场地</h4>
          <ul class="mini-list">
            <li v-for="pl in profileCard.recentPlaces" :key="pl.placeId">📍 {{ pl.name }}</li>
          </ul>
        </section>

        <section v-if="profileCard.role !== 'ADMIN'" class="profile-sec danger-zone">
          <h4>隐私与安全</h4>
          <button type="button" class="pm-btn danger" @click="emit('toggle-block', profileCard)">
            {{ profileCard.blockedByMe ? '解除拉黑' : '拉黑对方（拒收私信）' }}
          </button>
        </section>
      </div>
      <p v-else class="pm-muted" style="padding: 16px">加载资料中…</p>
    </aside>
  </div>

  <!-- 5. Settings / Safety / Stars / Quick-Replies Modal -->
  <div v-if="settingsOpen" class="pm-modal-backdrop" role="dialog" aria-modal="true" aria-label="私信设置与收藏" @click.self="emit('close-settings')">
    <div class="pm-modal-card wide">
      <header class="pm-modal-head">
        <h3>私信设置、隐私与收藏</h3>
        <button type="button" class="x-btn" aria-label="关闭" @click="emit('close-settings')">×</button>
      </header>
      <div class="pm-tabs">
        <button type="button" :class="{ active: settingsTab === 'general' }" @click="settingsTab = 'general'">通用与隐私</button>
        <button type="button" :class="{ active: settingsTab === 'quick' }" @click="settingsTab = 'quick'">快捷常用语</button>
        <button type="button" :class="{ active: settingsTab === 'stars' }" @click="settingsTab = 'stars'; loadStars()">消息收藏夹</button>
        <button type="button" :class="{ active: settingsTab === 'blocks' }" @click="settingsTab = 'blocks'; loadBlocks()">黑名单</button>
      </div>
      <div class="pm-modal-body">
        <form v-if="settingsTab === 'general'" class="pm-form" @submit.prevent="saveSettings">
          <label>陌生人私信策略
            <select v-model="settingsForm.allowStrangerMode" class="pm-select">
              <option value="ALL">允许所有人给我发私信</option>
              <option value="LIMITED">陌生人回复前最多发 3 条纯文字（推荐）</option>
              <option value="MUTUAL_ONLY">仅接收互关好友私信</option>
            </select>
          </label>
          <label>被拍一拍时的自定义后缀（1-32字）
            <input v-model="settingsForm.nudgeSuffix" class="pm-input" maxlength="32" placeholder="的滑板" />
          </label>
          <label>聊天背景主题
            <select v-model="settingsForm.chatTheme" class="pm-select">
              <option value="clean">极简纯净（Clean）</option>
              <option value="street_grid">街头暗纹（Street Grid）</option>
              <option value="night_deck">夜滑深色（Night Deck）</option>
            </select>
          </label>
          <label class="pm-check"><input v-model="settingsForm.inAppBanner" type="checkbox" /> 站内顶部弹出新私信横幅</label>
          <label class="pm-check"><input v-model="settingsForm.soundEnabled" type="checkbox" /> 收到新私信时播放轻微提示音</label>
          <label class="pm-check"><input v-model="settingsForm.desktopNotify" type="checkbox" @change="maybeAskNotifyPerm" /> 后台标签页启用浏览器桌面通知</label>
          <div class="pm-form-foot">
            <button type="button" class="pm-btn" @click="emit('close-settings')">取消</button>
            <button type="submit" class="pm-btn primary">保存设置</button>
          </div>
        </form>

        <div v-else-if="settingsTab === 'quick'" class="pm-form">
          <p class="pm-muted">在输入框键入 <code>/</code> 可快速唤出常用语（最多 10 条）。</p>
          <div class="inline-add">
            <input v-model="newQuickShortcut" class="pm-input" maxlength="24" placeholder="短标题（如：今晚板场）" />
            <input v-model="newQuickContent" class="pm-input" maxlength="500" placeholder="完整常用语内容…" />
            <button type="button" class="pm-btn primary" @click="addQuick">添加</button>
          </div>
          <ul class="pm-contact-list">
            <li v-for="qr in quickReplies" :key="qr.replyId">
              <div class="pm-contact-info">
                <strong>/{{ qr.shortcut }}</strong>
                <small>{{ qr.content }}</small>
              </div>
              <button type="button" class="pm-btn danger" @click="emit('delete-quick-reply', qr.replyId)">删除</button>
            </li>
          </ul>
        </div>

        <div v-else-if="settingsTab === 'stars'">
          <p v-if="!stars.length" class="pm-muted">还没有收藏任何私信消息。</p>
          <ul v-else class="pm-contact-list">
            <li v-for="st in stars" :key="st.starId">
              <div class="pm-contact-info">
                <strong>{{ st.senderName }}</strong>
                <small>{{ st.content }}</small>
              </div>
              <button type="button" class="pm-btn" @click="emit('jump-starred', st)">查看</button>
            </li>
          </ul>
        </div>

        <div v-else-if="settingsTab === 'blocks'">
          <p v-if="!blocks.length" class="pm-muted">当前黑名单为空。</p>
          <ul v-else class="pm-contact-list">
            <li v-for="b in blocks" :key="b.userId">
              <div class="pm-contact-info"><strong>{{ b.username }}</strong></div>
              <button type="button" class="pm-btn" @click="unblockUser(b.userId)">解除拉黑</button>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </div>

  <!-- 6. Inline Ask AI Coach Modal (MSG-404, keeps frozen AiCoachPage.vue untouched) -->
  <div v-if="aiModalOpen" class="pm-modal-backdrop" role="dialog" aria-modal="true" aria-label="问 AI 滑板教练" @click.self="emit('close-ai')">
    <div class="pm-modal-card wide">
      <header class="pm-modal-head">
        <h3>问 AI 滑板教练</h3>
        <button type="button" class="x-btn" aria-label="关闭" @click="emit('close-ai')">×</button>
      </header>
      <div class="pm-modal-body pm-form">
        <label>提问内容（已自动带入选中消息）
          <textarea v-model="aiPrompt" class="pm-textarea" rows="3"></textarea>
        </label>
        <button type="button" class="pm-btn primary" :disabled="aiLoading || !aiPrompt.trim()" @click="askAiCoach">
          {{ aiLoading ? 'AI 教练思考中…' : '向 AI 教练提问' }}
        </button>
        <p v-if="aiError" class="pm-error">{{ aiError }}</p>
        <div v-if="aiAnswer" class="ai-answer-box">
          <strong>AI 教练建议：</strong>
          <p>{{ aiAnswer }}</p>
        </div>
      </div>
    </div>
  </div>

  <!-- 7. Report Message Modal -->
  <div v-if="reportTarget" class="pm-modal-backdrop" role="dialog" aria-modal="true" aria-label="举报私信" @click.self="emit('close-report')">
    <div class="pm-modal-card">
      <header class="pm-modal-head">
        <h3>举报该条私信</h3>
        <button type="button" class="x-btn" aria-label="关闭" @click="emit('close-report')">×</button>
      </header>
      <form class="pm-modal-body pm-form" @submit.prevent="submitReport">
        <label>举报原因
          <select v-model="reportReason" class="pm-select">
            <option value="广告">垃圾广告 / 引流</option>
            <option value="辱骂">辱骂 / 人身攻击</option>
            <option value="虚假信息">虚假信息 / 诈骗</option>
            <option value="违法违规">违法违规内容</option>
            <option value="其他">其他骚扰行为</option>
          </select>
        </label>
        <label>补充说明（可选）
          <textarea v-model="reportDetail" class="pm-textarea" rows="3" maxlength="200" placeholder="说明违规情况，系统将自动附带该消息快照"></textarea>
        </label>
        <div class="pm-form-foot">
          <button type="button" class="pm-btn" @click="emit('close-report')">取消</button>
          <button type="submit" class="pm-btn danger">提交举报</button>
        </div>
      </form>
    </div>
  </div>

  <!-- 8. Forward Target Conversation Modal -->
  <div v-if="forwardModalOpen" class="pm-modal-backdrop" role="dialog" aria-modal="true" aria-label="选择转发目标" @click.self="emit('close-forward')">
    <div class="pm-modal-card">
      <header class="pm-modal-head">
        <h3>{{ forwardMode === 'merge' ? '合并转发到会话' : '逐条转发到会话' }}</h3>
        <button type="button" class="x-btn" aria-label="关闭" @click="emit('close-forward')">×</button>
      </header>
      <div class="pm-modal-body">
        <ul class="pm-contact-list">
          <li v-for="c in conversations" :key="c.conversationId">
            <div class="pm-contact-info">
              <strong>{{ c.remarkName || c.otherUsername || '滑友' }}</strong>
              <small>{{ c.lastMessageContent || '会话' }}</small>
            </div>
            <button type="button" class="pm-btn primary" @click="emit('confirm-forward', c.conversationId)">发送</button>
          </li>
        </ul>
      </div>
    </div>
  </div>

  <!-- 9. Double-Click Large Text Reader Modal -->
  <div v-if="readerText" class="pm-modal-backdrop" role="dialog" aria-modal="true" aria-label="大字阅读" @click.self="emit('close-reader')">
    <div class="pm-modal-card wide reader-card">
      <header class="pm-modal-head">
        <h3>大字阅读模式</h3>
        <button type="button" class="x-btn" aria-label="关闭" @click="emit('close-reader')">×</button>
      </header>
      <div class="reader-body">{{ readerText }}</div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'
import { api } from '../api'

const props = defineProps({
  conversationId: [Number, String],
  counterparty: String,
  conversations: { type: Array, default: () => [] },
  newChatOpen: Boolean,
  cardModalOpen: Boolean,
  searchDrawerOpen: Boolean,
  profileDrawerOpen: Boolean,
  profileCard: Object,
  settingsOpen: Boolean,
  userSettings: Object,
  quickReplies: { type: Array, default: () => [] },
  aiModalOpen: Boolean,
  aiInitialText: String,
  reportTarget: Object,
  forwardModalOpen: Boolean,
  forwardMode: String,
  readerText: String
})

const emit = defineEmits([
  'close-new-chat', 'start-chat',
  'close-card-modal', 'send-card',
  'close-search-drawer', 'jump-message',
  'close-profile-drawer', 'save-remark', 'toggle-block',
  'close-settings', 'save-settings', 'add-quick-reply', 'delete-quick-reply', 'jump-starred', 'unblocked',
  'close-ai',
  'close-report', 'submit-report',
  'close-forward', 'confirm-forward',
  'close-reader'
])

// Contacts
const contactKw = ref('')
const contacts = ref([])
const loadingContacts = ref(false)
async function loadContacts() {
  loadingContacts.value = true
  try {
    contacts.value = (await api.privateContacts?.(contactKw.value.trim())) || []
  } catch { contacts.value = [] }
  finally { loadingContacts.value = false }
}
watch(() => props.newChatOpen, open => { if (open) loadContacts() })

// Card composer
const cardTabs = [
  { key: 'meetup', label: '约滑邀请' },
  { key: 'board_plan', label: '我的选板' },
  { key: 'activity', label: '约板活动' },
  { key: 'place', label: '滑板场地' },
  { key: 'post', label: '社区帖子' },
  { key: 'training_plan', label: '训练计划' }
]
const cardTab = ref('meetup')
const meetupForm = ref({ title: '', time: '', placeName: '', note: '' })
const cardItems = ref([])
const loadingCardItems = ref(false)

async function switchCardTab(tab) {
  cardTab.value = tab
  if (tab === 'meetup') return
  loadingCardItems.value = true
  cardItems.value = []
  try {
    if (tab === 'board_plan') {
      const res = await api.boardPlans?.()
      const list = Array.isArray(res) ? res : res?.list || []
      cardItems.value = list.map(p => ({ refId: p.key || p.planKey, title: p.name || '我的配置单', sub: p.note || '选板方案' }))
    } else if (tab === 'activity') {
      const res = await api.publicActivities?.({ page: 1, size: 10 })
      const list = Array.isArray(res) ? res : res?.list || res?.records || []
      cardItems.value = list.map(a => ({ refId: a.activityId, title: a.title, sub: a.place || '约板活动' }))
    } else if (tab === 'place') {
      const res = await api.places?.()
      const list = Array.isArray(res) ? res : res?.list || []
      cardItems.value = list.slice(0, 15).map(p => ({ refId: p.placeId, title: p.name, sub: p.address || '滑板场地' }))
    } else if (tab === 'post') {
      const res = await api.posts?.({ page: 1, size: 10 })
      const list = Array.isArray(res) ? res : res?.list || res?.records || []
      cardItems.value = list.map(p => ({ refId: p.postId, title: p.title, sub: p.category || '社区帖子' }))
    } else if (tab === 'training_plan') {
      const res = await api.skateTrainingPlans?.()
      const list = Array.isArray(res) ? res : res?.list || []
      cardItems.value = list.map(p => ({ refId: p.planId, title: p.planName, sub: `${p.durationDays || 7} 天 · ${p.difficultyLevel || '入门'}` }))
    }
  } catch { cardItems.value = [] }
  finally { loadingCardItems.value = false }
}

function submitMeetup() {
  emit('send-card', { cardType: 'meetup', ...meetupForm.value })
  meetupForm.value = { title: '', time: '', placeName: '', note: '' }
}

function sendDomainCard(refId) {
  emit('send-card', { cardType: cardTab.value, refId })
}

// Search drawer
const searchTypes = [
  { key: 'all', label: '全部' },
  { key: 'image', label: '图片/视频' },
  { key: 'file', label: '文件' },
  { key: 'card', label: '卡片' },
  { key: 'link', label: '链接' }
]
const searchType = ref('all')
const searchKw = ref('')
const searchSender = ref('all')
const searchResults = ref([])
const searching = ref(false)
async function runSearch() {
  if (!props.conversationId) return
  searching.value = true
  try {
    const res = await api.searchPrivateMessages?.(props.conversationId, {
      keyword: searchKw.value.trim(),
      type: searchType.value,
      sender: searchSender.value,
      page: 1,
      size: 30
    })
    searchResults.value = res?.list || []
  } catch { searchResults.value = [] }
  finally { searching.value = false }
}
watch(() => props.searchDrawerOpen, open => { if (open) runSearch() })

// Profile drawer remark/group
const remarkDraft = ref('')
const groupDraft = ref('')
watch(() => props.profileCard, card => {
  remarkDraft.value = card?.remarkName || ''
  groupDraft.value = card?.groupTag || ''
}, { immediate: true })
function saveRemark() {
  emit('save-remark', { remarkName: remarkDraft.value.trim(), groupTag: groupDraft.value.trim() })
}

// Settings / Quick Replies / Stars / Blocks
const settingsTab = ref('general')
const settingsForm = ref({
  allowStrangerMode: 'LIMITED',
  nudgeSuffix: '的滑板',
  chatTheme: 'clean',
  inAppBanner: true,
  soundEnabled: false,
  desktopNotify: false
})
watch(() => props.userSettings, val => {
  if (val) settingsForm.value = { ...settingsForm.value, ...val }
}, { immediate: true })

function maybeAskNotifyPerm() {
  if (settingsForm.value.desktopNotify && typeof Notification !== 'undefined' && Notification.permission === 'default') {
    Notification.requestPermission?.()
  }
}
function saveSettings() {
  emit('save-settings', { ...settingsForm.value })
}

const newQuickShortcut = ref('')
const newQuickContent = ref('')
function addQuick() {
  if (!newQuickShortcut.value.trim() || !newQuickContent.value.trim()) return
  emit('add-quick-reply', { shortcut: newQuickShortcut.value.trim(), content: newQuickContent.value.trim() })
  newQuickShortcut.value = ''
  newQuickContent.value = ''
}

const stars = ref([])
async function loadStars() {
  try { stars.value = (await api.privateStars?.()) || [] } catch { stars.value = [] }
}
const blocks = ref([])
async function loadBlocks() {
  try { blocks.value = (await api.privateBlocks?.()) || [] } catch { blocks.value = [] }
}
async function unblockUser(uid) {
  await api.unblockPrivateUser?.(uid)
  blocks.value = blocks.value.filter(b => b.userId !== uid)
  emit('unblocked', uid)
}

// AI Coach
const aiPrompt = ref('')
const aiAnswer = ref('')
const aiError = ref('')
const aiLoading = ref(false)
watch(() => [props.aiModalOpen, props.aiInitialText], ([open, txt]) => {
  if (open) {
    aiPrompt.value = txt ? `帮我分析一下滑友提到的这个问题：${txt}` : ''
    aiAnswer.value = ''
    aiError.value = ''
  }
})
async function askAiCoach() {
  aiLoading.value = true
  aiError.value = ''
  try {
    const res = await api.aiCoachChat?.({ message: aiPrompt.value.trim() })
    aiAnswer.value = res?.reply || res?.answer || res?.content || 'AI 教练暂时没有返回内容，请稍后再试。'
  } catch (e) {
    aiError.value = e?.message || 'AI 教练服务暂不可用'
  } finally {
    aiLoading.value = false
  }
}

// Report
const reportReason = ref('广告')
const reportDetail = ref('')
function submitReport() {
  emit('submit-report', { reason: reportReason.value, detail: reportDetail.value.trim() })
  reportDetail.value = ''
}
</script>

<style scoped>
.pm-modal-backdrop, .pm-drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(15, 23, 42, 0.55);
  display: grid;
  place-items: center;
  padding: 16px;
}
.pm-drawer-backdrop {
  display: flex;
  justify-content: flex-end;
  padding: 0;
}
.pm-modal-card {
  width: min(440px, 95vw);
  max-height: 86dvh;
  display: flex;
  flex-direction: column;
  background: var(--night-surface, #fff);
  color: var(--text, #18181b);
  border-radius: 16px;
  overflow: hidden;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.25);
}
.pm-modal-card.wide { width: min(580px, 95vw); }
.pm-drawer {
  width: min(380px, 92vw);
  height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--night-surface, #fff);
  color: var(--text, #18181b);
  box-shadow: -8px 0 32px rgba(0, 0, 0, 0.18);
}
.pm-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--line, #e2e8f0);
}
.pm-modal-head h3 { margin: 0; font-size: 16px; }
.x-btn { border: 0; background: transparent; font-size: 22px; cursor: pointer; color: inherit; }
.pm-tabs {
  display: flex;
  gap: 4px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--line, #e2e8f0);
  overflow-x: auto;
}
.pm-tabs button {
  border: 0;
  background: transparent;
  color: var(--text-muted, #64748b);
  padding: 5px 10px;
  border-radius: 999px;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.pm-tabs button.active {
  background: rgba(15, 118, 110, 0.14);
  color: #0f766e;
  font-weight: 700;
}
.pm-modal-body { padding: 14px 16px; overflow-y: auto; flex: 1; }
.pm-input, .pm-select, .pm-textarea {
  width: 100%;
  padding: 8px 11px;
  border: 1px solid var(--line, #cbd5e1);
  border-radius: 10px;
  background: transparent;
  color: inherit;
  font-size: 13px;
  box-sizing: border-box;
}
.pm-form { display: flex; flex-direction: column; gap: 11px; }
.pm-form label { display: flex; flex-direction: column; gap: 5px; font-size: 13px; font-weight: 600; }
.pm-check { flex-direction: row !important; align-items: center; gap: 8px; font-weight: 500 !important; }
.pm-check input { width: auto; }
.pm-form-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
.pm-btn {
  padding: 7px 14px;
  border-radius: 10px;
  border: 1px solid var(--line, #cbd5e1);
  background: transparent;
  color: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.pm-btn.primary { background: #0f766e; border-color: #0f766e; color: #fff; }
.pm-btn.danger { background: #dc2626; border-color: #dc2626; color: #fff; }
.pm-muted { color: var(--text-muted, #64748b); font-size: 13px; margin: 6px 0; }
.pm-error { color: #dc2626; font-size: 13px; margin: 0; }
.pm-contact-list, .pm-search-results, .mini-list {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.pm-contact-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 10px;
  border: 1px solid var(--line, #e2e8f0);
  border-radius: 12px;
}
.pm-contact-info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.pm-contact-info strong { font-size: 13px; }
.pm-contact-info small { font-size: 12px; color: var(--text-muted, #64748b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pm-search-bar { display: flex; gap: 6px; padding: 10px 14px 0; }
.pm-search-bar .pm-select { width: auto; }
.pm-search-results li {
  padding: 10px 12px;
  border: 1px solid var(--line, #e2e8f0);
  border-radius: 12px;
  cursor: pointer;
}
.pm-search-results li:hover { border-color: #0f766e; }
.hit-top { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px; }
.hit-content { margin: 0 0 4px; font-size: 13px; white-space: pre-wrap; }
.hit-jump { font-size: 11px; color: #0f766e; font-weight: 600; }
.profile-body { display: flex; flex-direction: column; gap: 16px; }
.profile-hero { display: flex; flex-direction: column; gap: 6px; padding-bottom: 12px; border-bottom: 1px solid var(--line, #e2e8f0); }
.profile-tags { display: flex; gap: 6px; flex-wrap: wrap; }
.tag { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: rgba(100, 116, 139, 0.14); }
.tag.accent { background: rgba(15, 118, 110, 0.15); color: #0f766e; }
.profile-sec { display: flex; flex-direction: column; gap: 8px; }
.profile-sec h4 { margin: 0; font-size: 13px; }
.inline-add { display: grid; grid-template-columns: 120px 1fr auto; gap: 6px; }
.ai-answer-box {
  padding: 12px;
  border-radius: 12px;
  background: rgba(15, 118, 110, 0.08);
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
}
.reader-body {
  padding: 24px 28px;
  font-size: 22px;
  line-height: 1.75;
  white-space: pre-wrap;
  overflow-y: auto;
  max-height: 70dvh;
}
</style>
