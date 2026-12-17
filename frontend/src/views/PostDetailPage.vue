<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import SocialModal from '../components/SocialModal.vue'
import { api } from '../api'
import { getToken } from '../utils/auth'
import { normalizeCommentThreads } from '../utils/communityComments'
import { postReturnDestination } from '../utils/communityNavigation.mjs'
import { normalizeMediaUrl } from '../utils/url'

const route = useRoute()
const router = useRouter()

const backDestination = computed(() => postReturnDestination(route.query))
function backToCommunity() {
  const { to } = backDestination.value
  const previous = router.options?.history?.state?.back
  if (previous && previous === router.resolve(to).fullPath) router.back()
  else router.push(to)
}

const post = ref(null)
const comments = ref([])
const loading = ref(false)
const error = ref('')
const commentInput = ref('')
const replyInputs = ref({})
const replyingCommentId = ref(null)
const postingComment = ref(false)
const watchLaterActive = ref(null)
const collectActive = ref(null)
const likeActive = ref(null)
const interactionPending = ref('')
const interactionStatus = ref('')
const dialogTarget = ref(null)
const reportReason = ref('')
const reportDetail = ref('')
const reportPending = ref(false)
const reportError = ref('')
const activeImage = ref(null)
const imageList = computed(() => parseImages(post.value?.images))
let detailAlive = true
onBeforeUnmount(() => { detailAlive = false })

const REPORT_REASONS = ['广告', '辱骂', '人身攻击', '虚假信息', '违法违规', '其他']

const isLoggedIn = computed(() => !!getToken())
const postId = computed(() => Number(route.params.id))
const commentWarnings = computed(() => buildCommentWarnings(commentInput.value))

function buildCommentWarnings(value) {
  const text = String(value || '').trim()
  const compact = text.replace(/\s+/g, '')
  const warnings = []
  if (compact && compact.length < 2) warnings.push('评论过短，建议补充完整表达。')
  if ((text.match(/https?:\/\/|www\./gi) || []).length > 1) warnings.push('评论包含多个链接，可能触发审核关注。')
  if (/(.)\1{8,}|(.{2,8})\2{3,}/.test(compact)) warnings.push('检测到重复文本，请整理后再发送。')
  if (/约架|骚扰|赌博|贷款|代刷|外挂|casino|loan/i.test(text)) warnings.push('包含敏感词，请确认符合社区规则。')
  return warnings
}

function showActionError(e, fallback = '操作失败，请稍后重试') {
  alert(e?.message || fallback)
}

function parseImages(images) {
  if (!images) return []
  return String(images)
    .split(',')
    .map(item => normalizeMediaUrl(item.trim()))
    .filter(Boolean)
}

async function loadPostDetail() {
  if (!Number.isFinite(postId.value)) {
    error.value = '帖子参数错误'
    return
  }
  loading.value = true
  error.value = ''
  try {
    const [postData, commentData] = await Promise.all([
      api.postDetail(postId.value),
      api.comments(postId.value)
    ])
    post.value = postData
    comments.value = normalizeCommentThreads(commentData || [])
  } catch (e) {
    error.value = e?.message || '帖子加载失败'
  } finally {
    loading.value = false
  }
}

async function sendComment() {
  if (!isLoggedIn.value) return router.push('/login')
  const content = commentInput.value.trim()
  if (!content) return
  postingComment.value = true
  try {
    await api.createComment(postId.value, { content, parentId: 0 })
    commentInput.value = ''
    await loadPostDetail()
  } catch (e) {
    showActionError(e, '评论发送失败，请稍后重试')
  } finally {
    postingComment.value = false
  }
}

async function loadSavedStatus() {
  const token = getToken()
  const id = postId.value
  if (!token) return
  try {
    const data = await api.myContent()
    if (!detailAlive || token !== getToken() || id !== postId.value) return
    if (watchLaterActive.value === null && Array.isArray(data?.myWatchLater)) {
      watchLaterActive.value = data.myWatchLater.some(item => String(item.postId) === String(id))
    }
    if (collectActive.value === null && Array.isArray(data?.myCollections)) {
      collectActive.value = data.myCollections.some(item => String(item.postId) === String(id))
    }
  } catch (_) { /* unavailable is not the same as not saved */ }
}

async function interact(kind) {
  if (!isLoggedIn.value) return router.push('/login')
  if (interactionPending.value) return
  const config = {
    like: { action: api.likePost, state: likeActive, count: 'likeCount', done: '已点赞', undo: '已取消点赞' },
    collect: { action: api.collectPost, state: collectActive, count: 'collectCount', done: '已收藏', undo: '已取消收藏' },
    watch: { action: api.watchLaterPost, state: watchLaterActive, done: '已加入稍后再看', undo: '已移出稍后再看' }
  }[kind]
  interactionPending.value = kind
  interactionStatus.value = ''
  try {
    const data = await config.action(postId.value)
    if (!detailAlive) return
    if (typeof data?.active === 'boolean') {
      config.state.value = data.active
      interactionStatus.value = data.active ? config.done : config.undo
    }
    if (post.value && config.count && typeof data?.[config.count] === 'number') {
      post.value = { ...post.value, [config.count]: data[config.count] }
    }
  } catch (e) {
    interactionStatus.value = e?.message || '操作失败，请稍后重试。'
  } finally {
    interactionPending.value = ''
  }
}

function openReport(targetType, targetId, title) {
  if (!isLoggedIn.value) return router.push('/login')
  if (!targetId) return
  reportReason.value = reportDetail.value = reportError.value = ''
  dialogTarget.value = { targetType, targetId, title }
}
function reportPost() { openReport('POST', postId.value, post.value?.title || '当前帖子') }
function reportComment(item) { openReport('COMMENT', item.commentId, `${item.username || '匿名滑手'} 的评论`) }
function closeReport() { if (!reportPending.value) dialogTarget.value = null }
async function submitReport() {
  if (!dialogTarget.value || reportPending.value || !REPORT_REASONS.includes(reportReason.value)) return
  const { targetType, targetId } = dialogTarget.value
  reportPending.value = true
  reportError.value = ''
  try {
    await api.createReport({ targetType, targetId, reason: reportReason.value, detail: reportDetail.value.trim() })
    dialogTarget.value = null
    interactionStatus.value = '举报已提交，管理员会核查。提交不代表内容会立即隐藏。'
  } catch (e) {
    reportError.value = e?.message || '举报尚未提交，请稍后重试。'
  } finally {
    reportPending.value = false
  }
}

function replyKey(commentId) {
  return String(commentId)
}

function goUserProfile(userId) {
  if (!userId) return
  router.push(`/users/${userId}`)
}

function setReplyDraft(commentId, value) {
  replyInputs.value = {
    ...replyInputs.value,
    [replyKey(commentId)]: value
  }
}

async function sendReply(rootComment, targetComment = rootComment) {
  if (!isLoggedIn.value) return router.push('/login')
  const key = replyKey(rootComment.commentId)
  const content = String(replyInputs.value[key] || '').trim()
  if (!content) return
  replyingCommentId.value = rootComment.commentId
  try {
    await api.replyComment(rootComment.commentId, {
      content,
      parentId: rootComment.commentId,
      replyToUserId: targetComment.userId
    })
    setReplyDraft(rootComment.commentId, '')
    await loadPostDetail()
  } catch (e) {
    showActionError(e, '回复发送失败，请稍后重试')
  } finally {
    replyingCommentId.value = null
  }
}

async function toggleCommentLike(commentId) {
  if (!isLoggedIn.value) return router.push('/login')
  try {
    await api.likeComment(commentId)
    await loadPostDetail()
  } catch (e) {
    showActionError(e, '评论点赞失败，请稍后重试')
  }
}

onMounted(() => { loadPostDetail(); loadSavedStatus() })
</script>

<template>
  <div class="detail-wrap">
    <SocialModal :visible="Boolean(dialogTarget)" title="举报内容" :locked="reportPending" @close="closeReport">
      <form class="report-form" @submit.prevent="submitReport">
        <p>举报对象：<strong>{{ dialogTarget?.title }}</strong></p>
        <label for="report-reason">举报原因（必选）</label>
        <select id="report-reason" v-model="reportReason" required :disabled="reportPending">
          <option value="" disabled>选择举报原因</option>
          <option v-for="reason in REPORT_REASONS" :key="reason">{{ reason }}</option>
        </select>
        <label for="report-detail">补充说明（可选）</label>
        <textarea id="report-detail" v-model="reportDetail" maxlength="500" :disabled="reportPending" />
        <p v-if="reportError" class="error" role="alert">{{ reportError }}</p>
        <div class="inline">
          <button type="button" class="btn-soft" :disabled="reportPending" @click="closeReport">取消</button>
          <button type="submit" class="btn-primary" :disabled="!reportReason || reportPending">{{ reportPending ? '正在提交…' : '提交举报' }}</button>
        </div>
      </form>
    </SocialModal>
    <SocialModal :visible="activeImage !== null" :title="`帖子配图 ${(activeImage ?? 0) + 1} / ${imageList.length}`" wide @close="activeImage = null">
      <img v-if="activeImage !== null" class="image-full" :src="imageList[activeImage]" :alt="`${post?.title || '帖子'}的第 ${activeImage + 1} 张配图`" />
    </SocialModal>
    <article class="card post-reading">
      <div class="section-head">
        <button class="btn-soft" @click="backToCommunity()">
          <AppIcon name="community" :size="15" />
          {{ backDestination.label }}
        </button>
      </div>

      <div class="post-head">
        <h1>{{ post?.title || (error ? '暂时无法打开帖子' : '正在加载帖子…') }}</h1>
        <span v-if="post" class="tag">{{ post.category || '未分类' }}</span>
      </div>
      <p v-if="loading && !post" class="muted" role="status">正在读取正文。</p>
      <p v-if="error" class="error" role="alert">{{ error }} <button type="button" @click="loadPostDetail">重试</button></p>

      <template v-if="post">
        <div class="author-line">
          <button class="author-link" type="button" @click="goUserProfile(post.userId)">
            {{ post.authorName || '匿名滑手' }} · Lv{{ post.authorLevel || 1 }}
          </button>
          <p class="muted">{{ post.createTime?.replace('T', ' ').slice(0, 16) }}</p>
        </div>
        <p class="post-content">{{ post.content }}</p>

        <figure v-if="imageList.length" class="post-images">
          <button v-for="(img, index) in imageList" :key="index" class="image-trigger" type="button"
            :aria-label="`放大第 ${index + 1} 张帖子配图`" @click="activeImage = index">
            <img :src="img" alt="" loading="lazy" decoding="async" />
          </button>
        </figure>
        <div class="inline action-row">
          <button class="btn-soft" :disabled="Boolean(interactionPending)" :aria-pressed="likeActive ?? undefined" @click="interact('like')">{{ likeActive ? '已赞' : '点赞' }} {{ post.likeCount || 0 }}</button>
          <button class="btn-soft" :disabled="Boolean(interactionPending)" :aria-pressed="collectActive ?? undefined" @click="interact('collect')">{{ collectActive ? '已收藏' : '收藏' }} {{ post.collectCount || 0 }}</button>
          <button class="btn-soft" :disabled="Boolean(interactionPending)" :aria-pressed="watchLaterActive ?? undefined" @click="interact('watch')">{{ watchLaterActive ? '已加入稍后再看' : '稍后再看' }}</button>
          <AppIcon name="comment" :size="16" aria-hidden="true" />
          <span class="muted">评论 {{ post.commentCount || comments.length }}</span>
          <button class="btn-soft report-link" type="button" @click="reportPost">举报帖子</button>
        </div>
        <p v-if="interactionStatus" class="muted" role="status">{{ interactionStatus }}</p>
      </template>
    </article>

    <div class="card">
      <div class="section-head"><h2>评论区</h2></div>
      <div v-if="post && !loading && !comments.length" class="empty-state">还没有评论。分享一下你的经验或问题。</div>
      <div v-for="item in comments" :key="item.commentId" class="comment-card">
        <div class="comment-main">
          <p>
            <button class="comment-author" type="button" @click="goUserProfile(item.userId)">
              {{ item.username || '匿名滑手' }}
            </button>
            ：{{ item.content }}
          </p>
          <div class="inline comment-actions">
            <p class="muted">{{ item.createTime?.replace('T', ' ') }}</p>
            <button class="btn-soft" @click="toggleCommentLike(item.commentId)">赞 {{ item.likeCount || 0 }}</button>
            <button class="btn-soft" @click="setReplyDraft(item.commentId, `回复 @${item.username}：`)">回复</button>
            <button class="btn-soft" @click="reportComment(item)">举报</button>
          </div>
        </div>

        <div v-if="item.replies?.length" class="reply-list">
          <div v-for="reply in item.replies" :key="reply.commentId" class="reply-item">
            <p>
              <button class="comment-author" type="button" @click="goUserProfile(reply.userId)">
                {{ reply.username || '匿名滑手' }}
              </button>
              <span v-if="reply.replyToUsername" class="muted"> 回复 @{{ reply.replyToUsername }}</span>
              ：{{ reply.content }}
            </p>
            <div class="inline comment-actions">
              <p class="muted">{{ reply.createTime?.replace('T', ' ') }}</p>
              <button class="btn-soft" @click="toggleCommentLike(reply.commentId)">赞 {{ reply.likeCount || 0 }}</button>
              <button class="btn-soft" @click="setReplyDraft(item.commentId, `回复 @${reply.username}：`)">回复</button>
              <button class="btn-soft" @click="reportComment(reply)">举报</button>
            </div>
          </div>
        </div>

        <div class="inline reply-row">
          <input
            :value="replyInputs[String(item.commentId)] || ''"
            placeholder="回复这条评论..."
            @input="setReplyDraft(item.commentId, $event.target.value)"
            @keyup.enter="sendReply(item)"
          />
          <button class="btn-soft" :disabled="replyingCommentId === item.commentId" @click="sendReply(item)">
            {{ replyingCommentId === item.commentId ? '回复中...' : '回复' }}
          </button>
        </div>
        <ul v-if="buildCommentWarnings(replyInputs[String(item.commentId)]).length" class="comment-warnings">
          <li v-for="warning in buildCommentWarnings(replyInputs[String(item.commentId)])" :key="warning">{{ warning }}</li>
        </ul>
      </div>

      <div class="inline comment-row">
        <input v-model="commentInput" aria-label="撰写评论" placeholder="写评论..." @keyup.enter="sendComment" />
        <button class="btn-primary" :disabled="postingComment || !commentInput.trim()" @click="sendComment">
          {{ postingComment ? '发送中...' : '发送' }}
        </button>
      </div>
      <ul v-if="commentWarnings.length" class="comment-warnings">
        <li v-for="warning in commentWarnings" :key="warning">{{ warning }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.detail-wrap {
  display: grid;
  gap: 14px;
  max-width: 840px;
  margin: 0 auto;
}

.detail-wrap > .card { padding: clamp(18px, 3vw, 32px); border-radius: 22px; background: var(--lg-surface, var(--surface)); box-shadow: none; }
.detail-wrap > .post-reading { margin: 0; }
.detail-wrap h2 { font-size: 22px; line-height: 30px; margin: 0; }
.report-form { display: grid; gap: 12px; }
.report-form p { margin: 0; overflow-wrap: anywhere; }
.report-form textarea { min-height: 100px; }
.report-form .inline { justify-content: flex-end; }
.post-images .image-trigger { display: block; margin: 0; padding: 0; min-width: 0; border: 0; background: transparent; box-shadow: none; }
.post-images .image-trigger::before { display: none; }
.post-images .image-trigger img { display: block; height: auto; object-fit: contain; border-radius: 16px; }
.image-full { display: block; width: 100%; max-height: 68dvh; object-fit: contain; }
.report-link { margin-inline-start: auto; }
.detail-wrap .action-row button, .detail-wrap .section-head button { min-height: 44px; }

.post-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.post-head h1 { margin: 0; font-size: clamp(28px, 3.7vw, 38px); line-height: 1.2; overflow-wrap: anywhere; }

.author-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  margin-top: 10px;
}

.author-line .muted {
  margin: 0;
}

.author-link,
.comment-author {
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--night-text, #111827);
  font: inherit;
  font-weight: 800;
  cursor: pointer;
}

.author-link:hover,
.comment-author:hover {
  text-decoration: underline;
}

.post-content {
  margin: 18px 0;
  white-space: pre-wrap;
  line-height: 1.85;
}

.post-images {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  margin: 16px 0;
}

.post-images img {
  display: block;
  width: 100%;
  height: auto;
  object-fit: contain;
}

.action-row {
  padding-top: 8px;
}

.comment-card {
  padding: 14px 0;
  border-bottom: 1px solid rgba(15, 23, 42, .08);
}

.comment-card:last-of-type {
  border-bottom: 0;
}

.comment-card p {
  margin: 0;
  line-height: 1.75;
}

.comment-main {
  display: grid;
  gap: 8px;
}

.comment-actions {
  gap: 8px;
}

.reply-list {
  display: grid;
  gap: 10px;
  margin: 12px 0 0 18px;
  padding-left: 14px;
  border-left: 3px solid rgba(56, 189, 248, .25);
}

.reply-item {
  display: grid;
  gap: 8px;
  padding: 10px;
  border-radius: 8px;
  background: var(--night-surface-muted, #f8fafc);
}

.reply-row {
  margin-top: 12px;
  gap: 8px;
}

.reply-row input {
  flex: 1;
}

.comment-row {
  align-items: stretch;
  margin-top: 16px;
}

.comment-row input {
  flex: 1;
}

.comment-warnings {
  display: grid;
  gap: 4px;
  margin: 8px 0 0;
  padding: 8px 10px 8px 26px;
  border: 1px solid var(--night-theme-warn-border, #fde68a);
  border-radius: 10px;
  background: var(--night-theme-warn-surface, #fffbeb);
  color: var(--night-theme-warn-text, #78350f);
  font-size: 13px;
}

.comment-row .btn-primary {
  width: 100px;
}

@media (max-width: 640px) {
  .post-head,
  .author-line,
  .comment-row,
  .reply-row {
    align-items: stretch;
    flex-direction: column;
  }

  .post-images {
    grid-template-columns: 1fr;
  }

  .comment-row .btn-primary,
  .reply-row .btn-soft {
    width: 100%;
  }

  .reply-list {
    margin-left: 0;
  }
}
</style>
