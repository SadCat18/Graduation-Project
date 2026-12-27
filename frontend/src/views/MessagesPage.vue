<template>
  <section ref="pageRoot" class="messages-page" @pointerdown="markActive" @keydown="markActive">
    <div class="messages-layout" :class="{ 'has-thread': selectedConversationId }">
      <aside ref="conversationList" class="conversation-list" aria-label="私信会话列表">
        <header class="messages-header">
          <h1>私信</h1>
          <button
            class="icon-button"
            type="button"
            :disabled="loadingConversations"
            aria-label="刷新会话"
            title="刷新会话"
            @click="loadConversations({ keepSelection: true })"
          >
            <AppIcon name="refresh" :size="17" />
          </button>
        </header>

        <div class="conversation-tools">
          <label class="search-box">
            <AppIcon name="search" :size="17" />
            <input
              v-model="conversationKeyword"
              type="search"
              aria-label="搜索私信会话"
              placeholder="搜索会话"
              @input="loadConversations({ keepSelection: true, resetPage: true })"
            />
          </label>
          <label class="unread-filter">
            <input
              v-model="unreadOnly"
              type="checkbox"
              @change="loadConversations({ keepSelection: true, resetPage: true })"
            />
            未读
          </label>
        </div>

        <div class="list-heading">
          <h2>{{ hasConversationFilters ? '筛选结果' : '全部会话' }}</h2>
          <span v-if="!loadingConversations && !conversationError">{{ conversationTotal }} 个</span>
        </div>

        <div v-if="conversationError" class="inline-error inbox-error">
          <p role="alert">{{ conversationError }}</p>
          <button v-if="!conversations.length" class="btn-soft" type="button"
            @click="loadConversations({ keepSelection: true, resetPage: true })">重新加载会话</button>
        </div>
        <p v-if="loadingConversations && !conversations.length" class="muted list-status" role="status">会话加载中…</p>
        <div v-else-if="!conversations.length && !conversationError" class="empty-tip inbox-empty" role="status">
          <template v-if="hasConversationFilters">
            <strong>{{ conversationKeyword.trim() ? '找不到匹配会话' : '没有未读会话' }}</strong>
            <button type="button" class="btn-soft" @click="clearConversationFilters">清除筛选</button>
          </template>
          <template v-else>
            <strong>还没有私信</strong>
            <p>从板友的公开主页可以发起私信。</p>
            <a href="/community" @click.left.exact.prevent="router.push('/community')">去社区找滑友</a>
          </template>
        </div>

        <div v-for="conversation in conversations" :key="conversation.conversationId" class="conversation-entry">
          <button class="avatar-wrap" type="button" :disabled="!!recording"
            :aria-label="'查看' + (conversation.otherUsername || '对方') + '资料'" @click="showContact($event, conversation)">
            <img class="conversation-avatar" :src="avatarFor(conversation)" alt="" @error="fallbackAvatar" />
            <i v-if="conversation.unreadCount" aria-hidden="true"></i>
          </button>
          <button type="button" class="conversation-item"
            :class="{ active: Number(selectedConversationId) === Number(conversation.conversationId) }"
            :aria-pressed="Number(selectedConversationId) === Number(conversation.conversationId)"
            @click="selectConversation(conversation.conversationId)">
            <span class="conversation-copy">
              <span class="conversation-topline">
                <strong>{{ conversation.otherUsername || '滑手' }}</strong>
                <small>{{ formatConversationTime(conversation.lastMessageTime) }}</small>
              </span>
              <span v-if="drafts.has(Number(conversation.conversationId))" class="conversation-preview conversation-draft">有未发送草稿</span>
              <span v-else class="conversation-preview">{{ conversation.lastMessageContent || '还没有消息' }}</span>
            </span>
            <span v-if="conversation.unreadCount" class="unread-dot" :aria-label="`${conversation.unreadCount} 条未读消息`">{{ conversation.unreadCount }}</span>
          </button>
        </div>

        <button
          v-if="hasMoreConversations"
          class="load-more"
          type="button"
          :disabled="loadingConversations"
          @click="loadMoreConversations"
        >
          加载更多会话
        </button>
      </aside>

      <PrivateChatHistory :visible="historyOpen" :conversation-id="selectedConversationId"
        :counterparty="activeConversation?.otherUsername || '对方'" @close="historyOpen = false" />
      <SocialModal :visible="sparkOpen" title="聊天火花" @close="sparkOpen = false">
        <div v-if="spark" class="spark-info">
          <strong>{{ spark.days ? (spark.capped ? '366 天以上' : '已续 ' + spark.days + ' 天') : '还没有连续记录' }}</strong>
          <p role="status">{{ sparkHint }}</p>
          <p>按北京时间算，同一天双方都发过一条消息才续上。火花只在你们的会话里显示。</p>
        </div>
      </SocialModal>
      <section ref="threadPanel" class="message-thread" aria-label="私信对话"
        @dragover="allowFileDrop" @drop="dropFiles">
        <div v-if="!selectedConversationId" class="thread-empty">
          <span class="thread-empty-icon"><AppIcon name="message" :size="26" /></span>
          <template v-if="conversations.length">
            <strong>选择一个会话</strong>
            <p>从左侧选择想继续的对话。</p>
          </template>
          <template v-else-if="loadingConversations">
            <strong>正在打开私信</strong>
          </template>
          <template v-else-if="conversationError">
            <strong>暂时没加载成功</strong>
            <p>可刷新左侧的会话列表。</p>
          </template>
          <template v-else-if="hasConversationFilters">
            <strong>没有可打开的会话</strong>
            <p>清除筛选或换个关键词试试。</p>
          </template>
          <template v-else>
            <strong>你的对话会显示在这里</strong>
            <p>从社区认识滑友，打开对方主页就能发起私信。</p>
          </template>
        </div>

        <template v-else>
          <div class="thread-header">
            <button class="thread-back icon-button" type="button" aria-label="返回会话列表" @click="router.push('/messages')">
              <AppIcon name="arrow-left" :size="16" />
            </button>
            <button class="avatar-wrap" type="button" aria-label="查看对方资料"
              :disabled="!!recording" @click="showContact($event, activeConversation)">
              <img class="thread-avatar" :src="avatarFor(activeConversation)" alt="" @error="fallbackAvatar" />
            </button>
            <div class="thread-identity">
              <h2>{{ activeConversation?.otherUsername || '私信会话' }}</h2>
              <p>{{ activeConversation?.lastMessageTime ? `最近消息 ${formatConversationTime(activeConversation.lastMessageTime)}` : '开始新的对话' }}</p>
            </div>
            <button v-if="spark" type="button" class="thread-spark icon-button"
              aria-label="聊天火花" title="聊天火花" @click="sparkOpen = true">
              <span aria-hidden="true" :class="{ lit: spark.days > 0 }">✦</span>
              <span v-if="spark.days > 0" aria-hidden="true">{{ spark.capped ? '366+' : spark.days }}</span>
            </button>
            <button class="thread-history icon-button" type="button"
              aria-label="查找聊天记录" title="查找聊天记录" @click="historyOpen = true">
              <AppIcon name="search" :size="17" />
            </button>
            <button
              class="thread-refresh icon-button"
              type="button"
              :disabled="loadingMessages"
              aria-label="刷新当前对话"
              title="刷新当前对话"
              @click="loadMessages(selectedConversationId)"
            >
              <AppIcon name="refresh" :size="17" />
            </button>
          </div>

          <div ref="messageScroller" class="message-scroll" @scroll="handleMessageScroll">
            <button
              v-if="hasMoreMessages"
              class="load-older"
              type="button"
              :disabled="loadingMoreMessages"
              @click="loadOlderMessages"
            >
              {{ loadingMoreMessages ? '加载中...' : '加载更早消息' }}
            </button>
            <p v-if="olderError" class="inline-error">{{ olderError }}</p>
            <p v-if="loadingMessages" class="muted">消息加载中...</p>
            <p v-else-if="messageError" class="inline-error">{{ messageError }}</p>
            <div v-else-if="!messages.length" class="empty-tip">这段会话还没有消息。</div>
            <template v-if="!loadingMessages && !messageError">
              <template v-for="(message, index) in messages" :key="message.clientId || message.messageId">
                <div v-if="times[index].date && times[index].date !== times[index - 1]?.date" class="date-divider">
                  <span>{{ times[index].date === today ? '今天' : times[index].date }}</span>
                </div>
                <div
                  :data-message-id="message.messageId"
                  class="message-row"
                  :class="{ mine: isMine(message), failed: message.deliveryStatus === 'failed' }"
                >
                  <button class="avatar-wrap" type="button" :aria-label="isMine(message) ? '查看我的资料' : '查看对方资料'"
                    :disabled="!!recording" @click="showContact($event, activeConversation, isMine(message))">
                    <img class="message-avatar" :src="isMine(message) ? myAvatar : avatarFor(activeConversation)" alt="" @error="fallbackAvatar" />
                  </button>
                  <div class="message-stack">
                    <div class="message-bubble">
                      <blockquote v-if="message.replyTo" class="quote">{{ quoteText(message.replyTo) }}</blockquote>
                      <button v-if="message.messageType === 'voice'" type="button" class="voice-play"
                        :style="{ width: 76 + Math.min(60, message.attachment.durationMs / 1000) * 2 + 'px' }"
                        :class="{ sounding: audible === (message.messageId || message.clientId) }"
                        :disabled="!!recording" @click="playVoice(message)">
                        <svg width="21" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                          <path d="M3 10h3l5-4v12l-5-4H3Z" fill="currentColor" />
                          <path d="M15 9q3 3 0 6" /><path d="M18 5q7 7 0 14" />
                        </svg>
                        <span class="voice-label">{{ playing === (message.messageId || message.clientId) ? '暂停' : '播放语音' }}</span>
                        {{ Math.ceil(message.attachment.durationMs / 1000) }}″
                      </button>
                      <MessageVideo v-else-if="message.messageType === 'video'" :message="message" :signal="media.signal" @resize="isNearBottom() && scrollToBottom()"
                        :disabled="!!recording" @open="stopAudio" />
                      <MessageAttachment v-else-if="message.attachment" :message="message" :thumbnails="thumbnails" />
                      <p v-else>{{ message.content }}</p>
                      <i v-if="unheard(message)" class="unheard" aria-label="未听"></i>
                    </div>
                    <span class="message-meta">
                      {{ times[index].time }}
                      <template v-if="message.deliveryStatus === 'sending' && message.transfer">
                        <em>{{ message.transfer.text }}</em>
                        <button v-if="message.transfer.cancel" class="message-action" type="button" @click="message.transfer.cancel">取消</button>
                      </template>
                      <em v-else-if="message.deliveryStatus === 'sending'">{{ message.photo ? '发送中 ' + message.photo.percent + '%' : '发送中...' }}</em>
                      <em v-else-if="message.deliveryStatus === 'failed'">发送失败</em>
                      <em v-else-if="isMine(message)">{{ message.readStatus === '1' ? '已读' : '已发送' }}</em>
                      <button v-if="message.messageId" class="message-action" type="button" @click="reply(message)">引用</button>
                      <button v-if="message.messageId && message.messageType === 'image' && !isMine(message)"
                        type="button" class="message-action" :disabled="savingSticker" @click="saveSticker(message)">收藏表情</button>
                    </span>
                    <button v-if="message.deliveryStatus === 'failed' && message.replyTo" class="message-action"
                      type="button" :disabled="sendingMessage" @click="message.replyTo = null">取消引用</button>
                    <button
                      v-if="message.deliveryStatus === 'failed'"
                      class="retry-link"
                      type="button"
                      :disabled="sendingMessage"
                      @click="retryMessage(message)"
                    >
                      重试
                    </button>
                  </div>
                </div>
              </template>
            </template>
            <button v-if="hasNewMessages" class="new-message-tip" type="button" @click="scrollToBottom()">
              有新消息
            </button>
          </div>

          <p v-if="sendError" role="alert" class="composer-error">{{ sendError }}</p>
          <form class="composer" @submit.prevent="sendMessage">
            <div v-if="holding" class="hold-meter" :class="{ cancelling }" role="status">
              <strong>{{ cancelling ? '松开取消' : recording === '录音中' ? '松开发送 · 上滑取消' : recording }}</strong>
              <template v-if="recording === '录音中'">
                <div><i v-for="(level, index) in levels" :key="index" :style="{ height: level + 'px' }" /></div>
                {{ 60 - seconds }} 秒
              </template>
            </div>
            <div v-else-if="recording" class="voice-controls">
              <span role="status">{{ recording }}{{ recording === '录音中' ? ' ' + seconds + 's / 60s' : '' }}</span>
              <button type="button" @click="cancelVoice">取消</button>
              <button v-if="recording === '录音中'" type="button" class="btn-primary" @click="stopRecording">停止</button>
            </div>
            <button v-show="!recording || holding" class="icon-button" type="button" :aria-label="voiceMode ? '切换键盘' : '录制语音'"
              :disabled="!!recording || !!pendingFile || sendingMessage || loadingMessages" @click="switchVoice">
              <svg v-if="voiceMode" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <path d="M5 9h2m2 0h2m2 0h2m2 0h2M5 12h2m2 0h2m2 0h2m2 0h2M8 15h8" />
              </svg>
              <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                <rect x="9" y="2" width="6" height="13" rx="3" />
                <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6" />
              </svg>
            </button>
            <StickerPicker v-if="stickersOpen" @select="selectSticker" @close="stickersOpen = false" />
            <button v-show="!recording || holding" class="icon-button sticker-toggle" type="button" aria-label="表情包" :aria-expanded="stickersOpen"
              :disabled="!!recording || sendingMessage || loadingMessages" @click="toggleStickers">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path stroke-linecap="round" d="M9 10v.4m6-.4v.4M8 14a5 5 0 0 0 8 0" />
              </svg>
            </button>
            <div :key="selectedConversationId" hidden>
              <input ref="picker" type="file" accept=".jpg,.jpeg,.png,.mp4,.mov,.m4v,.webm,.pdf,.docx,.xlsx,.pptx,.zip,.txt,.md" @change="pickFile" />
              <input ref="photo" type="file" accept="image/*" capture="environment" @change="pickFile" />
              <input ref="movie" type="file" accept="video/*" capture="environment" @change="pickFile" />
              <input ref="album" type="file" accept="image/*,video/*" @change="pickFile" />
            </div>
            <dialog ref="attachmentMenu" class="attachment-menu" aria-label="选择附件" @click.self="attachmentMenu.close()">
              <div>
                <button type="button" @click="chooseSource(photo)">拍照</button>
                <button type="button" @click="chooseSource(movie)">录像</button>
                <button type="button" @click="chooseSource(album)">相册</button>
                <button type="button" @click="chooseSource(picker)">文件</button>
                <button type="button" @click="attachmentMenu.close()">取消</button>
              </div>
            </dialog>
            <button v-show="(!recording || holding) && (!mobile || !showSend)" type="button" class="icon-button attach" aria-label="选择图片或文件" :title="fileHint"
              :disabled="!!recording || sendingMessage || loadingMessages" @click="openAttachments">
              <svg v-if="mobile" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
                <circle cx="12" cy="12" r="9" /><path d="M7 12h10M12 7v10" />
              </svg>
              <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M21 11 12 20a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8.5-8.5" />
              </svg>
            </button>
            <div v-show="!recording || holding" class="composer-input">
              <div v-if="replyTo" class="quote pending-quote">
                <span>{{ quoteText(replyTo) }}</span>
                <button type="button" aria-label="取消引用" @click="cancelReply">×</button>
              </div>
              <div v-if="pendingFile" class="chosen-file">
                <MessageVideo v-if="pendingVideo" :file="pendingFile" :signal="media.signal" @open="stopAudio" />
                <img v-else-if="pendingImage" :src="pendingImage.url" alt="待发送图片" />
                <label v-if="pendingVideo" class="original-option">
                  <input v-model="originalVideo" type="checkbox" />原画
                </label>
                <label v-else-if="pendingImage" class="original-option">
                  <input v-model="pendingImage.original" type="checkbox" />原图
                </label>
                <button v-if="isVoice(pendingFile)" class="voice-play" type="button" @click="playVoice(pendingFile)">
                  {{ playing === 'preview' ? '暂停' : '试听' }} {{ voiceSeconds(pendingFile) }}″
                </button>
                <span v-else-if="!pendingVideo" :title="pendingFile.name">{{ pendingFile.name }}</span>
                <button type="button" aria-label="移除附件" @click="removeAttachment">×</button>
              </div>
              <button v-if="voiceMode" type="button" class="hold-button"
                :disabled="sendingMessage || loadingMessages" @contextmenu.prevent
                @pointerdown.prevent="beginHold" @pointermove.prevent="moveHold" @pointerup.prevent="endHold"
                @pointercancel="cancelVoice" @lostpointercapture="lostHold">
                {{ holding ? cancelling ? '松开取消' : '松开发送' : '按住说话' }}
              </button>
              <textarea v-show="!voiceMode"
                ref="editor"
                v-model="messageInput"
                maxlength="1000"
                rows="1"
                aria-label="撰写私信"
                placeholder="输入消息..."
                @paste="pasteFile"
                @keydown.enter="handleEnter"
              ></textarea>
              <span class="composer-meta">
                <small>Enter 发送，Shift + Enter 换行</small>
                <b>{{ remainingChars }} / 1000</b>
              </span>
            </div>
            <button v-show="!recording && (!mobile || showSend)" ref="sendButton" @mousedown.prevent class="btn-primary" type="submit" :disabled="sendDisabled">
              {{ sendingMessage ? '发送中...' : isVoice(pendingFile) ? '发语音' : pendingVideo ? '发视频' : pendingFile ? '发附件' : '发送' }}
            </button>
          </form>
        </template>
      </section>
    </div>
    <MessageProfile v-if="contact" :contact="contact" @close="contact = null" />
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { gsap } from 'gsap'
import { useRoute, useRouter } from 'vue-router'
import { unheard, useMessageVoice } from '../utils/messageVoice'
import { prepareImage } from '../utils/messageImage'
import { compressVideo, videoProgress } from '../utils/messageVideo'
import { videoThumbnail } from '../utils/videoThumbnail'
import MessageProfile from '../components/MessageProfile.vue'
import MessageVideo from '../components/MessageVideo.vue'
import MessageAttachment from '../components/MessageAttachment.vue'
import AppIcon from '../components/AppIcon.vue'
import { api } from '../api'
import { getRole, getToken, getAuthChangedEventName } from '../utils/auth'
import { notify } from '../utils/toast'
import StickerPicker from '../components/StickerPicker.vue'
import PrivateChatHistory from '../components/PrivateChatHistory.vue'
import SocialModal from '../components/SocialModal.vue'
import { normalizeMediaUrl } from '../utils/url'

const route = useRoute()
const router = useRouter()
const defaultAvatar = '/fallback/avatar.svg'
const myAvatar = ref(defaultAvatar)
let profileSequence = 0
function fallbackAvatar(event) {
  const img = event.currentTarget
  if (img.getAttribute('src') !== defaultAvatar) img.src = defaultAvatar
}
const MESSAGE_PAGE_SIZE = 30
const CONVERSATION_PAGE_SIZE = 20
const POLL_INTERVAL_MS = 10000
const ACTIVE_INTERVAL_MS = 2500
let pendingReceipt = 0
let lastActivity = Date.now()
function markActive() { lastActivity = Date.now() }

const conversations = ref([])
const messages = ref([])
const selectedConversationId = ref(null)
const currentUserId = ref(null)
const loadingConversations = ref(false)
const loadingMessages = ref(false)
const loadingMoreMessages = ref(false)
const sendingMessage = ref(false)
const conversationError = ref('')
const messageError = ref('')
const olderError = ref('')
const sendError = ref('')
const editor = ref(null)
const drafts = reactive(new Map())
const historyOpen = ref(false), sparkOpen = ref(false), spark = ref(null)
let lastSparkPollAt = 0, sparkSequence = 0
const sparkHint = computed(() => ({
  BOTH: '今天已续上。', MINE: '你今天发过消息了，等对方也发一条。',
  THEIRS: '对方今天发过消息了，你发一条就能续上。', NONE: '今天双方都还没有发消息。'
})[spark.value?.todayState])
async function updateSpark() {
  const id = selectedConversationId.value
  if (!id || document.hidden || disposed || !ownerToken || ownerToken !== getToken()) return
  const request = ++sparkSequence
  lastSparkPollAt = Date.now()
  try {
    const result = await api.privateConversationSpark(id)
    if (request === sparkSequence && !disposed && id === selectedConversationId.value && ownerToken === getToken()
      && Number.isInteger(result?.days) && ['BOTH','MINE','THEIRS','NONE'].includes(result.todayState)) spark.value = result
  } catch { /* The chat itself works even if the optional spark is unavailable. */ }
}
watch(selectedConversationId, () => {
  ++sparkSequence
  spark.value = null; historyOpen.value = false; sparkOpen.value = false
  void updateSpark()
})
const replyTo = ref(null)
const stickersOpen = ref(false)
const savingSticker = ref(false)
let ownerToken = getToken()
const pendingImage = ref(null)
const thumbnails = new Map()
const picker = ref(null)
const photo = ref(null)
const movie = ref(null)
const album = ref(null)
const attachmentMenu = ref(null)
const pendingFile = ref(null)
const originalVideo = ref(false)
const videoTypes = {
  '.mp4': ['video/mp4'],
  '.mov': ['video/quicktime'],
  '.m4v': ['video/mp4', 'video/x-m4v'],
  '.webm': ['video/webm']
}

const pendingVideo = computed(() => pendingFile.value?.type.startsWith('video/'))
const fileHint = '支持 MP4、MOV、M4V、WebM（最多 2 GiB）、JPG、JPEG、PNG（最多 10 MiB、2500 万像素）和 PDF、DOCX、XLSX、PPTX、ZIP、UTF-8 TXT / MD（最多 20 MiB）'
const messageInput = ref('')
const conversationKeyword = ref('')
const unreadOnly = ref(false)
const hasConversationFilters = computed(() => unreadOnly.value || Boolean(conversationKeyword.value.trim()))
function clearConversationFilters() {
  conversationKeyword.value = ''
  unreadOnly.value = false
  return loadConversations({ keepSelection: true, resetPage: true })
}
const conversationPage = ref(1)
const conversationTotal = ref(0)
const hasMoreConversations = ref(false)
const nextBeforeMessageId = ref(null)
const hasMoreMessages = ref(false)
const hasNewMessages = ref(false)
const pageRoot = ref(null)
const conversationList = ref(null)
const threadPanel = ref(null)
const messageScroller = ref(null)
const sendButton = ref(null)
let pollTimer = null
let disposed = false
let threadEpoch = 0
let messageLoadSequence = 0
let conversationLoadSequence = 0
let conversationRequestSequence = 0
let syncedThrough = 0
let confirmedReadId = 0
let readingThrough = 0
let pollInFlight = false
let pollFailureReported = false

const voiceMode = ref(false)
const mobile = ref(window.innerWidth <= 760)
const { recording, seconds, playing, audible, startRecording, stopRecording, cancelVoice, playVoice, stopAudio,
  beginHold, moveHold, endHold, lostHold, cancelling, levels, holding } =
  useMessageVoice(pendingFile, sendError, messages, file => {
    if (ownerToken && ownerToken === getToken() && selectedConversationId.value && !disposed) sendOptimistic('[语音]', null, file)
  })

function switchVoice() {
  if (!mobile.value) return startRecording()
  stickersOpen.value = false
  voiceMode.value = !voiceMode.value
  if (!voiceMode.value) nextTick(() => editor.value?.focus())
}

function toggleStickers() {
  voiceMode.value = false
  stickersOpen.value = !stickersOpen.value
  if (!stickersOpen.value) nextTick(() => editor.value?.focus())
}

function resizeComposer() {
  const narrow = window.innerWidth <= 760
  if (narrow !== mobile.value) {
    cancelVoice()
    voiceMode.value = false
    mobile.value = narrow
  }
}
const isVoice = file => file?.name === 'voice.wav' && file.type === 'audio/wav'
const voiceSeconds = file => Math.ceil((file.size - 44) / 32000)

function captureThread() { return { id: selectedConversationId.value, epoch: threadEpoch } }
function isCurrentThread(context) {
  return !disposed && ownerToken === getToken() && context.epoch === threadEpoch && context.id === selectedConversationId.value
}
let media = new AbortController()
function changeThread(id) {
  contact.value = null
  markActive()
  voiceMode.value = false
  media.abort()
  thumbnails.clear()
  media = new AbortController()
  if (attachmentMenu.value?.open) attachmentMenu.value.close()
  cancelVoice()
  if (selectedConversationId.value && messageInput.value.trim()) drafts.set(Number(selectedConversationId.value), messageInput.value)
  messageInput.value = drafts.get(Number(id)) || ''
  drafts.delete(Number(id))
  clearAttachment()
  replyTo.value = null
  stickersOpen.value = false
  savingSticker.value = false
  ++threadEpoch
  ++messageLoadSequence
  pendingReceipt = syncedThrough = confirmedReadId = readingThrough = 0
  olderError.value = ''
  selectedConversationId.value = id
  messages.value = []
  nextBeforeMessageId.value = null
  hasMoreMessages.value = false
  loadingMessages.value = false
  loadingMoreMessages.value = false
  sendingMessage.value = false
  messageError.value = ''
  sendError.value = ''
  hasNewMessages.value = false
}

const activeConversation = computed(() => {
  const selectedId = Number(selectedConversationId.value)
  return conversations.value.find(item => Number(item.conversationId) === selectedId) || null
})

const remainingChars = computed(() => messageInput.value.length)
const showSend = computed(() => !!pendingFile.value || (!voiceMode.value && !!messageInput.value.trim()))
const sendDisabled = computed(() => !!recording.value || sendingMessage.value || loadingMessages.value ||
  (!pendingFile.value && (!messageInput.value.trim() || messageInput.value.length > 1000)))

function quoteText(quote) {
  if (quote.available === false) return '原消息不可用'
  const author = quote.mine ? '我' : activeConversation.value?.otherUsername || '对方'
  return `${author}：${quote.preview}`
}

function reply(message) {
  const follow = isNearBottom()
  const chars = Array.from(message.content || '')
  const preview = message.messageType === 'video' ? '[视频]' : message.messageType === 'voice' ? '[语音]' : message.messageType === 'image' ? '[图片]'
    : message.messageType === 'file' ? '[文件] ' + message.attachment.fileName
      : chars.slice(0, 80).join('') + (chars.length > 80 ? '…' : '')
  replyTo.value = { messageId: message.messageId, mine: isMine(message), preview }
  editor.value.focus({ preventScroll: true })
  if (follow) scrollToBottom()
}

function cancelReply() {
  replyTo.value = null
  sendError.value = ''
  editor.value.focus()
}

function selectSticker(file) {
  stickersOpen.value = false
  stageAttachment([file])
}

async function saveSticker(message) {
  if (savingSticker.value) return
  const context = captureThread()
  savingSticker.value = true
  try {
    await api.saveMessageSticker(context.id, message.messageId)
    if (isCurrentThread(context)) notify('已添加到我的表情', 'success')
  } catch (error) {
    if (isCurrentThread(context)) notify(error.message || '收藏失败，请重试', 'error')
  } finally {
    if (isCurrentThread(context)) savingSticker.value = false
  }
}

function clearAttachment() {
  if (isVoice(pendingFile.value)) stopAudio()
  pendingImage.value?.dispose()
  pendingImage.value = null
  pendingFile.value = null
  originalVideo.value = false
}

function removeAttachment() {
  clearAttachment()
  sendError.value = ''
  editor.value.focus()
}

function openAttachments() {
  if (pendingFile.value) {
    sendError.value = '请先发送或移除当前附件'
    return
  }
  if (window.matchMedia('(max-width: 760px)').matches) attachmentMenu.value.showModal()
  else picker.value.click()
}

function chooseSource(input) {
  attachmentMenu.value.close()
  input.click()
}

function pickFile(event) {
  if (![picker, photo, movie, album].some(input => input.value === event.target)) return
  stageAttachment(event.target.files)
  event.target.value = ''
}

function pasteFile(event) {
  const files = event.clipboardData?.files
  if (!files?.length) return
  event.preventDefault()
  stageAttachment(files)
}

function allowFileDrop(event) {
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
}

function dropFiles(event) {
  const files = event.dataTransfer?.files
  if (!files?.length) return
  event.preventDefault()
  stageAttachment(files)
}

function stageAttachment(files) {
  if (recording.value || !files.length || !selectedConversationId.value || loadingMessages.value || sendingMessage.value) return
  editor.value.focus()
  if (pendingFile.value) {
    sendError.value = '请先发送或移除当前附件'
    return
  }
  if (files.length !== 1) {
    sendError.value = '一次只能发送一个附件'
    return
  }
  let file = files[0]
  sendError.value = ''
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
  const image = ['.jpg', '.jpeg', '.png'].includes(ext)
  const video = videoTypes[ext]
  const mime = file.type.split(';')[0].trim().toLowerCase()
  if (!file.size) sendError.value = '不能发送空文件'
  else if (file.name.length > 150 || /[\\/\p{Cc}]/u.test(file.name)) sendError.value = '请使用不含路径和控制字符的文件名，最多 150 个字符'
  else if (['.heic', '.heif'].includes(ext) || /^image\/hei[cf]/.test(mime)) sendError.value = '暂不支持 HEIC / HEIF，请选择 JPEG 或 PNG 图片'
  else if (video ? mime && !video.includes(mime) : mime.startsWith('video/')) sendError.value = '视频格式与扩展名不匹配'
  else if (!picker.value.accept.split(',').includes(ext) || file.size > (video ? 2048 : image ? 10 : 20) * 1048576) sendError.value = fileHint
  else {
    const follow = isNearBottom()
    if (video && (!mime || file.type !== mime)) file = new File([file], file.name, { type: mime || video[0], lastModified: file.lastModified })
    voiceMode.value = false
    pendingFile.value = file
    if (image) pendingImage.value = prepareImage(file, media.signal)
    if (follow) scrollToBottom()
  }
}

function handleEnter(event) {
  if (event.isComposing || event.keyCode === 229 || event.target.composing || event.shiftKey) return
  event.preventDefault()
  if (!event.repeat) sendMessage()
}

function normalizeList(value) {
  if (Array.isArray(value)) return value
  if (Array.isArray(value?.list)) return value.list
  return []
}

function normalizeConversationPage(value) {
  return {
    list: normalizeList(value),
    total: Number(value?.total ?? normalizeList(value).length),
    totalPages: Number(value?.totalPages ?? 1)
  }
}

function normalizeMessagePage(value) {
  return {
    list: normalizeList(value),
    nextBeforeMessageId: value?.nextBeforeMessageId ?? null,
    hasMore: Boolean(value?.hasMore)
  }
}

function normalizeConversationId(value) {
  const id = Number(value)
  return Number.isFinite(id) && id > 0 ? id : null
}

const shanghai = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
})

function messageTime(value) {
  // Legacy offset-free values are already Shanghai wall time.
  const iso = String(value || '').replace(' ', 'T')
  const stamp = Date.parse(/(Z|[+-]\d\d:\d\d)$/i.test(iso) ? iso : iso + '+08:00')
  if (!Number.isFinite(stamp)) return { date: '', time: '' }
  const [date, time] = shanghai.format(stamp).split(' ')
  return { date, time }
}

const today = ref(messageTime(new Date().toISOString()).date)
const times = computed(() => messages.value.map(message => messageTime(message.createTime)))

function formatConversationTime(value) {
  const { date, time } = messageTime(value)
  if (date === today.value) return time
  return date.slice(0, 4) === today.value.slice(0, 4) ? date.slice(5) : date
}

const contact = ref(null)
function showContact(event, conversation, mine = false) {
  if (recording.value || (!mine && !conversation) || ownerToken !== getToken()) return
  event.currentTarget.focus({ preventScroll: true })
  contact.value = { mine, conversation, avatar: mine ? myAvatar.value : avatarFor(conversation) }
}

function avatarFor(conversation) {
  return normalizeMediaUrl(conversation?.otherAvatar) || defaultAvatar
}

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

function scopedElements(selector) {
  return pageRoot.value ? gsap.utils.toArray(selector, pageRoot.value) : []
}

function animatePageEnter() {
  if (prefersReducedMotion()) return
  const conversationItems = scopedElements('.conversation-item').slice(0, 8)
  const header = scopedElements('.messages-header')
  const timeline = gsap.timeline({ defaults: { ease: 'power2.out' } })

  timeline
    .from(header, { y: 6, duration: 0.20 }, 0)
    .from(conversationList.value, { x: -8, duration: 0.22 }, 0.04)
  if (!mobile.value) timeline.from(threadPanel.value, { y: 8, duration: 0.24 }, 0.08)

  if (conversationItems.length) {
    timeline.from(conversationItems, { y: 5, duration: 0.18, stagger: 0.025 }, 0.12)
  }
}

function animateThreadSwitch() {
  if (mobile.value || prefersReducedMotion() || !threadPanel.value) return
  // The messages and editor may already be onscreen while the read receipt completes.
  // Animate the heading only; never blank or move the conversation or focused editor.
  gsap.fromTo(
    scopedElements('.thread-header'),
    { y: 4 },
    { y: 0, duration: 0.18, ease: 'power2.out', overwrite: 'auto' }
  )
}

function animateSendPress() {
  if (prefersReducedMotion() || !sendButton.value) return
  gsap.fromTo(
    sendButton.value,
    { scale: 0.96 },
    { scale: 1, duration: 0.18, ease: 'back.out(2.2)', overwrite: 'auto' }
  )
}

function isMine(message) {
  if (typeof message.mine === 'boolean') return message.mine
  // Legacy rows without mine belong to user-to-user conversations only.
  if (getRole() === 'ADMIN' || activeConversation.value?.otherRole === 'ADMIN') {
    return message.senderRole === getRole()
  }
  if (currentUserId.value != null) {
    return Number(message.senderId) === Number(currentUserId.value)
  }
  return activeConversation.value
    ? Number(message.senderId) !== Number(activeConversation.value.otherUserId)
    : false
}

function isNearBottom() {
  const el = messageScroller.value
  return !!el && el.scrollHeight - el.scrollTop - el.clientHeight < 96
}

function scrollToBottom(context = captureThread()) {
  return nextTick(() => {
    if (!isCurrentThread(context)) return
    if (messageScroller.value) messageScroller.value.scrollTop = messageScroller.value.scrollHeight
    hasNewMessages.value = false
  })
}

function applyReceipts(incoming) {
  const lastReadId = incoming.reduce((id, item) =>
    isMine(item) && item.readStatus === '1' ? Math.max(id, Number(item.messageId)) : id, 0)
  if (lastReadId) {
    for (const item of messages.value) {
      if (item.messageId && Number(item.messageId) <= lastReadId && isMine(item) && item.readStatus !== '1') {
        item.readStatus = '1'
      }
    }
  }
  return lastReadId
}

function mergeMessages(incoming) {
  const existing = new Map(messages.value.map(item => [String(item.messageId), item]))
  const fresh = incoming.filter(item => {
    const id = String(item.messageId)
    const row = existing.get(id)
    if (row && item.voiceListened === true) row.voiceListened = true
    if (row && item.replyTo?.available === false) row.replyTo = item.replyTo
    if (Number(item.messageId) <= syncedThrough || row) return false
    existing.set(id, item)
    return true
  })
  if (fresh.length) {
    messages.value = [...messages.value, ...fresh].sort((a, b) =>
      Number(a.messageId || Infinity) - Number(b.messageId || Infinity))
  }
  return fresh.length
}

// A send response alone cannot establish that intervening messages were fetched.
async function pollMessages(id, current) {
  const pages = []
  let beforeMessageId
  do {
    const params = { size: MESSAGE_PAGE_SIZE }
    if (beforeMessageId) params.beforeMessageId = beforeMessageId
    const page = normalizeMessagePage(await api.privateMessages(id, params))
    if (!current()) return null
    pages.push(page.list)
    if (!page.hasMore || page.list.some(item => Number(item.messageId) === syncedThrough)) break
    const cursor = Number(page.nextBeforeMessageId)
    if (!cursor || cursor >= (beforeMessageId || Infinity)) throw new Error('消息分页游标无效')
    beforeMessageId = cursor
  } while (true)
  return pages.reverse().flat()
}

async function refreshOlderReceipt(id, firstFetchedId, lastReadId, current) {
  // One exclusive cursor targets the newest pending outgoing row outside this poll.
  const index = messages.value.findLastIndex(item => isMine(item) && item.readStatus === '0' &&
    Number(item.messageId) > lastReadId && Number(item.messageId) < firstFetchedId)
  if (index < 0) return
  const beforeMessageId = messages.value[index + 1]?.messageId || firstFetchedId
  const page = normalizeMessagePage(await api.privateMessages(id, { beforeMessageId, size: MESSAGE_PAGE_SIZE }))
  if (current()) applyReceipts(page.list)
}

function handleMessageScroll() {
  if (isNearBottom()) {
    hasNewMessages.value = false
  }
}

async function loadCurrentUser() {
  const request = ++profileSequence
  const role = getRole()
  try {
    const user = await (role === 'ADMIN' ? api.adminProfile() : api.profile())
    if (disposed || request !== profileSequence || ownerToken !== getToken() || role !== getRole()) return
    currentUserId.value = role === 'ADMIN' ? null : user?.userId ?? null
    myAvatar.value = normalizeMediaUrl(user?.avatar) || defaultAvatar
  } catch {
    // Keep the last known identity on transient failures.
  }
}

async function refreshConversations(options = {}) {
  const page = options.page || conversationPage.value
  const request = ++conversationRequestSequence
  const current = () => !disposed && request === conversationRequestSequence && (!options.guard || options.guard())
  let data
  try {
    data = await api.privateConversations({ page, size: CONVERSATION_PAGE_SIZE, keyword: conversationKeyword.value.trim(), unreadOnly: unreadOnly.value })
  } catch (error) {
    if (!current()) return false
    throw error
  }
  if (!current()) return false
  const result = normalizeConversationPage(data)
  conversationTotal.value = result.total
  hasMoreConversations.value = page < result.totalPages
  conversationPage.value = page
  conversations.value = options.append
    ? [...new Map([...conversations.value, ...result.list].map(item => [String(item.conversationId), item])).values()]
    : result.list
  await nextTick()
  if (!current()) return false
  return true
}

async function loadConversations(options = {}) {
  if (options.resetPage) conversationPage.value = 1
  const request = ++conversationLoadSequence
  const context = captureThread()
  const current = () => request === conversationLoadSequence && isCurrentThread(context)
  loadingConversations.value = true
  conversationError.value = ''
  try {
    if (!await refreshConversations({ page: conversationPage.value, guard: current }) || !current()) return
    const routeConversationId = normalizeConversationId(route.params.conversationId)
    const keptConversationId = options.keepSelection ? normalizeConversationId(selectedConversationId.value) : null
    const nextConversationId = routeConversationId || keptConversationId
    if (nextConversationId) await selectConversation(nextConversationId, { syncRoute: Boolean(routeConversationId), skipConversationRefresh: true })
    else changeThread(null)
  } catch (error) {
    if (current()) conversationError.value = error?.message || '会话加载失败，请稍后重试'
  } finally {
    if (!disposed && request === conversationLoadSequence) loadingConversations.value = false
  }
}

async function loadMoreConversations() {
  if (loadingConversations.value || !hasMoreConversations.value) return
  const request = ++conversationLoadSequence
  const current = () => !disposed && request === conversationLoadSequence
  const nextPage = conversationPage.value + 1
  loadingConversations.value = true
  conversationError.value = ''
  try {
    // The page cursor is committed by refreshConversations only after a successful response.
    await refreshConversations({ page: nextPage, append: true, guard: current })
  } catch (error) {
    if (current()) conversationError.value = error?.message || '更多会话加载失败'
  } finally {
    if (current()) loadingConversations.value = false
  }
}

async function selectConversation(conversationId, options = {}) {
  const normalizedId = normalizeConversationId(conversationId)
  if (!normalizedId || disposed) return
  if (normalizedId !== selectedConversationId.value) changeThread(normalizedId)
  messageError.value = ''
  sendError.value = ''
  hasNewMessages.value = false
  if (options.syncRoute !== false && String(route.params.conversationId || '') !== String(normalizedId)) router.push(`/messages/${normalizedId}`)
  await loadMessages(normalizedId)
}

async function markVisibleMessagesRead(context, current) {
  const el = messageScroller.value
  if (!current() || contact.value || historyOpen.value || sparkOpen.value || document.hidden || loadingMessages.value || readingThrough || !isNearBottom()) return false
  const received = messages.value.findLast(item => item.messageId && !isMine(item))
  if (!received || Number(received.messageId) <= confirmedReadId || Number(received.messageId) > syncedThrough) return false
  const row = el.querySelector(`[data-message-id="${received.messageId}"]`)
  if (!row) return false
  const box = el.getBoundingClientRect()
  const rect = row.getBoundingClientRect()
  if (Math.min(box.bottom, rect.bottom, window.innerHeight) <= Math.max(box.top, rect.top, 0)) return false

  const lastReadMessageId = syncedThrough
  readingThrough = lastReadMessageId
  try {
    await api.readPrivateConversation(context.id, { lastReadMessageId })
    if (!isCurrentThread(context)) return false
    confirmedReadId = lastReadMessageId
    return true
  } catch (_) {
    // Keep the same boundary eligible on the next visible poll.
    return false
  } finally {
    if (isCurrentThread(context)) readingThrough = 0
  }
}

async function refreshThreadSummary(current) {
  try {
    if (await refreshConversations({ guard: current }) && current()) conversationError.value = ''
  } catch (error) {
    if (current()) conversationError.value = error?.message || '会话加载失败，请稍后重试'
  }
}

async function loadMessages(conversationId) {
  const normalizedId = normalizeConversationId(conversationId)
  if (!normalizedId || normalizedId !== selectedConversationId.value || disposed) return
  const context = captureThread(), request = ++messageLoadSequence
  const current = () => isCurrentThread(context) && request === messageLoadSequence
  loadingMessages.value = true
  loadingMoreMessages.value = false
  messageError.value = ''
  olderError.value = ''
  try {
    const page = normalizeMessagePage(await api.privateMessages(normalizedId, { size: MESSAGE_PAGE_SIZE }))
    if (!current()) return
    // A manual refresh must not discard a pending upload or its retry File.
    messages.value = [...page.list, ...messages.value.filter(item => !item.messageId && item.clientId)]
    syncedThrough = Number(page.list.at(-1)?.messageId) || 0
    nextBeforeMessageId.value = page.nextBeforeMessageId
    hasMoreMessages.value = page.hasMore
  } catch (error) {
    if (current()) messageError.value = error?.message || '消息加载失败，请稍后重试'
    return
  } finally {
    if (current()) loadingMessages.value = false
  }
  await scrollToBottom(context)
  if (!current()) return
  await markVisibleMessagesRead(context, current)
  if (!current()) return
  animateThreadSwitch()
  await refreshThreadSummary(current)
}

async function loadOlderMessages() {
  if (!selectedConversationId.value || !hasMoreMessages.value || loadingMoreMessages.value || loadingMessages.value) return
  const context = captureThread(), load = messageLoadSequence
  const current = () => isCurrentThread(context) && load === messageLoadSequence
  const scroller = messageScroller.value
  const anchor = scroller?.querySelector('.message-row')
  loadingMoreMessages.value = true
  try {
    const page = normalizeMessagePage(await api.privateMessages(context.id, { beforeMessageId: nextBeforeMessageId.value, size: MESSAGE_PAGE_SIZE }))
    if (!current()) return
    const previousTop = anchor?.getBoundingClientRect().top
    olderError.value = ''
    messages.value = [...page.list, ...messages.value]
    nextBeforeMessageId.value = page.nextBeforeMessageId
    hasMoreMessages.value = page.hasMore
    await nextTick()
    if (current() && anchor) scroller.scrollTop += anchor.getBoundingClientRect().top - previousTop
  } catch (error) {
    if (current()) olderError.value = error?.message || '更早消息加载失败'
  } finally {
    if (current()) loadingMoreMessages.value = false
  }
}

function buildOptimisticMessage(content, existingMessage = null) {
  return {
    ...(existingMessage || {}),
    clientId: existingMessage?.clientId || `local-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    messageId: existingMessage?.messageId || null,
    conversationId: selectedConversationId.value,
    mine: true,
    replyTo: existingMessage ? existingMessage.replyTo : replyTo.value,
    senderId: currentUserId.value,
    receiverId: activeConversation.value?.otherUserId,
    content,
    readStatus: '0',
    status: 'NORMAL',
    deliveryStatus: 'sending',
    createTime: existingMessage?.createTime || new Date().toISOString()
  }
}

async function sendOptimistic(content, existingMessage = null, file = existingMessage?.file, image = existingMessage?.photo, original = existingMessage?.original) {
  const context = captureThread()
  const current = () => isCurrentThread(context)
  const followSend = isNearBottom()
  const optimistic = buildOptimisticMessage(content, existingMessage), clientKey = optimistic.clientId
  if (!existingMessage) replyTo.value = null
  const replyToMessageId = optimistic.replyTo?.messageId
  if (file) {
    optimistic.file = file
    optimistic.attachment = { fileName: file.name, size: file.size }
    if (image) {
      image.percent = 0
      optimistic.photo = image
      optimistic.messageType = 'image'
      optimistic.content = '[图片]'
    } else if (file.type.startsWith('video/')) {
      optimistic.messageType = 'video'
      optimistic.content = '[视频]'
      optimistic.original = original
      optimistic.transfer = reactive({ text: '准备上传…', cancel: null })
    } else if (isVoice(file)) {
      optimistic.messageType = 'voice'
      optimistic.attachment.durationMs = (file.size - 44) / 32
    }
  }
  if (existingMessage) messages.value = messages.value.map(item => item.clientId === clientKey ? optimistic : item)
  else messages.value.push(optimistic)
  if (followSend) scrollToBottom(context)
  pendingReceipt = 0
  sendingMessage.value = true
  sendError.value = ''
  let sentMessage, compressed
  try {
    animateSendPress()
    let result
    if (image) {
      const { smaller, thumbnail } = await image.ready
      if (!current()) return
      const payload = image.original || !smaller ? file : smaller
      const cover = thumbnail?.size < payload.size ? thumbnail : null
      result = await api.sendPrivateAttachment(context.id, payload, replyToMessageId, cover, {
        signal: media.signal,
        onUploadProgress({ loaded, total }) {
          if (current() && total) image.percent = Math.min(99, Math.floor(100 * loaded / total))
        }
      })
    } else if (optimistic.transfer) {
      const { transfer } = optimistic
      const { signal } = media
      const thumbnail = videoThumbnail(file, signal)
      let payload = file
      if (!original) {
        const job = new AbortController()
        transfer.text = '正在优化视频…'
        transfer.cancel = () => job.abort()
        signal.addEventListener('abort', transfer.cancel, { once: true })
        compressed = await compressVideo(file, job.signal, percent => { transfer.text = '压缩中 ' + percent + '%' })
        payload = compressed.payload
        signal.removeEventListener('abort', transfer.cancel)
        transfer.cancel = null
        if (!current()) return
        if (job.signal.aborted) {
          messages.value = messages.value.filter(item => item.clientId !== clientKey)
          pendingFile.value = file
          replyTo.value ||= optimistic.replyTo
          return
        }
      }
      transfer.text = '上传中 0%'
      const cover = await thumbnail
      if (!current()) return
      result = await api.sendPrivateAttachment(context.id, payload, replyToMessageId, cover, {
        signal,
        onUploadProgress(event) { if (current()) transfer.text = videoProgress(event) }
      })
    } else {
      result = file
        ? await api.sendPrivateAttachment(context.id, file, replyToMessageId)
        : await api.sendPrivateMessage(context.id, replyToMessageId ? { content, replyToMessageId } : { content })
    }
    if (!current()) return
    sentMessage = { ...(result?.message || result), clientId: clientKey, deliveryStatus: 'sent' }
    image?.dispose()
    if (sentMessage.messageId && spark.value?.todayState !== 'BOTH') void updateSpark()
    if (Number(sentMessage.messageId) <= pendingReceipt) sentMessage.readStatus = '1'
  } catch (error) {
    if (!current()) return
    sendingMessage.value = false
    const reason = error?.message || '发送失败，请重试'
    if (replyToMessageId && reason === '引用的消息不可用' && !replyTo.value && (file ? !pendingFile.value : !messageInput.value)) {
      messages.value = messages.value.filter(item => item.clientId !== clientKey)
      replyTo.value = { ...optimistic.replyTo, available: false }
      if (isVoice(file)) {
        voiceMode.value = false
        pendingFile.value = file
      } else if (image) {
        pendingFile.value = file
        pendingImage.value = image
      } else if (file) {
        stageAttachment([file])
        if (pendingVideo.value) originalVideo.value = original
      }
      else messageInput.value = content
    } else {
      messages.value = messages.value.map(item => item.clientId === clientKey ? { ...item, deliveryStatus: 'failed' } : item)
    }
    sendError.value = reason
    return
  } finally {
    void compressed?.dispose?.()
    if (current()) sendingMessage.value = false
  }
  const follow = isNearBottom()
  const polled = messages.value.find(item => item.messageId && String(item.messageId) === String(sentMessage.messageId))
  if (polled?.readStatus === '1') sentMessage.readStatus = '1'
  if (polled) messages.value.splice(messages.value.indexOf(polled), 1)
  const index = messages.value.findIndex(item => item.clientId === clientKey)
  if (index >= 0) messages.value.splice(index, 1, sentMessage)
  else messages.value.push(sentMessage)
  if (follow) await scrollToBottom(context)
  if (current()) await refreshThreadSummary(current)
}

async function sendMessage() {
  const content = messageInput.value.trim()
  if (!selectedConversationId.value || sendDisabled.value) return
  if (pendingFile.value) {
    const file = pendingFile.value
    const image = pendingImage.value
    const original = originalVideo.value
    pendingImage.value = null
    clearAttachment()
    return sendOptimistic('', null, file, image, original)
  }
  messageInput.value = ''
  await sendOptimistic(content)
}

async function retryMessage(message) {
  if (recording.value || !selectedConversationId.value || sendingMessage.value) return
  await sendOptimistic(message.content, message)
}

async function pollForUpdates(summary = true) {
  today.value = messageTime(new Date().toISOString()).date
  if (disposed || document.hidden || loadingMessages.value || loadingConversations.value || pollInFlight) return
  const context = captureThread(), load = messageLoadSequence
  const current = () => isCurrentThread(context) && load === messageLoadSequence
  pollInFlight = true
  try {
    if (summary && !await refreshConversations({ guard: current })) return
    if (!current()) return
    if (context.id) {
      if (Date.now() - lastSparkPollAt >= 60000) void updateSpark()
      const wasAtBottom = isNearBottom()
      const incoming = await pollMessages(context.id, current)
      if (!current() || !incoming || document.hidden) return
      // A poll can see our new ID before POST returns. Do not render it twice or cross the gap.
      if (sendingMessage.value && incoming.some(item => Number(item.messageId) > syncedThrough &&
        isMine(item) && !messages.value.some(row => row.messageId === item.messageId))) {
        pendingReceipt = Math.max(pendingReceipt, applyReceipts(incoming))
        return
      }
      const follow = wasAtBottom && isNearBottom()
      const added = mergeMessages(incoming)
      syncedThrough = Math.max(syncedThrough, Number(incoming.at(-1)?.messageId) || 0)
      const lastReadId = applyReceipts(incoming)
      if (added) {
        if (follow) await scrollToBottom(context)
        else {
          hasNewMessages.value = true
          await nextTick()
        }
        if (!current()) return
      }
      const acknowledged = await markVisibleMessagesRead(context, current)
      if (!current()) return
      if (summary && acknowledged) await refreshThreadSummary(current)
      if (summary && current() && incoming.length) {
        await refreshOlderReceipt(context.id, Number(incoming[0].messageId), lastReadId, current)
      }
    }
    if (current()) pollFailureReported = false
  } catch (_) {
    if (current() && !pollFailureReported) {
      pollFailureReported = true
      console.warn('[Messages] 轮询失败，将在下一周期重试。')
    }
  } finally {
    pollInFlight = false
  }
}

function startPolling() {
  stopPolling()
  markActive()
  let lastSummary = Date.now()
  pollTimer = window.setInterval(() => {
    const summary = Date.now() - lastSummary >= POLL_INTERVAL_MS
    if (!summary && (!selectedConversationId.value || Date.now() - lastActivity >= 60000)) return
    if (summary) lastSummary = Date.now()
    pollForUpdates(summary)
  }, ACTIVE_INTERVAL_MS)
}

function stopPolling() {
  if (pollTimer) {
    window.clearInterval(pollTimer)
    pollTimer = null
  }
}

function handleVisibilityChange() {
  if (document.hidden) {
    cancelVoice()
    stopPolling()
  } else {
    loadCurrentUser()
    startPolling()
    pollForUpdates()
  }
}

watch(
  () => route.params.conversationId,
  async (conversationId) => {
    const normalizedId = normalizeConversationId(conversationId)
    if (normalizedId) {
      if (normalizedId !== selectedConversationId.value) await selectConversation(normalizedId, { syncRoute: false })
    } else {
      changeThread(null)
    }
  }
)

function resetOnAccountChange() {
  if (ownerToken === getToken()) return
  ownerToken = getToken()
  stopPolling()
  ++conversationLoadSequence
  ++conversationRequestSequence
  changeThread(null)
  drafts.clear()
  conversations.value = []
  ++profileSequence
  myAvatar.value = defaultAvatar
  currentUserId.value = null
  loadingConversations.value = false
  if (ownerToken) {
    router.replace('/messages')
    loadCurrentUser()
    if (!document.hidden) startPolling()
  }
}

function fitKeyboard() {
  const viewport = window.visualViewport
  if (!viewport || !pageRoot.value) return
  const follow = window.innerWidth <= 760 && isNearBottom()
  pageRoot.value.style.setProperty('--chat-height', viewport.height + 'px')
  pageRoot.value.style.setProperty('--chat-top', viewport.offsetTop + 'px')
  if (follow) scrollToBottom()
}

onMounted(async () => {
  fitKeyboard()
  window.visualViewport?.addEventListener('resize', fitKeyboard)
  window.visualViewport?.addEventListener('scroll', fitKeyboard)
  window.addEventListener('pagehide', cancelVoice)
  window.addEventListener('blur', cancelVoice)
  window.addEventListener('resize', resizeComposer)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('storage', resetOnAccountChange)
  window.addEventListener(getAuthChangedEventName(), resetOnAccountChange)
  const owner = ownerToken
  await loadCurrentUser()
  if (disposed || ownerToken !== owner) return
  await loadConversations()
  await nextTick()
  if (disposed) return
  animatePageEnter()
  startPolling()
})

onBeforeUnmount(() => {
  thumbnails.clear()
  media.abort()
  window.visualViewport?.removeEventListener('resize', fitKeyboard)
  window.visualViewport?.removeEventListener('scroll', fitKeyboard)
  window.removeEventListener('pagehide', cancelVoice)
  window.removeEventListener('blur', cancelVoice)
  window.removeEventListener('resize', resizeComposer)
  cancelVoice()
  window.removeEventListener('storage', resetOnAccountChange)
  window.removeEventListener(getAuthChangedEventName(), resetOnAccountChange)
  clearAttachment()
  disposed = true
  ++sparkSequence
  ++threadEpoch
  ++conversationLoadSequence
  ++conversationRequestSequence
  stopPolling()
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  const targets = scopedElements('.messages-header, .conversation-list, .message-thread, .conversation-item, .thread-header, .message-scroll, .composer, .message-row, .unread-dot')
  if (sendButton.value) targets.push(sendButton.value)
  gsap.killTweensOf(targets)
})
</script>

<style scoped>
.messages-page {
  width: 100%;
  max-width: none;
  margin: 0;
  padding: 0;
}

.messages-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 0 10px;
}

.messages-header .icon-button { width: 44px; height: 44px; }

.messages-header h1,
.list-heading h2,
.thread-header h2 {
  margin: 0;
  color: var(--text);
}

.messages-header h1 {
  font-size: 27px;
  line-height: 1.15;
  letter-spacing: -0.03em;
}

.messages-layout {
  display: grid;
  grid-template-columns: clamp(360px, 30vw, 430px) minmax(0, 1fr);
  height: calc(100vh - 65px);
  min-height: 650px;
  border: 0;
  border-bottom: 1px solid var(--line);
  border-radius: 0;
  overflow: hidden;
  background: var(--surface);
  box-shadow: none;
}

.conversation-list {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-right: 1px solid var(--line);
  background: var(--night-surface, #fbfcfa);
  padding: 28px 24px 20px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.list-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 8px 2px;
}

.list-heading h2 {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0;
}

.list-heading span {
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 700;
}

.unread-dot {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--lg-primary, var(--primary));
  color: var(--lg-on-primary, var(--theme-on-primary, #fff));
  font-size: 11px;
  font-weight: 800;
}

.conversation-tools {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  margin-bottom: 4px;
}

.search-box,
.unread-filter {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--night-surface, #fff);
  color: var(--text-muted);
  transition: border-color .18s ease, box-shadow .18s ease;
}

.search-box {
  padding: 0 12px;
}

.search-box:focus-within {
  border-color: rgba(8, 122, 109, .42);
  box-shadow: 0 0 0 3px rgba(8, 122, 109, .08);
}

.search-box input {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  border: 0;
  outline: 0;
  background: transparent;
  font: inherit;
  font-size: 14px;
  box-shadow: none;
}

.unread-filter {
  min-height: 44px;
  padding: 0 12px;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.unread-filter:has(input:checked) {
  border-color: rgba(8, 122, 109, .32);
  background: rgba(8, 122, 109, .08);
  color: var(--accent);
}

.unread-filter input {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--accent);
}

.icon-button {
  display: inline-grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex: 0 0 auto;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--night-surface, #fff);
  color: var(--text-soft);
  box-shadow: none;
}

.icon-button::before,
.conversation-item::before,
.retry-link::before {
  display: none;
}

.conversation-entry {
  position: relative;
  width: calc(100% + 48px);
  margin-left: -24px;
}
.messages-page .conversation-entry > .avatar-wrap {
  position: absolute;
  z-index: 1;
  top: 50%;
  left: 24px;
  margin-top: -23px;
}
.conversation-item {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 76px;
  margin: 0;
  padding: 12px 24px 12px 82px;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  background: transparent;
  color: var(--text);
  box-shadow: none;
  text-align: left;
  cursor: pointer;
  transition: background-color .18s ease, color .18s ease;
}

.conversation-entry:last-of-type .conversation-item {
  border-bottom: 1px solid var(--line);
}

.conversation-item:hover,
.conversation-item.active {
  border-color: var(--line);
  background: rgba(8, 122, 109, .07);
  box-shadow: none;
  transform: none;
}

[data-color-mode="dark"] .conversation-item:is(:hover,.active) { background: var(--lg-tone); }
[data-color-mode="dark"] .search-box:focus-within { border-color: var(--lg-accent); box-shadow: 0 0 0 3px #96c4aa22; }
.conversation-item.active::after {
  content: '';
  position: absolute;
  left: 0;
  top: 12px;
  bottom: 12px;
  width: 3px;
  border-radius: 0 4px 4px 0;
  background: var(--accent);
}

.messages-page .avatar-wrap {
  flex: none;
  border: 0;
  padding: 0;
  border-radius: 50%;
  background: none;
  box-shadow: none;
  position: relative;
  display: inline-flex;
}

.avatar-wrap::before { display: none; }
.avatar-wrap i {
  position: absolute;
  right: -1px;
  bottom: 1px;
  width: 10px;
  height: 10px;
  border: 2px solid var(--night-surface, #fbfcfa);
  border-radius: 50%;
  background: var(--accent-warm);
}

.conversation-avatar,
.thread-avatar {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  border: 1px solid var(--line);
  object-fit: cover;
  background: var(--night-surface, #fff);
}

.conversation-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.conversation-topline {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.conversation-topline strong,
.conversation-preview {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conversation-topline strong {
  font-size: 14px;
  font-weight: 800;
}

.conversation-topline small,
.conversation-preview,
.muted,
.thread-header p,
.thread-empty p {
  color: var(--text-muted);
}

.conversation-topline small {
  flex: 0 0 auto;
  font-size: 11px;
}

.conversation-preview {
  font-size: 13px;
}

.list-status {
  padding: 12px 4px;
}

.message-thread {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto auto;
  min-width: 0;
  min-height: 0;
  background: var(--night-surface, #fff);
}

.thread-empty {
  grid-row: 1 / -1;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 8px;
  min-height: 0;
  padding: 24px;
  color: var(--text);
  text-align: center;
  background: var(--lg-soft, var(--surface-muted));
}

.thread-empty-icon {
  display: inline-grid;
  place-items: center;
  width: 54px;
  height: 54px;
  margin-bottom: 4px;
  border-radius: 50%;
  background: rgba(8, 122, 109, .1);
  color: var(--accent);
}

.thread-empty strong {
  font-size: 17px;
}

.thread-empty p {
  margin: 0;
  font-size: 14px;
}

.thread-header {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 12px;
  min-height: 108px;
  padding: 20px 30px;
  border-bottom: 1px solid var(--line);
  background: rgba(var(--night-paper-rgb, 255, 255, 255), .96);
}

.thread-identity {
  min-width: 0;
  flex: 1;
}

.thread-header h2 {
  overflow: hidden;
  font-size: 17px;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.thread-header p {
  margin: 3px 0 0;
  font-size: 12px;
}

.thread-back {
  display: none;
}

.message-scroll {
  position: relative;
  display: grid;
  align-content: start;
  gap: 14px;
  min-height: 0;
  overflow: auto;
  padding: 22px clamp(30px, 5vw, 76px) 30px;
  background: var(--night-surface, #fdfdfb);
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.date-divider {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  margin: 2px 0 8px;
  color: var(--text-muted);
  font-size: 12px;
}

.date-divider::before,
.date-divider::after {
  content: '';
  height: 1px;
  flex: 1;
  background: var(--line);
}

.message-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
}

.message-row.mine {
  flex-direction: row-reverse;
}

.message-avatar {
  width: 34px;
  height: 34px;
  flex: 0 0 auto;
  border: 1px solid var(--line);
  border-radius: 50%;
  object-fit: cover;
  background: var(--night-surface, #fff);
}

.message-stack {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  max-width: min(72%, 600px);
}

.message-row.mine .message-stack {
  align-items: flex-end;
}

.message-bubble {
  max-width: 100%;
  padding: 11px 14px;
  border: 0;
  border-radius: 5px 14px 14px 14px;
  background: var(--night-surface-muted, #f1f3f0);
  color: var(--text);
  box-shadow: none;
}

.message-row.mine .message-bubble {
  border-radius: 14px 5px 14px 14px;
  background: var(--accent);
  color: #fff;
}

.message-row.failed .message-bubble {
  outline: 1px solid rgba(185, 28, 28, .28);
  background: var(--night-theme-error-surface, #fff7f5);
  color: var(--text);
}

.message-bubble p {
  white-space: pre-wrap;
  margin: 0;
  font-size: 14px;
  line-height: 1.65;
  word-break: break-word;
}

.message-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  color: var(--text-muted);
  font-size: 11px;
}

.message-meta em {
  color: inherit;
  font-style: normal;
  font-weight: 700;
}

.message-row.failed .message-meta em {
  color: var(--danger);
}

.retry-link {
  min-height: auto;
  margin-top: 3px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--danger);
  box-shadow: none;
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
}

.attachment-menu {
  width: min(380px, 96vw);
  margin: auto auto max(8px, env(safe-area-inset-bottom));
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--night-surface, white);
  color: var(--text);
}
.attachment-menu::backdrop { background: #0007; }
.attachment-menu div { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.attachment-menu button {
  min-height: 52px;
  border: 0;
  background: var(--night-surface-muted, #f1f3f0);
  color: inherit;
}
.attachment-menu button:last-child { grid-column: 1 / -1; color: var(--accent); background: transparent; }
.chosen-file {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  background: var(--night-surface-muted, #f1f3f0);
  border-radius: 10px;
}
.original-option { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; font-size: 13px; cursor: pointer; }
.original-option input[type="checkbox"] { width: 16px; height: 16px; min-height: 0; margin: 0; }
.chosen-file img { width: 44px; height: 44px; object-fit: contain; border-radius: 6px; }
.chosen-file span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.chosen-file button { margin-left: auto; min-width: 36px; min-height: 36px; font-size: 20px; border: none; background: transparent; cursor: pointer; }
.message-action {
  padding: 0 4px;
  min-height: 24px;
  font-size: 12px;
  color: var(--text-soft);
  background: transparent;
  box-shadow: none;
  border: 0;
}
.message-action:hover { color: var(--accent); background: var(--surface-muted); }
.quote {
  display: block;
  margin: 0 0 6px;
  padding: 5px 9px;
  border-left: 3px solid currentColor;
  border-radius: 3px;
  background: rgb(0 0 0 / 10%);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.pending-quote {
  display: flex;
  align-items: center;
  margin: 0;
  padding: 0 4px 0 9px;
  color: var(--text);
  border-color: var(--accent);
  background: var(--night-surface-muted, #f1f3f0);
}
.pending-quote span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pending-quote button { margin-left: auto; flex: none; width: 36px; height: 36px; padding: 0; font-size: 20px; }
.message-bubble .voice-play {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  justify-content: space-between;
}
.voice-label { position: absolute; clip-path: inset(50%); }
.message-bubble { position: relative; }
.unheard { position: absolute; top: calc(50% - 4px); right: -13px; width: 8px; height: 8px; background: #f14848; border-radius: 50%; }
.sounding path:nth-child(2) { animation: sound .8s infinite alternate; }
.sounding path:last-child { animation: sound .8s .25s infinite alternate; }
@keyframes sound { from { opacity: .15; } to { opacity: 1; } }
.hold-button {
  touch-action: none;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
  min-height: 42px;
  background: var(--night-surface-muted, #f1f3f0);
  color: var(--text);
  border: 1px solid var(--line);
  font-weight: 700;
}
.hold-meter {
  position: absolute;
  bottom: calc(100% + 18px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 6;
  pointer-events: none;
  text-align: center;
  padding: 16px 20px;
  border-radius: 22px;
  background: #086e63;
  color: white;
  white-space: nowrap;
}
.hold-meter.cancelling { background: #bc3434; }
.hold-meter div { display: flex; align-items: center; height: 48px; gap: 4px; justify-content: center; }
.hold-meter i { width: 3px; border-radius: 4px; background: currentColor; }
.voice-controls { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; }
.voice-controls span { margin-right: auto; font-variant-numeric: tabular-nums; }
.voice-controls button { min-height: 40px; padding: 6px 12px; }
.message-bubble .voice-play, .chosen-file .voice-play {
  color: inherit;
  margin: 0;
  padding: 0 4px;
  background: transparent;
  box-shadow: none;
  border: none;
  font-size: 14px;
  min-height: 32px;
}
.composer .icon-button { align-self: center; }
.composer {
  position: relative;
  display: grid;
  grid-template-columns: auto auto auto minmax(0, 1fr) auto;
  align-items: end;
  gap: 12px;
  padding: 16px 30px 18px;
  border-top: 1px solid var(--line);
  background: var(--night-surface, #fff);
}

.composer-input {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  min-width: 0;
}

.composer textarea {
  min-width: 0;
  min-height: 48px;
  max-height: 132px;
  resize: vertical;
  border: 1px solid var(--line);
  border-radius: 11px;
  padding: 12px 14px;
  font: inherit;
  font-size: 14px;
  line-height: 1.5;
}

.composer-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--text-muted);
  font-size: 12px;
}

.composer-meta small,
.composer-meta b {
  font-size: inherit;
}

.composer-meta b {
  font-weight: 700;
}

.composer-error {
  margin: 0;
  padding: 9px 30px 0;
  color: var(--danger);
  background: var(--night-surface, #fff);
  font-size: 13px;
  font-weight: 700;
}

.composer .btn-primary,
.load-more,
.load-older,
.new-message-tip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 10px 18px;
  border: 1px solid var(--accent);
  border-radius: 11px;
  cursor: pointer;
  font-weight: 800;
}

.composer .btn-primary,
.new-message-tip {
  background: var(--accent);
  color: #fff;
}

.load-more,
.load-older {
  background: var(--night-surface, #fff);
  color: var(--text-soft);
}

.load-more,
.load-older {
  width: 100%;
  min-height: 36px;
  margin: 10px 0 0;
  border-color: var(--line);
  box-shadow: none;
  font-size: 13px;
}

.load-older {
  justify-self: center;
  width: auto;
  margin: 0 auto 4px;
  padding: 7px 13px;
}

.new-message-tip {
  position: sticky;
  bottom: 8px;
  justify-self: center;
  min-height: 34px;
  padding: 7px 12px;
  box-shadow: 0 10px 24px rgba(8, 122, 109, .2);
}

.btn-primary:disabled,
.load-more:disabled,
.load-older:disabled,
.retry-link:disabled {
  cursor: not-allowed;
  opacity: .55;
}

.empty-tip,
.inline-error {
  border: 1px dashed var(--line-strong);
  border-radius: 11px;
  padding: 14px;
  color: var(--text-muted);
  background: rgba(var(--night-paper-rgb, 255, 255, 255), .7);
  font-size: 13px;
}

.inline-error {
  border-color: rgba(220, 38, 38, .28);
  color: var(--danger);
  background: rgba(var(--night-error-rgb, 254, 242, 242), .78);
}

@media (max-width: 980px) {
  .messages-page {
    padding: 0 0 108px;
  }

  .messages-layout {
    grid-template-columns: minmax(300px, 340px) minmax(0, 1fr);
  }

  .message-scroll {
    padding-inline: 22px;
  }
}

@media (max-width: 760px) {
  .messages-page {
    padding: 12px 10px 108px;
  }

  .messages-layout {
    display: block;
    height: max(250px, calc(100dvh - 164px - env(safe-area-inset-bottom)));
    min-height: 0;
    border-radius: 14px;
  }

  .conversation-list {
    height: 100%;
    border-right: 0;
    padding: 12px 14px;
  }

  .search-box input { font-size: 16px; }

  .conversation-entry {
    width: calc(100% + 28px);
    margin-left: -14px;
  }
  .messages-page .conversation-entry > .avatar-wrap { left: 14px; }
  .conversation-item { padding-inline: 72px 14px; }

  .messages-layout.has-thread .conversation-list {
    display: none;
  }

  .messages-layout:not(.has-thread) .message-thread {
    display: none;
  }

  .thread-back {
    display: inline-grid;
    place-items: center;
  }

  .message-thread {
    height: 100%;
    min-height: 0;
  }

  :global(body:has(.messages-layout.has-thread)) { overflow: hidden; }
  :global(.app-shell:has(.messages-layout.has-thread) > :is(header, nav, footer)) { display: none !important; }
  .messages-page:has(.has-thread) {
    position: fixed;
    inset: var(--chat-top, 0) 0 auto;
    height: var(--chat-height, 100dvh);
    padding: 0;
    overflow: hidden;
  }
  .messages-layout.has-thread {
    height: 100%;
    min-height: 0;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
  .thread-header {
    min-height: 54px;
    gap: 8px;
    padding: calc(6px + env(safe-area-inset-top)) 10px 6px;
  }
  .thread-header p, .composer-meta { display: none; }
  .thread-avatar { width: 34px; height: 34px; }
  .message-scroll {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    padding: 12px;
    overscroll-behavior: contain;
  }
  .message-row { gap: 7px; }
  .message-avatar { width: 30px; height: 30px; }
  .message-stack { max-width: min(82%, calc(100% - 37px)); }
  .message-bubble { padding: 8px 12px; }
  .message-bubble p { font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
  .message-meta { margin: 0; gap: 5px; font-size: 11px; }
  .message-meta em { font-weight: 400; }
  .message-action { min-height: 30px; min-width: 36px; font-size: 12px; }
  .composer-input { order: 1; }
  .composer .sticker-toggle { order: 2; }
  .composer .attach, .composer > .btn-primary { order: 3; }
  .composer {
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    gap: 3px;
    padding: 7px 7px calc(7px + env(safe-area-inset-bottom));
  }
  .composer .icon-button {
    align-self: end;
    width: 36px;
    height: 40px;
    padding: 0;
    border: 0;
    box-shadow: none;
    background: transparent;
  }
  .composer textarea {
    resize: none;
    min-height: 40px;
    padding: 7px 9px;
    font-size: 16px;
  }
  .composer .btn-primary {
    min-width: 50px;
    min-height: 40px;
    padding: 6px 9px;
    font-size: 14px;
  }
  .composer-error { padding: 5px 10px 0; }
  .message-thread .voice-play, .message-meta .message-action { background: transparent; }
  .message-thread .voice-play { color: inherit; }
  .composer .btn-primary { color: var(--night-surface, #fff); }
  .chosen-file { gap: 2px; padding: 0; }
  .composer .chosen-file .voice-play { white-space: nowrap; padding: 0; }

  .conversation-tools {
    grid-template-columns: minmax(0, 1fr) auto;
  }
}

@media (max-width: 420px) {
  .unread-filter {
    padding-inline: 10px;
  }

}

.inbox-error p { margin: 0; }
.inbox-error button { min-height: 44px; margin-top: 8px; }
.messages-page .inbox-empty { display: grid; gap: 6px; justify-items: start; background: var(--lg-soft, var(--surface-muted)); border: 0; color: var(--lg-text, var(--text)); }
.inbox-empty p { margin: 0; color: var(--lg-muted, var(--text-muted)); }
.inbox-empty a { display: inline-flex; align-items: center; min-height: 44px; font-weight: 700; color: var(--lg-accent, var(--accent)); }
.inbox-empty button { min-height: 44px; }
.messages-page .message-bubble { border-radius: 16px; line-height: 24px; font-size: 15px; }
.messages-page :is(.composer .btn-primary, .new-message-tip) { background: var(--lg-primary, var(--primary)); color: var(--lg-on-primary, var(--theme-on-primary, #fff)); }
@media (min-width: 981px) {
  .messages-page { max-width: 1272px; width: calc(100% - 48px); margin: 0 auto; padding-block: 0 20px; }
  .messages-layout { grid-template-columns: clamp(300px, 26vw, 328px) minmax(0, 1fr); height: max(540px, calc(100dvh - 130px)); min-height: 0; border: 1px solid var(--lg-border, var(--line)); border-radius: 22px; background: var(--lg-surface, var(--surface)); }
  .conversation-list { padding: 18px 16px; background: var(--lg-surface, var(--surface)); }
  .message-thread { background: var(--lg-surface, var(--surface)); }
}
.conversation-draft { color: var(--lg-accent, var(--accent)); font-weight: 700; }
.thread-history, .thread-spark { min-width: 44px; min-height: 44px; }
.thread-spark { display: inline-flex; justify-content:center; gap: 3px; padding-inline: 6px; font-size: 12px; font-weight: 750; }
.thread-spark .lit { color: var(--lg-accent, var(--accent)); }
.spark-info p { color: var(--lg-muted, var(--text-muted)); line-height: 1.6; margin: 8px 0; }
@media (max-width: 420px) {
  .thread-header { gap: 5px; }
  .thread-header :is(.thread-refresh,.thread-back) { min-width: 44px; min-height: 44px; }
}
</style>
