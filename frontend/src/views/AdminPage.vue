<script setup>
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import AiLoadingOverlay from '../components/AiLoadingOverlay.vue'
import { api } from '../api'
import { BULLETIN_TYPES } from '../constants/bulletin'
import SocialModal from '../components/SocialModal.vue'
import AdminPublishComposer from './admin/AdminPublishComposer.vue'
import { adminDraftKey, readAdminDraft, writeAdminDraft } from './admin/sessionDraft'
import './admin/admin-palette.css'

const AdminReviewPanel = defineAsyncComponent(() => import('./admin/AdminReviewPanel.vue'))
const BoardAssistantPanel = defineAsyncComponent(() => import('./admin/BoardAssistantPanel.vue'))
const GearUpdatesPanel = defineAsyncComponent(() => import('./admin/GearUpdatesPanel.vue'))
const AdminDashboard = defineAsyncComponent(() => import('./admin/dashboard/AdminDashboard.vue'))
const AdminTrendChart = defineAsyncComponent(() => import('./admin/dashboard/AdminTrendChart.vue'))
const AdminFunnelChart = defineAsyncComponent(() => import('./admin/dashboard/AdminFunnelChart.vue'))
const AdminDonutChart = defineAsyncComponent(() => import('./admin/dashboard/AdminDonutChart.vue'))

const tab = ref('workbench')
const reviewCenterTab = ref('all')
const contentTab = ref('notice')
const reviewStatusFilter = ref('all')
const reviewTypeFilter = ref('all')
const reviewTimeFilter = ref('all')
const reviewKeyword = ref('')
const selectedReviewIds = ref([])
const selectedNewsIds = ref([])
const reviewDrawerVisible = ref(false)
const reviewDrawerId = ref('')
const moderationLoadingKey = ref('')
const moderationResultKey = ref('')
const moderationResult = ref(null)
const postModerationLoadingId = ref(null)
const postModerationResultId = ref(null)
const postModerationResult = ref(null)
const postModerationResults = ref({})
const selectedPostIds = ref([])
const postDetailVisible = ref(false)
const postDetailLoading = ref(false)
const activePostDetail = ref(null)
const ADMIN_PAGE_SIZE = 10
const REVIEW_DECISION_TEMPLATES = [
  {
    key: 'incomplete',
    label: '信息不完整',
    note: '信息不完整，请补充时间、地点、正文或图片后重新提交。',
    actions: ['reject'],
    types: ['activity', 'bulletin', 'placeContribution']
  },
  {
    key: 'community-risk',
    label: '社区风险',
    note: '内容存在广告引流、攻击性表达或安全风险，已按社区规则处理。',
    actions: ['reject', 'done'],
    types: ['activity', 'bulletin', 'report']
  },
  {
    key: 'duplicate',
    label: '重复内容',
    note: '内容与已有信息重复，建议合并整理后再提交。',
    actions: ['reject'],
    types: ['activity', 'bulletin', 'placeContribution']
  },
  {
    key: 'resolved',
    label: '已核实处理',
    note: '已核实举报对象并完成处理，感谢反馈。',
    actions: ['done'],
    types: ['report']
  },
  {
    key: 'false-report',
    label: '误报',
    note: '经核查举报不成立，内容暂不处理，已标记为误报。',
    actions: ['done'],
    types: ['report']
  }
]
const stats = ref({})
const analytics = ref({
  trend7d: [],
  previousTrend7d: [],
  trend30d: [],
  previousTrend30d: [],
  activityConversion: {},
  activityConversion30d: {},
  hotPosts: [],
  hotActivities: [],
  bulletinTypeRatio: [],
  handlingEfficiency: { averageHours: 0, sampleSize: 0, windowDays: 30 }
})
const users = ref([])
const posts = ref([])
const comments = ref([])
const selectedCommentIds = ref([])
const commentContextVisible = ref(false)
const commentContextLoading = ref(false)
const activeCommentContext = ref(null)
const adminLoadError = ref('')
const dashboardUpdatedAt = ref('')
const dashboardReviewActivities = ref([])
const dashboardPendingActivities = ref(0)
const dashboardLoading = ref(true)
const dashboardFailed = ref('')
let dashboardInFlight = false
const panelHeading = ref(null)
const publishKind = ref('')
const contentLoaded = ref(false)
const contentLoading = ref(false)
const contentTabTitles = { notice:'公告', news:'资讯', place:'场地', banner:'轮播', video:'教学视频' }
const publishFeedback = ref('')
const noticeBusy = ref(null)
const noticePending = ref(null)
const noticeDraft = ref(null)
const adminToasts = ref([])
let toastSequence = 0
const toastTimers = new Set()
const activities = ref([])
const activityReviewFilter = ref('0')
const notices = ref([])
const bulletins = ref([])
const reviewBulletins = ref([])
const bulletinTypeFilter = ref('全部')
const bulletinStatusFilter = ref('全部')
const newsStatusFilter = ref('全部')
const bulletinTypeStats = ref([])
const newsList = ref([])
const newsDetailVisible = ref(false)
const newsDetailLoading = ref(false)
const newsDetailError = ref('')
const newsActionError = ref('')
const newsActionText = ref('')
const newsDecision = ref(null)
const newsOriginalFields = ref('')
const newsPendingRead = ref(null)
const newsDetailTarget = ref(null)
let newsDetailSequence = 0
let newsDetailsDraftKey = ''
const newsReprocessLoading = ref(false)
const newsSyncLoading = ref(false)
const newsSyncMode = ref('')
const newsReviewLoading = ref(false)
const newsBatchReviewLoading = ref(false)
const newsSyncSummary = ref(null)
const activeNewsDetail = ref(null)
const places = ref([])
const pendingPlaces = ref([])
const placeReviews = ref([])
const banners = ref([])
const videos = ref([])
const reports = ref([])
const reportFilters = reactive({
  status: 'pending',
  targetType: 'all',
  timeRange: 'all'
})
const reviewActivities = ref([])
const loadedTabs = reactive({
  workbench: false,
  stats: false,
  analytics: false,
  reviewCenter: false,
  users: false,
  posts: false,
  comments: false,
  activities: false,
  reports: false,
  content: false
})
const pageState = reactive({
  users: { page: 1, total: 0 },
  posts: { page: 1, total: 0 },
  comments: { page: 1, total: 0 },
  activities: { page: 1, total: 0 }
})
const postFilters = reactive({
  keyword: '',
  category: '',
  top: 'all',
  sort: 'latest'
})
const commentFilters = reactive({
  keyword: '',
  postId: '',
  userId: '',
  type: 'all',
  sort: 'latest'
})
const contentPageState = reactive({
  notices: 1,
  news: 1,
  places: 1,
  banners: 1,
  videos: 1
})
const contentTabs = [
  { key: 'notice', label: '公告' },
  { key: 'news', label: '资讯' },
  { key: 'place', label: '场地' },
  { key: 'banner', label: '轮播图' },
  { key: 'video', label: '视频' }
]
const newsCategoryOptions = ['赛事资讯', '装备动态', '技巧教学', '社区动态', '官方公告', '品牌资讯', '未分类']
const reportStatusOptions = [
  { label: '待处理', value: 'pending' },
  { label: '已处理', value: 'handled' },
  { label: '已驳回', value: 'rejected' },
  { label: '误报', value: 'false_report' },
  { label: '全部', value: 'all' }
]
const reportTargetTypeOptions = [
  { label: '全部类型', value: 'all' },
  { label: '帖子', value: 'POST' },
  { label: '评论', value: 'COMMENT' },
  { label: '快讯', value: 'BULLETIN' }
]
const reportTimeOptions = [
  { label: '全部时间', value: 'all' },
  { label: '近 24 小时', value: '24h' },
  { label: '近 7 天', value: '7d' },
  { label: '近 30 天', value: '30d' }
]

const newsEditForm = reactive({
  newsId: null,
  title: '',
  content: '',
  summary: '',
  category: '',
  cover: '',
  sourceName: '',
  sourceUrl: '',
  originTitle: '',
  originContent: '',
  originSummary: '',
  aiTitle: '',
  aiSummary: '',
  aiCategory: '',
  aiTranslatedContent: '',
  status: '0',
  aiStatus: '',
  aiErrorMessage: '',
  syncTime: ''
})
const editableNewsKeys = ['title', 'content', 'summary', 'category', 'cover', 'sourceName', 'sourceUrl']
const editNewsPayload = () => Object.fromEntries(editableNewsKeys.map(key => [key, String(newsEditForm[key] || '').trim()]))
const newsEditDirty = computed(() => Boolean(newsOriginalFields.value && JSON.stringify(editNewsPayload()) !== newsOriginalFields.value))
watch(newsEditDirty, dirty => {
  if (dirty && newsDetailsDraftKey) writeAdminDraft(newsDetailsDraftKey, editNewsPayload())
})
watch(editNewsPayload, data => {
  if (newsEditDirty.value && newsDetailsDraftKey) writeAdminDraft(newsDetailsDraftKey, data)
}, { deep: true })
const placeForm = reactive({ name: '', address: '', intro: '', score: 4.5 })
const bannerForm = reactive({ title: '', imageUrl: '', linkUrl: '/community', sortNum: 0, intervalSeconds: 5, status: '0' })
const bannerFileInputRef = ref(null)
const bannerUploading = ref(false)
const formErrors = reactive({
  notice: { title: '', content: '' },
  news: { title: '', content: '' },
  place: { name: '', address: '', score: '' },
  banner: { title: '', linkUrl: '', sortNum: '', intervalSeconds: '', imageUrl: '' }
})

const navGroups = [
  {
    key: 'overview',
    label: '运营看板',
    hint: '先看全局数据',
    items: [
      { key: 'workbench', label: '工作台', icon: 'admin', desc: '今日待办与高频操作' },
      { key: 'stats', label: '数据统计', icon: 'stats', desc: '核心数量与模块规模' },
      { key: 'analytics', label: '运营分析', icon: 'stats', desc: '趋势、热门内容与结构' }
    ]
  },
  {
    key: 'governance',
    label: '审核治理',
    hint: '处理风险与待办',
    items: [
      { key: 'reviewCenter', label: '审核中心', icon: 'notice', desc: '集中处理活动、快讯、举报和评价' },
      { key: 'reports', label: '举报管理', icon: 'notice', desc: '跟进用户举报记录' }
    ]
  },
  {
    key: 'community',
    label: '社区内容',
    hint: '管理用户产出',
    items: [
      { key: 'users', label: '用户管理', icon: 'users', desc: '账号状态与快讯权限' },
      { key: 'posts', label: '帖子管理', icon: 'posts', desc: '帖子审核、置顶和批量处理' },
      { key: 'comments', label: '评论管理', icon: 'comments', desc: '帖子评论、回复和上下文处理' },
      { key: 'activities', label: '活动管理', icon: 'activities', desc: '同城活动审核与状态' }
    ]
  },
  {
    key: 'publishing',
    label: '发布与配置',
    hint: '公告、资讯和首页展示',
    items: [
      { key: 'content', label: '发布管理', icon: 'content', desc: '公告、资讯、场地、轮播和视频' },
      { key: 'gearUpdates', label: '装备更新', icon: 'skateboard', desc: '核对来源、规格及价格变更' },
      { key: 'boardAssistant', label: '选板数据维护', icon: 'skateboard', desc: '配套规则、模板和选板目录专业设置' }
    ]
  }
]
const navItems = navGroups.flatMap(group =>
  group.items.map(item => ({
    ...item,
    groupKey: group.key,
    groupLabel: group.label
  }))
)
const quickAdminActions = [
  { key: 'notice', label: '新建公告', desc: '预览后发布到首页', icon: 'notice', tab: 'content', contentTab: 'notice', publish: 'notice' },
  { key: 'createNews', label: '新建资讯', desc: '手动编写，可选 AI 预览', icon: 'posts', tab: 'content', contentTab: 'news', publish: 'news' },
  { key: 'news', label: '资讯审核', desc: '核对原文和 AI 结果', icon: 'news', tab: 'content', contentTab: 'news', newsFilter: '0' },
  { key: 'review', label: '审核待办', desc: '活动、快讯、举报和场地', icon: 'admin', tab: 'reviewCenter', reviewTab: 'all', statusFilter: 'pending' }
]
const activeNavItem = computed(() => navItems.find(item => item.key === tab.value) || navItems[0])
const activeNavGroup = computed(() => navGroups.find(group => group.key === activeNavItem.value?.groupKey) || navGroups[0])

const statCards = computed(() => [
  { key: 'userTotal', label: '用户总数', icon: 'users', value: Number(stats.value.userTotal || 0) },
  { key: 'postTotal', label: '帖子总数', icon: 'posts', value: Number(stats.value.postTotal || 0) },
  { key: 'commentTotal', label: '评论总数', icon: 'comments', value: Number(stats.value.commentTotal || 0) },
  { key: 'activityTotal', label: '活动总数', icon: 'activities', value: Number(stats.value.activityTotal || 0) },
  { key: 'noticeTotal', label: '公告总数', icon: 'notice', value: Number(stats.value.noticeTotal || 0) },
  { key: 'bulletinTotal', label: '快讯总数', icon: 'news', value: Number(stats.value.bulletinTotal || 0) },
  { key: 'newsTotal', label: '资讯总数', icon: 'news', value: Number(stats.value.newsTotal || 0) },
  { key: 'bannerTotal', label: '轮播总数', icon: 'banner', value: Number(stats.value.bannerTotal || 0) }
])

const maxStatValue = computed(() => Math.max(...statCards.value.map(item => item.value), 1))
const statBarData = computed(() => statCards.value.map(item => ({
  ...item,
  width: `${Math.round((item.value / maxStatValue.value) * 100)}%`
})))
const usersTotalPages = computed(() => Math.max(1, Math.ceil((pageState.users.total || 0) / ADMIN_PAGE_SIZE)))
const postsTotalPages = computed(() => Math.max(1, Math.ceil((pageState.posts.total || 0) / ADMIN_PAGE_SIZE)))
const selectedPosts = computed(() => {
  const ids = new Set(selectedPostIds.value)
  return posts.value.filter(item => ids.has(item.postId))
})
const allPostsSelected = computed(() => {
  if (!posts.value.length) return false
  return posts.value.every(item => selectedPostIds.value.includes(item.postId))
})
const postBatchSummary = computed(() => {
  if (!selectedPosts.value.length) return '未选择帖子'
  const userCount = new Set(selectedPosts.value.map(item => item.userId)).size
  const commentCount = selectedPosts.value.reduce((sum, item) => sum + Number(item.commentCount || 0), 0)
  return `已选择 ${selectedPosts.value.length} 篇，涉及 ${userCount} 个用户、${commentCount} 条评论`
})
const commentsTotalPages = computed(() => Math.max(1, Math.ceil((pageState.comments.total || 0) / ADMIN_PAGE_SIZE)))
const selectedComments = computed(() => {
  const ids = new Set(selectedCommentIds.value)
  return comments.value.filter(item => ids.has(item.commentId))
})
const allCommentsSelected = computed(() => {
  if (!comments.value.length) return false
  return comments.value.every(item => selectedCommentIds.value.includes(item.commentId))
})
const commentBatchSummary = computed(() => {
  if (!selectedComments.value.length) return '未选择评论'
  const postCount = new Set(selectedComments.value.map(item => item.postId)).size
  const userCount = new Set(selectedComments.value.map(item => item.userId)).size
  return `已选择 ${selectedComments.value.length} 条，涉及 ${postCount} 个帖子、${userCount} 个用户`
})
const activitiesTotalPages = computed(() => Math.max(1, Math.ceil((pageState.activities.total || 0) / ADMIN_PAGE_SIZE)))
const noticesTotalPages = computed(() => Math.max(1, Math.ceil((notices.value.length || 0) / ADMIN_PAGE_SIZE)))
const filteredNewsList = computed(() => {
  if (newsStatusFilter.value === '全部') return newsList.value
  return newsList.value.filter(item => String(item?.status || '0') === newsStatusFilter.value)
})
const newsAuditStats = computed(() => {
  const stats = { pending: 0, approved: 0, rejected: 0 }
  newsList.value.forEach((item) => {
    const status = String(item?.status || '0')
    if (status === '1') stats.approved += 1
    else if (status === '2') stats.rejected += 1
    else stats.pending += 1
  })
  return stats
})
const newsTotalPages = computed(() => Math.max(1, Math.ceil((filteredNewsList.value.length || 0) / ADMIN_PAGE_SIZE)))
const placesTotalPages = computed(() => Math.max(1, Math.ceil((places.value.length || 0) / ADMIN_PAGE_SIZE)))
const bannersTotalPages = computed(() => Math.max(1, Math.ceil((banners.value.length || 0) / ADMIN_PAGE_SIZE)))
const videosTotalPages = computed(() => Math.max(1, Math.ceil((videos.value.length || 0) / ADMIN_PAGE_SIZE)))
const pagedNotices = computed(() => sliceByPage(notices.value, contentPageState.notices))
const pagedNews = computed(() => sliceByPage(filteredNewsList.value, contentPageState.news))
const selectedNewsItems = computed(() => {
  const ids = new Set(selectedNewsIds.value)
  return newsList.value.filter(item => ids.has(item.newsId))
})
const selectedNewsPendingCount = computed(() => selectedNewsItems.value.filter(item => String(item?.status || '0') === '0').length)
const canBatchReviewNews = computed(() => {
  if (!selectedNewsItems.value.length || newsBatchReviewLoading.value) return false
  return selectedNewsItems.value.every(item => String(item?.status || '0') === '0')
})
const allPagedNewsSelected = computed(() => {
  if (!pagedNews.value.length) return false
  return pagedNews.value.every(item => selectedNewsIds.value.includes(item.newsId))
})
const newsBatchStatusText = computed(() => {
  if (!selectedNewsItems.value.length) return '未选择资讯'
  if (canBatchReviewNews.value) return `已选择 ${selectedNewsItems.value.length} 条待审核资讯`
  return `已选择 ${selectedNewsItems.value.length} 条，其中 ${selectedNewsPendingCount.value} 条待审核`
})
const pendingActivityCount = computed(() => reviewActivities.value.filter(item => normalizeReviewStatus(item?.reviewStatus) === '0').length)
const pendingBulletinCount = computed(() => reviewBulletins.value.filter(item => String(item?.status || '0') === '0').length)
const pendingPlaceCount = computed(() => pendingPlaces.value.length)
const pendingReviewTotal = computed(() => {
  return pendingActivityCount.value + pendingBulletinCount.value + pendingPlaceCount.value + reports.value.length + placeReviews.value.length
})
const currentPrimaryAction = computed(() => {
  const map = {
    workbench: { label: '刷新工作台', icon: 'refresh', handler: refreshCurrentTab },
    stats: { label: '刷新统计', icon: 'refresh', handler: refreshCurrentTab },
    analytics: { label: '刷新分析', icon: 'refresh', handler: refreshCurrentTab },
    reviewCenter: { label: '仅看待办', icon: 'notice', handler: () => { reviewCenterTab.value = 'all'; reviewStatusFilter.value = 'pending' } },
    users: { label: '刷新用户', icon: 'refresh', handler: refreshCurrentTab },
    posts: { label: selectedPostIds.value.length ? 'AI 审核选中' : '刷新帖子', icon: selectedPostIds.value.length ? 'notice' : 'refresh', handler: () => selectedPostIds.value.length ? fetchModerationSuggestForPost(selectedPosts.value[0]) : refreshCurrentTab() },
    comments: { label: selectedCommentIds.value.length ? '批量删除评论' : '刷新评论', icon: selectedCommentIds.value.length ? 'x' : 'refresh', handler: () => selectedCommentIds.value.length ? batchDeleteComments() : refreshCurrentTab() },
    activities: { label: '看待审核活动', icon: 'activities', handler: () => { activityReviewFilter.value = '0'; pageState.activities.page = 1; loadActivities() } },
    reports: { label: '刷新举报', icon: 'refresh', handler: refreshCurrentTab },
    content: { label: '刷新内容', icon: 'refresh', handler: refreshCurrentTab }
  }
  return map[tab.value] || map.workbench
})
const panelSummaryItems = computed(() => {
  const count = value => Number(value || 0)
  const map = {
    stats: [
      { label: '用户', value: count(stats.value.userTotal) },
      { label: '帖子', value: count(stats.value.postTotal) },
      { label: '评论', value: count(stats.value.commentTotal) }
    ],
    analytics: [
      { label: '趋势天数', value: (analytics.value?.trend7d || []).length },
      { label: '热门帖子', value: (analytics.value?.hotPosts || []).length },
      { label: '活动榜', value: (analytics.value?.hotActivities || []).length }
    ],
    reviewCenter: [
      { label: '待办', value: pendingReviewTotal.value },
      { label: '活动待审', value: pendingActivityCount.value },
      { label: '场地待审', value: pendingPlaceCount.value }
    ],
    users: [
      { label: '用户总数', value: pageState.users.total },
      { label: '本页', value: users.value.length },
      { label: '页码', value: `${pageState.users.page}/${usersTotalPages.value}` }
    ],
    posts: [
      { label: '帖子总数', value: pageState.posts.total },
      { label: '本页', value: posts.value.length },
      { label: '已选', value: selectedPostIds.value.length }
    ],
    comments: [
      { label: '评论总数', value: pageState.comments.total },
      { label: '本页', value: comments.value.length },
      { label: '已选', value: selectedCommentIds.value.length }
    ],
    activities: [
      { label: '活动总数', value: pageState.activities.total },
      { label: '本页', value: activities.value.length },
      { label: '页码', value: `${pageState.activities.page}/${activitiesTotalPages.value}` }
    ],
    reports: [
      { label: '举报记录', value: reports.value.length },
      { label: '待跟进', value: reports.value.length },
      { label: '入口', value: '治理' }
    ],
    content: [
      { label: '资讯', value: newsList.value.length },
      { label: '待审资讯', value: newsAuditStats.value.pending },
      { label: '公告', value: notices.value.length }
    ]
  }
  return loadedTabs[tab.value] && tab.value !== 'content' ? map[tab.value] || [] : []
})
const pagedPlaces = computed(() => sliceByPage(places.value, contentPageState.places))
const pagedBanners = computed(() => sliceByPage(banners.value, contentPageState.banners))
const pagedVideos = computed(() => sliceByPage(videos.value, contentPageState.videos))
const bulletinFilterOptions = computed(() => ['全部', ...BULLETIN_TYPES])
const bulletinStatusOptions = [
  { label: '全部', value: '全部' },
  { label: '待审核', value: '0' },
  { label: '已通过', value: '1' },
  { label: '已驳回', value: '2' }
]
const newsStatusOptions = [
  { label: '全部', value: '全部' },
  { label: '待审核', value: '0' },
  { label: '已通过', value: '1' },
  { label: '已驳回', value: '2' }
]
const reviewCenterTabs = [
  { key: 'all', label: '全部待办' },
  { key: 'activity', label: '活动' },
  { key: 'bulletin', label: '快讯' },
  { key: 'report', label: '举报' },
  { key: 'placeContribution', label: '场地贡献' },
  { key: 'placeReview', label: '场地评价' },
  { key: 'done', label: '已处理' }
]
const moderationSteps = ['抽取正文', '分析元信息', '识别风险点', '判断风险等级', '整理审核建议']
let newsSyncPollTimer = null

async function switchAdminTab(key) {
  if (!key || tab.value === key) return
  tab.value = key
  await nextTick()
  panelHeading.value?.focus({ preventScroll: true })
  window.scrollTo({ top: 0, behavior: 'instant' })
}

function startPublishing(kind, item = null) {
  publishFeedback.value = ''
  contentTab.value = kind
  noticeDraft.value = kind === 'notice' ? item : null
  publishKind.value = kind
}
function chooseContent(key) {
  publishKind.value = ''
  publishFeedback.value = ''
  contentTab.value = key
}

function runQuickAdminAction(action) {
  if (action.reviewTab) reviewCenterTab.value = action.reviewTab
  if (action.contentTab) chooseContent(action.contentTab)
  if (action.newsFilter) newsStatusFilter.value = action.newsFilter
  if (action.publish) startPublishing(action.publish)
  if (action.statusFilter) reviewStatusFilter.value = action.statusFilter
  if (action.reportStatus) reportFilters.status = action.reportStatus
  switchAdminTab(action.tab)
}

function navBadge(key) {
  const badges = {
    reviewCenter: pendingReviewTotal.value,
    reports: reports.value.length,
    users: pageState.users.total || stats.value.userTotal,
    posts: pageState.posts.total || stats.value.postTotal,
    comments: pageState.comments.total || stats.value.commentTotal,
    activities: pageState.activities.total || stats.value.activityTotal,
    content: newsAuditStats.value.pending ? `${newsAuditStats.value.pending} 待审` : newsList.value.length
  }
  const value = badges[key]
  if (value === undefined || value === null || value === '' || value === 0) return ''
  return value
}

function quickActionBadge(action) {
  if (action.key === 'review') return pendingReviewTotal.value || ''
  if (action.key === 'posts') return pageState.posts.total || stats.value.postTotal || ''
  if (action.key === 'comments') return pageState.comments.total || stats.value.commentTotal || ''
  if (action.key === 'news') return newsAuditStats.value.pending ? `${newsAuditStats.value.pending} 待审` : ''
  return ''
}

function fmtTime(value) {
  return String(value || '').replace('T', ' ') || '-'
}

function showToast(message, tone = '') {
  const text = String(message || '操作完成')
  const resolvedTone = tone || (/失败|错误|无法/.test(text) ? 'danger' : /请选择|请先|仅支持|缺少/.test(text) ? 'warning' : 'success')
  const id = ++toastSequence
  adminToasts.value.push({ id, message: text, tone: resolvedTone })
  const timer = setTimeout(() => {
    adminToasts.value = adminToasts.value.filter(item => item.id !== id)
    toastTimers.delete(timer)
  }, 3600)
  toastTimers.add(timer)
}

function dismissToast(id) {
  adminToasts.value = adminToasts.value.filter(item => item.id !== id)
}

function enrichReviewCard(item) {
  const timestamp = new Date(String(item.time || '').replace(' ', 'T')).getTime()
  const waitingMinutes = Number.isFinite(timestamp) ? Math.max(0, Math.round((Date.now() - timestamp) / 60000)) : 0
  const pending = item.status === '0' || item.type === 'placeContribution' || item.type === 'placeReview'
  const riskText = `${item.searchText || ''} ${item.summary || ''}`.toLowerCase()
  const hasRiskKeyword = ['违法违规', '人身攻击', '安全', '暴力', 'harassment', 'unsafe'].some(word => riskText.includes(word))
  const highRisk = pending && (waitingMinutes >= 24 * 60 || hasRiskKeyword || Number(item.duplicateCount || 0) > 1)
  return {
    ...item,
    waitingMinutes,
    waitLabel: pending ? `已等待 ${formatWaitingMinutes(waitingMinutes)}` : '已完成处理',
    riskLevel: highRisk ? 'HIGH' : pending ? 'MEDIUM' : 'LOW',
    riskLabel: highRisk ? '高风险' : pending ? '待处理' : '已完成'
  }
}

function formatWaitingMinutes(minutes) {
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)} 天`
  if (minutes >= 60) return `${Math.floor(minutes / 60)} 小时`
  return `${Math.max(1, minutes)} 分钟`
}

function cleanNewsText(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  const lower = raw.toLowerCase()
  const isInstagramEmbed = lower.includes('instagram-media') || lower.includes('instagram.com/embed.js')
  const decoded = decodeHtmlEntities(raw)
  const withoutScript = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
  const cleaned = decodeHtmlEntities(withoutScript)
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (isInstagramEmbed && (!cleaned || cleaned.length > 180)) {
    return '这条资讯来自 Instagram 嵌入内容，请点击原文链接查看完整内容。'
  }
  return cleaned
}

function cleanInlineNewsText(value) {
  return cleanNewsText(value).replace(/\s+/g, ' ').trim()
}

function decodeHtmlEntities(value) {
  const textarea = document.createElement('textarea')
  textarea.innerHTML = String(value || '')
  return textarea.value
}

function newsStatusLabel(status) {
  if (status === '1') return '已通过'
  if (status === '2') return '已驳回'
  return '待审核'
}

function newsStatusClass(status) {
  if (status === '1') return 'is-approved'
  if (status === '2') return 'is-rejected'
  return 'is-pending'
}

function newsAiStatusLabel(status) {
  if (status === 'SUCCESS') return 'AI 成功'
  if (status === 'PARTIAL') return 'AI 部分失败'
  if (status === 'FAILED') return 'AI 失败'
  if (status === 'SKIPPED') return 'AI 跳过'
  return 'AI 状态未知'
}

function newsAuditHint(status) {
  if (status === '1') return '该资讯已审核通过，前台可见'
  if (status === '2') return '该资讯已驳回，前台不会展示'
  return '该资讯为待审核状态，前台不会展示'
}

function isApprovedStatus(item) {
  if (item.type === 'placeReview') return false
  return item.status === '1'
}

function isRejectedStatus(item) {
  if (item.type === 'placeReview') return false
  return item.status === '2'
}

function toTimestamp(value) {
  const t = new Date(value || '').getTime()
  return Number.isFinite(t) ? t : 0
}

function normalizeReviewStatus(value) {
  const status = String(value ?? '').trim()
  return ['0', '1', '2'].includes(status) ? status : '0'
}

function keywordMatch(item, keyword) {
  const k = String(keyword || '').trim().toLowerCase()
  if (!k) return true
  const text = [
    item.title,
    item.actor,
    item.summary,
    item.searchText
  ].join(' ').toLowerCase()
  return text.includes(k)
}

const pendingCounts = computed(() => {
  const activity = filteredReviewCards.value.filter(item => item.type === 'activity').length
  const bulletin = filteredReviewCards.value.filter(item => item.type === 'bulletin').length
  const report = filteredReviewCards.value.filter(item => item.type === 'report').length
  const placeContribution = filteredReviewCards.value.filter(item => item.type === 'placeContribution').length
  const placeReview = filteredReviewCards.value.filter(item => item.type === 'placeReview').length
  return { activity, bulletin, report, placeContribution, placeReview }
})

const reviewCards = computed(() => {
  const activityCards = reviewActivities.value.map(item => ({
    id: `activity-${item.activityId}`,
    type: 'activity',
    typeLabel: '活动',
    status: normalizeReviewStatus(item.reviewStatus),
    statusLabel: activityReviewLabel(item),
    title: item.title || `活动 #${item.activityId}`,
    actor: item.publisherName || item.username || '未知发布人',
    time: fmtTime(item.createTime),
    summary: item.content || item.description || '暂无活动简介',
    fullContent: item.content || item.description || '暂无正文',
    imageUrl: item.cover || item.imageUrl || '',
    historyNote: item.rejectReason || '',
    searchText: `${item.reason || ''} ${item.publisherName || ''} ${item.username || ''}`,
    facts: [
      { label: '活动时间', value: activityTimeText(item) },
      { label: '地点', value: item.address || '未填写' },
      { label: '报名人数', value: `${Number(item.signNum || 0)} / ${item.maxNum || '不限'}` },
      { label: '审核状态', value: activityReviewLabel(item) },
      { label: '活动状态', value: activityStatusLabel(item) }
    ],
    detailFacts: [
      { label: '活动ID', value: String(item.activityId || '-') },
      { label: '活动时间', value: activityTimeText(item) },
      { label: '地点', value: item.address || '未填写' },
      { label: '报名人数', value: `${Number(item.signNum || 0)} / ${item.maxNum || '不限'}` },
      { label: '审核状态', value: activityReviewLabel(item) },
      { label: '活动状态', value: activityStatusLabel(item) }
    ],
    moderationPayload: {
      contentType: 'ACTIVITY',
      title: item.title || `活动 #${item.activityId}`,
      content: item.content || item.description || '暂无正文',
      extraInfo: [
        item.address ? `地点：${item.address}` : '',
        item.activityType ? `活动类型：${item.activityType}` : '',
        item.publisherName || item.username ? `发布人：${item.publisherName || item.username}` : '',
        item.createTime ? `发布时间：${fmtTime(item.createTime)}` : ''
      ].filter(Boolean).join('；')
    }
  }))
  const bulletinCards = reviewBulletins.value.map(item => ({
    id: `bulletin-${item.bulletinId}`,
    type: 'bulletin',
    typeLabel: '快讯',
    status: item.status,
    statusLabel: item.status === '0' ? '待审核' : (item.status === '1' ? '已通过' : '已驳回'),
    title: item.title || `快讯 #${item.bulletinId}`,
    actor: item.publisherName || '未知发布人',
    time: fmtTime(item.createTime),
    summary: item.content || '暂无摘要',
    fullContent: item.content || '暂无正文',
    imageUrl: item.cover || item.imageUrl || '',
    historyNote: item.rejectReason || '',
    searchText: `${item.bulletinType || ''} ${item.publisherName || ''}`,
    facts: [
      { label: '快讯分类', value: item.bulletinType || '未分类' },
      { label: '发布人', value: item.publisherName || '未知发布人' },
      { label: '发布时间', value: fmtTime(item.createTime) }
    ],
    detailFacts: [
      { label: '快讯ID', value: String(item.bulletinId || '-') },
      { label: '快讯分类', value: item.bulletinType || '未分类' },
      { label: '发布人', value: item.publisherName || '未知发布人' },
      { label: '发布时间', value: fmtTime(item.createTime) }
    ],
    moderationPayload: {
      contentType: 'BULLETIN',
      title: item.title || `快讯 #${item.bulletinId}`,
      content: item.content || '暂无正文',
      extraInfo: [
        item.bulletinType ? `快讯分类：${item.bulletinType}` : '',
        item.publisherName ? `发布人：${item.publisherName}` : '',
        item.createTime ? `发布时间：${fmtTime(item.createTime)}` : ''
      ].filter(Boolean).join('；')
    }
  }))
  const reportCards = reports.value.map(item => ({
    id: `report-${item.reportId}`,
    type: 'report',
    typeLabel: '举报',
    status: item.status,
    statusLabel: item.statusLabel || (item.status === '0' ? '待处理' : '已处理'),
    title: item.targetTitle || `举报 #${item.reportId}`,
    actor: item.reporterName || '未知举报人',
    time: fmtTime(item.createTime),
    summary: item.detail || item.handleNote || '无补充说明',
    fullContent: item.detail || item.targetContent || item.handleNote || '暂无正文',
    imageUrl: item.targetCover || '',
    historyNote: item.handleNote || '',
    duplicateCount: reports.value.filter(report => report.targetType === item.targetType && report.targetId === item.targetId).length,
    searchText: `${item.reason || ''} ${item.detail || ''} ${item.reporterName || ''} ${item.targetTitle || ''}`,
    facts: [
      { label: '举报对象', value: `${item.targetType || '未知'} / ${item.targetTitle || '内容已删除'}` },
      { label: '举报原因', value: item.reason || '未填写' },
      { label: '举报人', value: item.reporterName || '未知举报人' },
      { label: '补充说明', value: item.detail || '无' },
      { label: '处理状态', value: item.statusLabel || (item.status === '0' ? '待处理' : '已处理') }
    ],
    detailFacts: [
      { label: '举报ID', value: String(item.reportId || '-') },
      { label: '举报对象', value: `${item.targetType || '未知'} / ${item.targetTitle || '内容已删除'}` },
      { label: '举报原因', value: item.reason || '未填写' },
      { label: '举报人', value: item.reporterName || '未知举报人' },
      { label: '补充说明', value: item.detail || '无' },
      { label: '处理状态', value: item.statusLabel || (item.status === '0' ? '待处理' : '已处理') }
    ]
  }))
  const placeContributionCards = pendingPlaces.value.map(item => ({
    id: `place-contribution-${item.placeId}`,
    type: 'placeContribution',
    typeLabel: '场地贡献',
    status: '0',
    statusLabel: '待验证',
    title: item.name || `场地 #${item.placeId}`,
    actor: item.submittedByUserId ? `用户 #${item.submittedByUserId}` : '用户贡献',
    time: fmtTime(item.createTime),
    summary: item.intro || item.address || '暂无场地说明',
    fullContent: item.intro || '暂无场地说明',
    imageUrl: '',
    historyNote: item.verificationNote || '',
    searchText: `${item.name || ''} ${item.address || ''} ${item.intro || ''}`,
    facts: [
      { label: '场地地址', value: item.address || '未填写' },
      { label: '提交人', value: item.submittedByUserId ? `用户 #${item.submittedByUserId}` : '未知' },
      { label: '验证状态', value: item.verificationStatus || 'PENDING' }
    ],
    detailFacts: [
      { label: '场地ID', value: String(item.placeId || '-') },
      { label: '场地地址', value: item.address || '未填写' },
      { label: '提交人', value: item.submittedByUserId ? `用户 #${item.submittedByUserId}` : '未知' },
      { label: '提交时间', value: fmtTime(item.createTime) }
    ],
    moderationPayload: {
      contentType: 'BULLETIN',
      title: item.name || `场地 #${item.placeId}`,
      content: [item.address, item.intro].filter(Boolean).join('\n') || '暂无场地说明',
      extraInfo: '用户贡献场地，需核实地址、是否可滑、是否涉及隐私或安全风险。'
    }
  }))
  const placeReviewCards = placeReviews.value.map(item => ({
    id: `place-review-${item.reviewId}`,
    type: 'placeReview',
    typeLabel: '场地评价',
    status: '0',
    statusLabel: '待处理',
    title: `${item.placeName || '未知场地'} · ${item.score || '-'}分`,
    actor: item.username || '匿名用户',
    time: fmtTime(item.createTime),
    summary: item.content || '无文字评价',
    fullContent: item.content || '无文字评价',
    imageUrl: item.imageUrl || '',
    historyNote: '',
    searchText: `${item.placeName || ''} ${item.username || ''}`,
    facts: [
      { label: '场地名称', value: item.placeName || '未知' },
      { label: '评分', value: `${item.score || '-'} 分` },
      { label: '评价人', value: item.username || '匿名用户' }
    ],
    detailFacts: [
      { label: '评价ID', value: String(item.reviewId || '-') },
      { label: '场地名称', value: item.placeName || '未知' },
      { label: '评分', value: `${item.score || '-'} 分` },
      { label: '评价人', value: item.username || '匿名用户' }
    ]
  }))
  return [...activityCards, ...bulletinCards, ...reportCards, ...placeContributionCards, ...placeReviewCards]
    .map(enrichReviewCard)
})

const filteredReviewCards = computed(() => {
  let list = reviewCards.value

  if (reviewCenterTab.value === 'all') {
    list = list.filter(item =>
      (item.type === 'activity' && item.status === '0') ||
      (item.type === 'bulletin' && item.status === '0') ||
      (item.type === 'report' && item.status === '0') ||
      item.type === 'placeContribution' ||
      item.type === 'placeReview'
    )
  } else if (reviewCenterTab.value === 'done') {
    list = list.filter(item =>
      (item.type === 'activity' && item.status !== '0') ||
      (item.type === 'bulletin' && item.status !== '0') ||
      (item.type === 'report' && item.status !== '0')
    )
  } else if (reviewCenterTab.value === 'activity') {
    list = list.filter(item => item.type === 'activity' && item.status === '0')
  } else if (reviewCenterTab.value === 'bulletin') {
    list = list.filter(item => item.type === 'bulletin' && item.status === '0')
  } else if (reviewCenterTab.value === 'report') {
    list = list.filter(item => item.type === 'report' && item.status === '0')
  } else if (reviewCenterTab.value === 'placeContribution') {
    list = list.filter(item => item.type === 'placeContribution')
  } else if (reviewCenterTab.value === 'placeReview') {
    list = list.filter(item => item.type === 'placeReview')
  }

  if (reviewTypeFilter.value !== 'all') {
    list = list.filter(item => item.type === reviewTypeFilter.value)
  }

  if (reviewStatusFilter.value === 'pending') {
    list = list.filter(item => item.type === 'placeReview' || item.type === 'placeContribution' || item.status === '0')
  } else if (reviewStatusFilter.value === 'approved') {
    list = list.filter(item => isApprovedStatus(item) || (item.type === 'report' && item.status === '1'))
  } else if (reviewStatusFilter.value === 'rejected') {
    list = list.filter(item => isRejectedStatus(item))
  }

  if (reviewTimeFilter.value !== 'all') {
    const now = new Date()
    const nowTs = now.getTime()
    let startTs = 0
    if (reviewTimeFilter.value === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
      startTs = start.getTime()
    } else if (reviewTimeFilter.value === '7d') {
      startTs = nowTs - 7 * 24 * 60 * 60 * 1000
    } else if (reviewTimeFilter.value === '30d') {
      startTs = nowTs - 30 * 24 * 60 * 60 * 1000
    }
    list = list.filter(item => toTimestamp(item.time) >= startTs)
  }

  list = list.filter(item => keywordMatch(item, reviewKeyword.value))
  return list
})

watch(
  () => filteredReviewCards.value.map(item => item.id),
  visibleIds => {
    if (!selectedReviewIds.value.length) return
    const visibleIdSet = new Set(visibleIds)
    const nextSelectedIds = selectedReviewIds.value.filter(id => visibleIdSet.has(id))
    if (nextSelectedIds.length !== selectedReviewIds.value.length) {
      selectedReviewIds.value = nextSelectedIds
    }
  }
)

const selectedReviewCards = computed(() => {
  const ids = new Set(selectedReviewIds.value)
  return filteredReviewCards.value.filter(item => ids.has(item.id))
})

const batchTypeLabel = computed(() => {
  const types = [...new Set(selectedReviewCards.value.map(item => item.type))]
  if (types.length !== 1) return ''
  return types[0] === 'activity' ? '活动' : (types[0] === 'bulletin' ? '快讯' : '')
})

const canBatchApproveOrReject = computed(() => {
  if (!selectedReviewCards.value.length) return false
  const types = [...new Set(selectedReviewCards.value.map(item => item.type))]
  if (types.length !== 1) return false
  if (!['activity', 'bulletin'].includes(types[0])) return false
  return selectedReviewCards.value.every(item => item.status === '0')
})

const allFilteredSelected = computed(() => {
  if (!filteredReviewCards.value.length) return false
  return filteredReviewCards.value.every(item => selectedReviewIds.value.includes(item.id))
})

const reviewDrawerItem = computed(() => reviewCards.value.find(item => item.id === reviewDrawerId.value) || null)
const reviewDrawerTemplates = computed(() => reviewDrawerItem.value ? REVIEW_DECISION_TEMPLATES.filter(template =>
  template.types.includes(reviewDrawerItem.value.type)
) : [])
const moderationOverlayVisible = computed(() => Boolean(moderationLoadingKey.value || postModerationLoadingId.value))
const moderationOverlayTitle = computed(() => {
  if (moderationLoadingKey.value) {
    return 'AI 正在生成审核建议'
  }
  if (postModerationLoadingId.value) {
    return 'AI 正在分析帖子风险'
  }
  return 'AI 正在处理中'
})
const moderationOverlaySubtitle = computed(() => {
  if (moderationLoadingKey.value) {
    return '正在识别广告导流、违规内容和展示风险，请稍候。'
  }
  if (postModerationLoadingId.value) {
    return '正在提取帖子重点，整理风险等级、风险点和处理建议。'
  }
  return '请稍候，系统正在整理结果。'
})

function resetReviewFilters() {
  reviewStatusFilter.value = 'all'
  reviewTypeFilter.value = 'all'
  reviewTimeFilter.value = 'all'
  reviewKeyword.value = ''
  reviewCenterTab.value = 'all'
}

function toggleSelectAllFiltered(checked) {
  if (checked) {
    selectedReviewIds.value = filteredReviewCards.value.map(item => item.id)
  } else {
    selectedReviewIds.value = []
  }
}

function toggleSelectReview(id, checked) {
  if (checked) {
    if (!selectedReviewIds.value.includes(id)) selectedReviewIds.value.push(id)
  } else {
    selectedReviewIds.value = selectedReviewIds.value.filter(i => i !== id)
  }
}

function openReviewDrawer(item) {
  reviewDrawerId.value = item.id
  moderationLoadingKey.value = ''
  moderationResultKey.value = ''
  moderationResult.value = null
  reviewDrawerVisible.value = true
}

function closeReviewDrawer() {
  reviewDrawerVisible.value = false
}

async function fetchModerationSuggestForReviewItem(item) {
  if (!item?.moderationPayload) {
    showToast('当前内容暂不支持 AI 审核建议')
    return
  }
  moderationLoadingKey.value = item.id
  try {
    const result = await api.moderationSuggest(item.moderationPayload)
    moderationResultKey.value = item.id
    moderationResult.value = {
      riskLevel: result?.riskLevel || 'LOW',
      riskPoints: Array.isArray(result?.riskPoints) ? result.riskPoints : [],
      suggestion: result?.suggestion || '',
      normalizedSummary: result?.normalizedSummary || ''
    }
  } catch (e) {
    showToast(e?.message || 'AI 审核建议获取失败，请稍后重试')
  } finally {
    moderationLoadingKey.value = ''
  }
}

function buildPostModerationPayload(post) {
  return {
    contentType: 'POST',
    title: post?.title || `帖子 #${post?.postId || ''}`,
    content: post?.content || '暂无正文',
    extraInfo: [
      post?.category ? `分类：${post.category}` : '',
      post?.username || post?.authorName || post?.publisherName ? `发布人：${post.username || post.authorName || post.publisherName}` : '',
      post?.createTime ? `发布时间：${fmtTime(post.createTime)}` : '',
      post?.isTop ? `是否置顶：${post.isTop === '1' ? '是' : '否'}` : ''
    ].filter(Boolean).join('；')
  }
}

function postRiskLabel(postId) {
  const risk = postModerationResults.value[postId]?.riskLevel
  if (risk === 'HIGH') return '高风险'
  if (risk === 'MEDIUM') return '中风险'
  if (risk === 'LOW') return '低风险'
  return '未分析'
}

function postRiskClass(postId) {
  const risk = postModerationResults.value[postId]?.riskLevel
  if (risk === 'HIGH') return 'risk-high'
  if (risk === 'MEDIUM') return 'risk-medium'
  if (risk === 'LOW') return 'risk-low'
  return 'risk-unknown'
}

async function fetchModerationSuggestForPost(post) {
  if (!post) return
  postModerationLoadingId.value = post.postId
  try {
    const result = await api.moderationSuggest(buildPostModerationPayload(post))
    postModerationResultId.value = post.postId
    postModerationResult.value = {
      riskLevel: result?.riskLevel || 'LOW',
      riskPoints: Array.isArray(result?.riskPoints) ? result.riskPoints : [],
      suggestion: result?.suggestion || '',
      normalizedSummary: result?.normalizedSummary || ''
    }
    postModerationResults.value = {
      ...postModerationResults.value,
      [post.postId]: postModerationResult.value
    }
  } catch (e) {
    showToast(e?.message || 'AI 审核建议获取失败，请稍后重试')
  } finally {
    postModerationLoadingId.value = null
  }
}

async function batchReview(action) {
  if (!selectedReviewCards.value.length) {
    showToast('请先勾选要批量处理的内容')
    return
  }
  if (!canBatchApproveOrReject.value) {
    showToast('仅支持同类型（活动或快讯）且待审核内容的批量处理，请重新选择')
    return
  }
  const isApprove = action === 'approve'
  const actionLabel = isApprove ? '通过' : '驳回'
  const typeLabel = batchTypeLabel.value || '内容'
  if (!confirm(`确认批量${actionLabel}${selectedReviewCards.value.length}条${typeLabel}吗？`)) return

  const targets = [...selectedReviewCards.value]
  let successCount = 0
  let failedCount = 0
  let untouchedCount = 0
  for (const item of targets) {
    try {
      if (item.type === 'activity') {
        const source = reviewActivities.value.find(i => `activity-${i.activityId}` === item.id)
        if (!source) untouchedCount += 1
        else {
          await api.adminReviewActivity(source.activityId, { status: isApprove ? '1' : '2' })
          successCount += 1
        }
      } else if (item.type === 'bulletin') {
        const source = reviewBulletins.value.find(i => `bulletin-${i.bulletinId}` === item.id)
        if (!source) untouchedCount += 1
        else {
          await api.adminReviewBulletin(source.bulletinId, {
            status: isApprove ? '1' : '2',
            rejectReason: isApprove ? '' : resolveReviewNote(item, 'reject')
          })
          successCount += 1
        }
      }
    } catch {
      failedCount += 1
    }
  }
  selectedReviewIds.value = []
  await Promise.all([loadActivities(), loadContentData(), loadReviewCenterData()])
  showToast(
    `批量${actionLabel}完成：成功 ${successCount} 条，失败 ${failedCount} 条，未处理 ${untouchedCount} 条。`,
    failedCount || untouchedCount ? 'warning' : 'success'
  )
}

function sliceByPage(list, page) {
  const start = (page - 1) * ADMIN_PAGE_SIZE
  return list.slice(start, start + ADMIN_PAGE_SIZE)
}

function normalizeServerPage(key) {
  const totalMap = {
    users: usersTotalPages.value,
    posts: postsTotalPages.value,
    comments: commentsTotalPages.value,
    activities: activitiesTotalPages.value
  }
  const totalPages = totalMap[key] || 1
  if (pageState[key].page > totalPages) {
    pageState[key].page = totalPages
  }
}

function normalizeContentPages() {
  if (contentPageState.notices > noticesTotalPages.value) contentPageState.notices = noticesTotalPages.value
  if (contentPageState.news > newsTotalPages.value) contentPageState.news = newsTotalPages.value
  if (contentPageState.places > placesTotalPages.value) contentPageState.places = placesTotalPages.value
  if (contentPageState.banners > bannersTotalPages.value) contentPageState.banners = bannersTotalPages.value
  if (contentPageState.videos > videosTotalPages.value) contentPageState.videos = videosTotalPages.value
}

function clearError(group, field) {
  if (!formErrors[group]) return
  formErrors[group][field] = ''
}

function setError(group, field, message) {
  if (!formErrors[group]) return
  formErrors[group][field] = message
}

function clearGroupErrors(group) {
  if (!formErrors[group]) return
  Object.keys(formErrors[group]).forEach((field) => {
    formErrors[group][field] = ''
  })
}

function hasGroupErrors(group) {
  if (!formErrors[group]) return false
  return Object.values(formErrors[group]).some(Boolean)
}

function inputClass(group, field) {
  return formErrors[group]?.[field] ? 'input-error' : ''
}

async function loadStats() {
  stats.value = await api.adminStats()
}

async function loadAnalytics() {
  analytics.value = await api.adminAnalytics()
}

async function loadUsers() {
  const res = await api.adminUsers({ page: pageState.users.page, size: ADMIN_PAGE_SIZE })
  users.value = res.list || []
  pageState.users.total = Number(res.total || 0)
  normalizeServerPage('users')
  if (!users.value.length && pageState.users.page > 1) {
    pageState.users.page -= 1
    await loadUsers()
  }
}

async function toggleUserStatus(item) {
  const target = item.status === '0' ? '1' : '0'
  await api.adminUserStatus(item.userId, target)
  await loadUsers()
}

async function toggleUserBulletinPermission(item) {
  const target = item.bulletinPermission === '1' ? '0' : '1'
  await api.adminUserBulletinPermission(item.userId, target)
  await loadUsers()
}

async function loadPosts() {
  const res = await api.adminPosts({
    page: pageState.posts.page,
    size: ADMIN_PAGE_SIZE,
    keyword: String(postFilters.keyword || '').trim() || undefined,
    category: String(postFilters.category || '').trim() || undefined,
    top: postFilters.top,
    sort: postFilters.sort
  })
  posts.value = res.list || []
  pageState.posts.total = Number(res.total || 0)
  pruneSelectedPostIds()
  normalizeServerPage('posts')
  if (!posts.value.length && pageState.posts.page > 1) {
    pageState.posts.page -= 1
    await loadPosts()
  }
}

function pruneSelectedPostIds() {
  if (!selectedPostIds.value.length) return
  const validIds = new Set(posts.value.map(item => item.postId))
  selectedPostIds.value = selectedPostIds.value.filter(id => validIds.has(id))
}

async function applyPostFilters() {
  pageState.posts.page = 1
  selectedPostIds.value = []
  await loadPosts()
}

function resetPostFilters() {
  postFilters.keyword = ''
  postFilters.category = ''
  postFilters.top = 'all'
  postFilters.sort = 'latest'
  pageState.posts.page = 1
  selectedPostIds.value = []
  loadPosts()
}

function toggleSelectPost(postId, checked) {
  if (!postId) return
  if (checked) {
    if (!selectedPostIds.value.includes(postId)) selectedPostIds.value.push(postId)
  } else {
    selectedPostIds.value = selectedPostIds.value.filter(id => id !== postId)
  }
}

function toggleSelectAllPosts(checked) {
  selectedPostIds.value = checked ? posts.value.map(item => item.postId) : []
}

function clearSelectedPosts() {
  selectedPostIds.value = []
}

async function deletePost(id) {
  if (!confirm('确认删除这篇帖子吗？该操作会影响帖子下的评论展示。')) return false
  await api.adminDeletePost(id)
  selectedPostIds.value = selectedPostIds.value.filter(postId => postId !== id)
  await loadPosts()
  return true
}

async function topPost(item) {
  await api.adminTopPost(item.postId, item.isTop === '1' ? '0' : '1')
  await loadPosts()
  if (activePostDetail.value?.post?.postId === item.postId) {
    await openPostDetailDrawer({ postId: item.postId }, false)
  }
}

async function batchTopPosts(top) {
  if (!selectedPosts.value.length) {
    showToast('请先选择要处理的帖子')
    return
  }
  const label = top === '1' ? '置顶' : '取消置顶'
  if (!confirm(`确认批量${label} ${selectedPosts.value.length} 篇帖子吗？`)) return
  const result = await api.adminBatchTopPosts({ postIds: selectedPostIds.value, top })
  selectedPostIds.value = []
  await loadPosts()
  showToast(`已${label} ${result?.updatedCount || 0} 篇帖子`)
}

async function batchDeletePosts() {
  if (!selectedPosts.value.length) {
    showToast('请先选择要删除的帖子')
    return
  }
  const commentCount = selectedPosts.value.reduce((sum, item) => sum + Number(item.commentCount || 0), 0)
  if (!confirm(`确认删除 ${selectedPosts.value.length} 篇帖子吗？这些帖子下共有 ${commentCount} 条评论。`)) return
  const result = await api.adminBatchDeletePosts({ postIds: selectedPostIds.value })
  selectedPostIds.value = []
  await loadPosts()
  showToast(`已删除 ${result?.deletedCount || 0} 篇帖子`)
}

function closePostDetailDrawer() {
  postDetailVisible.value = false
  postDetailLoading.value = false
  activePostDetail.value = null
}

async function openPostDetailDrawer(item, showDrawer = true) {
  if (!item?.postId) return
  if (showDrawer) {
    postDetailVisible.value = true
  }
  postDetailLoading.value = true
  try {
    activePostDetail.value = await api.adminPostDetail(item.postId)
  } catch (error) {
    showToast(error?.message || '帖子详情加载失败')
    if (showDrawer) closePostDetailDrawer()
  } finally {
    postDetailLoading.value = false
  }
}

async function deletePostFromDetail() {
  if (!activePostDetail.value?.post?.postId) return
  const deleted = await deletePost(activePostDetail.value.post.postId)
  if (deleted) {
    closePostDetailDrawer()
  }
}

async function loadComments() {
  adminLoadError.value = ''
  try {
    const res = await api.adminComments({
      page: pageState.comments.page,
      size: ADMIN_PAGE_SIZE,
      keyword: String(commentFilters.keyword || '').trim() || undefined,
      postId: String(commentFilters.postId || '').trim() || undefined,
      userId: String(commentFilters.userId || '').trim() || undefined,
      type: commentFilters.type,
      sort: commentFilters.sort
    })
    comments.value = res.list || []
    pageState.comments.total = Number(res.total || 0)
    pruneSelectedCommentIds()
    normalizeServerPage('comments')
    if (!comments.value.length && pageState.comments.page > 1) {
      pageState.comments.page -= 1
      await loadComments()
    }
  } catch (error) {
    comments.value = []
    pageState.comments.total = 0
    selectedCommentIds.value = []
    adminLoadError.value = error?.message || '评论加载失败，请稍后重试'
  }
}

function chooseReviewTemplate(item, action, templateKey = '') {
  const normalizedAction = action === 'done' ? 'done' : 'reject'
  const candidates = REVIEW_DECISION_TEMPLATES.filter(template =>
    template.actions.includes(normalizedAction) &&
    (!item?.type || template.types.includes(item.type)) &&
    (!templateKey || template.key === templateKey)
  )
  return candidates[0] || REVIEW_DECISION_TEMPLATES.find(template => template.actions.includes(normalizedAction)) || REVIEW_DECISION_TEMPLATES[0]
}

function resolveReviewNote(item, action, templateKey = '') {
  return chooseReviewTemplate(item, action, templateKey)?.note || ''
}

function pruneSelectedCommentIds() {
  if (!selectedCommentIds.value.length) return
  const validIds = new Set(comments.value.map(item => item.commentId))
  selectedCommentIds.value = selectedCommentIds.value.filter(id => validIds.has(id))
}

function commentTypeLabel(item) {
  return item?.replyType === 'reply' ? '回复评论' : '一级评论'
}

function resetCommentFilters() {
  commentFilters.keyword = ''
  commentFilters.postId = ''
  commentFilters.userId = ''
  commentFilters.type = 'all'
  commentFilters.sort = 'latest'
  pageState.comments.page = 1
  selectedCommentIds.value = []
  loadComments()
}

async function applyCommentFilters() {
  pageState.comments.page = 1
  selectedCommentIds.value = []
  await loadComments()
}

function toggleSelectComment(commentId, checked) {
  if (!commentId) return
  if (checked) {
    if (!selectedCommentIds.value.includes(commentId)) selectedCommentIds.value.push(commentId)
  } else {
    selectedCommentIds.value = selectedCommentIds.value.filter(id => id !== commentId)
  }
}

function toggleSelectAllComments(checked) {
  if (checked) {
    selectedCommentIds.value = comments.value.map(item => item.commentId)
  } else {
    selectedCommentIds.value = []
  }
}

function clearSelectedComments() {
  selectedCommentIds.value = []
}

function openPostDetail(postId) {
  if (!postId) return
  window.open(`/community/post/${postId}`, '_blank', 'noopener,noreferrer')
}

function closeCommentContext() {
  commentContextVisible.value = false
  activeCommentContext.value = null
}

async function openCommentContext(item) {
  if (!item?.commentId) return
  commentContextVisible.value = true
  commentContextLoading.value = true
  activeCommentContext.value = null
  try {
    activeCommentContext.value = await api.adminCommentContext(item.commentId)
  } catch (error) {
    showToast(error?.message || '评论上下文加载失败')
    closeCommentContext()
  } finally {
    commentContextLoading.value = false
  }
}

async function deleteComment(id) {
  if (!confirm('确认删除这条评论吗？')) return
  await api.adminDeleteComment(id)
  selectedCommentIds.value = selectedCommentIds.value.filter(commentId => commentId !== id)
  await loadComments()
}

async function batchDeleteComments() {
  if (!selectedComments.value.length) {
    showToast('请先选择要删除的评论')
    return
  }
  const postCount = new Set(selectedComments.value.map(item => item.postId)).size
  const userCount = new Set(selectedComments.value.map(item => item.userId)).size
  if (!confirm(`确认删除 ${selectedComments.value.length} 条评论吗？涉及 ${postCount} 个帖子、${userCount} 个用户。`)) return
  const result = await api.adminBatchDeleteComments({ commentIds: selectedCommentIds.value })
  selectedCommentIds.value = []
  await loadComments()
  showToast(`已删除 ${result?.deletedCount || 0} 条评论`)
}

async function loadActivities() {
  const res = await api.adminActivities({
    page: pageState.activities.page,
    size: ADMIN_PAGE_SIZE,
    reviewStatus: activityReviewFilter.value
  })
  activities.value = res.list || []
  pageState.activities.total = Number(res.total || 0)
  normalizeServerPage('activities')
  if (!activities.value.length && pageState.activities.page > 1) {
    pageState.activities.page -= 1
    await loadActivities()
  }
}

function activityReviewLabel(item) {
  const status = normalizeReviewStatus(item?.reviewStatus)
  if (status === '0') return '待审核'
  if (status === '1') return '已通过'
  if (status === '2') return '已驳回'
  return '未知'
}

function activityTimeText(item) {
  if (item?.startTime || item?.endTime) {
    return `${fmtTime(item.startTime)} ~ ${fmtTime(item.endTime)}`
  }
  return fmtTime(item?.activityTime)
}

function activityStatusLabel(item) {
  if (item.activityStatus === '2') return '报名中'
  if (item.activityStatus === '3') return '已满员'
  if (item.activityStatus === '4') return '已取消'
  if (item.activityStatus === '5') return '已结束'
  if (item.activityStatus === '1') return '审核驳回'
  return '待审核'
}

async function reviewActivity(item, status) {
  await api.adminReviewActivity(item.activityId, { status })
  await Promise.all([loadActivities(), loadReviewCenterData()])
}

async function forceActivityStatus(item, status) {
  await api.adminActivityStatus(item.activityId, status)
  await Promise.all([loadActivities(), loadReviewCenterData()])
}

async function deleteActivity(id) {
  await api.adminDeleteActivity(id)
  await Promise.all([loadActivities(), loadReviewCenterData()])
}

async function loadContentData() {
  contentLoading.value = true
  contentLoaded.value = false
  try {
    const parts = await Promise.allSettled([
      api.adminNotices(), api.adminNews(), api.adminPlaces(), api.adminPendingPlaces(),
      api.adminBanners(), api.adminPlaceReviews(), api.adminVideos()
    ])
    const targets = [notices, newsList, places, pendingPlaces, banners, placeReviews, videos]
    let failed = 0
    parts.forEach((part, index) => {
      if (part.status === 'fulfilled' && Array.isArray(part.value)) targets[index].value = part.value
      else failed++
    })
    normalizeContentPages()
    pruneSelectedNewsIds()
    if (failed) throw new Error(`${failed} 组内容暂时没有读到；已加载的内容仍可使用。`)
    contentLoaded.value = true
  } finally { contentLoading.value = false }
}

async function readNoticeList() {
  const records = await api.adminNotices()
  if (!Array.isArray(records)) throw new Error('公告列表未返回有效数据')
  notices.value = records
  normalizeContentPages()
  return records
}

async function readNewsList() {
  const records = await api.adminNews()
  if (!Array.isArray(records)) throw new Error('资讯列表未返回有效数据')
  newsList.value = records
  normalizeContentPages()
  pruneSelectedNewsIds()
  return records
}

async function finishPublishing(result) {
  publishFeedback.value = result.label
  publishKind.value = ''
  if (result.kind === 'notice') contentPageState.notices = 1
  else {
    newsStatusFilter.value = result.status
    contentPageState.news = 1
  }
  try {
    await (result.kind === 'notice' ? readNoticeList() : readNewsList())
  } catch (_) {
    publishFeedback.value += '；列表刷新失败，可稍后刷新查看。'
  }
}

async function toggleNoticeState() {
  if (!noticePending.value || noticeBusy.value) return
  const { record, status } = noticePending.value
  noticeBusy.value = record.noticeId
  publishFeedback.value = ''
  try {
    const updated = await api.adminUpdateNotice(record.noticeId, { title: record.title, content: record.content, status })
    if (String(updated?.status) !== status) throw new Error('状态未确认，请刷新核对')
    noticePending.value = null
    await readNoticeList()
    publishFeedback.value = status === '0' ? '公告已发布' : '公告已下线'
  } catch (error) {
    showToast(error?.message || '公告状态没有确认，请刷新核对', 'danger')
  } finally { noticeBusy.value = null }
}

async function loadReports() {
  reports.value = await api.adminReports(buildReportParams())
}

function buildReportParams() {
  const params = {}
  if (reportFilters.status !== 'all') params.status = reportFilters.status
  if (reportFilters.targetType !== 'all') params.targetType = reportFilters.targetType
  const now = Date.now()
  const rangeMs = {
    '24h': 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '30d': 30 * 24 * 60 * 60 * 1000
  }[reportFilters.timeRange]
  if (rangeMs) params.startTime = new Date(now - rangeMs).toISOString()
  return params
}

async function applyReportFilters() {
  await loadReports()
}

async function loadWorkbench() {
  if (dashboardInFlight) return
  dashboardInFlight = true
  dashboardLoading.value = true
  dashboardFailed.value = ''
  try {
    const [nextStats, nextAnalytics, reviewParts, newsData] = await Promise.all([
      api.adminStats(), api.adminAnalytics(), fetchReviewCenterData(true), api.adminNews()
    ])
    if (!nextStats || !Number.isFinite(nextStats.userTotal) || !nextAnalytics ||
        !Array.isArray(nextAnalytics.trend7d) || !Array.isArray(newsData)) {
      throw new Error('收到的工作台数据不完整，无法判断运营状态。')
    }
    const pendingActivityPage = reviewParts[0]
    if (!Array.isArray(pendingActivityPage?.list) || !Number.isFinite(pendingActivityPage.total) ||
        pendingActivityPage.total < pendingActivityPage.list.length) {
      throw new Error('未收到完整的待审核活动计数。')
    }
    applyReviewCenterData(reviewParts, true)
    dashboardReviewActivities.value = pendingActivityPage.list
    dashboardPendingActivities.value = pendingActivityPage.total
    stats.value = nextStats
    analytics.value = nextAnalytics
    newsList.value = newsData
    pruneSelectedNewsIds()
    dashboardUpdatedAt.value = new Date().toISOString()
  } catch (error) {
    dashboardFailed.value = error?.message || '工作台加载失败'
    throw error
  } finally {
    dashboardInFlight = false
    dashboardLoading.value = false
  }
}

function fetchReviewCenterData(pendingActivitiesOnly = false) {
  return Promise.all([
    api.adminActivities({ page: 1, size: 50, ...(pendingActivitiesOnly ? { reviewStatus: '0' } : {}) }), api.adminReports({ status: 'pending' }),
    api.adminBulletins({ type: null, status: null }), api.adminPendingPlaces(), api.adminPlaceReviews()
  ])
}

function applyReviewCenterData([activityData, reportData, bulletinData, pendingPlaceData, placeReviewData], skipActivityList = false) {
  if (![activityData?.list, reportData, bulletinData, pendingPlaceData, placeReviewData].every(Array.isArray)) {
    throw new Error('审核队列未返回完整数据，请刷新重试。')
  }
  if (!skipActivityList) reviewActivities.value = activityData.list
  reports.value = reportData
  reviewBulletins.value = bulletinData
  pendingPlaces.value = pendingPlaceData
  placeReviews.value = placeReviewData
}

async function loadReviewCenterData() { applyReviewCenterData(await fetchReviewCenterData()) }

async function handleReport(item, status, templateKey = '') {
  const handleNote = resolveReviewNote({ ...item, type: 'report' }, status === '2' ? 'reject' : 'done', templateKey)
  await api.adminHandleReport(item.reportId, { status, handleNote })
  await Promise.all([loadReports(), loadReviewCenterData()])
}

async function deleteReportedTarget(item) {
  await api.adminDeleteReportedTarget(item.reportId)
  await Promise.all([loadReports(), loadPosts(), loadComments(), loadContentData(), loadReviewCenterData()])
}

async function applyBulletinTypeFilter() {
  contentPageState.bulletins = 1
  await loadContentData()
}

async function applyBulletinStatusFilter() {
  contentPageState.bulletins = 1
  await loadContentData()
}

async function changeUsersPage(next) {
  if (next < 1 || next > usersTotalPages.value || next === pageState.users.page) return
  pageState.users.page = next
  await loadUsers()
}

async function changePostsPage(next) {
  if (next < 1 || next > postsTotalPages.value || next === pageState.posts.page) return
  pageState.posts.page = next
  await loadPosts()
}

async function changeCommentsPage(next) {
  if (next < 1 || next > commentsTotalPages.value || next === pageState.comments.page) return
  pageState.comments.page = next
  await loadComments()
}

async function changeActivitiesPage(next) {
  if (next < 1 || next > activitiesTotalPages.value || next === pageState.activities.page) return
  pageState.activities.page = next
  await loadActivities()
}

async function changeActivityReviewFilter(next) {
  if (activityReviewFilter.value === next) return
  activityReviewFilter.value = next
  pageState.activities.page = 1
  await loadActivities()
}

function changeContentPage(key, next, totalPages) {
  if (next < 1 || next > totalPages || next === contentPageState[key]) return
  contentPageState[key] = next
}

function pruneSelectedNewsIds() {
  if (!selectedNewsIds.value.length) return
  const validIds = new Set(newsList.value.map(item => item.newsId))
  selectedNewsIds.value = selectedNewsIds.value.filter(id => validIds.has(id))
}

function toggleSelectNews(newsId, checked) {
  if (!newsId) return
  if (checked) {
    if (!selectedNewsIds.value.includes(newsId)) selectedNewsIds.value.push(newsId)
  } else {
    selectedNewsIds.value = selectedNewsIds.value.filter(id => id !== newsId)
  }
}

function toggleSelectAllPagedNews(checked) {
  const pageIds = pagedNews.value.map(item => item.newsId).filter(Boolean)
  if (checked) {
    const next = new Set(selectedNewsIds.value)
    pageIds.forEach(id => next.add(id))
    selectedNewsIds.value = [...next]
  } else {
    const pageIdSet = new Set(pageIds)
    selectedNewsIds.value = selectedNewsIds.value.filter(id => !pageIdSet.has(id))
  }
}

function selectPagedPendingNews() {
  const next = new Set(selectedNewsIds.value)
  pagedNews.value
    .filter(item => String(item?.status || '0') === '0')
    .forEach(item => next.add(item.newsId))
  selectedNewsIds.value = [...next]
}

function clearSelectedNews() {
  selectedNewsIds.value = []
}

function fillNewsEditForm(detail = {}) {
  newsEditForm.newsId = detail.newsId ?? null
  newsEditForm.title = detail.title || ''
  newsEditForm.content = detail.content || ''
  newsEditForm.summary = detail.summary || ''
  newsEditForm.category = detail.category || ''
  newsEditForm.cover = detail.cover || ''
  newsEditForm.sourceName = detail.sourceName || ''
  newsEditForm.sourceUrl = detail.sourceUrl || ''
  newsEditForm.originTitle = detail.originTitle || ''
  newsEditForm.originContent = detail.originContent || ''
  newsEditForm.originSummary = detail.originSummary || ''
  newsEditForm.aiTitle = detail.aiTitle || ''
  newsEditForm.aiSummary = detail.aiSummary || ''
  newsEditForm.aiCategory = detail.aiCategory || ''
  newsEditForm.aiTranslatedContent = detail.aiTranslatedContent || ''
  newsEditForm.status = detail.status || '0'
  newsEditForm.aiStatus = detail.aiStatus || ''
  newsEditForm.aiErrorMessage = detail.aiErrorMessage || ''
  newsEditForm.syncTime = detail.syncTime || ''
}

function resetNewsDetail(result, restore = false) {
  activeNewsDetail.value = result
  fillNewsEditForm(result)
  newsOriginalFields.value = JSON.stringify(editNewsPayload())
  if (restore) {
    const cached = readAdminDraft(newsDetailsDraftKey)
    if (cached) {
      editableNewsKeys.forEach(key => { if (typeof cached[key] === 'string') newsEditForm[key] = cached[key] })
      newsActionText.value = '已恢复本标签页中未保存的人工编辑。'
    }
  }
}

function closeNewsDetail() {
  if (newsReviewLoading.value || newsReprocessLoading.value) return
  if (newsEditDirty.value && !writeAdminDraft(newsDetailsDraftKey, editNewsPayload()) &&
      !window.confirm('此浏览器不能保存本地草稿。确认放弃没有保存的编辑？')) return
  newsDetailSequence++
  newsDetailVisible.value = false
  newsDetailLoading.value = false
  activeNewsDetail.value = null
  newsOriginalFields.value = ''
  newsDetailsDraftKey = ''
  newsPendingRead.value = null
}

async function openNewsDetail(item) {
  if (!item?.newsId) return
  const seq = ++newsDetailSequence
  newsDetailTarget.value = item
  newsDetailVisible.value = true
  newsDetailLoading.value = true
  newsDetailError.value = ''
  newsActionError.value = ''
  newsActionText.value = ''
  newsOriginalFields.value = ''
  newsDetailsDraftKey = ''
  activeNewsDetail.value = null
  try {
    const [detail, key] = await Promise.all([
      api.adminNewsDetail(item.newsId), adminDraftKey('review:' + item.newsId).catch(() => '')
    ])
    if (seq !== newsDetailSequence) return
    if (Number(detail?.newsId) !== Number(item.newsId)) throw new Error('资讯详情尚未读取成功。')
    newsDetailsDraftKey = key
    resetNewsDetail(detail, true)
  } catch (error) {
    if (seq === newsDetailSequence) newsDetailError.value = error?.message || '资讯详情加载失败'
  } finally {
    if (seq === newsDetailSequence) newsDetailLoading.value = false
  }
}

async function reprocessNewsAi() {
  if (!newsEditForm.newsId || newsReprocessLoading.value || newsEditDirty.value) return
  newsReprocessLoading.value = true
  newsActionError.value = ''
  newsActionText.value = ''
  try {
    const detail = await api.adminReprocessNewsAi(newsEditForm.newsId)
    if (Number(detail?.newsId) !== Number(newsEditForm.newsId)) throw new Error('AI 结果未确认，请重试读取。')
    resetNewsDetail(detail)
    newsActionText.value = detail.aiStatus === 'FAILED'
      ? 'AI 未完成，原始资料和展示内容没有改变。'
      : 'AI 建议已更新，不会修改展示正文或发布状态。'
  } catch (error) {
    newsActionError.value = error?.message || '资讯 AI 重跑失败'
  } finally {
    newsReprocessLoading.value = false
  }
}

function takeNewsAi() {
  if (!newsEditForm.newsId || newsReprocessLoading.value || newsPendingRead.value) return
  const patch = { title: newsEditForm.aiTitle, summary: newsEditForm.aiSummary,
    content: newsEditForm.aiTranslatedContent,
    category: newsCategoryOptions.includes(newsEditForm.aiCategory) ? newsEditForm.aiCategory : '' }
  for (const [key, value] of Object.entries(patch)) { if (String(value || '').trim()) newsEditForm[key] = value }
  newsActionText.value = '建议已填入展示字段，还没有保存。'
}

async function syncNewsOnce() {
  if (newsSyncLoading.value) return
  newsSyncLoading.value = true
  newsSyncMode.value = 'normal'
  newsSyncSummary.value = null
  try {
    const result = await api.adminSyncNews()
    newsSyncSummary.value = result || null
    if (result?.running) {
      startNewsSyncPolling()
    } else {
      newsSyncLoading.value = false
      newsSyncMode.value = ''
      await loadContentData()
      showToast(result?.message || '资讯拉取完成')
    }
  } catch (error) {
    showToast(error?.message || '资讯拉取失败')
    newsSyncLoading.value = false
    newsSyncMode.value = ''
  }
}

async function syncNewsAiOnly() {
  if (newsSyncLoading.value) return
  newsSyncLoading.value = true
  newsSyncMode.value = 'ai'
  newsSyncSummary.value = null
  try {
    const result = await api.adminSyncNewsAi()
    newsSyncSummary.value = result || null
    if (result?.running) {
      startNewsSyncPolling()
    } else {
      newsSyncLoading.value = false
      newsSyncMode.value = ''
      await loadContentData()
      showToast(result?.message || 'AI 全网抓取完成')
    }
  } catch (error) {
    showToast(error?.message || 'AI 全网抓取失败')
    newsSyncLoading.value = false
    newsSyncMode.value = ''
  }
}

function clearNewsSyncPolling() {
  if (newsSyncPollTimer) {
    clearTimeout(newsSyncPollTimer)
    newsSyncPollTimer = null
  }
}

function startNewsSyncPolling() {
  clearNewsSyncPolling()
  newsSyncPollTimer = window.setTimeout(async () => {
    try {
      const status = await api.adminSyncNewsStatus()
      newsSyncSummary.value = status || null
      if (status?.running) {
        startNewsSyncPolling()
        return
      }
      newsSyncLoading.value = false
      newsSyncMode.value = ''
      await loadContentData()
    } catch (_) {
      newsSyncLoading.value = false
      newsSyncMode.value = ''
    } finally {
      if (!newsSyncSummary.value?.running) {
        clearNewsSyncPolling()
      }
    }
  }, 3000)
}

function safeNewsLink(value) {
  try { return ['http:', 'https:'].includes(new URL(value).protocol) ? value : '' } catch (_) { return '' }
}

function saveNewsDetail() {
  newsActionError.value = ''
  newsActionText.value = ''
  if (!newsEditForm.newsId || newsPendingRead.value || !newsEditDirty.value) return
  const payload = editNewsPayload()
  if (!payload.title || !payload.content) {
    newsActionError.value = '请填写展示标题和正文。'
    return
  }
  if ([payload.sourceUrl, payload.cover].some(value => value && !safeNewsLink(value))) {
    newsActionError.value = '来源或封面需要完整的 http(s) 链接。'
    return
  }
  const sourceKeys = ['originTitle','originContent','originSummary','aiTitle','aiSummary','aiCategory','aiTranslatedContent']
  sourceKeys.forEach(key => { payload[key] = newsEditForm[key] })
  newsDecision.value = { type:'save', newsId:newsEditForm.newsId, title:payload.title, status:String(newsEditForm.status), payload }
}

function requestNewsReview(item, status) {
  if (!item?.newsId || newsReviewLoading.value || newsBatchReviewLoading.value || newsPendingRead.value) return
  if (newsDetailVisible.value && newsEditDirty.value) {
    newsActionError.value = '请先保存人工编辑，再审核已保存的版本。'
    return
  }
  newsDecision.value = { type:'review', newsId:item.newsId, title:item.title, status }
}

async function readNewsResult(decision) {
  const detail = await api.adminNewsDetail(decision.newsId)
  const expectedFields = decision.type === 'save' ? editableNewsKeys : []
  if (Number(detail?.newsId) !== Number(decision.newsId) || String(detail.status) !== decision.status ||
      expectedFields.some(key => String(detail[key] || '').trim() !== decision.payload[key])) {
    throw new Error('回读的数据与本次操作不一致。')
  }
  if (activeNewsDetail.value?.newsId === detail.newsId) {
    if (decision.type === 'save') writeAdminDraft(newsDetailsDraftKey, null)
    resetNewsDetail(detail)
  }
  const index = newsList.value.findIndex(item => Number(item.newsId) === Number(detail.newsId))
  if (index >= 0) newsList.value.splice(index, 1, detail)
  newsPendingRead.value = null
  newsActionError.value = ''
  newsActionText.value = decision.type === 'save'
    ? '展示内容已保存，已核对服务端记录。'
    : decision.status === '1' ? '资讯已审核通过并发布。' : '资讯已驳回，不对外展示。'
  showToast(newsActionText.value)
  newsDecision.value = null
}
async function submitNewsDecision() {
  const decision = newsDecision.value
  if (!decision || newsReviewLoading.value || newsPendingRead.value) return
  newsReviewLoading.value = true
  newsActionError.value = ''
  newsActionText.value = ''
  let acknowledged = false
  try {
    if (decision.type === 'save') await api.adminUpdateNews(decision.newsId, decision.payload)
    else await api.adminReviewNews(decision.newsId, { status: decision.status })
    acknowledged = true
    await readNewsResult(decision)
  } catch (error) {
    const message = error?.message || '资讯操作失败'
    if (acknowledged || /请求超时|network error|failed to fetch|status code 5\d\d/i.test(message)) {
      newsPendingRead.value = decision
      newsActionError.value = message + '。请先重新核对结果，不要重复提交。'
    } else {
      newsActionError.value = message + '。没有丢弃编辑，可返回修正后重试。'
    }
  } finally { newsReviewLoading.value = false }
}
async function recheckNewsDecision() {
  if (!newsPendingRead.value || newsReviewLoading.value) return
  newsReviewLoading.value = true
  try { await readNewsResult(newsPendingRead.value) } catch (error) {
    newsActionError.value = error?.message || '目前无法核对结果。'
  } finally { newsReviewLoading.value = false }
}
function closeNewsDecision() {
  if (newsReviewLoading.value) return
  if (!newsPendingRead.value) newsActionError.value = ''
  newsDecision.value = null
}

async function batchReviewNews(status) {
  if (!selectedNewsItems.value.length) {
    showToast('请先勾选要审核的资讯')
    return
  }
  if (!canBatchReviewNews.value) {
    showToast('批量审核仅处理待审核资讯，请清空后重新选择，或点击“仅选本页待审”。')
    return
  }
  const actionLabel = status === '1' ? '通过' : '驳回'
  const targets = [...selectedNewsItems.value]
  if (!confirm(`确认批量${actionLabel}${targets.length}条资讯吗？`)) return

  newsBatchReviewLoading.value = true
  try {
    const results = await Promise.allSettled(targets.map(async item => {
      await api.adminReviewNews(item.newsId, { status })
      const saved = await api.adminNewsDetail(item.newsId)
      if (String(saved?.status) !== status) throw new Error('审核后未能核对状态')
      return saved
    }))
    const successCount = results.filter(item => item.status === 'fulfilled').length
    const failedCount = results.length - successCount
    selectedNewsIds.value = targets.filter((_item, i) => results[i].status === 'rejected').map(item => item.newsId)
    try { await readNewsList() } catch (_) { showToast('列表刷新失败，请先核对状态。', 'warning') }
    if (failedCount) showToast(`已核对 ${successCount} 条，${failedCount} 条未确认。请先检查，不要重复提交。`, 'warning')
    else showToast(`已批量${actionLabel} ${successCount} 条资讯。`)
  } finally {
    newsBatchReviewLoading.value = false
  }
}

async function deleteNotice(id) {
  if (!window.confirm('确认永久删除这条公告？下线可以保留内容。')) return
  try { await api.adminDeleteNotice(id); await readNoticeList() }
  catch (error) { showToast(error?.message || '删除未确认，请刷新核对', 'danger') }
}

async function reviewBulletin(item, status, templateKey = '') {
  const rejectReason = status === '2' ? resolveReviewNote({ ...item, type: 'bulletin' }, 'reject', templateKey) : ''
  await api.adminReviewBulletin(item.bulletinId, { status, rejectReason })
  await Promise.all([loadContentData(), loadReviewCenterData()])
}

async function deleteBulletin(id) {
  await api.adminDeleteBulletin(id)
  await loadContentData()
}

async function deleteNews(id) {
  await api.adminDeleteNews(id)
  selectedNewsIds.value = selectedNewsIds.value.filter(newsId => newsId !== id)
  await loadContentData()
}

async function createPlace() {
  clearGroupErrors('place')
  if (!String(placeForm.name || '').trim()) setError('place', 'name', '请填写场地名称')
  if (!String(placeForm.address || '').trim()) setError('place', 'address', '请填写场地地址')
  if (!Number.isFinite(Number(placeForm.score)) || Number(placeForm.score) < 0 || Number(placeForm.score) > 5) {
    setError('place', 'score', '场地评分必须在 0 到 5 之间')
  }
  if (hasGroupErrors('place')) return

  await api.adminCreatePlace(placeForm)
  placeForm.name = ''
  placeForm.address = ''
  placeForm.intro = ''
  placeForm.score = 4.5
  await loadContentData()
}

async function deletePlace(id) {
  await api.adminDeletePlace(id)
  await loadContentData()
}

async function deletePlaceReview(id) {
  await api.adminDeletePlaceReview(id)
  await Promise.all([loadContentData(), loadReviewCenterData()])
}

async function reviewPlaceContribution(item, status, templateKey = '') {
  const action = status === 'APPROVED' ? 'approve' : 'reject'
  const note = resolveReviewNote({ ...item, type: 'placeContribution' }, action, templateKey)
  await api.adminReviewPlace(item.placeId, { status, note })
  await Promise.all([loadContentData(), loadReviewCenterData()])
}

async function deleteVideo(id) {
  await api.adminDeleteVideo(id)
  await loadContentData()
}

function viewReviewItem(item) {
  openReviewDrawer(item)
}

async function handleReviewCardAction(item, action, templateKey = '') {
  if (item.type === 'activity') {
    const source = reviewActivities.value.find(i => `activity-${i.activityId}` === item.id)
    if (!source) return
    if (action === 'approve') return reviewActivity(source, '1')
    if (action === 'reject') return reviewActivity(source, '2')
    if (action === 'view') return viewReviewItem(item)
  }
  if (item.type === 'bulletin') {
    const source = reviewBulletins.value.find(i => `bulletin-${i.bulletinId}` === item.id)
    if (!source) return
    if (action === 'approve') return reviewBulletin(source, '1')
    if (action === 'reject') return reviewBulletin(source, '2', templateKey)
    if (action === 'view') return viewReviewItem(item)
  }
  if (item.type === 'report') {
    const source = reports.value.find(i => `report-${i.reportId}` === item.id)
    if (!source) return
    if (action === 'done') return handleReport(source, '1', templateKey)
    if (action === 'reject') return handleReport(source, '2', templateKey)
    if (action === 'delete') return deleteReportedTarget(source)
    if (action === 'view') return viewReviewItem(item)
  }
  if (item.type === 'placeContribution') {
    const source = pendingPlaces.value.find(i => `place-contribution-${i.placeId}` === item.id)
    if (!source) return
    if (action === 'approve') return reviewPlaceContribution(source, 'APPROVED')
    if (action === 'reject') return reviewPlaceContribution(source, 'REJECTED', templateKey)
    if (action === 'view') return viewReviewItem(item)
  }
  if (item.type === 'placeReview') {
    const source = placeReviews.value.find(i => `place-review-${i.reviewId}` === item.id)
    if (!source) return
    if (action === 'delete') return deletePlaceReview(source.reviewId)
    if (action === 'view') return viewReviewItem(item)
  }
}

function triggerBannerImageSelect() {
  bannerFileInputRef.value?.click()
}

async function uploadBannerImage(event) {
  const file = (event.target.files || [])[0]
  if (!file) return
  if (!file.type.startsWith('image/')) {
    showToast('请选择图片文件')
    return
  }
  bannerUploading.value = true
  try {
    const imageUrl = await api.uploadPostImage(file)
    bannerForm.imageUrl = imageUrl
    clearError('banner', 'imageUrl')
  } catch (e) {
    showToast(e?.message || '上传失败')
  } finally {
    bannerUploading.value = false
    if (bannerFileInputRef.value) {
      bannerFileInputRef.value.value = ''
    }
  }
}

async function createBanner() {
  clearGroupErrors('banner')
  const title = String(bannerForm.title || '').trim()
  const linkUrl = String(bannerForm.linkUrl || '').trim()
  const imageUrl = String(bannerForm.imageUrl || '').trim()
  const sortNum = Number(bannerForm.sortNum || 0)
  const intervalSeconds = Number(bannerForm.intervalSeconds || 5)

  if (!title) setError('banner', 'title', '请填写轮播标题')
  if (linkUrl && !linkUrl.startsWith('/') && !linkUrl.startsWith('http://') && !linkUrl.startsWith('https://')) {
    setError('banner', 'linkUrl', '跳转链接需为 /路径 或 http(s) 链接')
  }
  if (!Number.isFinite(sortNum) || sortNum < 0) setError('banner', 'sortNum', '排序值必须为大于等于 0 的数字')
  if (!Number.isFinite(intervalSeconds) || intervalSeconds < 2 || intervalSeconds > 60) {
    setError('banner', 'intervalSeconds', '轮播间隔需为 2~60 秒')
  }
  if (!imageUrl) setError('banner', 'imageUrl', '请填写图片地址或上传图片')
  if (hasGroupErrors('banner')) return

  await api.adminCreateBanner({
    title,
    imageUrl,
    linkUrl,
    sortNum,
    intervalSeconds,
    status: bannerForm.status
  })

  bannerForm.title = ''
  bannerForm.imageUrl = ''
  bannerForm.linkUrl = '/community'
  bannerForm.sortNum = 0
  bannerForm.intervalSeconds = 5
  bannerForm.status = '0'
  await loadContentData()
}

async function toggleBannerStatus(item) {
  const target = item.status === '0' ? '1' : '0'
  await api.adminUpdateBanner(item.bannerId, {
    title: item.title,
    imageUrl: item.imageUrl,
    linkUrl: item.linkUrl || '',
    sortNum: item.sortNum || 0,
    intervalSeconds: item.intervalSeconds || 5,
    status: target
  })
  await loadContentData()
}

async function deleteBanner(id) {
  await api.adminDeleteBanner(id)
  await loadContentData()
}

async function refreshAll() {
  await Promise.all([
    loadStats(),
    loadAnalytics(),
    loadUsers(),
    loadPosts(),
    loadComments(),
    loadActivities(),
    loadReports(),
    loadContentData(),
    loadReviewCenterData()
  ])
  Object.keys(loadedTabs).forEach((key) => {
    loadedTabs[key] = true
  })
}

async function loadTabData(tabKey, force = false) {
  if ((!force && loadedTabs[tabKey]) || (tabKey === 'workbench' && dashboardInFlight)) return

  adminLoadError.value = ''
  try {
    if (tabKey === 'workbench') {
      await loadWorkbench()
    } else if (tabKey === 'stats') {
      await loadStats()
    } else if (tabKey === 'analytics') {
      await loadAnalytics()
    } else if (tabKey === 'reviewCenter') {
      await loadReviewCenterData()
    } else if (tabKey === 'users') {
      await loadUsers()
    } else if (tabKey === 'posts') {
      await loadPosts()
    } else if (tabKey === 'comments') {
      await loadComments()
    } else if (tabKey === 'activities') {
      await loadActivities()
    } else if (tabKey === 'reports') {
      await loadReports()
    } else if (tabKey === 'content') {
      await loadContentData()
    }

    loadedTabs[tabKey] = true
  } catch (error) {
    loadedTabs[tabKey] = false
    if (tab.value === tabKey) adminLoadError.value = error?.message || '后台数据加载失败，请稍后重试'
  }
}

async function refreshCurrentTab() {
  await loadTabData(tab.value, true)
}

onMounted(async () => {
  await loadTabData(tab.value, true)
})

watch(tab, async (nextTab) => {
  await loadTabData(nextTab)
})

watch(newsStatusFilter, () => {
  contentPageState.news = 1
})

onBeforeUnmount(() => {
  clearNewsSyncPolling()
  toastTimers.forEach(timer => clearTimeout(timer))
  toastTimers.clear()
})
</script>

<template>
  <div class="admin-layout">
    <TransitionGroup name="admin-toast" tag="div" class="admin-toast-stack" aria-live="polite" aria-atomic="true">
      <div v-for="toast in adminToasts" :key="toast.id" :class="['admin-toast-item', `tone-${toast.tone}`]" role="status">
        <span><AppIcon :name="toast.tone === 'danger' ? 'x' : toast.tone === 'warning' ? 'notice' : 'check'" :size="16" /></span>
        <p>{{ toast.message }}</p>
        <button type="button" aria-label="关闭提示" @click="dismissToast(toast.id)"><AppIcon name="x" :size="13" /></button>
      </div>
    </TransitionGroup>
    <AiLoadingOverlay
      :visible="moderationOverlayVisible"
      :title="moderationOverlayTitle"
      :subtitle="moderationOverlaySubtitle"
      :steps="moderationSteps"
    />
    <transition name="news-sync-float">
      <div v-if="newsSyncLoading" class="news-sync-floating" role="status" aria-live="polite" aria-busy="true">
        <div class="news-sync-floating-head">
          <strong>正在拉取滑板资讯</strong>
          <span>后台处理中</span>
        </div>
        <p>系统正在执行来源抓取、去重、AI 处理与待审核入库，你可以继续查看后台其他内容。</p>
        <div class="news-sync-floating-steps">
          <span>抓取来源</span>
          <span>去重</span>
          <span>AI 处理</span>
          <span>待审核入库</span>
        </div>
      </div>
    </transition>

    <nav class="left-nav" aria-label="后台功能">
      <div class="brand-block">
        <h2>管理后台</h2>
      </div>
      <div v-for="group in navGroups" :key="group.key" class="nav-group">
        <div class="nav-group-head">
          <strong>{{ group.label }}</strong>
        </div>
        <button
          v-for="item in group.items"
          :key="item.key"
          :class="['nav-btn', { active: tab === item.key }]"
          :aria-current="tab === item.key ? 'page' : undefined"
          :aria-label="item.label"
          @click="switchAdminTab(item.key)"
        >
          <AppIcon :name="item.icon" :size="16" />
          <span class="nav-btn-text">
            <strong>{{ item.label }}</strong>
          </span>
          <em v-if="navBadge(item.key)" class="nav-badge">{{ navBadge(item.key) }}</em>
        </button>
      </div>
    </nav>

    <section class="main-panel" aria-labelledby="admin-panel-heading">
      <div class="panel-head card admin-command-center">
        <div class="panel-title-block">
          <h1 id="admin-panel-heading" ref="panelHeading" tabindex="-1">{{ activeNavItem?.label || '管理后台' }}</h1>
          <p v-if="tab !== 'workbench'">{{ activeNavItem?.desc }}</p>
          <div v-if="panelSummaryItems.length" class="panel-summary">
            <span v-for="item in panelSummaryItems" :key="item.label" class="summary-pill">
              {{ item.label }} <strong>{{ item.value }}</strong>
            </span>
          </div>
        </div>
        <RouterLink v-if="tab === 'workbench'" class="btn-soft" to="/admin/account">管理账户设置</RouterLink>
        <div v-if="!['boardAssistant', 'gearUpdates', 'workbench'].includes(tab)" class="admin-head-actions">
          <button class="btn-primary module-primary-action" @click="currentPrimaryAction.handler">
            <AppIcon :name="currentPrimaryAction.icon" :size="15" />
            {{ currentPrimaryAction.label }}
          </button>
        </div>
      </div>
      <p v-if="adminLoadError && tab !== 'workbench'" role="alert" class="error admin-load-error">{{ adminLoadError }}</p>

      <AdminDashboard
        v-if="tab === 'workbench'"
        :stats="stats"
        :analytics="analytics"
        :review-activities="dashboardReviewActivities"
        :pending-activity-count="dashboardPendingActivities"
        :review-bulletins="reviewBulletins"
        :reports="reports"
        :pending-places="pendingPlaces"
        :place-reviews="placeReviews"
        :quick-actions="quickAdminActions"
        :news-pending-count="newsAuditStats.pending"
        :updated-at="dashboardUpdatedAt"
        :loading="dashboardLoading"
        :error="dashboardFailed"
        @navigate="runQuickAdminAction"
        @refresh="refreshCurrentTab"
      />

      <div v-if="tab === 'stats'" class="card">
        <div class="stat-grid">
          <div v-for="item in statCards" :key="item.key" class="stat-card">
            <div class="stat-top">
              <span class="icon-chip"><AppIcon :name="item.icon" :size="14" /></span>
              <strong>{{ item.label }}</strong>
            </div>
            <div class="stat-value">{{ item.value }}</div>
          </div>
        </div>

        <div class="viz-grid">
          <div class="viz-card">
            <h3>模块统计图</h3>
            <div v-for="item in statBarData" :key="item.key" class="bar-row">
              <span class="bar-label">{{ item.label }}</span>
              <div class="bar-track">
                <div class="bar-fill" :style="{ width: item.width }" />
              </div>
              <strong>{{ item.value }}</strong>
            </div>
          </div>

          <div class="viz-card">
            <h3>核心概览</h3>
            <div class="overview-list">
              <p><span>用户</span><strong>{{ stats.userTotal || 0 }}</strong></p>
              <p><span>帖子</span><strong>{{ stats.postTotal || 0 }}</strong></p>
              <p><span>评论</span><strong>{{ stats.commentTotal || 0 }}</strong></p>
              <p><span>活动</span><strong>{{ stats.activityTotal || 0 }}</strong></p>
            </div>
          </div>
        </div>
      </div>

      <div v-if="tab === 'analytics'" class="card analytics-panel">
        <div class="analytics-grid">
          <div class="viz-card">
            <h3>产品健康</h3>
            <div v-if="!(analytics.productTrend7d || []).length" class="muted">暂无产品事件</div>
            <div v-else class="mini-row">
              <div>
                <strong>{{ analytics.productTrend7d.reduce((sum, item) => sum + Number(item.activeUsers || 0), 0) }}</strong>
                <p>近 7 天活跃用户触点</p>
              </div>
              <div>
                <strong>{{ analytics.productTrend7d.reduce((sum, item) => sum + Number(item.aiCoachQuestions || 0), 0) }}</strong>
                <p>AI Coach 提问</p>
              </div>
            </div>
          </div>
          <AdminFunnelChart :conversion="analytics.activityConversion || {}" :error="adminLoadError" @refresh="refreshCurrentTab" />
          <div class="viz-card">
            <h3>模块触点</h3>
            <div v-for="item in analytics.moduleUsage || []" :key="`module-${item.module}`" class="mini-row">
              <div>
                <strong>{{ item.module }}</strong>
                <p>{{ item.value || 0 }} 次</p>
              </div>
            </div>
          </div>
        </div>
        <AdminTrendChart :rows="analytics.trend7d || []" :error="adminLoadError" @refresh="refreshCurrentTab" />
        <details v-if="(analytics.trend7d || []).length" class="analytics-details card">
          <summary>查看 7 天趋势明细表</summary>
          <div class="trend-table-wrap">
            <table class="simple-table">
              <thead>
                <tr>
                  <th>日期</th>
                  <th>新增用户</th>
                  <th>新增帖子</th>
                  <th>发布活动</th>
                  <th>活动报名</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in analytics.trend7d" :key="item.date">
                  <td>{{ item.date }}</td>
                  <td>{{ item.newUsers || 0 }}</td>
                  <td>{{ item.newPosts || 0 }}</td>
                  <td>{{ item.newActivities || 0 }}</td>
                  <td>{{ item.newSigns || 0 }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>

        <div class="analytics-grid">
          <div class="viz-card">
            <h3>热门帖子排行</h3>
            <div v-if="!(analytics.hotPosts || []).length" class="muted">暂无帖子数据</div>
            <div v-for="(item, idx) in analytics.hotPosts" :key="`post-${item.postId}`" class="mini-row">
              <div>
                <strong>#{{ idx + 1 }} {{ item.title }}</strong>
                <p>热度 {{ item.hotScore || 0 }} · 赞 {{ item.likeCount || 0 }} · 评 {{ item.commentCount || 0 }}</p>
              </div>
            </div>
          </div>

          <div class="viz-card">
            <h3>热门活动排行</h3>
            <div v-if="!(analytics.hotActivities || []).length" class="muted">暂无活动数据</div>
            <div v-for="(item, idx) in analytics.hotActivities" :key="`act-${item.activityId}`" class="mini-row">
              <div>
                <strong>#{{ idx + 1 }} {{ item.title }}</strong>
                <p>报名 {{ item.signNum || 0 }} / {{ item.maxNum || '不限' }}</p>
              </div>
            </div>
          </div>
        </div>

        <AdminDonutChart :items="analytics.bulletinTypeRatio || []" :error="adminLoadError" @refresh="refreshCurrentTab" />
      </div>

      <RouterLink v-if="tab !== 'gearUpdates'" to="/admin/training-guidance" class="btn-soft">训练内容与版本管理</RouterLink>
      <BoardAssistantPanel v-if="tab === 'boardAssistant'" />
      <GearUpdatesPanel v-if="tab === 'gearUpdates'" />
      <AdminReviewPanel
        v-if="tab === 'reviewCenter'"
        v-model:status-filter="reviewStatusFilter"
        v-model:type-filter="reviewTypeFilter"
        v-model:time-filter="reviewTimeFilter"
        v-model:keyword="reviewKeyword"
        v-model:center-tab="reviewCenterTab"
        :pending-review-total="pendingReviewTotal"
        :pending-counts="pendingCounts"
        :tabs="reviewCenterTabs"
        :all-filtered-selected="allFilteredSelected"
        :selected-cards="selectedReviewCards"
        :can-batch-approve-or-reject="canBatchApproveOrReject"
        :filtered-cards="filteredReviewCards"
        :selected-ids="selectedReviewIds"
        :moderation-loading-key="moderationLoadingKey"
        :drawer-visible="reviewDrawerVisible"
        :drawer-item="reviewDrawerItem"
        :drawer-templates="reviewDrawerTemplates"
        :moderation-result-key="moderationResultKey"
        :moderation-result="moderationResult"
        @reset="resetReviewFilters"
        @toggle-select-all="toggleSelectAllFiltered"
        @toggle-select="toggleSelectReview"
        @batch-review="batchReview"
        @action="handleReviewCardAction"
        @moderation="fetchModerationSuggestForReviewItem"
        @close-drawer="closeReviewDrawer"
      />

      <div v-if="tab === 'users'" class="card content-list">
        <div v-for="u in users" :key="u.userId" class="data-row">
          <div>
            <strong>{{ u.username }}</strong>
            <p>{{ u.phone || '未填写手机号' }}</p>
          </div>
          <div class="status-chip">{{ u.status === '0' ? '正常' : '禁用' }} · 快讯权限：{{ u.bulletinPermission === '1' ? '已开通' : '未开通' }}</div>
          <div class="row-actions">
            <button @click="toggleUserStatus(u)">{{ u.status === '0' ? '禁用' : '恢复' }}</button>
            <button @click="toggleUserBulletinPermission(u)">{{ u.bulletinPermission === '1' ? '关闭快讯权限' : '开通快讯权限' }}</button>
          </div>
        </div>
        <div class="pagination-bar">
          <button class="btn-soft" :disabled="pageState.users.page <= 1" @click="changeUsersPage(pageState.users.page - 1)">上一页</button>
          <span class="muted">第 {{ pageState.users.page }} / {{ usersTotalPages }} 页（共 {{ pageState.users.total }} 条）</span>
          <button class="btn-soft" :disabled="pageState.users.page >= usersTotalPages" @click="changeUsersPage(pageState.users.page + 1)">下一页</button>
        </div>
      </div>

      <div v-if="tab === 'posts'" class="card content-list post-admin-panel">
        <div class="module-section-head compact">
          <div>
            <span class="section-kicker">筛选与批量</span>
            <h3>先缩小范围，再处理帖子</h3>
          </div>
          <span class="muted">{{ postBatchSummary }}</span>
        </div>
        <div class="post-filter-grid">
          <label>
            <span class="field-caption">关键词</span>
            <input v-model="postFilters.keyword" placeholder="搜标题、正文、作者" @keyup.enter="applyPostFilters" />
          </label>
          <label>
            <span class="field-caption">分类</span>
            <select v-model="postFilters.category" @change="applyPostFilters">
              <option value="">全部分类</option>
              <option value="技巧教学">技巧教学</option>
              <option value="装备分享">装备分享</option>
              <option value="赛事讨论">赛事讨论</option>
              <option value="日常交流">日常交流</option>
              <option value="同城约板">同城约板</option>
            </select>
          </label>
          <label>
            <span class="field-caption">置顶状态</span>
            <select v-model="postFilters.top" @change="applyPostFilters">
              <option value="all">全部帖子</option>
              <option value="top">已置顶</option>
              <option value="normal">未置顶</option>
            </select>
          </label>
          <label>
            <span class="field-caption">排序</span>
            <select v-model="postFilters.sort" @change="applyPostFilters">
              <option value="latest">最新发布</option>
              <option value="likes">点赞最多</option>
              <option value="comments">评论最多</option>
              <option value="collects">收藏最多</option>
            </select>
          </label>
          <div class="comment-filter-actions">
            <button class="btn-primary" @click="applyPostFilters">筛选</button>
            <button class="btn-soft" @click="resetPostFilters">重置</button>
          </div>
        </div>

        <div class="post-batch-bar">
          <label class="news-check-control">
            <input
              type="checkbox"
              :checked="allPostsSelected"
              :disabled="!posts.length"
              @change="toggleSelectAllPosts($event.target.checked)"
            />
            <span>本页全选</span>
          </label>
          <span class="muted">{{ postBatchSummary }}</span>
          <div class="row-actions">
            <button class="btn-soft compact-btn" :disabled="!selectedPostIds.length" @click="clearSelectedPosts">清空选择</button>
            <button class="btn-soft compact-btn" :disabled="!selectedPostIds.length" @click="batchTopPosts('1')">批量置顶</button>
            <button class="btn-soft compact-btn" :disabled="!selectedPostIds.length" @click="batchTopPosts('0')">取消置顶</button>
            <button class="btn-danger compact-btn" :disabled="!selectedPostIds.length" @click="batchDeletePosts">批量删除</button>
          </div>
        </div>

        <div v-for="p in posts" :key="p.postId" class="post-review-card">
          <label class="news-row-check" :title="`选择帖子 #${p.postId}`">
            <input
              type="checkbox"
              :checked="selectedPostIds.includes(p.postId)"
              @change="toggleSelectPost(p.postId, $event.target.checked)"
            />
          </label>
          <div class="post-review-main">
            <div class="post-review-head">
              <strong>{{ p.title }}</strong>
              <span class="status-chip">{{ p.category || '未分类' }}</span>
              <span class="status-chip" :class="{ active: p.isTop === '1' }">{{ p.isTop === '1' ? '已置顶' : '普通帖' }}</span>
              <span class="post-risk-chip" :class="postRiskClass(p.postId)">{{ postRiskLabel(p.postId) }}</span>
              <span v-if="Number(p.reportCount || 0) > 0" class="post-risk-chip risk-high">举报 {{ p.reportCount }}</span>
            </div>
            <p class="post-meta">
              {{ p.username || '已注销用户' }}（ID {{ p.userId }}） · {{ fmtTime(p.createTime) }} ·
              图 {{ p.imageCount || 0 }} · 赞 {{ p.likeCount || 0 }} · 收藏 {{ p.collectCount || 0 }} · 评论 {{ p.commentCount || 0 }}
            </p>
            <p class="post-preview clamp-3">{{ p.contentPreview || '暂无正文摘要' }}</p>
          </div>
          <div class="row-actions post-card-actions">
            <button class="btn-soft" :disabled="postModerationLoadingId === p.postId" @click="fetchModerationSuggestForPost(p)">
              {{ postModerationLoadingId === p.postId ? '分析中...' : 'AI 审核建议' }}
            </button>
            <button class="btn-soft" @click="openPostDetailDrawer(p)">查看详情</button>
            <button class="btn-soft" @click="openPostDetail(p.postId)">查看帖子</button>
            <button class="btn-soft" @click="topPost(p)">{{ p.isTop === '1' ? '取消置顶' : '置顶' }}</button>
            <button class="btn-danger" @click="deletePost(p.postId)">删除</button>
          </div>
          <div v-if="postModerationResults[p.postId]" class="moderation-inline-panel post-risk-panel">
            <p><strong>风险等级：</strong>{{ postModerationResults[p.postId].riskLevel }}</p>
            <p><strong>处理建议：</strong>{{ postModerationResults[p.postId].suggestion || '暂无建议' }}</p>
            <p><strong>规范摘要：</strong>{{ postModerationResults[p.postId].normalizedSummary || '暂无摘要' }}</p>
            <div v-if="postModerationResults[p.postId].riskPoints.length" class="moderation-points">
              <strong>风险点：</strong>
              <ul>
                <li v-for="point in postModerationResults[p.postId].riskPoints" :key="point">{{ point }}</li>
              </ul>
            </div>
            <p v-else><strong>风险点：</strong>未发现明显风险点</p>
          </div>
        </div>
        <div v-if="!posts.length" class="muted empty-state">没有找到匹配的帖子。</div>
        <div class="pagination-bar">
          <button class="btn-soft" :disabled="pageState.posts.page <= 1" @click="changePostsPage(pageState.posts.page - 1)">上一页</button>
          <span class="muted">第 {{ pageState.posts.page }} / {{ postsTotalPages }} 页（共 {{ pageState.posts.total }} 条）</span>
          <button class="btn-soft" :disabled="pageState.posts.page >= postsTotalPages" @click="changePostsPage(pageState.posts.page + 1)">下一页</button>
        </div>

        <div v-if="postDetailVisible" class="review-drawer-mask" @click.self="closePostDetailDrawer">
          <aside class="review-drawer post-detail-drawer">
            <div class="review-drawer-head">
              <h3>帖子详情</h3>
              <button class="btn-soft" @click="closePostDetailDrawer">关闭</button>
            </div>
            <div class="review-drawer-body">
              <div v-if="postDetailLoading" class="muted">正在加载帖子详情...</div>
              <template v-else-if="activePostDetail?.post">
                <div class="review-drawer-block">
                  <strong>{{ activePostDetail.post.title }}</strong>
                  <p>
                    {{ activePostDetail.post.username || '已注销用户' }}（ID {{ activePostDetail.post.userId }}） ·
                    {{ activePostDetail.post.category || '未分类' }} · {{ fmtTime(activePostDetail.post.createTime) }}
                  </p>
                  <p>赞 {{ activePostDetail.post.likeCount || 0 }} · 收藏 {{ activePostDetail.post.collectCount || 0 }} · 评论 {{ activePostDetail.post.commentCount || 0 }} · 举报 {{ activePostDetail.post.reportCount || 0 }}</p>
                </div>
                <div class="review-drawer-block">
                  <strong>完整正文</strong>
                  <p>{{ activePostDetail.post.content || '暂无正文' }}</p>
                </div>
                <div v-if="activePostDetail.imageList?.length" class="review-drawer-block">
                  <strong>图片预览</strong>
                  <div class="post-image-grid">
                    <img v-for="image in activePostDetail.imageList" :key="image" :src="image" alt="帖子图片" />
                  </div>
                </div>
                <div class="review-drawer-block">
                  <strong>最近评论</strong>
                  <div v-if="!activePostDetail.recentComments?.length" class="muted">暂无评论</div>
                  <div v-for="item in activePostDetail.recentComments" :key="`post-comment-${item.commentId}`" class="context-comment-row">
                    <span>#{{ item.commentId }} · {{ item.username }} · {{ fmtTime(item.createTime) }}</span>
                    <p>{{ item.content }}</p>
                  </div>
                </div>
              </template>
            </div>
            <div class="review-drawer-actions" v-if="activePostDetail?.post">
              <button class="btn-soft" @click="openPostDetail(activePostDetail.post.postId)">查看前台帖子</button>
              <button class="btn-soft" @click="topPost(activePostDetail.post)">{{ activePostDetail.post.isTop === '1' ? '取消置顶' : '置顶' }}</button>
              <button class="btn-danger" @click="deletePostFromDetail">删除帖子</button>
            </div>
          </aside>
        </div>
      </div>

      <div v-if="tab === 'comments'" class="card content-list comment-admin-panel">
        <div class="module-section-head compact">
          <div>
            <span class="section-kicker">评论上下文</span>
            <h3>按帖子定位评论问题</h3>
          </div>
          <span class="muted">{{ commentBatchSummary }}</span>
        </div>
        <div class="comment-filter-grid">
          <label>
            <span class="field-caption">关键词</span>
            <input v-model="commentFilters.keyword" placeholder="搜评论、帖子标题、用户名" @keyup.enter="applyCommentFilters" />
          </label>
          <label>
            <span class="field-caption">帖子 ID</span>
            <input v-model="commentFilters.postId" type="number" min="1" placeholder="例如 9" @keyup.enter="applyCommentFilters" />
          </label>
          <label>
            <span class="field-caption">用户 ID</span>
            <input v-model="commentFilters.userId" type="number" min="1" placeholder="例如 2" @keyup.enter="applyCommentFilters" />
          </label>
          <label>
            <span class="field-caption">评论类型</span>
            <select v-model="commentFilters.type" @change="applyCommentFilters">
              <option value="all">全部评论</option>
              <option value="root">一级评论</option>
              <option value="reply">回复评论</option>
            </select>
          </label>
          <label>
            <span class="field-caption">排序</span>
            <select v-model="commentFilters.sort" @change="applyCommentFilters">
              <option value="latest">最新评论</option>
              <option value="oldest">最早评论</option>
            </select>
          </label>
          <div class="comment-filter-actions">
            <button class="btn-primary" @click="applyCommentFilters">筛选</button>
            <button class="btn-soft" @click="resetCommentFilters">重置</button>
          </div>
        </div>

        <div class="comment-batch-bar">
          <label class="news-check-control">
            <input
              type="checkbox"
              :checked="allCommentsSelected"
              :disabled="!comments.length"
              @change="toggleSelectAllComments($event.target.checked)"
            />
            <span>本页全选</span>
          </label>
          <span class="muted">{{ commentBatchSummary }}</span>
          <div class="row-actions">
            <button class="btn-soft compact-btn" :disabled="!selectedCommentIds.length" @click="clearSelectedComments">清空选择</button>
            <button class="btn-danger compact-btn" :disabled="!selectedCommentIds.length" @click="batchDeleteComments">批量删除</button>
          </div>
        </div>

        <div v-for="c in comments" :key="c.commentId" class="comment-card">
          <label class="news-row-check" :title="`选择评论 #${c.commentId}`">
            <input
              type="checkbox"
              :checked="selectedCommentIds.includes(c.commentId)"
              @change="toggleSelectComment(c.commentId, $event.target.checked)"
            />
          </label>
          <div class="comment-card-main">
            <div class="comment-card-head">
              <strong>{{ c.postTitle || `帖子 ${c.postId}` }}</strong>
              <span class="status-chip">{{ commentTypeLabel(c) }}</span>
              <span class="status-chip">#{{ c.commentId }}</span>
            </div>
            <p class="comment-meta">
              用户 {{ c.username || '已注销用户' }}（ID {{ c.userId }}） ·
              帖子 ID {{ c.postId }} ·
              {{ fmtTime(c.createTime) }} ·
              {{ c.contentLength || 0 }}/500
            </p>
            <p v-if="c.parentId && c.parentId !== 0" class="comment-parent">
              回复 #{{ c.parentId }}：{{ c.parentContent || '父评论已删除或暂无内容' }}
            </p>
            <p class="comment-content">{{ c.content }}</p>
          </div>
          <div class="row-actions comment-card-actions">
            <button class="btn-soft" @click="openCommentContext(c)">查看上下文</button>
            <button class="btn-soft" @click="openPostDetail(c.postId)">查看帖子</button>
            <button class="btn-danger" @click="deleteComment(c.commentId)">删除</button>
          </div>
        </div>
        <div v-if="!comments.length" class="muted empty-state">没有找到匹配的帖子评论。</div>
        <div class="pagination-bar">
          <button class="btn-soft" :disabled="pageState.comments.page <= 1" @click="changeCommentsPage(pageState.comments.page - 1)">上一页</button>
          <span class="muted">第 {{ pageState.comments.page }} / {{ commentsTotalPages }} 页（共 {{ pageState.comments.total }} 条）</span>
          <button class="btn-soft" :disabled="pageState.comments.page >= commentsTotalPages" @click="changeCommentsPage(pageState.comments.page + 1)">下一页</button>
        </div>

        <div v-if="commentContextVisible" class="review-drawer-mask" @click.self="closeCommentContext">
          <aside class="review-drawer comment-context-drawer">
            <div class="review-drawer-head">
              <h3>评论上下文</h3>
              <button class="btn-soft" @click="closeCommentContext">关闭</button>
            </div>
            <div class="review-drawer-body">
              <div v-if="commentContextLoading" class="muted">正在加载评论上下文...</div>
              <template v-else-if="activeCommentContext">
                <div class="review-drawer-block">
                  <strong>{{ activeCommentContext.postTitle }}</strong>
                  <p>帖子 ID：{{ activeCommentContext.postId }} · 发布时间：{{ fmtTime(activeCommentContext.postCreateTime) }}</p>
                  <p>{{ activeCommentContext.postContentPreview || '暂无帖子正文摘要' }}</p>
                </div>
                <div v-if="activeCommentContext.parentComment" class="review-drawer-block">
                  <strong>父评论</strong>
                  <p>{{ activeCommentContext.parentComment.username }}：{{ activeCommentContext.parentComment.content }}</p>
                </div>
                <div class="review-drawer-block current-comment-block">
                  <strong>当前评论</strong>
                  <p>{{ activeCommentContext.currentComment.username }}：{{ activeCommentContext.currentComment.content }}</p>
                </div>
                <div class="review-drawer-block">
                  <strong>同帖评论脉络</strong>
                  <div
                    v-for="item in activeCommentContext.nearbyComments"
                    :key="`ctx-${item.commentId}`"
                    :class="['context-comment-row', { active: item.commentId === activeCommentContext.currentComment.commentId }]"
                  >
                    <span>#{{ item.commentId }} · {{ item.username }} · {{ fmtTime(item.createTime) }}</span>
                    <p>{{ item.content }}</p>
                  </div>
                </div>
              </template>
            </div>
            <div class="review-drawer-actions" v-if="activeCommentContext">
              <button class="btn-soft" @click="openPostDetail(activeCommentContext.postId)">查看帖子</button>
              <button class="btn-danger" @click="deleteComment(activeCommentContext.currentComment.commentId); closeCommentContext()">删除当前评论</button>
            </div>
          </aside>
        </div>
      </div>

      <div v-if="tab === 'activities'" class="card content-list">
        <div class="module-section-head compact">
          <div>
            <span class="section-kicker">活动审核</span>
            <h3>优先处理待审核活动</h3>
          </div>
          <span class="muted">共 {{ pageState.activities.total }} 条</span>
        </div>
        <div class="inline">
          <button class="btn-soft" :class="{ active: activityReviewFilter === '0' }" @click="changeActivityReviewFilter('0')">待审核</button>
          <button class="btn-soft" :class="{ active: activityReviewFilter === '1' }" @click="changeActivityReviewFilter('1')">已通过</button>
          <button class="btn-soft" :class="{ active: activityReviewFilter === '2' }" @click="changeActivityReviewFilter('2')">已驳回</button>
        </div>
        <div v-for="a in activities" :key="a.activityId" class="data-row">
          <div>
            <strong>{{ a.title }}</strong>
            <p>审核：{{ activityReviewLabel(a) }} · 活动：{{ activityStatusLabel(a) }}</p>
          </div>
          <div class="row-actions">
            <button v-if="a.reviewStatus === '0'" @click="reviewActivity(a, '1')">审核通过</button>
            <button v-if="a.reviewStatus === '0'" class="btn-soft" @click="reviewActivity(a, '2')">审核驳回</button>
            <button class="btn-soft" @click="forceActivityStatus(a, '5')">强制下架</button>
            <button class="btn-soft" @click="forceActivityStatus(a, '4')">强制取消</button>
            <button class="btn-danger" @click="deleteActivity(a.activityId)">删除</button>
          </div>
        </div>
        <div class="pagination-bar">
          <button class="btn-soft" :disabled="pageState.activities.page <= 1" @click="changeActivitiesPage(pageState.activities.page - 1)">上一页</button>
          <span class="muted">第 {{ pageState.activities.page }} / {{ activitiesTotalPages }} 页（共 {{ pageState.activities.total }} 条）</span>
          <button class="btn-soft" :disabled="pageState.activities.page >= activitiesTotalPages" @click="changeActivitiesPage(pageState.activities.page + 1)">下一页</button>
        </div>
      </div>

      <div v-if="tab === 'reports'" class="card content-list">
        <div class="module-section-head compact">
          <div>
            <span class="section-kicker">举报处理</span>
            <h3>先看被举报对象，再决定处理方式</h3>
          </div>
          <span class="muted">{{ reports.length }} 条记录</span>
        </div>
        <div class="filter-row report-filter-row">
          <select v-model="reportFilters.status" @change="applyReportFilters">
            <option v-for="item in reportStatusOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
          <select v-model="reportFilters.targetType" @change="applyReportFilters">
            <option v-for="item in reportTargetTypeOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
          <select v-model="reportFilters.timeRange" @change="applyReportFilters">
            <option v-for="item in reportTimeOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
          <button class="btn-soft" @click="applyReportFilters">刷新举报</button>
        </div>
        <div v-if="!reports.length" class="muted">暂无举报记录</div>
        <div v-for="item in reports" :key="item.reportId" class="data-row">
          <div>
            <strong>#{{ item.reportId }} {{ item.targetTitle || '内容已删除' }}</strong>
            <p>
              类型：{{ item.targetType }} · 原因：{{ item.reason }} · 举报人：{{ item.reporterName || '未知' }}
            </p>
            <p>状态：{{ item.statusLabel }} · 时间：{{ item.createTime?.replace('T', ' ') }}</p>
            <p v-if="item.detail">补充说明：{{ item.detail }}</p>
            <p v-if="item.handleNote">处理备注：{{ item.handleNote }}</p>
          </div>
          <div class="row-actions">
            <button v-if="item.status === '0'" class="btn-soft" @click="handleReport(item, '1')">标记已处理</button>
            <button v-if="item.status === '0'" class="btn-soft" @click="handleReport(item, '2')">驳回举报</button>
            <button v-if="item.status === '0'" class="btn-soft" @click="handleReport(item, '3', 'false-report')">标记误报</button>
            <button class="btn-danger" @click="deleteReportedTarget(item)">删除违规内容</button>
          </div>
        </div>
      </div>

      <div v-if="tab === 'content'" class="content-tab-panel">
        <div class="card content-toolbar">
          <nav class="content-tabs" aria-label="发布内容类型">
            <button v-for="item in contentTabs" :key="item.key" type="button" class="btn-soft"
              :aria-current="contentTab === item.key ? 'page' : undefined" @click="chooseContent(item.key)">{{ item.label }}</button>
          </nav>
          <button v-if="!publishKind && ['notice','news'].includes(contentTab)" type="button" class="btn-primary"
            @click="startPublishing(contentTab)"><AppIcon name="plus" :size="16" /> 新建{{ contentTabTitles[contentTab] }}</button>
        </div>
        <p v-if="publishFeedback" class="publish-feedback" role="status">{{ publishFeedback }}</p>
        <AdminPublishComposer v-if="publishKind" :key="publishKind + (noticeDraft?.noticeId || '')"
          :kind="publishKind" :initial="noticeDraft" @close="publishKind = ''; noticeDraft = null" @saved="finishPublishing" />
        <div v-if="contentTab === 'notice' && !publishKind" class="card form-card">
          <h2>公告列表</h2>
          <p class="muted">已发布的公告会显示在首页。草稿只有管理员可见。</p>
          <p v-if="contentLoading" role="status" class="muted">正在加载公告…</p>
          <p v-else-if="!notices.length && contentLoaded" class="muted">还没有公告。</p>
          <div v-for="n in pagedNotices" :key="n.noticeId" class="mini-row">
            <div class="admin-content-text"><strong>{{ n.title }}</strong>
              <span class="record-status" :data-on="String(n.status) === '0'">{{ String(n.status) === '0' ? '已发布' : '未发布' }}</span>
            </div>
            <div class="row-actions">
              <button type="button" class="btn-soft" @click="startPublishing('notice', n)">查看或编辑</button>
              <button type="button" class="btn-soft" :disabled="Boolean(noticeBusy)" @click="noticePending = { record: n, status: String(n.status) === '0' ? '1' : '0' }">
                {{ String(n.status) === '0' ? '下线' : '发布' }}
              </button>
              <button type="button" class="btn-danger" @click="deleteNotice(n.noticeId)">删除</button>
            </div>
          </div>
          <div class="pagination-bar compact">
            <button class="btn-soft" :disabled="contentPageState.notices <= 1" @click="changeContentPage('notices', contentPageState.notices - 1, noticesTotalPages)">上一页</button>
            <span class="muted">第 {{ contentPageState.notices }} / {{ noticesTotalPages }} 页</span>
            <button class="btn-soft" :disabled="contentPageState.notices >= noticesTotalPages" @click="changeContentPage('notices', contentPageState.notices + 1, noticesTotalPages)">下一页</button>
          </div>
        </div>

        <div v-if="contentTab === 'news' && !publishKind" class="card form-card">
          <h2>资讯审核</h2>
          <p class="muted">资讯经人工审核通过后在前台展示。</p>
          <p v-if="contentLoading" role="status" class="muted">正在加载资讯…</p>
          <div class="news-audit-overview">
            <button class="news-audit-chip" :class="{ active: newsStatusFilter === '全部' }" @click="newsStatusFilter = '全部'">
              <strong>{{ newsList.length }}</strong>
              <span>全部资讯</span>
            </button>
            <button class="news-audit-chip pending" :class="{ active: newsStatusFilter === '0' }" @click="newsStatusFilter = '0'">
              <strong>{{ newsAuditStats.pending }}</strong>
              <span>待审核</span>
            </button>
            <button class="news-audit-chip approved" :class="{ active: newsStatusFilter === '1' }" @click="newsStatusFilter = '1'">
              <strong>{{ newsAuditStats.approved }}</strong>
              <span>已通过</span>
            </button>
            <button class="news-audit-chip rejected" :class="{ active: newsStatusFilter === '2' }" @click="newsStatusFilter = '2'">
              <strong>{{ newsAuditStats.rejected }}</strong>
              <span>已驳回</span>
            </button>
          </div>
          <div class="news-audit-filter-row">
            <span class="field-caption">审核状态筛选</span>
            <select v-model="newsStatusFilter" class="news-status-select">
              <option v-for="option in newsStatusOptions" :key="`news-filter-${option.value}`" :value="option.value">
                {{ option.label }}
              </option>
            </select>
            <span class="muted">拉取入库的资讯默认进入待审核，只有“已通过”才会在前台展示。</span>
          </div>
          <div class="row-actions">
            <button class="btn-soft news-sync-btn" :disabled="newsSyncLoading" @click="syncNewsOnce">
              {{ newsSyncLoading && newsSyncMode === 'normal' ? '拉取中...' : '一键拉取滑板资讯' }}
            </button>
            <button class="btn-soft news-sync-btn" :disabled="newsSyncLoading" @click="syncNewsAiOnly">
              {{ newsSyncLoading && newsSyncMode === 'ai' ? 'AI 抓取中...' : 'AI 全网抓取' }}
            </button>
          </div>
          <div v-if="newsSyncSummary" class="news-sync-summary">
            <strong>{{ newsSyncSummary.message || '本次同步已完成' }}</strong>
            <p>
              抓取 {{ newsSyncSummary.fetchedCount || 0 }} 条，
              新增 {{ newsSyncSummary.newCount || 0 }} 条，
              重复 {{ newsSyncSummary.duplicateCount || 0 }} 条，
              失败 {{ newsSyncSummary.failedCount || 0 }} 条。
            </p>
            <div v-if="newsSyncSummary.sourceResults?.length" class="news-sync-source-list">
              <p
                v-for="source in newsSyncSummary.sourceResults"
                :key="`${source.sourceId || source.sourceName}-${source.sourceUrl}`"
                class="news-sync-source-item"
              >
                {{ source.sourceName }}：抓取 {{ source.fetchedCount || 0 }} 条，新增 {{ source.newCount || 0 }} 条，重复 {{ source.duplicateCount || 0 }} 条，失败 {{ source.failedCount || 0 }} 条
                <span v-if="source.message"> · {{ source.message }}</span>
              </p>
            </div>
          </div>
          <div class="news-batch-bar">
            <div class="news-batch-select">
              <label class="news-check-control">
                <input
                  type="checkbox"
                  :checked="allPagedNewsSelected"
                  :disabled="!pagedNews.length || newsBatchReviewLoading"
                  @change="toggleSelectAllPagedNews($event.target.checked)"
                />
                <span>本页全选</span>
              </label>
              <button class="btn-soft compact-btn" :disabled="!pagedNews.length || newsBatchReviewLoading" @click="selectPagedPendingNews">
                仅选本页待审
              </button>
              <button class="btn-soft compact-btn" :disabled="!selectedNewsIds.length || newsBatchReviewLoading" @click="clearSelectedNews">
                清空选择
              </button>
            </div>
            <div class="news-batch-actions">
              <span class="muted">{{ newsBatchStatusText }}</span>
              <button class="btn-primary compact-btn" :disabled="!canBatchReviewNews" @click="batchReviewNews('1')">
                {{ newsBatchReviewLoading ? '处理中...' : '批量通过' }}
              </button>
              <button class="btn-soft compact-btn" :disabled="!canBatchReviewNews" @click="batchReviewNews('2')">批量驳回</button>
            </div>
          </div>
          <div v-for="n in pagedNews" :key="n.newsId" class="mini-row news-review-row">
            <label class="news-row-check" :title="`选择：${n.title}`">
              <input
                type="checkbox"
                :checked="selectedNewsIds.includes(n.newsId)"
                :disabled="newsBatchReviewLoading"
                @change="toggleSelectNews(n.newsId, $event.target.checked)"
              />
            </label>
            <div class="news-row-main">
              <div class="news-row-head">
                <strong>{{ n.title }}</strong>
                <span class="news-status-badge" :class="newsStatusClass(n.status)">{{ newsStatusLabel(n.status) }}</span>
              </div>
              <p>{{ n.category || '未分类' }} · {{ n.sourceName || '来源待补充' }}</p>
              <p>{{ newsAuditHint(n.status) }}</p>
              <p>{{ newsAiStatusLabel(n.aiStatus) }} · {{ fmtTime(n.syncTime || n.createTime) }}</p>
              <p class="clamp-2">{{ n.summary || n.aiSummary || '暂无摘要' }}</p>
            </div>
            <div class="row-actions">
              <button
                class="btn-soft news-approve-btn"
                :disabled="newsReviewLoading || Boolean(newsPendingRead) || newsBatchReviewLoading || n.status === '1'"
                @click="requestNewsReview(n, '1')"
              >
                通过
              </button>
              <button
                class="btn-soft"
                :disabled="newsReviewLoading || Boolean(newsPendingRead) || newsBatchReviewLoading || n.status === '2'"
                @click="requestNewsReview(n, '2')"
              >
                驳回
              </button>
              <button class="btn-soft" @click="openNewsDetail(n)">查看详情</button>
              <button class="btn-danger" @click="deleteNews(n.newsId)">删除</button>
            </div>
          </div>
          <p v-if="!contentLoading && contentLoaded && !pagedNews.length" class="muted">当前筛选下暂无资讯。</p>
          <div class="pagination-bar compact">
            <button class="btn-soft" :disabled="contentPageState.news <= 1" @click="changeContentPage('news', contentPageState.news - 1, newsTotalPages)">上一页</button>
            <span class="muted">第 {{ contentPageState.news }} / {{ newsTotalPages }} 页</span>
            <button class="btn-soft" :disabled="contentPageState.news >= newsTotalPages" @click="changeContentPage('news', contentPageState.news + 1, newsTotalPages)">下一页</button>
          </div>
        </div>

        <div v-if="contentTab === 'place'" class="card form-card">
          <h3>场地管理</h3>
          <label class="field-caption">场地名称 <span class="required">*</span></label>
          <input
            v-model="placeForm.name"
            :class="inputClass('place', 'name')"
            placeholder="例如：世纪公园滑板场"
            @input="clearError('place', 'name')"
          />
          <p v-if="formErrors.place.name" class="field-error">{{ formErrors.place.name }}</p>
          <label class="field-caption">场地地址 <span class="required">*</span></label>
          <input
            v-model="placeForm.address"
            :class="inputClass('place', 'address')"
            placeholder="例如：北京市朝阳区 XX 路 88 号"
            @input="clearError('place', 'address')"
          />
          <p v-if="formErrors.place.address" class="field-error">{{ formErrors.place.address }}</p>
          <label class="field-caption">场地评分（0~5） <span class="required">*</span></label>
          <input
            v-model.number="placeForm.score"
            :class="inputClass('place', 'score')"
            type="number"
            min="0"
            max="5"
            step="0.1"
            placeholder="例如：4.5"
            @input="clearError('place', 'score')"
          />
          <p v-if="formErrors.place.score" class="field-error">{{ formErrors.place.score }}</p>
          <p class="field-tip">评分越高会更靠前展示，建议保留 1 位小数。</p>
          <label class="field-caption">场地简介（可选）</label>
          <textarea v-model="placeForm.intro" placeholder="请输入场地简介（如开放时间、地形特点）" />
          <button class="btn-primary" @click="createPlace">新增场地</button>
          <div v-for="p in pagedPlaces" :key="p.placeId" class="mini-row">
            <strong>{{ p.name }}（{{ p.score }}）</strong>
            <button class="btn-danger" @click="deletePlace(p.placeId)">删除</button>
          </div>
          <div class="pagination-bar compact">
            <button class="btn-soft" :disabled="contentPageState.places <= 1" @click="changeContentPage('places', contentPageState.places - 1, placesTotalPages)">上一页</button>
            <span class="muted">第 {{ contentPageState.places }} / {{ placesTotalPages }} 页</span>
            <button class="btn-soft" :disabled="contentPageState.places >= placesTotalPages" @click="changeContentPage('places', contentPageState.places + 1, placesTotalPages)">下一页</button>
          </div>
        </div>

        <div v-if="contentTab === 'banner'" class="card form-card">
          <h3>轮播图管理</h3>
          <label class="field-caption">轮播标题 <span class="required">*</span></label>
          <input
            v-model="bannerForm.title"
            :class="inputClass('banner', 'title')"
            placeholder="例如：城市滑板社群 · 发现同好"
            @input="clearError('banner', 'title')"
          />
          <p v-if="formErrors.banner.title" class="field-error">{{ formErrors.banner.title }}</p>
          <label class="field-caption">跳转链接（站内路径或 https 外链）</label>
          <input
            v-model="bannerForm.linkUrl"
            :class="inputClass('banner', 'linkUrl')"
            placeholder="例如：/community 或 https://example.com"
            @input="clearError('banner', 'linkUrl')"
          />
          <p v-if="formErrors.banner.linkUrl" class="field-error">{{ formErrors.banner.linkUrl }}</p>
          <p class="field-tip">示例：/community、/activities、https://your-site.com/page</p>
          <label class="field-caption">排序值（数字越小越靠前）</label>
          <input
            v-model.number="bannerForm.sortNum"
            :class="inputClass('banner', 'sortNum')"
            type="number"
            min="0"
            placeholder="例如：0 / 1 / 2"
            @input="clearError('banner', 'sortNum')"
          />
          <p v-if="formErrors.banner.sortNum" class="field-error">{{ formErrors.banner.sortNum }}</p>
          <p class="field-tip">建议从 0 开始递增，避免重复排序。</p>
          <label class="field-caption">自动轮播间隔（秒） <span class="required">*</span></label>
          <input
            v-model.number="bannerForm.intervalSeconds"
            :class="inputClass('banner', 'intervalSeconds')"
            type="number"
            min="2"
            max="60"
            step="1"
            placeholder="例如：5"
            @input="clearError('banner', 'intervalSeconds')"
          />
          <p v-if="formErrors.banner.intervalSeconds" class="field-error">{{ formErrors.banner.intervalSeconds }}</p>
          <p class="field-tip">建议 3~8 秒。当前值会用于首页自动轮播。</p>
          <label class="field-caption">图片地址（可手填 URL 或点击下方上传） <span class="required">*</span></label>
          <input
            v-model="bannerForm.imageUrl"
            :class="inputClass('banner', 'imageUrl')"
            placeholder="例如：https://xx.com/banner.jpg"
            @input="clearError('banner', 'imageUrl')"
          />
          <p v-if="formErrors.banner.imageUrl" class="field-error">{{ formErrors.banner.imageUrl }}</p>
          <input
            ref="bannerFileInputRef"
            class="banner-file-input"
            type="file"
            accept="image/*"
            @change="uploadBannerImage"
          />
          <div class="row-actions">
            <button type="button" :disabled="bannerUploading" @click="triggerBannerImageSelect">
              {{ bannerUploading ? '上传中...' : '上传图片' }}
            </button>
            <button class="btn-primary" @click="createBanner">新增轮播图</button>
          </div>
          <div v-for="b in pagedBanners" :key="b.bannerId" class="mini-row">
            <img v-if="b.imageUrl" :src="b.imageUrl" alt="轮播图预览" class="banner-thumb" />
            <div class="banner-meta">
              <strong>{{ b.title }}</strong>
              <p>排序 {{ b.sortNum || 0 }} · 间隔 {{ b.intervalSeconds || 5 }} 秒 · {{ b.status === '0' ? '上架' : '下架' }}</p>
            </div>
            <div class="row-actions">
              <button @click="toggleBannerStatus(b)">{{ b.status === '0' ? '下架' : '上架' }}</button>
              <button class="btn-danger" @click="deleteBanner(b.bannerId)">删除</button>
            </div>
          </div>
          <div class="pagination-bar compact">
            <button class="btn-soft" :disabled="contentPageState.banners <= 1" @click="changeContentPage('banners', contentPageState.banners - 1, bannersTotalPages)">上一页</button>
            <span class="muted">第 {{ contentPageState.banners }} / {{ bannersTotalPages }} 页</span>
            <button class="btn-soft" :disabled="contentPageState.banners >= bannersTotalPages" @click="changeContentPage('banners', contentPageState.banners + 1, bannersTotalPages)">下一页</button>
          </div>
        </div>

        <div v-if="contentTab === 'video'" class="card form-card">
          <h3>视频管理</h3>
          <div v-if="!pagedVideos.length" class="muted">暂无视频数据</div>
          <div v-for="v in pagedVideos" :key="v.videoId" class="mini-row">
            <div>
              <strong>{{ v.title || `视频 #${v.videoId}` }}</strong>
              <p>{{ (v.username || v.publisherName || '未知发布人') }} · {{ String(v.createTime || '').replace('T', ' ') }}</p>
            </div>
            <button class="btn-danger" @click="deleteVideo(v.videoId)">删除</button>
          </div>
          <div class="pagination-bar compact">
            <button class="btn-soft" :disabled="contentPageState.videos <= 1" @click="changeContentPage('videos', contentPageState.videos - 1, videosTotalPages)">上一页</button>
            <span class="muted">第 {{ contentPageState.videos }} / {{ videosTotalPages }} 页</span>
            <button class="btn-soft" :disabled="contentPageState.videos >= videosTotalPages" @click="changeContentPage('videos', contentPageState.videos + 1, videosTotalPages)">下一页</button>
          </div>
        </div>
      </div>
    </section>

    <SocialModal :visible="Boolean(noticePending)" title="确认公告状态" :locked="Boolean(noticeBusy)" @close="noticePending = null">
      <p v-if="noticePending">「{{ noticePending.record.title }}」{{ noticePending.status === '0' ? '将显示在首页。' : '将不再在首页显示，公告内容会保留。' }}</p>
      <div class="row-actions">
        <button type="button" class="btn-soft" :disabled="Boolean(noticeBusy)" @click="noticePending = null">返回</button>
        <button type="button" class="btn-primary" :disabled="Boolean(noticeBusy)" @click="toggleNoticeState">
          {{ noticeBusy ? '处理中…' : noticePending?.status === '0' ? '确认发布公告' : '确认下线公告' }}
        </button>
      </div>
    </SocialModal>
    <SocialModal :visible="newsDetailVisible" title="资讯审核详情" wide :locked="newsReviewLoading || newsReprocessLoading" @close="closeNewsDetail">
      <div class="news-detail-view">
        <div class="news-detail-head-actions">
          <p class="muted">核对原文与 AI 建议，先保存展示内容，再确认审核。</p>
          <button type="button" v-if="activeNewsDetail" class="btn-soft news-ai-refresh-btn"
            :disabled="newsEditDirty || newsReprocessLoading || newsReviewLoading || Boolean(newsPendingRead)" @click="reprocessNewsAi">
            {{ newsReprocessLoading ? 'AI 重跑中…' : '更新 AI 建议' }}
          </button>
        </div>
        <div class="news-detail-body">
          <div v-if="newsDetailLoading" class="muted" role="status">正在加载资讯详情…</div>
          <div v-else-if="newsDetailError">
            <p role="alert" class="admin-publish-error">{{ newsDetailError }}</p>
            <button type="button" class="btn-soft" @click="openNewsDetail(newsDetailTarget)">重试详情</button>
          </div>
          <template v-else-if="activeNewsDetail">
            <div class="news-compare-grid">
              <div class="news-compare-card">
                <div class="news-card-label">原始资讯</div>
                <p>
                  <span>审核状态</span>
                  <strong class="news-status-inline" :class="newsStatusClass(newsEditForm.status)">{{ newsStatusLabel(newsEditForm.status) }}</strong>
                </p>
                <p><span>同步时间</span>{{ fmtTime(newsEditForm.syncTime) }}</p>
                <p><span>原始标题</span>{{ cleanInlineNewsText(newsEditForm.originTitle) || '未保留' }}</p>
                <p><span>原始摘要</span>{{ cleanInlineNewsText(newsEditForm.originSummary) || '未提供' }}</p>
                <div class="news-block">
                  <span>原始正文</span>
                  <pre>{{ cleanNewsText(newsEditForm.originContent) || '未保留原文内容' }}</pre>
                </div>
                <p><span>原文链接</span>
                  <a v-if="safeNewsLink(newsEditForm.sourceUrl)" :href="safeNewsLink(newsEditForm.sourceUrl)" target="_blank" rel="noreferrer">{{ newsEditForm.sourceUrl }}</a>
                  <template v-else>未提供</template>
                </p>
                <p><span>来源名称</span>{{ newsEditForm.sourceName || '未提供' }}</p>
              </div>
              <div class="news-compare-card ai-card">
                <div class="news-card-label">AI 处理结果</div>
                <p class="news-inline-tip">建议需要人工核实，未采用的内容不会进入展示版本。</p>
                <p><span>AI 处理状态</span>{{ newsAiStatusLabel(newsEditForm.aiStatus) }}</p>
                <p><span>AI 优化标题</span>{{ cleanInlineNewsText(newsEditForm.aiTitle) || '未生成' }}</p>
                <p><span>AI 中文摘要</span>{{ cleanInlineNewsText(newsEditForm.aiSummary) || '未生成' }}</p>
                <p><span>AI 分类</span>{{ cleanInlineNewsText(newsEditForm.aiCategory) || '未分类' }}</p>
                <p v-if="newsEditForm.aiErrorMessage"><span>失败原因</span>{{ newsEditForm.aiErrorMessage }}</p>
                <div class="news-block">
                  <span>AI 翻译正文</span>
                  <pre>{{ cleanNewsText(newsEditForm.aiTranslatedContent) || '未生成翻译正文' }}</pre>
                </div>
                <button type="button" class="btn-soft" :disabled="newsReprocessLoading || newsReviewLoading || Boolean(newsPendingRead)"
                  v-if="newsEditForm.aiTitle || newsEditForm.aiSummary || newsEditForm.aiTranslatedContent || newsEditForm.aiCategory"
                  @click="takeNewsAi">把建议填入展示字段</button>
              </div>
            </div>

            <div class="card form-card news-edit-card">
              <h3>最终展示版本</h3>
              <p class="muted">{{ newsEditForm.status === '1' ? '当前版本已发布；保存修正后，前台展示也会更新。' : '保存只更新展示字段，不会更改审核状态。' }}</p>
              <fieldset :disabled="newsReviewLoading || newsReprocessLoading || Boolean(newsPendingRead)" class="news-edit-fields">
                <label>展示标题 <input v-model="newsEditForm.title" maxlength="200" required /></label>
                <label>展示分类
                  <select v-model="newsEditForm.category">
                    <option value="">未指定</option>
                    <option v-if="newsEditForm.category && !newsCategoryOptions.includes(newsEditForm.category)">{{ newsEditForm.category }}</option>
                    <option v-for="option in newsCategoryOptions" :key="`edit-${option}`" :value="option">{{ option }}</option>
                  </select>
                </label>
                <label>展示摘要 <textarea v-model="newsEditForm.summary" rows="3" maxlength="1000" /></label>
                <label>展示正文 <textarea v-model="newsEditForm.content" rows="8" maxlength="50000" required /></label>
                <details><summary>来源和封面</summary>
                  <label>来源名称 <input v-model="newsEditForm.sourceName" maxlength="100" /></label>
                  <label>原文链接 <input v-model="newsEditForm.sourceUrl" type="url" maxlength="500" /></label>
                  <label>封面地址 <input v-model="newsEditForm.cover" type="url" maxlength="500" /></label>
                </details>
              </fieldset>
              <p v-if="newsEditDirty" class="muted">有未保存修改。请先核对并保存，再审核发布。</p>
              <p v-if="newsActionError && !newsDecision" role="alert" class="admin-publish-error">{{ newsActionError }}</p>
              <p v-if="newsActionText" role="status">{{ newsActionText }}</p>
              <div class="news-detail-actions">
                <button type="button" class="btn-primary" :disabled="!newsEditDirty || newsReviewLoading || Boolean(newsPendingRead)" @click="saveNewsDetail">核对并保存修正</button>
                <button type="button" class="btn-soft" :disabled="newsEditDirty || newsReviewLoading || Boolean(newsPendingRead) || newsEditForm.status === '1'" @click="requestNewsReview(newsEditForm, '1')">审核并发布</button>
                <button type="button" class="btn-soft" :disabled="newsEditDirty || newsReviewLoading || Boolean(newsPendingRead) || newsEditForm.status === '2'" @click="requestNewsReview(newsEditForm, '2')">驳回</button>
                <button type="button" v-if="newsPendingRead" class="btn-soft" @click="recheckNewsDecision">重新核对结果</button>
              </div>
            </div>
          </template>
        </div>
      </div>
    </SocialModal>
    <SocialModal :visible="Boolean(newsDecision)" title="核对资讯操作" :locked="newsReviewLoading" wide @close="closeNewsDecision">
      <template v-if="newsDecision">
        <p>{{ newsDecision.type === 'save' ? '确认保存以下展示版本，不改变审核状态。' : newsDecision.status === '1' ? '确认后，已保存的版本将对外公开。' : '确认后，该资讯将不再对外显示。' }}</p>
        <div class="news-action-preview">
          <strong>{{ newsDecision.title }}</strong>
          <p v-if="newsDecision.payload?.summary">{{ newsDecision.payload.summary }}</p>
          <p v-if="newsDecision.payload?.content">{{ newsDecision.payload.content }}</p>
        </div>
        <p v-if="newsActionError" role="alert" class="admin-publish-error">{{ newsActionError }}</p>
        <div class="news-detail-actions">
          <button type="button" class="btn-soft" :disabled="newsReviewLoading" @click="closeNewsDecision">返回</button>
          <button v-if="newsPendingRead" type="button" class="btn-primary" :disabled="newsReviewLoading" @click="recheckNewsDecision">重新核对结果</button>
          <button v-else type="button" class="btn-primary" :disabled="newsReviewLoading" @click="submitNewsDecision">
            {{ newsReviewLoading ? '处理中…' : newsDecision.type === 'save' ? '确认保存修正' : newsDecision.status === '1' ? '确认审核并发布' : '确认驳回' }}
          </button>
        </div>
      </template>
    </SocialModal>
  </div>
</template>

<style scoped>
.admin-toast-stack {
  position: fixed;
  top: 82px;
  right: 18px;
  z-index: 80;
  width: min(380px, calc(100vw - 32px));
  display: grid;
  gap: 9px;
  pointer-events: none;
}

.admin-toast-item {
  --toast-tone: var(--admin-accent);
  min-height: 48px;
  border: 1px solid color-mix(in srgb, var(--toast-tone) 30%, var(--admin-line));
  border-radius: 14px;
  padding: 10px 11px;
  background: var(--admin-surface);
  box-shadow: 0 14px 32px rgba(23, 33, 28, .16);
  color: var(--admin-text);
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  pointer-events: auto;
}

.admin-toast-item.tone-danger { --toast-tone: var(--admin-danger); }
.admin-toast-item.tone-warning { --toast-tone: var(--admin-warning); }
.admin-toast-item.tone-success { --toast-tone: var(--admin-success); }
.admin-toast-item > span { width: 30px; height: 30px; border-radius: 10px; display: grid; place-items: center; background: var(--toast-tone); color: var(--admin-on-tone); }
.admin-toast-item p { margin: 0; font-size: 13px; line-height: 1.4; }
.admin-toast-item button { width: 32px; height: 32px; border: 0; border-radius: 9px; background: transparent; color: var(--admin-muted); display: grid; place-items: center; }
.admin-toast-enter-active, .admin-toast-leave-active { transition: 180ms ease; }
.admin-toast-enter-from, .admin-toast-leave-to { opacity: 0; transform: translateY(-8px) scale(.98); }

.admin-layout {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 16px;
}

.left-nav {
  background: var(--admin-surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  padding: 14px;
  min-height: 78vh;
  position: sticky;
  top: 74px;
  box-shadow: var(--shadow-sm);
}

.brand-block {
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.brand-block h2 {
  margin: 0;
}

.brand-block p {
  margin: 6px 0 0;
  color: var(--text-muted);
  font-size: 13px;
}

.nav-group {
  padding: 10px 0 12px;
  border-bottom: 1px solid var(--admin-line);
}

.nav-group:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.nav-group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 0 4px 8px;
}

.nav-group-head strong {
  color: var(--admin-text);
  font-size: 13px;
}

.nav-group-head span {
  color: var(--text-muted);
  font-size: 12px;
  white-space: nowrap;
}

.nav-btn {
  width: 100%;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-soft);
  border-radius: 10px;
  padding: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  text-align: left;
}

.nav-btn:hover,
.nav-btn.active {
  background: var(--surface-muted);
  border-color: var(--line);
  color: var(--text);
}

.nav-btn.active {
  border-color: var(--admin-line);
  box-shadow: inset 3px 0 0 var(--admin-text);
}

.nav-btn-text {
  min-width: 0;
  display: grid;
  gap: 2px;
  flex: 1;
}

.nav-btn-text strong {
  font-size: 14px;
  line-height: 1.2;
}

.nav-btn-text small {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.3;
  display: none;
  white-space: normal;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nav-btn:hover .nav-btn-text small,
.nav-btn.active .nav-btn-text small {
  display: block;
}

.nav-badge,
.quick-admin-btn em {
  flex: 0 0 auto;
  min-width: 22px;
  height: 22px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--admin-strong);
  color: var(--admin-on-strong);
  font-size: 12px;
  font-style: normal;
  display: inline-grid;
  place-items: center;
}

.main-panel {
  display: grid;
  gap: 14px;
}

.panel-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

.admin-command-center {
  align-items: stretch;
}

.panel-title-block {
  min-width: 0;
}

.section-kicker {
  display: inline-flex;
  width: fit-content;
  margin-bottom: 6px;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--admin-soft);
  color: var(--admin-muted);
  font-size: 12px;
  font-weight: 700;
}

.panel-head h1 {
  margin: 0;
  font-size: 24px;
}

.panel-head p {
  margin: 6px 0 0;
  color: var(--text-muted);
}

.panel-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.summary-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--admin-line);
  border-radius: 999px;
  padding: 5px 10px;
  background: var(--admin-soft);
  color: var(--text-soft);
  font-size: 12px;
}

.summary-pill strong {
  color: var(--admin-text);
}

.admin-head-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}

.module-primary-action {
  min-width: 120px;
  justify-content: center;
}

.quick-admin-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(150px, 1fr));
  gap: 8px;
}

.quick-admin-btn {
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--admin-surface);
  color: var(--text);
  padding: 9px 10px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  min-height: 54px;
  text-align: left;
  box-shadow: var(--shadow-sm);
}

.quick-admin-btn:hover,
.quick-admin-btn.active {
  border-color: var(--admin-muted);
  background: var(--admin-soft);
}

.quick-admin-btn span {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.quick-admin-btn strong {
  font-size: 13px;
  line-height: 1.2;
}

.quick-admin-btn small {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.module-section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.module-section-head.compact {
  margin-bottom: 0;
}

.module-section-head h3 {
  margin: 0;
  font-size: 18px;
  color: var(--admin-text);
}

.module-section-head p {
  margin: 6px 0 0;
  color: var(--text-muted);
  font-size: 13px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(120px, 1fr));
  gap: 12px;
}

.stat-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  padding: 12px;
  background: var(--surface-muted);
}

.stat-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.icon-chip {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--admin-surface);
}

.stat-value {
  margin-top: 8px;
  font-size: 30px;
  font-weight: 700;
}

.viz-grid {
  margin-top: 12px;
  display: grid;
  grid-template-columns: 1.4fr 1fr;
  gap: 12px;
}

.viz-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  padding: 12px;
  background: var(--admin-surface);
}

.viz-card h3 {
  margin: 0 0 10px;
}

.bar-row {
  display: grid;
  grid-template-columns: 88px 1fr 44px;
  gap: 8px;
  align-items: center;
  margin-bottom: 9px;
}

.bar-row.multi {
  grid-template-columns: 88px 1fr;
}

.bar-label {
  color: var(--text-soft);
  font-size: 13px;
}

.bar-track {
  height: 8px;
  border-radius: 999px;
  background: var(--admin-line);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--admin-meter);
}

.analytics-panel {
  display: grid;
  gap: 12px;
}

.analytics-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.review-center {
  display: grid;
  gap: 12px;
}

.review-filter-bar {
  display: grid;
  grid-template-columns: repeat(4, minmax(160px, 1fr)) 220px auto;
  gap: 8px;
  align-items: center;
}

.review-filter-bar input,
.review-filter-bar select {
  width: 100%;
}

.review-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(120px, 1fr));
  gap: 10px;
}

.review-kpi-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--admin-surface);
  padding: 12px;
}

.review-kpi-card p {
  margin: 0;
  color: var(--text-soft);
  font-size: 13px;
}

.review-kpi-card strong {
  display: block;
  margin-top: 6px;
  font-size: 26px;
}

.review-tabs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.review-batch-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--admin-soft);
}

.review-check-all,
.review-select {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.review-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  padding: 12px;
  background: var(--admin-surface);
  display: grid;
  gap: 10px;
}

.review-title {
  margin: 6px 0 0;
  font-size: 16px;
  line-height: 1.4;
}

.review-card-head {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.review-card-main {
  padding-bottom: 8px;
  border-bottom: 1px dashed var(--line);
}

.review-card-judge {
  display: grid;
  gap: 6px;
}

.review-facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(220px, 1fr));
  gap: 6px 12px;
}

.review-facts p {
  margin: 0;
  color: var(--text-muted);
  font-size: 13px;
}

.review-facts span {
  color: var(--text-soft);
}

.review-card-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.review-card-actions .btn-primary {
  font-weight: 700;
}

.review-card-actions .btn-danger {
  border-width: 1px;
}

.clamp-2,
.clamp-3 {
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
}

.clamp-2 {
  -webkit-line-clamp: 2;
}

.clamp-3 {
  -webkit-line-clamp: 3;
  word-break: break-word;
}

.review-meta,
.review-summary,
.review-biz {
  margin: 4px 0 0;
  color: var(--text-muted);
  font-size: 13px;
}

.review-drawer-mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.35);
  z-index: 40;
  display: flex;
  justify-content: flex-end;
}

.review-drawer {
  width: min(640px, 92vw);
  height: 100vh;
  background: var(--admin-surface);
  border-left: 1px solid var(--line);
  display: grid;
  grid-template-rows: auto 1fr auto;
}

.review-drawer-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 16px;
  border-bottom: 1px solid var(--line);
}

.review-drawer-head h3 {
  margin: 0;
}

.review-drawer-body {
  padding: 14px 16px;
  overflow: auto;
  display: grid;
  gap: 10px;
}

.review-drawer-title {
  margin: 0;
  line-height: 1.4;
}

.review-drawer-image {
  width: 100%;
  max-height: 220px;
  object-fit: cover;
  border: 1px solid var(--line);
  border-radius: 10px;
}

.review-drawer-block {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px;
  background: var(--admin-soft);
}

.review-drawer-block strong {
  display: block;
  margin-bottom: 6px;
}

.review-drawer-block p {
  margin: 0 0 6px;
  color: var(--text-muted);
  word-break: break-word;
}

.review-drawer-block p:last-child {
  margin-bottom: 0;
}

.template-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.template-chip {
  padding: 7px 10px;
  border: 1px solid rgba(15, 118, 110, 0.24);
  border-radius: 999px;
  background: rgba(240, 253, 250, 0.86);
  color: var(--admin-accent);
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}

.template-chip:hover {
  background: var(--admin-success-bg);
}

.review-drawer-actions {
  border-top: 1px solid var(--line);
  padding: 12px 16px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.comment-context-drawer {
  width: min(720px, 94vw);
}

.current-comment-block {
  background: var(--admin-warning-bg);
  border-color: var(--admin-warning-line);
}

.context-comment-row {
  border-top: 1px solid var(--line);
  padding: 9px 0;
}

.context-comment-row:first-of-type {
  border-top: 0;
  padding-top: 0;
}

.context-comment-row span {
  color: var(--text-soft);
  font-size: 12px;
}

.context-comment-row p {
  margin: 4px 0 0;
  color: var(--admin-text);
}

.context-comment-row.active {
  border-radius: 10px;
  border: 1px solid var(--admin-warning-line);
  background: var(--admin-warning-bg);
  padding: 9px 10px;
}

.moderation-block,
.moderation-inline-panel {
  background: var(--admin-surface);
  border-color: var(--admin-warning-line);
}

.moderation-points {
  display: grid;
  gap: 6px;
}

.moderation-points ul {
  margin: 0;
  padding-left: 18px;
}

.post-admin-card {
  display: grid;
  gap: 8px;
}

.moderation-inline-panel {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  padding: 12px;
}

.moderation-inline-panel p {
  margin: 0 0 6px;
  color: var(--text-muted);
}

.moderation-inline-panel p:last-child {
  margin-bottom: 0;
}

.trend-table-wrap {
  display: grid;
  gap: 8px;
  overflow-x: auto;
}

.analytics-details {
  padding: 0;
  overflow: hidden;
}

.analytics-details summary {
  min-height: 44px;
  padding: 12px 14px;
  color: var(--admin-muted);
  cursor: pointer;
  font-size: 13px;
  font-weight: 800;
}

.analytics-details[open] summary { border-bottom: 1px solid var(--line); }
.analytics-details .trend-table-wrap { padding: 10px 14px 14px; }

.simple-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.simple-table th,
.simple-table td {
  border: 1px solid var(--line);
  padding: 6px 8px;
  text-align: left;
}

.simple-table thead th {
  background: var(--admin-soft);
}

.overview-list {
  display: grid;
  gap: 8px;
}

.overview-list p {
  margin: 0;
  display: flex;
  justify-content: space-between;
  border-bottom: 1px solid var(--line);
  padding-bottom: 8px;
}

.overview-list p:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.overview-list span {
  color: var(--text-soft);
}

.content-list {
  display: grid;
  gap: 10px;
}

.comment-admin-panel {
  gap: 12px;
}

.post-admin-panel {
  gap: 12px;
}

.post-filter-grid {
  display: grid;
  grid-template-columns: minmax(240px, 1.5fr) repeat(3, minmax(140px, 1fr)) auto;
  gap: 10px;
  align-items: end;
}

.post-filter-grid label {
  display: grid;
  gap: 6px;
}

.post-batch-bar {
  border: 1px solid var(--admin-line);
  border-radius: 12px;
  background: var(--admin-soft);
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.post-review-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  padding: 14px;
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  gap: 12px;
  background: var(--admin-surface);
}

.post-review-main {
  min-width: 0;
  display: grid;
  gap: 7px;
}

.post-review-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.post-review-head strong {
  color: var(--admin-text);
  font-size: 16px;
}

.post-meta,
.post-preview {
  margin: 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.6;
  word-break: break-word;
}

.post-preview {
  color: var(--admin-text);
  font-size: 14px;
}

.post-card-actions {
  justify-content: flex-end;
}

.post-risk-chip {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  font-size: 12px;
  line-height: 1.2;
}

.post-risk-chip.risk-unknown {
  background: var(--admin-soft);
  color: var(--text-soft);
}

.post-risk-chip.risk-low {
  background: var(--admin-success-bg);
  border-color: var(--admin-success-line);
  color: var(--admin-success);
}

.post-risk-chip.risk-medium {
  background: var(--admin-warning-bg);
  border-color: var(--admin-warning-line);
  color: var(--admin-warning);
}

.post-risk-chip.risk-high {
  background: var(--admin-danger-bg);
  border-color: var(--admin-danger-line);
  color: var(--admin-danger);
}

.post-risk-panel {
  grid-column: 2 / -1;
}

.post-detail-drawer {
  width: min(760px, 94vw);
}

.post-image-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.post-image-grid img {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: 10px;
  border: 1px solid var(--line);
}

.comment-filter-grid {
  display: grid;
  grid-template-columns: minmax(220px, 1.4fr) repeat(4, minmax(130px, 1fr)) auto;
  gap: 10px;
  align-items: end;
}

.comment-filter-grid label {
  display: grid;
  gap: 6px;
}

.comment-filter-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.comment-batch-bar {
  border: 1px solid var(--admin-line);
  border-radius: 12px;
  background: var(--admin-soft);
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.comment-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  padding: 14px;
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  gap: 12px;
  background: var(--admin-surface);
}

.comment-card-main {
  min-width: 0;
  display: grid;
  gap: 7px;
}

.comment-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.comment-card-head strong {
  color: var(--admin-text);
}

.comment-meta,
.comment-parent,
.comment-content {
  margin: 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.6;
  word-break: break-word;
}

.comment-parent {
  border-left: 3px solid var(--admin-line);
  padding: 6px 9px;
  background: var(--admin-soft);
  border-radius: 8px;
}

.comment-content {
  color: var(--admin-text);
  font-size: 14px;
}

.comment-card-actions {
  justify-content: flex-end;
}

.empty-state {
  padding: 16px;
  border: 1px dashed var(--line);
  border-radius: var(--radius-md);
  text-align: center;
}

.data-row {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  padding: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  background: var(--admin-surface);
}

.data-row p {
  margin: 5px 0 0;
  color: var(--text-muted);
  font-size: 13px;
}

.status-chip {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface-muted);
  color: var(--text-soft);
  font-size: 12px;
}

.row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.content-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(280px, 1fr));
  gap: 12px;
}

.content-tab-panel {
  display: grid;
  gap: 12px;
}

.form-card {
  display: grid;
  gap: 8px;
}

.form-card h3 {
  margin: 0;
}

.field-caption {
  font-size: 13px;
  color: var(--text-soft);
  margin-top: 2px;
}

.required {
  color: var(--admin-danger);
  margin-left: 2px;
}

.field-tip {
  margin: -2px 0 2px;
  font-size: 12px;
  color: var(--text-muted);
}

.field-error {
  margin: -2px 0 2px;
  font-size: 12px;
  color: var(--admin-danger);
}

.input-error {
  border-color: var(--admin-danger);
  box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.12);
}

.mini-row {
  border-top: 1px solid var(--line);
  padding-top: 8px;
  margin-top: 8px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.mini-row p {
  margin: 5px 0 0;
  color: var(--text-muted);
  font-size: 13px;
}

.news-row-main {
  flex: 1;
  min-width: 0;
}

.news-review-row {
  align-items: flex-start;
}

.news-row-check {
  width: 28px;
  min-height: 36px;
  display: grid;
  place-items: center;
  flex: 0 0 28px;
}

.news-approve-btn {
  border-color: var(--admin-success-line);
  background: var(--admin-success-bg);
  color: var(--admin-success);
}

.news-sync-floating {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 80;
  width: min(360px, calc(100vw - 32px));
  border: 1px solid var(--admin-success-line);
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.97);
  box-shadow: 0 20px 60px rgba(15, 23, 42, 0.16);
  padding: 16px 16px 14px;
  display: grid;
  gap: 10px;
}

.news-sync-floating-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.news-sync-floating-head strong {
  color: var(--admin-text);
  font-size: 15px;
}

.news-sync-floating-head span {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--admin-success-bg);
  border: 1px solid var(--admin-success-line);
  color: var(--admin-success);
  font-size: 12px;
}

.news-sync-floating p {
  margin: 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.7;
}

.news-sync-floating-steps {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.news-sync-floating-steps span {
  display: inline-flex;
  align-items: center;
  padding: 6px 10px;
  border-radius: 999px;
  background: var(--admin-soft);
  border: 1px solid var(--line);
  color: var(--admin-muted);
  font-size: 12px;
}

.news-sync-float-enter-active,
.news-sync-float-leave-active {
  transition: opacity 0.22s ease, transform 0.22s var(--motion-ease);
}

.news-sync-float-enter-from,
.news-sync-float-leave-to {
  opacity: 0;
  transform: translateY(12px);
}

.news-row-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.news-audit-overview {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 12px;
}

.news-audit-chip {
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--admin-surface);
  padding: 12px 14px;
  display: grid;
  gap: 4px;
  text-align: left;
  cursor: pointer;
}

.news-audit-chip strong {
  font-size: 22px;
  line-height: 1;
  color: var(--admin-text);
}

.news-audit-chip span {
  font-size: 13px;
  color: var(--text-muted);
}

.news-audit-chip.active {
  border-color: var(--admin-text);
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
}

.news-audit-chip.pending {
  background: var(--admin-warning-bg);
  border-color: var(--admin-warning-line);
}

.news-audit-chip.approved {
  background: var(--admin-success-bg);
  border-color: var(--admin-success-line);
}

.news-audit-chip.rejected {
  background: var(--admin-danger-bg);
  border-color: var(--admin-danger-line);
}

.news-audit-filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 12px;
  margin-bottom: 12px;
}

.report-filter-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
  gap: 10px;
  margin-bottom: 12px;
}

.report-filter-row select,
.report-filter-row button {
  min-height: 40px;
}

.news-batch-bar {
  border: 1px solid var(--admin-line);
  border-radius: 12px;
  background: var(--admin-soft);
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 4px;
}

.news-batch-select,
.news-batch-actions,
.news-check-control {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.news-check-control {
  min-height: 34px;
  color: var(--text-soft);
  font-size: 13px;
}

.news-check-control input,
.news-row-check input {
  width: 16px;
  height: 16px;
  accent-color: var(--admin-text);
}

.compact-btn {
  min-height: 34px;
  padding: 7px 12px;
}

.news-status-select {
  min-width: 140px;
}

.news-status-badge,
.news-status-inline {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  font-size: 12px;
  line-height: 1.2;
}

.news-status-badge.is-pending,
.news-status-inline.is-pending {
  background: var(--admin-warning-bg);
  border-color: var(--admin-warning-line);
  color: var(--admin-warning);
}

.news-status-badge.is-approved,
.news-status-inline.is-approved {
  background: var(--admin-success-bg);
  border-color: var(--admin-success-line);
  color: var(--admin-success);
}

.news-status-badge.is-rejected,
.news-status-inline.is-rejected {
  background: var(--admin-danger-bg);
  border-color: var(--admin-danger-line);
  color: var(--admin-danger);
}

.news-detail-mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.42);
  z-index: 50;
  display: grid;
  place-items: center;
  padding: 20px;
}

.news-detail-modal {
  width: min(1080px, 100%);
  max-height: 88vh;
  overflow: auto;
  background: var(--admin-surface);
  border: 1px solid var(--line);
  border-radius: 18px;
  box-shadow: 0 24px 80px rgba(15, 23, 42, 0.18);
  display: grid;
  gap: 0;
}

.news-detail-head {
  padding: 18px 20px 14px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.news-detail-head-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.news-detail-head h3,
.news-edit-card h4 {
  margin: 0;
}

.news-detail-head p {
  margin: 6px 0 0;
  color: var(--text-muted);
  font-size: 13px;
}

.news-detail-body {
  padding: 18px 20px 20px;
  display: grid;
  gap: 14px;
}

.news-compare-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.news-compare-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--admin-soft);
  padding: 14px;
  display: grid;
  gap: 10px;
}

.news-compare-card.ai-card {
  background: var(--admin-soft);
  border-color: var(--admin-warning-line);
}

.news-ai-refresh-btn {
  border-color: var(--admin-warning-line);
  background: var(--admin-warning-bg);
  color: var(--admin-warning);
}

.news-sync-btn {
  border-color: var(--admin-success-line);
  background: var(--admin-success-bg);
  color: var(--admin-success);
}

.news-sync-summary {
  border: 1px solid var(--admin-success-line);
  background: var(--admin-success-bg);
  border-radius: 12px;
  padding: 10px 12px;
  color: var(--admin-success);
}

.news-sync-summary p {
  margin: 6px 0 0;
  color: var(--admin-success);
  font-size: 13px;
}

.news-sync-source-list {
  margin-top: 10px;
  display: grid;
  gap: 6px;
}

.news-sync-source-item {
  margin: 0;
  color: var(--admin-success);
  line-height: 1.6;
}

.news-ai-refresh-btn:disabled {
  opacity: 0.68;
}

.news-card-label {
  display: inline-flex;
  width: fit-content;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--admin-surface);
  border: 1px solid var(--line);
  font-size: 12px;
  color: var(--text-soft);
}

.news-compare-card p,
.news-block {
  margin: 0;
  display: grid;
  gap: 6px;
}

.news-inline-tip {
  padding: 8px 10px;
  border: 1px dashed var(--admin-warning-line);
  border-radius: 10px;
  background: rgba(255, 248, 223, 0.72);
  color: var(--admin-warning);
  font-size: 12px;
  line-height: 1.6;
}

.news-compare-card span,
.news-block span {
  font-size: 12px;
  color: var(--text-soft);
}

.news-block pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
  color: var(--text-muted);
  max-height: 260px;
  overflow: auto;
}

.news-edit-card {
  background: var(--admin-surface);
}

.news-detail-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.banner-file-input {
  display: none;
}

.banner-thumb {
  width: 84px;
  height: 54px;
  border-radius: 8px;
  border: 1px solid var(--line);
  object-fit: cover;
}

.banner-meta {
  flex: 1;
}

.pagination-bar {
  margin-top: 8px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.pagination-bar.compact {
  margin-top: 10px;
}

.bulletin-tools {
  margin-bottom: 8px;
}

.bulletin-tools select {
  width: 200px;
}

.bulletin-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}

.stat-chip {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  color: var(--admin-muted);
  background: var(--admin-soft);
}

@media (max-width: 1120px) {
  .admin-layout {
    grid-template-columns: 1fr;
  }

  .left-nav {
    position: static;
    min-height: auto;
  }

  .nav-group {
    padding: 8px 0;
  }

  .panel-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .admin-head-actions {
    width: 100%;
    align-items: stretch;
    flex-direction: column;
  }

  .quick-admin-actions {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .stat-grid {
    grid-template-columns: repeat(2, minmax(120px, 1fr));
  }

  .viz-grid {
    grid-template-columns: 1fr;
  }

  .analytics-grid {
    grid-template-columns: 1fr;
  }

  .review-kpi-grid {
    grid-template-columns: repeat(2, minmax(120px, 1fr));
  }

  .review-filter-bar {
    grid-template-columns: 1fr 1fr;
  }

  .post-filter-grid {
    grid-template-columns: 1fr;
  }

  .post-batch-bar {
    align-items: flex-start;
    flex-direction: column;
  }

  .post-review-card {
    grid-template-columns: 28px minmax(0, 1fr);
  }

  .post-card-actions {
    grid-column: 2;
    justify-content: flex-start;
  }

  .post-risk-panel {
    grid-column: 2;
  }

  .post-image-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .comment-filter-grid {
    grid-template-columns: 1fr;
  }

  .comment-card {
    grid-template-columns: 28px minmax(0, 1fr);
  }

  .comment-card-actions {
    grid-column: 2;
    justify-content: flex-start;
  }

  .review-batch-bar {
    align-items: flex-start;
  }

  .review-facts {
    grid-template-columns: 1fr;
  }

  .review-drawer-mask {
    align-items: flex-end;
  }

  .review-drawer {
    width: 100vw;
    height: min(88vh, 100vh);
    border-left: 0;
    border-top: 1px solid var(--line);
    border-top-left-radius: 12px;
    border-top-right-radius: 12px;
  }

  .content-grid {
    grid-template-columns: 1fr;
  }

  .news-compare-grid {
    grid-template-columns: 1fr;
  }

  .news-sync-floating {
    right: 12px;
    left: 12px;
    bottom: 12px;
    width: auto;
  }

  .news-batch-bar {
    align-items: flex-start;
    flex-direction: column;
  }

  .news-batch-actions {
    width: 100%;
  }

  .news-review-row {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
  }

  .news-review-row .row-actions {
    grid-column: 2;
  }

  .pagination-bar {
    flex-direction: column;
    align-items: flex-start;
  }
}

@media (max-width: 980px) {
  .left-nav {
    width: 100%;
    min-width: 0;
    display: flex;
    align-items: stretch;
    gap: 8px;
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    scrollbar-width: thin;
  }

  .brand-block {
    flex: 0 0 170px;
    margin: 0;
    padding: 6px 12px 6px 2px;
    border-right: 1px solid var(--line);
    border-bottom: 0;
  }

  .nav-group {
    flex: 0 0 auto;
    display: flex;
    gap: 6px;
    padding: 0 8px 0 0;
    border: 0;
  }

  .nav-group-head { display: none; }
  .nav-btn { width: auto; min-width: 48px; min-height: 44px; margin: 0; }
  .nav-btn-text small,
  .nav-btn:hover .nav-btn-text small,
  .nav-btn.active .nav-btn-text small { display: none; }
}

@media (max-width: 680px) {
  .brand-block { display: none; }
  .left-nav { padding: 9px; }
  .nav-btn { justify-content: flex-start; padding: 8px 10px; white-space: nowrap; }
  .nav-btn-text { display: grid; }
  .nav-btn-text strong { font-size: 13px; }
  .nav-badge { min-width: 19px; height: 19px; padding: 0 5px; font-size: 10px; }

  .quick-admin-actions {
    grid-template-columns: 1fr;
  }

  .module-section-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .nav-group-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 2px;
  }

  .nav-group-head span,
  .nav-btn-text small,
  .quick-admin-btn small {
    white-space: normal;
  }
}
</style>
