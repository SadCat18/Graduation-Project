<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import GearUpdateHistory from '../components/GearUpdateHistory.vue'
import EquipmentFavorites from '../components/EquipmentFavorites.vue'
import AppIcon from '../components/AppIcon.vue'
import GrowthCenterPanel from '../components/growth/GrowthCenterPanel.vue'
import { api } from '../api'
import { ACTIVITY_STATUS, ACTIVITY_STATUS_LABEL, SIGN_STATUS_LABEL, normalizeActivityStatus } from '../constants/activity'
import { clearAuth, getRole, getToken, getAuthChangedEventName } from '../utils/auth'
import { prepareAppleAvatar } from '../utils/avatarFile'
import { normalizeMediaUrl } from '../utils/url'
import { postFromProfile } from '../utils/communityNavigation.mjs'

const profile = reactive({
  username: '',
  avatar: '',
  gender: '',
  skateStyle: '',
  phone: '',
  bio: '',
  exp: 0,
  level: 1,
  nextLevelNeedExp: 100,
  remainToNextLevel: 100
})

const passwordForm = reactive({ oldPassword: '', newPassword: '' })
const videoForm = reactive({ title: '', cover: '', url: '', intro: '', creatorSeries: '', trickTags: '' })

const dashboard = ref({})
const overviewLoading = ref(true)
const overviewErrors = ref([])
const avatarPlaceholder = '/fallback/avatar.svg'
const profileTabs = [
  ['overview', '概览'], ['content', '我的内容'], ['activities', '活动中心'],
  ['community', '社区关系'], ['growth', '成长中心'], ['notifications', '通知中心'],
  ['creation', '创作中心'], ['settings', '账号设置']
]
const primaryProfileTabs = profileTabs.slice(0, 3)
const secondaryProfileTabs = profileTabs.slice(3)
const profileSectionsOpen = ref(false)
const profileSectionsToggle = ref(null)
const videos = ref([])
const signedActivities = ref([])
const role = getRole()
const owner = getToken()
let disposed = false
let profileRequest = 0
let uploadedAvatar = ''
const savedProfile = ref(null)
const adminName = ref('')
const adminError = ref('')
const currentOwner = () => !disposed && owner && owner === getToken() && role === getRole()

function checkOwner() {
  if (currentOwner()) return
  disposed = true
  clearSelectedAvatar()
  if (getToken()) router.replace('/')
}
const route = useRoute()
const adminAccount = route.path === '/admin/account' && role === 'ADMIN'
const router = useRouter()
const PROFILE_TAB_KEYS = new Set(profileTabs.map(([key]) => key))
const CONTENT_TAB_KEYS = new Set(['posts', 'collections', 'watchLater', 'activities', 'equipment'])
const SUPPORTED_AVATAR_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp']
const avatarTypes = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp' }

const avatarFileInputRef = ref(null)
const ipad = /iPad/.test(navigator.userAgent) ||
  ((navigator.platform === 'MacIntel' || /Macintosh/.test(navigator.userAgent)) && navigator.maxTouchPoints > 1)
const avatarPicker = ref(null)
const processingAvatar = ref(false)
let avatarSelection = 0
const selectedAvatarFile = ref(null)

const savingProfile = ref(false)
const savingPassword = ref(false)

const videoFileInputRef = ref(null)
const coverFileInputRef = ref(null)
const selectedVideoFile = ref(null)
const selectedCoverFile = ref(null)
const videoUploading = ref(false)

const myContentLoading = ref(false)
const profileTab = ref(PROFILE_TAB_KEYS.has(String(route.query.tab || '')) ? String(route.query.tab) : 'overview')
const activeSecondaryLabel = computed(() => secondaryProfileTabs.find(([key]) => key === profileTab.value)?.[1])
const profileTabHost = ref(null)
const profileTabSwitching = ref(false)
const profileTabEntering = ref(false)
const contentTab = ref(CONTENT_TAB_KEYS.has(route.query.view) ? route.query.view : 'posts')
const myPosts = ref([])
const myCollections = ref([])
const myWatchLater = ref([])
const myActivities = ref([])
const currentUserId = ref(null)
const notifications = ref([])
const notificationLoading = ref(false)
const notificationError = ref('')
const notificationStatus = ref('')
const markingAllRead = ref(false)
const unreadNotificationCount = computed(() => typeof dashboard.value.unreadMsgCount === 'number' ? dashboard.value.unreadMsgCount : null)
const notificationQueryActive = computed(() => readFilter.value !== 'all' || typeFilter.value !== 'ALL')
const hasProfileChanges = computed(() => savedProfile.value && ['gender', 'skateStyle', 'phone', 'bio']
  .some(field => String(profile[field] || '') !== String(savedProfile.value[field] || '')))
const hasVideoDraft = computed(() => Object.values(videoForm).some(value => String(value).trim()) || !!selectedVideoFile.value || !!selectedCoverFile.value)
let notificationSequence = 0
const communityLoading = ref(false)
const followersList = ref([])
const followingList = ref([])
const readFilter = ref('all')
const typeFilter = ref('ALL')
const MAX_OVERVIEW_SIGNED = 3
const MAX_OVERVIEW_NOTIFICATIONS = 3
const MAX_OVERVIEW_SAVED = 3
const activityCenterTab = ref('ALL')
const PROFILE_TAB_TRANSITION_MS = 280
let profileTabTransitionTimer = null
let profileTabAnimationFrame = null
let profileTabTransitionSequence = 0

const overviewSignedActivities = computed(() => (signedActivities.value || []).slice(0, MAX_OVERVIEW_SIGNED))
const overviewNotifications = computed(() => (notifications.value || []).slice(0, MAX_OVERVIEW_NOTIFICATIONS))
const overviewSavedItems = computed(() => {
  const collections = (myCollections.value || []).map((item) => ({
    ...item,
    sourceType: '收藏',
    sourceTime: item.collectTime || ''
  }))
  const watchLater = (myWatchLater.value || []).map((item) => ({
    ...item,
    sourceType: '稍后再看',
    sourceTime: item.watchLaterTime || ''
  }))
  return [...collections, ...watchLater]
    .sort((a, b) => String(b.sourceTime || '').localeCompare(String(a.sourceTime || '')))
    .slice(0, MAX_OVERVIEW_SAVED)
})
const activityCenterFilters = [
  { key: 'ALL', label: '全部' },
  { key: 'PENDING', label: '待审核' },
  { key: 'APPROVED', label: '已报名' },
  { key: 'CHECKED_IN', label: '已签到' },
  { key: 'ENDED', label: '已结束' },
  { key: 'REVIEWABLE', label: '可评价场地' }
]
const filteredSignedActivities = computed(() => {
  const list = signedActivities.value || []
  if (activityCenterTab.value === 'ALL') return list
  return list.filter((item) => {
    const activityStatus = normalizeActivityStatus(item.activityStatus ?? item.status)
    const approved = item.signStatus === '1'
    const checkedIn = item.isCheckin === '1'
    const ended = activityStatus === ACTIVITY_STATUS.ENDED
    const reviewable = ended && !!item.placeId

    if (activityCenterTab.value === 'PENDING') return item.signStatus === '0'
    if (activityCenterTab.value === 'APPROVED') return approved && !checkedIn && !ended
    if (activityCenterTab.value === 'CHECKED_IN') return checkedIn
    if (activityCenterTab.value === 'ENDED') return ended
    if (activityCenterTab.value === 'REVIEWABLE') return reviewable
    return true
  })
})
const myTeachingVideos = computed(() => {
  const list = videos.value || []
  return list.filter((item) => {
    const ownerId = item?.userId ?? item?.creatorId ?? item?.authorId ?? item?.publisherId ?? item?.uploadUserId
    if (currentUserId.value != null && ownerId != null) {
      return Number(ownerId) === Number(currentUserId.value)
    }
    const ownerName = item?.username ?? item?.creatorName ?? item?.authorName ?? item?.publisherName ?? item?.nickname
    if (profile.username && ownerName) {
      return String(ownerName) === String(profile.username)
    }
    return true
  })
})

function sanitizePhone(value) {
  const phone = String(value || '').trim()
  return /^1\d{10}$/.test(phone) ? phone : ''
}

function normalizeGender(value) {
  return ['男', '女', '0', '1', '2'].includes(String(value)) ? String(value) : ''
}

function fileExtension(file) {
  const name = String(file?.name || '')
  const dotIndex = name.lastIndexOf('.')
  return dotIndex >= 0 ? name.slice(dotIndex).toLowerCase() : ''
}

function isSupportedAvatarImage(file) {
  const ext = fileExtension(file)
  const type = String(file?.type || '').toLowerCase()
  if (!SUPPORTED_AVATAR_IMAGE_EXTENSIONS.includes(ext)) return false
  return !type || type === avatarTypes[ext] || (ext === '.bmp' && type === 'image/x-ms-bmp')
}

function handleAvatarError(event) {
  const image = event.currentTarget
  if (image.getAttribute('src') !== avatarPlaceholder) image.src = avatarPlaceholder
}

function applyAdminProfile(data) {
  if (!data?.account) throw new Error('未能获取管理员资料')
  profile.username = data.account
  adminName.value = data.realName || ''
  profile.phone = data.phone || ''
  profile.avatar = data.avatar || ''
  savedProfile.value = { avatar: data.avatar || null, phone: data.phone ?? null, realName: data.realName ?? null }
}

async function loadAdminProfile() {
  if (!currentOwner() || !adminAccount) return
  overviewLoading.value = true
  adminError.value = ''
  try {
    const data = await api.adminProfile()
    if (currentOwner()) applyAdminProfile(data)
  } catch {
    if (currentOwner()) adminError.value = '个人资料加载失败'
  } finally {
    overviewLoading.value = false
  }
}

async function loadProfile() {
  if (!currentOwner() || savingProfile.value || processingAvatar.value) return
  const request = ++profileRequest
  const user = await api.profile()
  if (!currentOwner() || request !== profileRequest) return
  savedProfile.value = {
    avatar: user.avatar || null, gender: normalizeGender(user.gender) || null,
    skateStyle: user.skateStyle ?? null, phone: user.phone ?? null, bio: user.bio ?? null
  }
  currentUserId.value = user?.userId ?? null
  profile.username = user?.username || ''
  profile.avatar = normalizeMediaUrl(user?.avatar)
  profile.gender = normalizeGender(user?.gender)
  profile.skateStyle = user?.skateStyle || ''
  profile.phone = sanitizePhone(user?.phone)
  profile.bio = user?.bio || ''
  profile.exp = Number(user?.exp || 0)
  profile.level = Number(user?.level || 1)
  profile.nextLevelNeedExp = Number(user?.nextLevelNeedExp ?? 100)
  profile.remainToNextLevel = Number(user?.remainToNextLevel ?? 100)
}

async function loadOthers() {
  const [board, videoList, signedList] = await Promise.allSettled([
    api.dashboard(),
    api.videos(),
    api.mySignedActivities()
  ])
  if (board.status === 'fulfilled') dashboard.value = board.value || {}
  if (videoList.status === 'fulfilled') videos.value = videoList.value || []
  if (signedList.status === 'fulfilled') signedActivities.value = signedList.value || []
  if (board.status === 'rejected' || signedList.status === 'rejected') throw new Error('活动或统计暂未加载成功')
}

async function loadNotifications() {
  const sequence = ++notificationSequence
  notificationLoading.value = true
  notificationError.value = ''
  try {
    const list = await api.notifications({ readStatus: readFilter.value, msgType: typeFilter.value })
    if (sequence === notificationSequence && !disposed) notifications.value = list || []
  } catch (e) {
    if (sequence === notificationSequence && !disposed) notificationError.value = e?.message || '通知暂未加载成功。'
    throw e
  } finally {
    if (sequence === notificationSequence && !disposed) notificationLoading.value = false
  }
}

async function loadMyContent() {
  myContentLoading.value = true
  try {
    const data = await api.myContent()
    myPosts.value = data?.myPosts || []
    myCollections.value = data?.myCollections || []
    myWatchLater.value = data?.myWatchLater || []
    myActivities.value = data?.myActivities || []
    try {
      myActivities.value = await api.myPublishedActivities()
    } catch (_) {}
  } finally {
    myContentLoading.value = false
  }
}

async function removeCollection(postId) {
  await api.collectPost(postId)
  await loadMyContent()
}

async function removeWatchLater(postId) {
  await api.watchLaterPost(postId)
  await loadMyContent()
}

async function removeMyPost(postId) {
  try {
    await api.deletePost(postId)
    await loadMyContent()
    await loadOthers()
    alert('帖子已删除')
  } catch (e) {
    alert(e?.message || '删除失败，请稍后重试')
  }
}

async function saveProfile() {
  if (!currentOwner() || !savedProfile.value || savingProfile.value || processingAvatar.value) return
  const phone = String(profile.phone || '').trim()
  if (phone && !/^1\d{10}$/.test(phone)) {
    alert('手机号格式不正确，请输入 11 位手机号')
    return
  }
  const original = savedProfile.value
  const admin = adminAccount
  const payload = admin ? {
    realName: adminName.value.trim() || null,
    phone: phone || null,
    avatar: original.avatar
  } : {
    avatar: original.avatar,
    gender: profile.gender || null,
    skateStyle: profile.skateStyle?.trim() || null,
    phone: phone === sanitizePhone(original.phone) ? original.phone : phone || null,
    bio: profile.bio?.trim() || null
  }
  ++profileRequest
  savingProfile.value = true
  try {
    if (admin) {
      const data = await api.updateAdminProfile(payload)
      if (!currentOwner()) return
      applyAdminProfile(data)
    } else {
      await api.updateProfile(payload)
      if (!currentOwner()) return
      savedProfile.value = payload
      profile.avatar = normalizeMediaUrl(payload.avatar)
    }
    alert('个人资料已保存')
  } catch (e) {
    if (currentOwner()) alert(e?.message || '保存失败，请稍后重试')
  } finally {
    savingProfile.value = false
  }
}

async function savePassword() {
  if (!currentOwner() || savingPassword.value) return
  if (!passwordForm.oldPassword || !passwordForm.newPassword) {
    alert('请填写旧密码和新密码')
    return
  }
  savingPassword.value = true
  try {
    if (adminAccount) await api.updateAdminPassword({ ...passwordForm })
    else await api.updatePassword({ ...passwordForm })
    if (!currentOwner()) return
    passwordForm.oldPassword = ''
    passwordForm.newPassword = ''
    if (adminAccount) {
      clearAuth()
      alert('密码已更新，请重新登录。')
      await router.replace({ path: '/login', query: { returnTo: '/admin/account' } })
    } else alert('密码已更新')
  } catch (e) {
    if (currentOwner()) alert(e?.message || '密码更新失败，请稍后重试')
  } finally {
    savingPassword.value = false
  }
}

async function markRead(id) {
  await api.readMessage(id)
  await Promise.all([loadOthers(), loadNotifications()])
}

async function markAllRead() {
  const before = unreadNotificationCount.value
  if (!before || markingAllRead.value) return
  markingAllRead.value = true
  notificationStatus.value = ''
  let submitted = false
  try {
    await api.readAllMessages()
    submitted = true
    await Promise.all([loadOthers(), loadNotifications()])
    const confirmed = unreadNotificationCount.value
    notificationStatus.value = confirmed === 0
      ? `全部未读通知已标记为已读（操作前有 ${before} 条）。`
      : `已处理全部未读；目前还有 ${confirmed ?? '未知数量的'} 条未读通知。`
  } catch (e) {
    notificationStatus.value = submitted
      ? '已请求标为已读，通知列表刷新失败，请重试加载。'
      : (e?.message || '未能标为已读，请重试。')
  } finally {
    markingAllRead.value = false
  }
}

function triggerAvatarSelect() {
  if (ipad) avatarPicker.value.showModal()
  else avatarFileInputRef.value?.click()
}

function clearSelectedAvatar() {
  ++avatarSelection
  processingAvatar.value = false
  uploadedAvatar = ''
  selectedAvatarFile.value = null
  if (avatarFileInputRef.value) avatarFileInputRef.value.value = ''
}

async function onSelectAvatar(event) {
  const input = event.target
  let file = input.files?.[0]
  if (!file || !currentOwner() || !savedProfile.value || savingProfile.value || processingAvatar.value) return
  input.value = ''
  if (avatarPicker.value?.open) avatarPicker.value.close()
  const selection = ++avatarSelection
  processingAvatar.value = true
  try {
    if (file.size > 10 * 1024 * 1024) {
      alert('头像图片不能超过 10 MiB')
      return
    }
    file = await prepareAppleAvatar(file, fileExtension(file), ipad, avatarTypes)
    if (!currentOwner() || selection !== avatarSelection) return
    if (!file.size || file.size > 10 * 1024 * 1024 || !isSupportedAvatarImage(file)) {
      alert('头像仅支持 JPG、PNG、GIF、WebP、BMP 图片，请改选 JPEG 或 PNG')
      return
    }
    clearSelectedAvatar()
    selectedAvatarFile.value = file.type ? file : new File([file], file.name, {
      type: avatarTypes[fileExtension(file)], lastModified: file.lastModified
    })
    await saveAvatar()
  } catch {
    if (currentOwner() && selection === avatarSelection) {
      alert(ipad ? '无法读取照片，请改选 JPEG、PNG 或使用“从文件选”' : '无法读取照片，请改选 JPEG 或 PNG')
    }
  } finally {
    if (selection === avatarSelection) processingAvatar.value = false
  }
}

async function saveAvatar() {
  if (!currentOwner() || !selectedAvatarFile.value || savingProfile.value || processingAvatar.value) return
  ++profileRequest
  processingAvatar.value = true
  try {
    const avatar = uploadedAvatar || await api.uploadPostImage(selectedAvatarFile.value)
    if (!currentOwner()) return
    const admin = adminAccount
    if (typeof avatar !== 'string' || !avatar.trim() ||
        (admin && !/^\/upload\/images\/\d{8}\/[a-f0-9]{32}\.(jpg|jpeg|png|gif|webp|bmp)$/.test(avatar))) {
      throw new Error('头像上传失败，请重试')
    }
    uploadedAvatar = avatar
    // Only the last confirmed fields belong in this PUT. Keep the live form untouched.
    const payload = { ...savedProfile.value, avatar }
    if (admin) await api.updateAdminProfile(payload)
    else await api.updateProfile(payload)
    if (!currentOwner()) return
    savedProfile.value.avatar = avatar
    profile.avatar = normalizeMediaUrl(avatar)
    clearSelectedAvatar()
    alert('头像已保存')
  } catch (error) {
    if (currentOwner()) alert(error?.message || '头像保存失败，请重试')
  } finally {
    processingAvatar.value = false
  }
}

function triggerVideoSelect() {
  videoFileInputRef.value?.click()
}

function triggerCoverSelect() {
  coverFileInputRef.value?.click()
}

function onSelectVideo(event) {
  const file = (event.target.files || [])[0]
  if (!file) return
  if (!file.type.startsWith('video/')) {
    alert('请选择视频文件')
    return
  }
  if (file.size > 300 * 1024 * 1024) {
    alert('视频大小不能超过 300MB')
    return
  }
  selectedVideoFile.value = file
  if (videoFileInputRef.value) videoFileInputRef.value.value = ''
}

function onSelectCover(event) {
  const file = (event.target.files || [])[0]
  if (!file) return
  if (!file.type.startsWith('image/')) {
    alert('请选择图片文件')
    return
  }
  if (file.size > 10 * 1024 * 1024) {
    alert('封面图片不能超过 10MB')
    return
  }
  selectedCoverFile.value = file
  if (coverFileInputRef.value) coverFileInputRef.value.value = ''
}

function clearVideoSelection() {
  selectedVideoFile.value = null
}

function clearCoverSelection() {
  selectedCoverFile.value = null
}

async function createVideo() {
  if (!videoForm.title.trim()) {
    alert('请填写视频标题')
    return
  }
  if (!selectedVideoFile.value && !videoForm.url.trim()) {
    alert('请上传本地视频文件或填写视频地址')
    return
  }

  videoUploading.value = true
  try {
    let finalVideoUrl = videoForm.url.trim()
    let finalCoverUrl = videoForm.cover.trim()

    if (selectedVideoFile.value) {
      finalVideoUrl = await api.uploadVideoFile(selectedVideoFile.value)
    }
    if (selectedCoverFile.value) {
      finalCoverUrl = await api.uploadPostImage(selectedCoverFile.value)
    }

    const created = await api.createVideo({
      title: videoForm.title.trim(),
      url: normalizeMediaUrl(finalVideoUrl),
      cover: normalizeMediaUrl(finalCoverUrl),
      intro: videoForm.intro.trim(),
      creatorSeries: videoForm.creatorSeries.trim(),
      trickTags: videoForm.trickTags.trim()
    })
    api.trackProductEvent({
      eventType: 'PUBLISH_VIDEO',
      targetType: 'VIDEO',
      targetId: created?.videoId,
      sourcePage: 'profile-video-upload'
    }).catch(() => {})

    videoForm.title = ''
    videoForm.url = ''
    videoForm.cover = ''
    videoForm.intro = ''
    videoForm.creatorSeries = ''
    videoForm.trickTags = ''
    selectedVideoFile.value = null
    selectedCoverFile.value = null
    await loadOthers()
    alert('视频提交成功')
  } catch (e) {
    alert(e?.message || '视频提交失败，请稍后重试')
  } finally {
    videoUploading.value = false
  }
}

function formatActivityTime(value) {
  if (!value) return '未设置'
  return String(value).replace('T', ' ')
}

function signedAddress(item) {
  return [item.city, item.district, item.place, item.address].filter(Boolean).join(' · ') || '未设置地点'
}

function signStatusLabel(item) {
  return SIGN_STATUS_LABEL[item.signStatus] || '未知'
}

function activityStatusLabel(item) {
  const status = normalizeActivityStatus(item.activityStatus ?? item.status)
  return ACTIVITY_STATUS_LABEL[status] || '未知'
}

async function checkinSignedActivity(item) {
  try {
    await api.checkinActivity(item.activityId)
    await loadOthers()
    alert('签到成功')
  } catch (e) {
    alert(e?.message || '签到失败，请稍后重试')
  }
}

async function cancelSignedActivity(item) {
  try {
    await api.cancelSignActivity(item.activityId)
    await loadOthers()
    alert('已退出该活动报名')
  } catch (e) {
    alert(e?.message || '退出失败，请稍后重试')
  }
}

function canCancelSignedActivity(item) {
  if (!(item.signStatus === '0' || item.signStatus === '1')) return false
  const activityStatus = normalizeActivityStatus(item.activityStatus ?? item.status)
  return activityStatus !== ACTIVITY_STATUS.CANCELED && activityStatus !== ACTIVITY_STATUS.ENDED
}

function formatDateTime(value) {
  if (!value) return '未设置'
  return String(value).replace('T', ' ')
}

function goPostDetail(postId) {
  const to = postFromProfile(postId, profileTab.value, contentTab.value)
  if (to) router.push(to)
}

function goVideoWatch(videoId) {
  if (!videoId) return
  router.push({
    path: `/videos/${videoId}`,
    query: { from: 'profile-videos' }
  })
}

function goActivitiesPage() {
  router.push('/activities')
}

function goPlaceReview(placeId) {
  if (!placeId) return
  router.push(`/places/${placeId}`)
}

function clearProfileTabTransition() {
  if (profileTabTransitionTimer) clearTimeout(profileTabTransitionTimer)
  if (profileTabAnimationFrame) cancelAnimationFrame(profileTabAnimationFrame)
  profileTabTransitionTimer = null
  profileTabAnimationFrame = null
  profileTabSwitching.value = false
  profileTabEntering.value = false

  const host = profileTabHost.value
  if (host) {
    host.style.height = ''
    host.style.overflow = ''
  }
}

async function loadCommunityUtilities() {
  if (!currentUserId.value) return
  communityLoading.value = true
  try {
    const [followers, following] = await Promise.all([
      api.followers(currentUserId.value),
      api.following(currentUserId.value)
    ])
    followersList.value = followers || []
    followingList.value = following || []
  } finally {
    communityLoading.value = false
  }
}

function goUserProfile(userId) {
  if (!userId) return
  router.push(`/users/${userId}`)
}

async function switchProfileTab(tab) {
  if (tab === profileTab.value) return

  const query = { ...route.query }
  if (tab === 'overview') delete query.tab
  else query.tab = tab
  if (tab === 'content') query.view = contentTab.value
  else delete query.view
  router.replace({ query, hash: '' })

  const sequence = ++profileTabTransitionSequence
  const host = profileTabHost.value
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (!host || reduceMotion) {
    clearProfileTabTransition()
    profileTab.value = tab
    return
  }

  const currentHeight = host.getBoundingClientRect().height
  clearProfileTabTransition()
  host.style.height = `${currentHeight}px`
  host.style.overflow = 'hidden'
  void host.offsetHeight

  profileTabSwitching.value = true
  profileTab.value = tab
  await nextTick()
  if (sequence !== profileTabTransitionSequence) return

  const nextView = host.firstElementChild
  const nextHeight = nextView?.getBoundingClientRect().height || currentHeight
  profileTabEntering.value = true
  await nextTick()
  if (sequence !== profileTabTransitionSequence) return

  profileTabAnimationFrame = requestAnimationFrame(() => {
    if (sequence !== profileTabTransitionSequence) return
    host.style.height = `${nextHeight}px`
    profileTabTransitionTimer = setTimeout(() => {
      if (sequence === profileTabTransitionSequence) clearProfileTabTransition()
    }, PROFILE_TAB_TRANSITION_MS)
  })
}

function closeProfileSections(restoreFocus = false) {
  if (!profileSectionsOpen.value) return
  profileSectionsOpen.value = false
  if (restoreFocus) profileSectionsToggle.value?.focus({ preventScroll: true })
}

function chooseProfileSection(tab) {
  closeProfileSections(true)
  return switchProfileTab(tab)
}

function switchToTab(tab) {
  switchProfileTab(tab)
}

function switchToContentTab(tab) {
  if (!CONTENT_TAB_KEYS.has(tab)) return
  contentTab.value = tab
  if (profileTab.value === 'content') {
    router.replace({ query: { ...route.query, tab: 'content', view: tab }, hash: '' })
  } else {
    switchProfileTab('content')
  }
}

async function loadProfileOverview() {
  overviewLoading.value = true
  const identity = loadProfile()
  const results = await Promise.allSettled([
    identity, loadOthers(), loadMyContent(), loadNotifications(),
    identity.then(loadCommunityUtilities, () => {})
  ])
  overviewErrors.value = ['个人资料', '活动或统计', '我的内容', '通知', '社区关系']
    .filter((_, i) => results[i].status === 'rejected')
  overviewLoading.value = false
}


async function applyNotificationFilter() {
  try { await loadNotifications() } catch (_) { /* visible via notificationError */ }
}

async function openNotification(item) {
  if (item.isRead === '0') {
    await markRead(item.msgId)
  }
  if (!item.jumpPath) return
  await router.push(item.jumpPath)
}

onMounted(async () => {
  window.addEventListener('storage', checkOwner)
  window.addEventListener(getAuthChangedEventName(), checkOwner)
  if (adminAccount) {
    await loadAdminProfile()
  } else {
    await loadProfileOverview()
    if (route.hash === '#profile-video-library') {
      await nextTick()
      document.getElementById('profile-video-library')?.scrollIntoView({ block: 'start' })
    }
  }
})

onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('storage', checkOwner)
  window.removeEventListener(getAuthChangedEventName(), checkOwner)
  profileTabTransitionSequence += 1
  clearProfileTabTransition()
  clearSelectedAvatar()
})
</script>

<template>
  <div :class="adminAccount ? 'admin-profile card' : 'page-grid profile-page'">
    <section v-if="!adminAccount" class="profile-workbench" aria-label="个人中心">
      <header class="card identity-card">
        <input ref="avatarFileInputRef" class="hidden-file-input" type="file" accept="image/*" @change="onSelectAvatar" />
        <button class="identity-avatar" type="button" aria-label="更换头像" :disabled="savingProfile || processingAvatar || !savedProfile"
          @click="triggerAvatarSelect">
          <img :src="profile.avatar || avatarPlaceholder" alt="" @error="handleAvatarError" />
          <span>{{ processingAvatar ? '处理中' : '更换' }}</span>
        </button>
        <div class="identity-main">
          <p class="identity-kicker">个人中心</p>
          <div class="identity-title">
            <h1>{{ profile.username || (overviewLoading ? '正在载入资料…' : '我的滑板主页') }}</h1>
            <p v-if="profile.skateStyle" class="profile-style">{{ profile.skateStyle }}</p>
          </div>
          <p v-if="profile.bio" class="identity-bio">{{ profile.bio }}</p>
          <button v-if="selectedAvatarFile && !processingAvatar" type="button" class="btn-soft" :disabled="savingProfile" @click="saveAvatar">重试头像上传</button>
        </div>
        <div class="identity-actions">
          <button class="btn-primary" type="button" @click="switchToTab('settings')">编辑资料</button>
          <RouterLink v-if="currentUserId" class="profile-quiet-link" :to="'/users/' + currentUserId">查看公开主页 <span aria-hidden="true">↗</span></RouterLink>
        </div>
        <div v-if="!overviewLoading && !overviewErrors.includes('个人资料')" class="identity-level" aria-label="滑板等级">
          <strong>Lv {{ profile.level }}</strong>
          <p>{{ profile.exp }} XP<span v-if="profile.remainToNextLevel > 0" class="remaining-xp"> · 距下一级 {{ profile.remainToNextLevel }} XP</span></p>
          <button class="profile-quiet-link" type="button" @click="switchToTab('growth')">查看成长记录 <span aria-hidden="true">↗</span></button>
        </div>
      </header>

      <nav class="main-tabs-wrap" aria-label="个人中心栏目" @keydown.esc.stop="closeProfileSections(true)">
        <div class="main-tabs primary-profile-tabs">
          <button v-for="[key, label] in primaryProfileTabs" :key="key" type="button" :class="{ active: profileTab === key }"
            :aria-pressed="profileTab === key" @click="chooseProfileSection(key)">{{ label }}</button>
          <button ref="profileSectionsToggle" class="profile-sections-toggle" type="button"
            :class="{ active: activeSecondaryLabel }" :aria-expanded="profileSectionsOpen"
            :aria-label="activeSecondaryLabel ? '更多栏目，当前' + activeSecondaryLabel : '更多栏目'"
            aria-controls="other-profile-sections" @click="profileSectionsOpen = !profileSectionsOpen">
            {{ activeSecondaryLabel || '更多栏目' }} <span aria-hidden="true">⌄</span>
          </button>
        </div>
        <div id="other-profile-sections" class="main-tabs secondary-profile-tabs" :class="{ 'is-open': profileSectionsOpen }">
          <button v-for="[key, label] in secondaryProfileTabs" :key="key" type="button" :class="{ active: profileTab === key }"
            :aria-pressed="profileTab === key" @click="chooseProfileSection(key)">{{ label }}</button>
        </div>
      </nav>

      <div v-if="overviewErrors.length" class="profile-load-notice" role="status">
        <span>{{ overviewErrors.join('、') }}暂时没加载成功。</span>
        <button class="btn-soft" type="button" :disabled="overviewLoading" @click="loadProfileOverview">重新加载</button>
      </div>

      <div
        ref="profileTabHost"
        class="profile-tab-host"
        :class="{ 'is-switching': profileTabSwitching, 'is-entering': profileTabEntering }"
      >
      <div v-if="profileTab === 'overview'" class="profile-tab-view tab-panel">
        <section class="profile-overview-top" aria-label="概览与快捷入口">
          <div class="overview-stat-grid">
            <button class="overview-stat-card" type="button" @click="switchToContentTab('posts')">
              <AppIcon name="posts" :size="19" /><span>我的帖子</span>
              <strong>{{ dashboard.postCount ?? '—' }}</strong>
            </button>
            <button class="overview-stat-card" type="button" @click="switchToTab('activities')">
              <AppIcon name="activity" :size="19" /><span>我的活动</span>
              <strong>{{ dashboard.activityCount ?? '—' }}</strong>
            </button>
            <button class="overview-stat-card" type="button" @click="switchToTab('notifications')">
              <AppIcon name="message" :size="19" /><span>未读通知</span>
              <strong>{{ dashboard.unreadMsgCount ?? '—' }}</strong>
            </button>
          </div>
          <div class="profile-shortcuts">
            <RouterLink to="/profile/board-plans"><AppIcon name="box" :size="17" />我的选板方案 <span aria-hidden="true">↗</span></RouterLink>
            <RouterLink to="/training-guidance"><AppIcon name="target" :size="17" />我的训练 <span aria-hidden="true">↗</span></RouterLink>
            <button type="button" @click="switchToContentTab('watchLater')"><AppIcon name="collect" :size="17" />稍后再看 <span aria-hidden="true">↗</span></button>
          </div>
        </section>

        <div class="overview-snapshot-grid">
          <div class="card">
            <div class="section-head section-head-inline">
              <h3>最近报名活动</h3>
              <button class="btn-soft" @click="switchToTab('activities')">查看全部</button>
            </div>
            <p v-if="overviewLoading" class="muted">正在加载活动…</p>
            <p v-else-if="overviewErrors.includes('活动或统计')" class="muted">活动暂未加载成功。</p>
            <div v-else-if="!overviewSignedActivities.length" class="empty-tip">还没报名活动。<RouterLink to="/activities">去看看同城活动 ↗</RouterLink></div>
            <div v-for="item in overviewSignedActivities" :key="`overview-sign-${item.signId || item.activityId}`" class="list-item compact-item">
              <div class="item-title-row">
                <strong>{{ item.title }}</strong>
                <span class="tag">{{ item.isCheckin === '1' ? '已签到' : '未签到' }}</span>
              </div>
              <p class="muted">{{ formatActivityTime(item.activityTime) }}</p>
            </div>
          </div>

          <div class="card">
            <div class="section-head section-head-inline">
              <h3>最近通知</h3>
              <button class="btn-soft" @click="switchToTab('notifications')">查看全部</button>
            </div>
            <p v-if="overviewLoading || notificationLoading" class="muted">正在加载通知…</p>
            <p v-else-if="overviewErrors.includes('通知')" class="muted">通知暂未加载成功。</p>
            <div v-else-if="!overviewNotifications.length" class="empty-tip">暂无通知。</div>
            <div v-for="m in overviewNotifications" :key="`overview-msg-${m.msgId}`" class="list-item compact-item">
              <div class="item-title-row">
                <strong>{{ m.msgTypeLabel }}</strong>
                <span class="tag">{{ m.isRead === '0' ? '未读' : '已读' }}</span>
              </div>
              <p class="overview-message">{{ m.content }}</p>
              <button v-if="m.jumpPath || m.isRead === '0'" class="profile-quiet-link" type="button" @click="openNotification(m)">{{ m.jumpPath ? '打开通知' : '标为已读' }}</button>
            </div>
          </div>

          <div class="card">
            <div class="section-head section-head-inline">
              <h3>最近收藏/稍后再看</h3>
              <button class="btn-soft" @click="switchToContentTab('collections')">查看全部</button>
            </div>
            <p v-if="overviewLoading || myContentLoading" class="muted">正在加载收藏…</p>
            <p v-else-if="overviewErrors.includes('我的内容')" class="muted">收藏暂未加载成功。</p>
            <div v-else-if="!overviewSavedItems.length" class="empty-tip">还没收藏帖子。<RouterLink to="/community">去逛社区 ↗</RouterLink></div>
            <div v-for="item in overviewSavedItems" :key="`overview-saved-${item.postId}-${item.sourceTime}`" class="list-item compact-item">
              <div class="item-title-row">
                <strong>{{ item.title }}</strong>
                <span class="tag">{{ item.sourceType }}</span>
              </div>
              <p class="muted">{{ formatDateTime(item.sourceTime) }}</p>
              <button class="btn-soft" @click="goPostDetail(item.postId)">查看帖子</button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="profileTab === 'content'" class="profile-tab-view tab-panel">
        <div class="card">
          <div class="section-head"><h3>我的内容</h3></div>
        <div class="tabs">
          <button :class="{ active: contentTab === 'posts' }" :aria-pressed="contentTab === 'posts'" @click="switchToContentTab('posts')">我的帖子</button>
          <button :class="{ active: contentTab === 'collections' }" :aria-pressed="contentTab === 'collections'" @click="switchToContentTab('collections')">我的收藏</button>
          <button :class="{ active: contentTab === 'watchLater' }" :aria-pressed="contentTab === 'watchLater'" @click="switchToContentTab('watchLater')">稍后再看</button>
          <button :class="{ active: contentTab === 'activities' }" :aria-pressed="contentTab === 'activities'" @click="switchToContentTab('activities')">我发布的活动</button>
          <button :class="{ active: contentTab === 'equipment' }" :aria-pressed="contentTab === 'equipment'" @click="switchToContentTab('equipment')">装备收藏</button>
        </div>

        <template v-if="contentTab === 'equipment'">
          <EquipmentFavorites />
          <GearUpdateHistory />
        </template>
        <p v-if="myContentLoading && contentTab !== 'equipment'" class="muted">加载中...</p>

        <template v-if="!myContentLoading && contentTab === 'posts'">
          <div v-if="!myPosts.length" class="empty-tip">你还没有发布帖子，去社区分享第一个内容吧。</div>
          <div v-for="item in myPosts" :key="item.postId" class="my-content-item">
            <div class="item-title-row">
              <strong>{{ item.title }}</strong>
              <span class="tag">{{ item.category || '未分类' }}</span>
            </div>
            <p class="muted">发布时间：{{ formatDateTime(item.createTime) }}</p>
            <p class="muted">点赞 {{ item.likeCount || 0 }} · 评论 {{ item.commentCount || 0 }} · 收藏 {{ item.collectCount || 0 }}</p>
            <div class="inline">
              <button class="btn-soft" @click="goPostDetail(item.postId)">查看帖子详情</button>
              <button class="btn-danger" @click="removeMyPost(item.postId)">删除帖子</button>
            </div>
          </div>
        </template>

        <template v-if="!myContentLoading && contentTab === 'collections'">
          <div v-if="!myCollections.length" class="empty-tip">你还没有收藏帖子，遇到喜欢的内容记得先收藏。</div>
          <div v-for="item in myCollections" :key="`${item.postId}-${item.collectTime}`" class="my-content-item">
            <div class="item-title-row">
              <strong>{{ item.title }}</strong>
              <span class="tag">{{ item.category || '未分类' }}</span>
            </div>
            <p class="muted">收藏时间：{{ formatDateTime(item.collectTime) }}</p>
            <p class="muted">点赞 {{ item.likeCount || 0 }} · 评论 {{ item.commentCount || 0 }} · 收藏 {{ item.collectCount || 0 }}</p>
            <div class="inline">
              <button class="btn-soft" @click="goPostDetail(item.postId)">查看帖子详情</button>
              <button class="btn-soft" @click="removeCollection(item.postId)">移除收藏</button>
            </div>
          </div>
        </template>

        <template v-if="!myContentLoading && contentTab === 'watchLater'">
          <div v-if="!myWatchLater.length" class="empty-tip">还没有加入稍后再看的帖子。</div>
          <div v-for="item in myWatchLater" :key="`${item.postId}-${item.watchLaterTime}`" class="my-content-item">
            <div class="item-title-row">
              <strong>{{ item.title }}</strong>
              <span class="tag">{{ item.category || '未分类' }}</span>
            </div>
            <p class="muted">加入时间：{{ formatDateTime(item.watchLaterTime) }}</p>
            <p class="muted">点赞 {{ item.likeCount || 0 }} · 评论 {{ item.commentCount || 0 }} · 收藏 {{ item.collectCount || 0 }}</p>
            <div class="inline">
              <button class="btn-soft" @click="goPostDetail(item.postId)">查看帖子详情</button>
              <button class="btn-soft" @click="removeWatchLater(item.postId)">移除</button>
            </div>
          </div>
        </template>

        <template v-if="!myContentLoading && contentTab === 'activities'">
          <div v-if="!myActivities.length" class="empty-tip">你还没有发布活动，去同城约板发起一次活动吧。</div>
          <div v-for="item in myActivities" :key="item.activityId" class="my-content-item">
            <div class="item-title-row">
              <strong>{{ item.title }}</strong>
              <span class="tag">{{ activityStatusLabel(item) }}</span>
            </div>
            <p class="muted">发布时间：{{ formatDateTime(item.createTime) }}</p>
            <p class="muted">活动时间：{{ formatDateTime(item.activityTime) }}</p>
            <p class="muted">报名人数：{{ item.signNum || 0 }} / {{ item.maxNum || '不限' }}</p>
            <p class="muted">活动地点：{{ signedAddress(item) }}</p>
            <div class="inline">
              <button class="btn-soft" @click="goActivitiesPage">查看活动详情</button>
              <button class="btn-soft" @click="goActivitiesPage">前往活动页管理</button>
            </div>
          </div>
        </template>
      </div>
      </div>

      <div v-if="profileTab === 'activities'" class="profile-tab-view tab-panel">
        <div class="card">
          <div class="section-head section-head-inline">
            <h3>活动中心 · 我已报名活动</h3>
            <button class="btn-soft" @click="goActivitiesPage">去同城约板</button>
          </div>
          <div class="activity-center-filters">
            <button
              v-for="filter in activityCenterFilters"
              :key="filter.key"
              :class="{ active: activityCenterTab === filter.key }"
              @click="activityCenterTab = filter.key"
            >
              {{ filter.label }}
            </button>
          </div>
          <div v-if="!signedActivities.length" class="empty-tip">暂未报名活动，去同城约板挑一个感兴趣的活动吧。</div>
          <div v-else-if="!filteredSignedActivities.length" class="empty-tip">当前筛选下暂无活动，试试切换其他状态。</div>
          <div v-for="item in filteredSignedActivities" :key="item.signId || item.activityId" class="signed-item">
            <div class="signed-top">
              <strong>{{ item.title }}</strong>
              <span class="tag">{{ item.isCheckin === '1' ? '已签到' : '未签到' }}</span>
            </div>
            <p class="muted">活动时间：{{ formatActivityTime(item.activityTime) }}</p>
            <p class="muted">活动地点：{{ signedAddress(item) }}</p>
            <p class="muted">活动状态：{{ activityStatusLabel(item) }}</p>
            <p class="muted">报名状态：{{ signStatusLabel(item) }}</p>
            <p class="muted">报名时间：{{ formatActivityTime(item.signTime) }}</p>
            <div class="inline">
              <button class="btn-primary" :disabled="item.isCheckin === '1' || item.signStatus !== '1'" @click="checkinSignedActivity(item)">
                {{ item.isCheckin === '1' ? '已签到' : '去签到' }}
              </button>
              <button class="btn-soft" :disabled="!canCancelSignedActivity(item)" @click="cancelSignedActivity(item)">
                退出报名
              </button>
              <button
                v-if="normalizeActivityStatus(item.activityStatus ?? item.status) === ACTIVITY_STATUS.ENDED && item.placeId"
                class="btn-soft"
                @click="goPlaceReview(item.placeId)"
              >
                评价场地
              </button>
            </div>
          </div>
        </div>
      </div>

      <GrowthCenterPanel
        v-if="profileTab === 'growth'"
        class="profile-tab-view"
        :profile="profile"
        @experience-changed="loadProfile"
      />

      <div v-if="profileTab === 'community'" class="profile-tab-view tab-panel">
        <div class="community-grid">
          <div class="card">
            <div class="section-head"><h3>我的关注</h3></div>
            <p v-if="communityLoading" class="muted">加载中...</p>
            <div v-if="!followingList.length" class="empty-tip">暂未关注其他用户。</div>
            <div v-for="user in followingList" :key="user.userId" class="relation-row">
              <div>
                <strong>{{ user.username }}</strong>
                <p class="muted">{{ user.skateStyle || '暂未填写滑板风格' }}</p>
              </div>
              <button class="btn-soft" @click="goUserProfile(user.userId)">查看主页</button>
            </div>
          </div>

          <div class="card">
            <div class="section-head"><h3>我的粉丝</h3></div>
            <p v-if="communityLoading" class="muted">加载中...</p>
            <div v-if="!followersList.length" class="empty-tip">暂时还没有粉丝。</div>
            <div v-for="user in followersList" :key="user.userId" class="relation-row">
              <div>
                <strong>{{ user.username }}</strong>
                <p class="muted">{{ user.skateStyle || '暂未填写滑板风格' }}</p>
              </div>
              <button class="btn-soft" @click="goUserProfile(user.userId)">查看主页</button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="profileTab === 'notifications'" class="profile-tab-view tab-panel">
        <div class="card">
          <div class="section-head section-head-inline">
            <h3>通知中心</h3>
            <span class="unread-badge">未读 {{ unreadNotificationCount ?? '—' }}</span>
          </div>
          <p class="muted">评论回复、关注、活动和其他通知都在这里。</p>
          <div class="notify-toolbar">
            <label>阅读状态<select v-model="readFilter" @change="applyNotificationFilter">
              <option value="all">全部</option>
              <option value="0">未读</option>
              <option value="1">已读</option>
            </select></label>
            <label>通知类型<select v-model="typeFilter" @change="applyNotificationFilter">
              <option value="ALL">全部类型</option>
              <option value="COMMENT">评论</option>
              <option value="LIKE">点赞</option>
              <option value="ACTIVITY">活动</option>
              <option value="FOLLOW">关注</option>
              <option value="SYSTEM">系统</option>
            </select></label>
            <button class="btn-soft" :disabled="!unreadNotificationCount || markingAllRead || notificationLoading" @click="markAllRead">{{ unreadNotificationCount ? `全部 ${unreadNotificationCount} 条标为已读` : '全部标为已读' }}</button>
          </div>
          <p class="muted notify-help">「全部标为已读」处理所有通知，不限于当前筛选。</p>
          <p v-if="notificationStatus" role="status">{{ notificationStatus }}</p>
          <p v-if="notificationLoading" class="muted" role="status">正在加载通知…</p>
          <p v-else-if="notificationError" role="alert">{{ notificationError }} <button type="button" @click="applyNotificationFilter">重试</button></p>
          <div v-else-if="!notifications.length" class="empty-tip">
            {{ notificationQueryActive ? '没有符合当前筛选的通知。' : '还没有通知，新的互动会显示在这里。' }}
            <button v-if="notificationQueryActive" type="button" class="btn-soft" @click="readFilter = 'all'; typeFilter = 'ALL'; applyNotificationFilter()">清除筛选</button>
          </div>
          <div v-for="m in notificationLoading || notificationError ? [] : notifications" :key="m.msgId" class="list-item notification-item">
            <div class="item-title-row">
              <strong>{{ m.msgTypeLabel }}</strong>
              <span class="tag">{{ m.isRead === '0' ? '未读' : '已读' }}</span>
            </div>
            <p>{{ m.content }}</p>
            <p class="muted">{{ m.createTime?.replace('T', ' ') }}</p>
            <div class="inline">
              <button v-if="m.isRead === '0'" class="btn-soft" @click="markRead(m.msgId)">标记已读</button>
              <button v-if="m.jumpPath" class="btn-soft" @click="openNotification(m)">查看相关内容</button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="profileTab === 'creation'" class="profile-tab-view tab-panel">
        <div class="card">
          <div class="section-head"><h3>上传教学视频</h3></div>
          <p v-if="hasVideoDraft" class="muted" role="status">视频资料尚未提交，切换本页栏目会保留，离开个人中心会丢失。</p>
          <div class="form-grid">
            <label class="profile-field">视频标题（必填）<input v-model="videoForm.title" placeholder="视频标题（必填）" /></label>
            <label class="profile-field">视频链接（可选）<input v-model="videoForm.url" placeholder="不上传本地视频时填写" /></label>
          </div>

          <div class="upload-row">
            <input
              ref="videoFileInputRef"
              class="hidden-file-input"
              type="file"
              accept="video/*"
              @change="onSelectVideo"
            />
            <button type="button" class="btn-soft" @click="triggerVideoSelect">
              <AppIcon name="upload" :size="15" />
              选择本地视频
            </button>
            <span class="file-name" v-if="selectedVideoFile">{{ selectedVideoFile.name }}</span>
            <button v-if="selectedVideoFile" type="button" @click="clearVideoSelection">取消</button>
          </div>
          <p class="muted">支持本地视频上传（推荐 mp4），最大 300MB。</p>

          <div class="form-grid">
            <label class="profile-field">封面链接（可选）<input v-model="videoForm.cover" placeholder="封面 URL（可选）" /></label>
            <div class="upload-row">
              <input
                ref="coverFileInputRef"
                class="hidden-file-input"
                type="file"
                accept="image/*"
                @change="onSelectCover"
              />
              <button type="button" class="btn-soft" @click="triggerCoverSelect">
                <AppIcon name="upload" :size="15" />
                选择本地封面
              </button>
              <span class="file-name" v-if="selectedCoverFile">{{ selectedCoverFile.name }}</span>
              <button v-if="selectedCoverFile" type="button" @click="clearCoverSelection">取消</button>
            </div>
          </div>

          <label class="profile-field">视频简介（可选）<textarea v-model="videoForm.intro" placeholder="一句话说明视频会教什么" /></label>
          <div class="form-grid">
            <label class="profile-field">系列名称（可选）<input v-model="videoForm.creatorSeries" placeholder="如 Ollie 入门课" /></label>
            <label class="profile-field">动作标签（可选）<input v-model="videoForm.trickTags" placeholder="用逗号分隔" /></label>
          </div>
          <button class="btn-primary" :disabled="videoUploading" @click="createVideo">
            {{ videoUploading ? '上传并提交中...' : '提交视频' }}
          </button>
        </div>

        <div id="profile-video-library" class="card">
          <div class="section-head"><h3>我的教学视频</h3></div>
          <div v-if="!myTeachingVideos.length" class="empty-tip">你还没有发布教学视频，上传第一条来沉淀你的创作内容吧。</div>
          <div v-for="v in myTeachingVideos" :key="v.videoId" class="list-item teaching-video-item">
            <div class="teaching-video-cover">
              <img v-if="normalizeMediaUrl(v.cover)" :src="normalizeMediaUrl(v.cover)" alt="视频封面" loading="lazy" decoding="async" />
              <AppIcon v-else name="play" :size="18" />
            </div>
            <div class="teaching-video-copy">
              <strong>{{ v.title }}</strong>
              <p class="muted">{{ v.intro || '暂未填写简介' }}</p>
              <p class="muted">发布时间：{{ formatDateTime(v.createTime) }}</p>
              <button class="btn-soft" @click="goVideoWatch(v.videoId)">
                <AppIcon name="play" :size="14" />
                查看视频
              </button>
            </div>
          </div>
        </div>

      </div>
      <div v-if="profileTab === 'settings'" class="profile-tab-view tab-panel">
        <div class="card">
          <div class="section-head"><h3>个人资料</h3></div>
          <p v-if="hasProfileChanges" class="muted" role="status">有未保存的资料修改，切换本页栏目会保留。</p>

          <div class="avatar-upload-block">
            <div class="inline">
              <img class="settings-preview" :src="profile.avatar || avatarPlaceholder" alt="当前头像" @error="handleAvatarError" />
              <button type="button" class="btn-soft" :disabled="savingProfile || processingAvatar || !savedProfile" @click="triggerAvatarSelect">
                <AppIcon name="upload" :size="15" />
                {{ processingAvatar ? '处理中…' : '选择本地头像' }}
              </button>
              <button v-if="selectedAvatarFile && !processingAvatar" type="button" class="btn-soft" :disabled="savingProfile" @click="saveAvatar">重试头像上传</button>
            </div>
          </div>

          <div class="gender-row">
            <span class="field-title">性别</span>
            <label class="radio-option">
              <input v-model="profile.gender" type="radio" value="男" />
              <span>男</span>
            </label>
            <label class="radio-option">
              <input v-model="profile.gender" type="radio" value="女" />
              <span>女</span>
            </label>
          </div>

          <div class="form-grid">
            <label class="profile-field">滑板风格<input v-model="profile.skateStyle" placeholder="如街式、碗池" /></label>
            <label class="profile-field">手机号（不在公开主页显示）
              <input v-model="profile.phone" maxlength="11" inputmode="numeric" autocomplete="tel" placeholder="11 位手机号" />
            </label>
          </div>

          <label class="profile-field">个人简介（公开）<textarea v-model="profile.bio" placeholder="写一句你想告诉滑友的话" /></label>
          <button class="btn-primary" :disabled="savingProfile || processingAvatar || !savedProfile" @click="saveProfile()">
            {{ savingProfile ? '保存中...' : '保存资料' }}
          </button>
        </div>

        <div class="card">
          <div class="section-head"><h3>修改密码</h3></div>
          <RouterLink v-if="role === 'ADMIN'" class="profile-quiet-link" to="/admin/account">管理账户设置</RouterLink>
          <div v-if="role !== 'ADMIN'" class="form-grid">
            <label class="profile-field">旧密码<input v-model="passwordForm.oldPassword" type="password" autocomplete="current-password" placeholder="旧密码" /></label>
            <label class="profile-field">新密码<input v-model="passwordForm.newPassword" type="password" autocomplete="new-password" placeholder="新密码" /></label>
          </div>
          <button v-if="role !== 'ADMIN'" :disabled="savingPassword" @click="savePassword">
            {{ savingPassword ? '更新中...' : '更新密码' }}
          </button>
        </div>
      </div>
      </div>
    </section>

  <section v-else aria-label="管理员个人中心">
    <p v-if="overviewLoading" role="status">正在加载个人资料…</p>
    <div v-else-if="adminError" class="identity-actions">
      <span role="alert">{{ adminError }}</span>
      <button type="button" class="btn-soft" @click="loadAdminProfile">重新加载</button>
    </div>
    <form v-else @submit.prevent="saveProfile()">
      <header>
        <input ref="avatarFileInputRef" class="hidden-file-input" type="file" accept="image/*" @change="onSelectAvatar" />
        <button class="identity-avatar" type="button" aria-label="更换头像" :disabled="savingProfile || processingAvatar" @click="triggerAvatarSelect">
          <img :src="profile.avatar || avatarPlaceholder" alt="" @error="handleAvatarError" />
          <span>{{ processingAvatar ? '处理中' : '更换' }}</span>
        </button>
        <div class="identity-main">
          <p class="identity-kicker">管理员</p>
          <h1>{{ profile.username }}</h1>
          <button v-if="selectedAvatarFile && !processingAvatar" type="button" class="btn-soft" :disabled="savingProfile" @click="saveAvatar">重试头像上传</button>
        </div>
      </header>
      <div class="admin-fields">
        <label>姓名<input v-model="adminName" maxlength="10" autocomplete="name" :disabled="savingProfile" /></label>
        <label>手机号<input v-model="profile.phone" type="tel" maxlength="11" inputmode="numeric" autocomplete="tel" :disabled="savingProfile" /></label>
      </div>
      <button type="submit" class="btn-primary" :disabled="savingProfile || processingAvatar">{{ savingProfile ? '保存中…' : '保存资料' }}</button>
    </form>
    <details v-if="!overviewLoading && !adminError" class="admin-password-settings">
      <summary>修改管理账号密码</summary>
      <form @submit.prevent="savePassword">
        <div class="admin-fields">
          <label>旧密码<input v-model="passwordForm.oldPassword" type="password" autocomplete="current-password" required /></label>
          <label>新密码<input v-model="passwordForm.newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="32" required /></label>
        </div>
        <button type="submit" class="btn-soft" :disabled="savingPassword">{{ savingPassword ? '更新中…' : '更新密码' }}</button>
      </form>
    </details>
    <nav aria-label="快捷入口">
      <RouterLink to="/profile"><AppIcon name="user" :size="18" />个人中心</RouterLink>
      <RouterLink to="/messages"><AppIcon name="message" :size="18" />私信</RouterLink>
      <RouterLink to="/admin"><AppIcon name="admin" :size="18" />后台管理</RouterLink>
    </nav>
  </section>

  <dialog v-if="ipad" ref="avatarPicker" class="avatar-picker" aria-label="更换头像" @click.self="avatarPicker.close()">
    <div>
      <label>从相册选<input type="file" accept="image/*" @change="onSelectAvatar" /></label>
      <label>从文件选<input type="file" @change="onSelectAvatar" /></label>
      <button type="button" @click="avatarPicker.close()">取消</button>
    </div>
  </dialog>
  </div>
</template>

<style scoped>
.avatar-picker {
  width: min(360px, 90vw);
  margin: auto;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--night-surface, #fff);
  color: var(--text);
}
.avatar-picker::backdrop { background: #0007; }
.avatar-picker div { display: grid; gap: 8px; }
.avatar-picker label {
  position: relative;
  text-align: center;
  line-height: 52px;
  font-weight: 600;
  border-radius: 12px;
  background: var(--surface-muted);
}
.avatar-picker label:focus-within { outline: 2px solid var(--accent); }
.avatar-picker input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.avatar-picker button { min-height: 46px; }

.admin-profile {
  width: min(100%, 720px);
  margin: clamp(12px, 5vh, 56px) auto;
  padding: clamp(20px, 4vw, 36px);
  background: radial-gradient(ellipse at top left, #14b8a617, transparent 60%), var(--night-surface, #fff);
}
.admin-profile header, .admin-profile nav a {
  display: flex;
  align-items: center;
  gap: 16px;
}
.admin-profile .identity-avatar { flex: none; }
.admin-profile .identity-main { min-width: 0; }
.admin-profile .profile-quiet-link { margin-top: 8px; }
.admin-fields, .admin-profile nav {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-top: 26px;
}
.admin-fields label { display: grid; gap: 8px; font-weight: 600; }
.admin-fields input { width: 100%; min-width: 0; min-height: 44px; font-size: 16px; }
.admin-profile form > button { margin-top: 20px; min-height: 44px; }
.admin-password-settings summary { cursor: pointer; padding: 12px 0; font-weight: 650; }
.admin-profile nav { border-top: 1px solid var(--line); padding-top: 18px; }
.admin-profile nav a {
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  color: var(--text);
  background: var(--surface-muted);
  border-radius: 12px;
  font-weight: 600;
}
.admin-profile nav a:hover { color: var(--accent); }
@media (max-width: 560px) {
  .admin-fields { grid-template-columns: minmax(0, 1fr); }
  .admin-profile form > button { width: 100%; }
}

.profile-page {
  display: block;
}

.profile-workbench {
  min-width: 0;
}

.identity-card {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) minmax(180px, 250px);
  gap: clamp(14px, 2vw, 27px);
  align-items: center;
  margin-bottom: 12px;
  background: radial-gradient(circle at 10% 0%, rgba(20, 184, 166, 0.08), transparent 34%),
    linear-gradient(180deg, rgba(var(--night-paper-rgb, 255, 255, 255), 0.98), rgba(var(--night-muted-rgb, 248, 250, 252), 0.96));
}

.settings-preview { width: 58px; height: 58px; object-fit: cover; border-radius: 50%; }
.identity-avatar span {
  position: absolute;
  inset: auto 0 0;
  background: #0009;
  color: white;
  font-size: 11px;
  line-height: 1.7;
}
.identity-avatar {
  position: relative;
  padding: 0;
  box-shadow: none;
  width: 92px;
  height: 92px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface-muted);
  display: grid;
  place-items: center;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 12px;
}

.identity-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.identity-kicker { margin: 0 0 4px; color: var(--accent); font-size: 12px; font-weight: 700; }
.identity-main h1 { margin: 0; font-size: clamp(27px, 3.3vw, 40px); line-height: 1.16; overflow-wrap: anywhere; }
.profile-style { display: inline-flex; margin: 9px 0 0; padding: 3px 9px; border-radius: 100px; background: var(--surface-muted); border: 1px solid var(--line); font-size: 13px; color: var(--text-soft); }
.identity-bio { margin: 9px 0 13px; color: var(--text-soft); overflow-wrap: anywhere; max-width: 56ch; line-height: 1.6; }
.identity-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 9px 16px; }
.identity-level { align-self: stretch; display: grid; align-content: center; gap: 6px; padding: 15px 17px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
.identity-level > span { color: var(--text-soft); font-size: 13px; }
.identity-level > strong { font-size: 27px; line-height: 1.2; }
.identity-level p { font-size: 13px; margin: 0 0 4px; color: var(--text-muted); }
.profile-quiet-link { display: inline-flex; align-items: center; gap: 4px; width: fit-content; border: 0; background: none; box-shadow: none; padding: 0; color: var(--accent); font-weight: 700; font-size: 13px; }
.profile-quiet-link:hover { text-decoration: underline; box-shadow: none; }
.profile-quiet-link::before { display: none; }
.profile-load-notice { display: flex; align-items: center; gap: 10px; justify-content: space-between; margin-bottom: 12px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface-muted); color: var(--text-soft); font-size: 13px; }

.main-tabs-wrap {
  margin-bottom: 12px;
  position: sticky;
  top: 72px;
  z-index: 5;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: rgba(var(--night-paper-rgb, 255, 255, 255), 0.98);
}

.main-tabs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.main-tabs button {
  border: 1px solid var(--line);
  background: var(--night-surface, #fff);
  min-height: 38px;
  transition: transform 0.18s ease, border-color 0.18s ease, background 0.18s ease;
}

.main-tabs button::before { display: none; }

.main-tabs button:hover {
  transform: translateY(-1px);
}

.main-tabs button.active {
  background: var(--primary);
  border-color: var(--primary);
  color: #fff;
}

.profile-tab-host {
  width: 100%;
  min-width: 0;
  transition: height 280ms cubic-bezier(0.22, 1, 0.36, 1);
}

.profile-tab-host.is-switching {
  overflow: hidden;
}

.profile-tab-view {
  width: 100%;
  min-width: 0;
}

.profile-tab-host.is-entering > .profile-tab-view {
  animation: profile-tab-enter 280ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes profile-tab-enter {
  from {
    opacity: 0;
    transform: translateY(10px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.tab-panel {
  display: grid;
  gap: 12px;
}

.section-head-inline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.form-grid {
  display: grid;
  gap: 10px;
  margin-bottom: 10px;
}

.avatar-upload-block {
  margin-bottom: 12px;
}

.hidden-file-input {
  display: none;
}

.gender-row {
  display: flex;
  align-items: center;
  gap: 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
  margin-bottom: 10px;
}

.field-title {
  color: var(--text-soft);
  font-size: 14px;
}

.radio-option {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text);
  cursor: pointer;
}

.upload-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.file-name {
  font-size: 13px;
  color: var(--text-soft);
}

.notify-toolbar {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 8px;
  margin-bottom: 10px;
}

.tabs {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.tabs button {
  border: 1px solid var(--line);
  background: var(--night-surface, #fff);
  min-height: 38px;
}

.tabs button.active {
  background: var(--lg-primary, var(--primary));
  border-color: var(--lg-primary-border, var(--lg-primary, var(--primary)));
  color: var(--lg-on-primary, #fff);
}

.unread-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 84px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface-muted);
  color: var(--text-soft);
  font-size: 13px;
}

.activity-center-filters {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.activity-center-filters button {
  border: 1px solid var(--line);
  background: var(--night-surface, #fff);
  min-height: 36px;
}

.activity-center-filters button.active {
  background: var(--lg-primary, var(--primary));
  border-color: var(--lg-primary-border, var(--lg-primary, var(--primary)));
  color: var(--lg-on-primary, #fff);
}

.my-content-item {
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
  margin-bottom: 10px;
  min-width: 0;
  background: rgba(var(--night-paper-rgb, 255, 255, 255), 0.82);
}

.manage-box {
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 10px;
  margin-top: 10px;
  background: var(--night-surface-muted, #f8fafc);
}

.sign-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--line);
}

.sign-row:first-of-type {
  border-top: 0;
}

.item-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.stats-box {
  display: grid;
  gap: 8px;
}

.stats-box div {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  border-bottom: 1px solid var(--line);
  padding-bottom: 9px;
}

.stats-box div:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.stats-box span {
  color: var(--text-soft);
}

.stats-box strong {
  font-size: 22px;
}

.overview-stat-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.overview-stat-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 12px;
  background: var(--surface);
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  align-items: center;
  gap: 7px;
  text-align: left;
  min-height: 63px;
  box-shadow: none;
}

.overview-stat-card span {
  display: block;
  color: var(--text-soft);
  font-size: 13px;
  margin: 0;
}

.overview-stat-card svg { color: var(--accent); }
.overview-stat-card::before, .profile-shortcuts button::before { display: none; }
.overview-stat-card:hover { border-color: var(--accent); background: var(--surface-muted); }
.profile-overview-top { display: grid; gap: 10px; }
.profile-shortcuts { display: flex; flex-wrap: wrap; gap: 8px; }
.profile-shortcuts :is(a,button) { display: inline-flex; align-items: center; gap: 7px; min-height: 38px; padding: 7px 12px; color: var(--text-soft); background: var(--surface); border: 1px solid var(--line); border-radius: 9px; font-size: 13px; box-shadow: none; }
.profile-shortcuts :is(a,button):hover { color: var(--accent); border-color: var(--accent); }
.overview-message { overflow-wrap: anywhere; }
.empty-tip a { color: var(--accent); text-decoration: underline; }

.overview-stat-card strong {
  font-size: 24px;
}

.overview-snapshot-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.compact-item {
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 10px;
  margin-top: 8px;
  background: rgba(var(--night-paper-rgb, 255, 255, 255), 0.78);
}

.empty-tip {
  color: var(--text-muted);
  border: 1px dashed var(--line);
  border-radius: var(--radius-sm);
  padding: 12px;
}

.signed-item {
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 12px;
  margin-top: 10px;
  background: rgba(var(--night-paper-rgb, 255, 255, 255), 0.82);
}

.signed-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.notification-item {
  margin-top: 8px;
}

.community-grid {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 12px;
}

.relation-row {
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
  margin-top: 8px;
  background: rgba(var(--night-paper-rgb, 255, 255, 255), 0.82);
}

.relation-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.relation-row p {
  margin: 4px 0 0;
}

.notification-item p,
.my-content-item p,
.signed-item p {
  word-break: break-word;
}

#profile-video-library {
  scroll-margin-top: 88px;
}

.teaching-video-item {
  display: grid;
  grid-template-columns: 128px minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}

.teaching-video-cover {
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  border-radius: 12px;
  background: #111827;
  color: #fff;
}

.teaching-video-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.teaching-video-copy {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.teaching-video-copy p {
  margin: 0;
}

.teaching-video-copy button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
}

@media (max-width: 768px) {
  .identity-card { grid-template-columns: auto minmax(0, 1fr); gap: 12px; padding: 14px; align-items: start; }
  .identity-avatar { width: 55px; height: 55px; }
  .identity-level { grid-column: 1 / -1; }
  .main-tabs-wrap { top: 59px; }
  .main-tabs { flex-wrap: nowrap; padding: 4px; overflow-x: auto; }
  .main-tabs button { flex: 0 0 auto; }
  .overview-stat-card { grid-template-columns: 1fr; padding: 8px; }
  .overview-stat-card svg { display: none; }
  .overview-stat-card strong { font-size: 19px; }
  .overview-snapshot-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .profile-tab-host {
    transition: none;
  }

  .profile-tab-host.is-entering > .profile-tab-view {
    animation: none;
  }
}

@media (max-width: 768px) {
  .overview-stat-grid,
  .overview-snapshot-grid,
  .community-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .notify-toolbar :deep(select),
  .notify-toolbar :deep(button),
  .tabs button,
  .form-grid :deep(input),
  textarea,
  .inline :deep(button) {
    min-height: 42px;
  }

  .tabs {
    flex-wrap: nowrap;
    overflow-x: auto;
    padding-bottom: 4px;
    scrollbar-width: none;
  }

  .activity-center-filters {
    flex-wrap: nowrap;
    overflow-x: auto;
    padding-bottom: 4px;
    scrollbar-width: none;
  }

  .main-tabs {
    flex-wrap: nowrap;
    overflow-x: auto;
    padding-bottom: 4px;
    scrollbar-width: none;
  }

  .main-tabs::-webkit-scrollbar,
  .tabs::-webkit-scrollbar,
  .activity-center-filters::-webkit-scrollbar {
    display: none;
  }

  .notify-toolbar {
    grid-template-columns: 1fr;
  }

  .gender-row {
    flex-wrap: wrap;
    gap: 10px;
  }

  .upload-row {
    flex-direction: column;
    align-items: stretch;
  }

  .upload-row button {
    width: 100%;
  }

  .teaching-video-item {
    grid-template-columns: 1fr;
  }

  .teaching-video-copy button {
    width: 100%;
    justify-content: center;
  }

  .relation-row {
    flex-direction: column;
    align-items: stretch;
  }
}

/* One identity header, a single section switcher, then the actual content. */
.profile-page { max-width: 1160px; margin-inline: auto; }
.profile-workbench { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; }
.profile-workbench > .identity-card {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-areas: "avatar identity actions" "level level level";
  align-items: center;
  gap: 12px 18px;
  margin: 0;
  padding: 18px;
  border-radius: 20px;
  background: var(--lg-surface, var(--surface));
  box-shadow: none;
}
.profile-workbench .identity-avatar { grid-area: avatar; width: 62px; height: 62px; }
.profile-workbench .identity-main { grid-area: identity; min-width: 0; }
.identity-title { display: flex; align-items: baseline; gap: 4px 10px; flex-wrap: wrap; }
.profile-workbench .identity-main h1 { font-size: clamp(23px, 3vw, 31px); line-height: 1.2; max-width: 100%; }
.profile-workbench .profile-style { margin: 0; border: 0; padding: 2px 7px; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.profile-workbench .identity-kicker { margin: 0 0 3px; }
.profile-workbench .identity-bio { margin: 3px 0 0; font-size: 14px; line-height: 1.45; }
.profile-workbench .identity-actions { grid-area: actions; gap: 5px 12px; }
.profile-workbench .identity-actions .btn-primary { padding: 6px 12px; }
.profile-workbench .identity-actions .profile-quiet-link { padding: 6px 2px; min-height: 44px; }
.profile-workbench .identity-level {
  grid-area: level;
  display: flex;
  align-items: center;
  gap: 0 9px;
  min-height: 42px;
  padding: 0 10px;
  border: 0;
  border-radius: 12px;
  background: var(--lg-soft, var(--surface-muted));
}
.profile-workbench .identity-level > strong { flex: none; color: var(--lg-accent, var(--accent)); font-size: 15px; font-weight: 750; }
.profile-workbench .identity-level > p { margin: 0; font-size: 13px; }
.remaining-xp { display: inline-block; white-space: nowrap; }
.profile-workbench .identity-level > button { margin-left: auto; min-height: 44px; white-space: nowrap; }
.main-tabs-wrap {
  position: static;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin: 0;
  padding: 4px;
  border-radius: 14px;
  background: var(--lg-surface, var(--surface));
}
.main-tabs { display: flex; gap: 3px; min-width: 0; padding: 0; overflow: visible; }
.main-tabs button { flex: none; min-height: 44px; padding: 5px 12px; border: 0; border-radius: 10px; box-shadow: none; background: transparent; font-size: 14px; white-space: nowrap; }
.secondary-profile-tabs { padding-inline-start: 8px; border-inline-start: 1px solid var(--lg-border, var(--line)); }
.main-tabs button.profile-sections-toggle { display: none; }
.main-tabs button:hover { transform: none; background: var(--lg-soft, var(--surface-muted)); }
.main-tabs button.active { background: var(--lg-tone); color: var(--lg-text); font-weight: 750; }
.main-tabs button:focus-visible, .tabs button:focus-visible, .activity-center-filters button:focus-visible { outline: 2px solid var(--lg-focus, var(--accent)); outline-offset: 2px; }
.profile-workbench .profile-tab-view .card { padding: 18px; border-radius: 16px; background: var(--lg-surface, var(--surface)); box-shadow: none; }
.profile-workbench .profile-tab-view .card h3 { font-size: 19px; line-height: 26px; }
.profile-field, .notify-toolbar label { display: grid; gap: 6px; min-width: 0; font-size: 14px; font-weight: 700; }
.profile-field input, .profile-field textarea, .notify-toolbar select, .notify-toolbar button { min-height: 44px; min-width: 0; }
.profile-field input, .profile-field textarea { width: 100%; }
.profile-field textarea { min-height: 90px; }
.profile-workbench div:has(> .profile-field) { min-width: 0; }
.notify-toolbar { align-items: end; }
.notify-help { margin-top: 0; font-size: 13px; }
.notification-item { min-height: 64px; }
.profile-shortcuts { gap: 6px; }
.overview-snapshot-grid {
  gap: 0;
  background: var(--lg-surface, var(--surface));
  border: 1px solid var(--lg-border, var(--line));
  border-radius: 16px;
}
.profile-workbench .overview-snapshot-grid > .card {
  min-width: 0;
  margin: 0;
  border: 0;
  background: none;
  border-radius: 0;
}
.profile-workbench .overview-snapshot-grid .compact-item {
  padding: 8px 0 2px;
  border: 0;
  border-top: 1px solid var(--lg-border, var(--line));
  border-radius: 0;
  background: none;
}
.overview-snapshot-grid .item-title-row .tag { flex: none; white-space: nowrap; }
.profile-workbench .overview-snapshot-grid > .card + .card { border-inline-start: 1px solid var(--lg-border, var(--line)); }
@media (max-width: 840px) {
  .profile-workbench { gap: 10px; }
  .profile-workbench .overview-snapshot-grid { grid-template-columns: minmax(0, 1fr); }
  .profile-workbench .overview-snapshot-grid > .card + .card { border-inline-start: 0; border-block-start: 1px solid var(--lg-border, var(--line)); }
}
@media (max-width: 640px) {
  .profile-workbench > .identity-card {
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas: "avatar identity" "actions actions" "level level";
    gap: 8px 10px;
    padding: 12px;
    border-radius: 16px;
  }
  .profile-workbench .identity-avatar { width: 52px; height: 52px; }
  .profile-workbench .identity-bio {
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }
  .profile-workbench .identity-level { gap: 0 7px; padding-inline: 8px; }
  .profile-workbench .identity-level > p { flex: 1; font-size: 12px; line-height: 1.35; }
  .profile-workbench .identity-level > button { padding: 4px 0; font-size: 12px; }
  .main-tabs-wrap { gap: 0; display: grid; }
  .primary-profile-tabs { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 2px; }
  .main-tabs button { padding: 5px 4px; font-size: 13px; }
  .main-tabs button.profile-sections-toggle { display: block; }
  .profile-sections-toggle span { padding-inline-start: 2px; }
  .secondary-profile-tabs { display: none; padding: 5px 0 0; border-inline-start: 0; }
  .secondary-profile-tabs.is-open {
    display: grid;
    grid-template-columns: repeat(3,minmax(0,1fr));
    border-top: 1px solid var(--lg-border, var(--line));
    margin-top: 5px;
  }
  .overview-stat-grid { grid-template-columns: repeat(3,minmax(0,1fr)); gap: 6px; }
  .overview-stat-card { min-height: 60px; gap: 1px; justify-items: center; text-align: center; padding: 6px 2px; }
  .overview-stat-card span { font-size: 12px; }
  .profile-shortcuts :is(a,button) { padding: 4px 6px; gap: 2px; min-height: 44px; }
  .profile-shortcuts svg { display: none; }
}
@media (max-width: 360px) {
  .profile-workbench .identity-level > button span, .profile-sections-toggle span { display: none; }
}
</style>
