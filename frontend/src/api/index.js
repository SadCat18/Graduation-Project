import http from './http'
import { getToken } from '../utils/auth'

const AI_REQUEST_TIMEOUT = 60000

async function privateBlob(path, { contentType, size }, kind, signal) {
  const type = kind === 'voice' ? 'audio/wav'
    : kind === 'image' || kind === 'sticker' || kind === 'video' || kind === 'thumbnail' ? contentType : 'application/octet-stream'
  if (kind === 'video' && !['video/mp4', 'video/quicktime', 'video/webm'].includes(type)) {
    throw new Error('视频格式不支持')
  }
  const token = getToken()
  if (!token || ((kind === 'image' || kind === 'sticker') && !['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(type))) {
    throw new Error('无法获取附件')
  }
  const response = await fetch(path, {
    signal, mode: 'same-origin', redirect: 'error', headers: { Authorization: `Bearer ${token}` }
  })
  if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0] !== type) {
    throw new Error('附件不可用')
  }
  const blob = await response.blob()
  if (!blob.size || (kind === 'thumbnail' ? blob.size > 262144 : blob.size !== size) || token !== getToken()) throw new Error('附件不可用')
  return blob
}

function privateThumbnail({ conversationId, messageId }, signal) {
  return privateBlob(`/api/messages/conversations/${conversationId}/messages/${messageId}/thumbnail`,
    { contentType: 'image/jpeg' }, 'thumbnail', signal)
}

export const api = {
  register: (data) => http.post('/api/auth/register', data),
  userLogin: (data) => http.post('/api/auth/login/user', data),
  adminLogin: (data) => http.post('/api/auth/login/admin', data),

  postCategories: () => http.get('/api/public/posts/categories'),
  equipmentCategories: () => http.get('/api/skate/equipments/categories'),
  posts: (params) => http.get('/api/public/posts', { params }),
  postDetail: (id) => http.get(`/api/public/posts/${id}`),
  comments: (id) => http.get(`/api/public/posts/${id}/comments`),
  publicUserProfile: (userId) => http.get(`/api/public/users/${userId}`),
  publicUserPosts: (userId, params) => http.get(`/api/public/users/${userId}/posts`, { params }),
  replyComment: (commentId, data) => http.post(`/api/comments/${commentId}/replies`, data),
  likeComment: (commentId) => http.post(`/api/comments/${commentId}/like`),
  unlikeComment: (commentId) => http.delete(`/api/comments/${commentId}/like`),
  uploadPostImage: (file) => {
    const formData = new FormData()
    formData.append('file', file)
    return http.post('/api/files/upload/image', formData)
  },
  uploadVideoFile: (file) => {
    const formData = new FormData()
    formData.append('file', file)
    return http.post('/api/files/upload/video', formData)
  },
  aiCoachChat: (data) => http.post('/api/ai/coach/chat', data, { timeout: AI_REQUEST_TIMEOUT }),
  aiCoachSessions: () => http.get('/api/ai/coach/sessions', { timeout: AI_REQUEST_TIMEOUT }),
  aiCoachDeleteSession: (sessionId) => http.delete(`/api/ai/coach/sessions/${sessionId}`, { timeout: AI_REQUEST_TIMEOUT }),
  aiCoachSessionMessages: (sessionId) => http.get(`/api/ai/coach/sessions/${sessionId}/messages`, { timeout: AI_REQUEST_TIMEOUT }),
  aiCoachRelatedContent: (params) => http.get("/api/ai/coach/related-content", { params, timeout: AI_REQUEST_TIMEOUT }),
  postPolish: (data) => http.post('/api/ai/post-polish', data, { timeout: AI_REQUEST_TIMEOUT }),
  createPost: (data) => http.post('/api/posts', data),
  updatePost: (id, data) => http.put(`/api/posts/${id}`, data),
  deletePost: (id) => http.delete(`/api/posts/${id}`),
  createComment: (id, data) => http.post(`/api/posts/${id}/comments`, data),
  likePost: (id) => http.post(`/api/posts/${id}/like`),
  collectPost: (id) => http.post(`/api/posts/${id}/collect`),
  watchLaterPost: (id) => http.post(`/api/posts/${id}/watch-later`),

  publicActivities: (params) => http.get('/api/public/activities', { params }),
  activityDetail: (id) => http.get(`/api/public/activities/${id}`),
  myActivityDetail: (id) => http.get(`/api/activities/${id}`),
  myActivities: (params) => http.get('/api/activities', { params }),
  myPublishedActivities: () => http.get('/api/activities/published/me'),
  mySignedActivities: () => http.get('/api/activities/signed/me'),
  activityDescription: (data, signal) => http.post('/api/ai/activity-description', data, { timeout: AI_REQUEST_TIMEOUT, signal }),
  createActivity: (data) => http.post('/api/activities', data),
  createBulletin: (data) => http.post('/api/bulletins', data),
  signActivity: (id) => http.post(`/api/activities/${id}/sign`),
  activitySigns: (id) => http.get(`/api/activities/${id}/signs`),
  closeSignupActivity: (id) => http.put(`/api/activities/${id}/close-signup`),
  cancelSignActivity: (id) => http.put(`/api/activities/${id}/sign/cancel`),
  checkinActivity: (id) => http.post(`/api/activities/${id}/checkin`),
  confirmActivityArrival: (id) => http.post(`/api/activities/${id}/confirm-arrival`),
  confirmActivityReturn: (id) => http.post(`/api/activities/${id}/confirm-return`),
  updateActivitySignStatus: (activityId, signId, data) => http.put(`/api/activities/${activityId}/signs/${signId}/status`, data),
  deleteActivity: (id) => http.delete(`/api/activities/${id}`),

  skateTricks: (params) => http.get('/api/skate/tricks', { params }),
  skateTrickDetail: (id) => http.get(`/api/skate/tricks/${id}`),
  submitTrickCheckin: (id, data) => http.post(`/api/skate/tricks/${id}/checkin`, data),
  skateTrickCheckins: (id) => http.get(`/api/skate/tricks/${id}/checkins`),
  myTrickCheckins: () => http.get('/api/user/trick-checkins'),
  skateTrainingPlans: () => http.get('/api/skate/training-plans'),
  skateTrainingPlanDetail: (id) => http.get(`/api/skate/training-plans/${id}`),
  joinTrainingPlan: (id) => http.post(`/api/skate/training-plans/${id}/join`),
  quitTrainingPlan: (userPlanId) => http.post(`/api/skate/training-plans/${userPlanId}/quit`),
  currentTrainingPlan: () => http.get('/api/user/training-plans/current'),
  completeTrainingTask: (taskId, data) => http.post(`/api/user/training-tasks/${taskId}/complete`, data),
  trainingRecords: () => http.get('/api/user/training-records'),
  skateEvents: (params) => http.get('/api/skate/events', { params }),
  skateEventDetail: (id) => http.get(`/api/skate/events/${id}`),
  signupSkateEvent: (id) => http.post(`/api/skate/events/${id}/signup`),
  cancelSkateEvent: (id) => http.post(`/api/skate/events/${id}/cancel`),
  checkinSkateEvent: (id) => http.post(`/api/skate/events/${id}/checkin`),
  mySkateEvents: () => http.get('/api/user/events'),
  skateEquipments: (params) => http.get('/api/skate/equipments', { params }),
  skateEquipmentDetail: (id) => http.get(`/api/skate/equipments/${id}`),
  favoriteEquipment: (id) => http.post(`/api/skate/equipments/${id}/favorite`),
  unfavoriteEquipment: (id) => http.delete(`/api/skate/equipments/${id}/favorite`),
  equipmentFavorites: () => http.get('/api/user/equipment-favorites'),
  submitGearUpdate: (data) => http.post('/api/user/gear-updates', data),
  myGearUpdates: (params) => http.get('/api/user/gear-updates', { params }),

  notices: () => http.get('/api/public/notices'),
  bulletins: (params) => http.get('/api/public/bulletins', { params }),
  bulletinsAll: () => http.get('/api/public/bulletins/all'),
  bulletinDetail: (id) => http.get(`/api/public/bulletins/${id}`),
  news: () => http.get('/api/public/news'),
  newsDetail: (id) => http.get(`/api/public/news/${id}`),
  places: () => http.get('/api/public/places'),
  placeDetail: (id) => http.get(`/api/public/places/${id}`),
  placeReviews: (id) => http.get(`/api/public/places/${id}/reviews`),
  publicSearch: (params) => http.get('/api/public/search', { params }),
  videos: () => http.get('/api/public/videos'),
  videoDetail: (id) => http.get(`/api/public/videos/${id}`),
  publicBanners: () => http.get('/api/public/banners'),
  createVideo: (data) => http.post('/api/videos', data),
  trackProductEvent: (data) => http.post('/api/product-events', data),

  profile: () => http.get('/api/user/profile'),
  dailyCheckin: () => http.post('/api/user/checkin'),
  checkinStatus: () => http.get('/api/user/checkin/status'),
  checkinCalendar: (month) => http.get('/api/user/checkin/calendar', { params: { month } }),
  growthLeaderboard: (params) => http.get('/api/user/leaderboard', { params }),
  badges: () => http.get('/api/user/badges'),
  levelRoadmap: () => http.get('/api/user/level-roadmap'),
  updateProfile: (data) => http.put('/api/user/profile', data),
  updatePassword: (data) => http.put('/api/user/password', data),
  dashboard: () => http.get('/api/user/dashboard'),
  myContent: () => http.get('/api/user/my-content'),
  createReport: (data) => http.post('/api/user/reports', data),
  submitPlace: (data) => http.post('/api/user/places', data),
  createPlaceReview: (data) => http.post('/api/user/place-reviews', data),
  messages: () => http.get('/api/user/messages'),
  createConversation: (data) => http.post('/api/messages/conversations', data),
  privateConversations: (params) => http.get('/api/messages/conversations', { params }),
  privateMessages: (conversationId, params) => http.get(`/api/messages/conversations/${conversationId}/messages`, { params }),
  searchPrivateHistory: (conversationId, data) => http.post(`/api/messages/conversations/${conversationId}/history/search`, data),
  privateHistoryContext: (conversationId, messageId) => http.get(`/api/messages/conversations/${conversationId}/history/${messageId}`),
  privateConversationSpark: (conversationId) => http.get(`/api/messages/conversations/${conversationId}/spark`),
  privateConversationSparkDetail: (conversationId) => http.get(`/api/messages/conversations/${conversationId}/spark/detail`),
  sendPrivateMessage: (conversationId, data) => http.post(`/api/messages/conversations/${conversationId}/send`, data),
  sendPrivateAttachment(conversationId, file, replyToMessageId, thumbnail, upload) {
    const body = new FormData()
    body.append('file', file)
    if (thumbnail) body.append('thumbnail', thumbnail, 'thumbnail.jpg')
    if (replyToMessageId) body.append('replyToMessageId', String(replyToMessageId))
    return http.post(`/api/messages/conversations/${conversationId}/send`, body, { timeout: file.type.startsWith('video/') ? 0 : 120000, ...upload })
  },
  listenPrivateVoice: ({ conversationId, messageId }) =>
    http.post(`/api/messages/conversations/${conversationId}/messages/${messageId}/listened`),
  videoThumbnail: privateThumbnail,
  imageThumbnail: privateThumbnail,
  privateAttachment({ conversationId, messageId, messageType, attachment }, signal) {
    return privateBlob(`/api/messages/conversations/${conversationId}/messages/${messageId}/attachment`,
      attachment, messageType, signal)
  },
  forwardItemAttachment(conversationId, messageId, itemIndex, item, signal) {
    const kind = item?.type === 'image' || item?.type === 'sticker' ? 'image'
      : item?.type === 'video' ? 'video'
        : item?.type === 'voice' ? 'voice' : 'file'
    return privateBlob(
      `/api/messages/conversations/${conversationId}/messages/${messageId}/forward-items/${itemIndex}/attachment`,
      { contentType: item?.attachmentType, size: item?.attachmentSize },
      kind,
      signal
    )
  },
  privateStickers: () => http.get('/api/messages/stickers'),
  stickerImage: (item, signal) => privateBlob(`/api/messages/stickers/${item.stickerId}/image`, item, 'image', signal),
  addSticker(file) {
    const body = new FormData()
    body.append('file', file)
    return http.post('/api/messages/stickers', body, { timeout: 120000 })
  },
  updateSticker: (id, data) => http.patch(`/api/messages/stickers/${id}`, data),
  saveMessageSticker: (id, messageId) => http.post(`/api/messages/conversations/${id}/messages/${messageId}/sticker`),
  removeSticker: id => http.delete(`/api/messages/stickers/${id}`),
  readPrivateConversation: (conversationId, data) => http.post(`/api/messages/conversations/${conversationId}/read`, data),
  readAllPrivateConversations: () => http.post('/api/messages/conversations/read-all'),
  privateUnreadCount: () => http.get('/api/messages/unread-count'),
  privateTyping: (conversationId) => http.post(`/api/messages/conversations/${conversationId}/typing`),
  privateContacts: (keyword = '') => http.get('/api/messages/contacts', { params: { keyword } }),
  updateConversationPref: (conversationId, data) => http.patch(`/api/messages/conversations/${conversationId}/pref`, data),
  privateProfileCard: (conversationId) => http.get(`/api/messages/conversations/${conversationId}/profile-card`),
  privateNudge: (conversationId) => http.post(`/api/messages/conversations/${conversationId}/nudge`),
  toggleMessageReaction: (conversationId, messageId, emoji) =>
    http.put(`/api/messages/conversations/${conversationId}/messages/${messageId}/reaction`, { emoji }),
  privateCardAction: (conversationId, messageId, action) =>
    http.post(`/api/messages/conversations/${conversationId}/messages/${messageId}/card-action`, { action }),
  searchPrivateMessages: (conversationId, params) =>
    http.get(`/api/messages/conversations/${conversationId}/search`, { params }),
  privateMessageContext: (conversationId, messageId) =>
    http.get(`/api/messages/conversations/${conversationId}/messages/${messageId}/context`),
  starPrivateMessage: (conversationId, messageId) =>
    http.post(`/api/messages/conversations/${conversationId}/messages/${messageId}/star`),
  unstarPrivateMessage: (conversationId, messageId) =>
    http.delete(`/api/messages/conversations/${conversationId}/messages/${messageId}/star`),
  privateStars: () => http.get('/api/messages/stars'),
  privateQuickReplies: () => http.get('/api/messages/quick-replies'),
  addQuickReply: (data) => http.post('/api/messages/quick-replies', data),
  removeQuickReply: (id) => http.delete(`/api/messages/quick-replies/${id}`),
  privateSettings: () => http.get('/api/messages/settings'),
  updatePrivateSettings: (data) => http.put('/api/messages/settings', data),
  blockPrivateUser: (userId) => http.post(`/api/messages/blocks/${userId}`),
  unblockPrivateUser: (userId) => http.delete(`/api/messages/blocks/${userId}`),
  privateBlocks: () => http.get('/api/messages/blocks'),
  reportPrivateMessage: (conversationId, messageId, data) =>
    http.post(`/api/messages/conversations/${conversationId}/messages/${messageId}/report`, data),
  boardPlans: () => http.get('/api/skate/board-assistant/plans'),
  followUser: (userId) => http.post(`/api/users/${userId}/follow`),
  unfollowUser: (userId) => http.delete(`/api/users/${userId}/follow`),
  followers: (userId) => http.get(`/api/users/${userId}/followers`),
  following: (userId) => http.get(`/api/users/${userId}/following`),
  followStatus: (userId) => http.get(`/api/users/${userId}/follow-status`),
  notifications: (params) => http.get('/api/user/notifications', { params }),
  recommendations: () => http.get('/api/user/recommendations'),
  readMessage: (id) => http.put(`/api/user/messages/${id}/read`),
  readAllMessages: () => http.put('/api/user/messages/read-all'),

  adminUsers: (params) => http.get('/api/admin/users', { params }),
  adminUserStatus: (id, status) => http.put(`/api/admin/users/${id}/status`, null, { params: { status } }),
  adminUserBulletinPermission: (id, permission) => http.put(`/api/admin/users/${id}/bulletin-permission`, null, { params: { permission } }),
  adminPosts: (params) => http.get('/api/admin/posts', { params }),
  adminPostDetail: (id) => http.get(`/api/admin/posts/${id}/detail`),
  adminDeletePost: (id) => http.delete(`/api/admin/posts/${id}`),
  adminTopPost: (id, top) => http.put(`/api/admin/posts/${id}/top`, null, { params: { top } }),
  adminBatchDeletePosts: (data) => http.post('/api/admin/posts/batch-delete', data),
  adminBatchTopPosts: (data) => http.post('/api/admin/posts/batch-top', data),
  adminComments: (params) => http.get('/api/admin/comments', { params }),
  adminCommentContext: (id) => http.get(`/api/admin/comments/${id}/context`),
  adminDeleteComment: (id) => http.delete(`/api/admin/comments/${id}`),
  adminBatchDeleteComments: (data) => http.post('/api/admin/comments/batch-delete', data),
  adminActivities: (params) => http.get('/api/admin/activities', { params }),
  adminActivityStatus: (id, status) => http.put(`/api/admin/activities/${id}/status`, null, { params: { status } }),
  adminReviewActivity: (id, data) => http.put(`/api/admin/activities/${id}/review`, data),
  adminDeleteActivity: (id) => http.delete(`/api/admin/activities/${id}`),
  adminProfile: () => http.get('/api/admin/profile'),
  updateAdminProfile: data => http.put('/api/admin/profile', data),
  updateAdminPassword: data => http.put('/api/admin/profile/password', data),
  adminStats: () => http.get('/api/admin/stats'),
  adminAnalytics: () => http.get('/api/admin/analytics'),
  adminReports: (params) => http.get('/api/admin/reports', { params }),
  adminHandleReport: (id, data) => http.put(`/api/admin/reports/${id}/handle`, data),
  adminDeleteReportedTarget: (id) => http.delete(`/api/admin/reports/${id}/target`),
  adminNotices: () => http.get('/api/admin/notices'),
  adminCreateNotice: (data) => http.post('/api/admin/notices', data),
  adminUpdateNotice: (id, data) => http.put(`/api/admin/notices/${id}`, data),
  adminDeleteNotice: (id) => http.delete(`/api/admin/notices/${id}`),
  adminBulletins: (params) => http.get('/api/admin/bulletins', { params }),
  adminBulletinTypeStats: () => http.get('/api/admin/bulletins/type-stats'),
  adminReviewBulletin: (id, data) => http.put(`/api/admin/bulletins/${id}/review`, data),
  adminDeleteBulletin: (id) => http.delete(`/api/admin/bulletins/${id}`),
  adminNews: () => http.get('/api/admin/news'),
  adminNewsDetail: (id) => http.get(`/api/admin/news/${id}`),
  adminCreateNews: (data) => http.post('/api/admin/news', data),
  adminSyncNews: () => http.post('/api/admin/news/sync'),
  adminSyncNewsAi: () => http.post('/api/admin/news/ai-sync'),
  adminSyncNewsStatus: () => http.get('/api/admin/news/sync-status'),
  adminSyncNewsNow: (data) => http.post('/api/admin/news/sync-now', data, { timeout: 180000 }),
  adminUpdateNews: (id, data) => http.put(`/api/admin/news/${id}`, data),
  adminReviewNews: (id, data) => http.put(`/api/admin/news/${id}/review`, data),
  adminReprocessNewsAi: (id) => http.post(`/api/admin/news/${id}/ai-reprocess`),
  adminNewsConfigCheck: () => http.get('/api/admin/ai/news-config-check'),
  adminNewsAiPreview: (data) => http.post('/api/admin/news/ai-preview', data, { timeout: AI_REQUEST_TIMEOUT }),
  adminDeleteNews: (id) => http.delete(`/api/admin/news/${id}`),
  adminBanners: () => http.get('/api/admin/banners'),
  adminCreateBanner: (data) => http.post('/api/admin/banners', data),
  adminUpdateBanner: (id, data) => http.put(`/api/admin/banners/${id}`, data),
  adminDeleteBanner: (id) => http.delete(`/api/admin/banners/${id}`),
  adminPlaces: () => http.get('/api/admin/places'),
  adminPendingPlaces: () => http.get('/api/admin/places/pending'),
  adminCreatePlace: (data) => http.post('/api/admin/places', data),
  adminReviewPlace: (id, data) => http.put(`/api/admin/places/${id}/review`, data),
  adminDeletePlace: (id) => http.delete(`/api/admin/places/${id}`),
  moderationSuggest: (data) => http.post('/api/ai/moderation-suggest', data, { timeout: AI_REQUEST_TIMEOUT }),
  adminPlaceReviews: () => http.get('/api/admin/place-reviews'),
  adminDeletePlaceReview: (id) => http.delete(`/api/admin/place-reviews/${id}`),
  adminVideos: () => http.get('/api/admin/videos'),
  adminDeleteVideo: (id) => http.delete(`/api/admin/videos/${id}`)
}
