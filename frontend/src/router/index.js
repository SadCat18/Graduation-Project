import { createRouter, createWebHistory } from 'vue-router'
import { getRole, getToken } from '../utils/auth'
import { safeLoginReturn } from '../utils/loginReturn'
import { cancelPageFocus, focusRoute } from '../utils/pageFocus'

const LoginPage = () => import(/* webpackChunkName: "view-login" */ '../views/LoginPage.vue')
const HomePage = () => import(/* webpackChunkName: "view-home" */ '../views/HomePage.vue')
const CommunityPage = () => import(/* webpackChunkName: "view-community" */ '../views/CommunityPage.vue')
const PostDetailPage = () => import(/* webpackChunkName: "view-community" */ '../views/PostDetailPage.vue')
const PostPublishPage = () => import(/* webpackChunkName: "view-community" */ '../views/PostPublishPage.vue')
const ActivitiesPage = () => import(/* webpackChunkName: "view-activities" */ '../views/ActivitiesPage.vue')
const ActivityDetailPage = () => import(/* webpackChunkName: "view-activities" */ '../views/ActivityDetailPage.vue')
const ActivityPublishPage = () => import(/* webpackChunkName: "view-activities" */ '../views/ActivityPublishPage.vue')
const BulletinListPage = () => import(/* webpackChunkName: "view-bulletins" */ '../views/BulletinListPage.vue')
const BulletinDetailPage = () => import(/* webpackChunkName: "view-bulletins" */ '../views/BulletinDetailPage.vue')
const BulletinPublishPage = () => import(/* webpackChunkName: "view-bulletins" */ '../views/BulletinPublishPage.vue')
const NewsDetailPage = () => import(/* webpackChunkName: "view-news" */ '../views/NewsDetailPage.vue')
const ProfilePage = () => import(/* webpackChunkName: "view-profile" */ '../views/ProfilePage.vue')
const UserProfilePage = () => import(/* webpackChunkName: "view-user-profile" */ '../views/UserProfilePage.vue')
const MessagesPage = () => import(/* webpackChunkName: "view-messages" */ '../views/MessagesPage.vue')
const AdminPage = () => import(/* webpackChunkName: "view-admin" */ '../views/AdminPage.vue')
const PlaceDetailPage = () => import(/* webpackChunkName: "view-places" */ '../views/PlaceDetailPage.vue')
const AiCoachPage = () => import(/* webpackChunkName: "view-ai-coach" */ '../views/AiCoachPage.vue')
const VideoWatchPage = () => import(/* webpackChunkName: "view-videos" */ '../views/VideoWatchPage.vue')
const SkateProfessionalPage = () => import(/* webpackChunkName: "view-skate" */ '../views/SkateProfessionalPage.vue')

const routes = [
  { path: '/training-guidance', component: () => import('../views/TrainingGuidancePage.vue'), meta: { requiresAuth: true } },
  { path: '/admin/training-guidance', component: () => import('../views/admin/TrainingGuidanceAdminPage.vue'), meta: { requiresAuth: true, adminOnly: true, wideLayout: true } },
  { path: '/board-studio', component: () => import(/* webpackChunkName: "view-board-studio" */ '../views/BoardStudioPage.vue') },
  { path: '/parts', component: () => import(/* webpackChunkName: "view-parts" */ '../views/StudioPartsPage.vue') },
  { path: '/board-assistant', component: () => import('../views/BoardAssistantPage.vue') },
  { path: '/profile/board-plans', component: () => import('../views/BoardPlansPage.vue'), meta: { requiresAuth: true } },
  { path: '/login', component: LoginPage },
  { path: '/register', component: LoginPage },
  { path: '/', component: HomePage },
  { path: '/community', component: CommunityPage },
  { path: '/community/post/:id', component: PostDetailPage },
  { path: '/community/post/:id/edit', component: PostPublishPage, meta: { requiresAuth: true } },
  { path: '/community/publish', component: PostPublishPage, meta: { requiresAuth: true } },
  { path: '/activities', component: ActivitiesPage },
  { path: '/activities/publish', component: ActivityPublishPage, meta: { requiresAuth: true } },
  { path: '/activities/:id', component: ActivityDetailPage },
  { path: '/skate', component: SkateProfessionalPage },
  { path: '/places/:id', component: PlaceDetailPage },
  { path: '/bulletins', component: BulletinListPage },
  { path: '/bulletins/:id', component: BulletinDetailPage },
  { path: '/bulletins/publish', component: BulletinPublishPage, meta: { requiresAuth: true } },
  { path: '/news/:id', component: NewsDetailPage },
  { path: '/videos/:id', component: VideoWatchPage },
  { path: '/users/:id', component: UserProfilePage },
  { path: '/messages', component: MessagesPage, meta: { requiresAuth: true, wideLayout: true } },
  { path: '/messages/:conversationId', component: MessagesPage, meta: { requiresAuth: true, wideLayout: true } },
  { path: '/ai-coach', component: AiCoachPage, meta: { requiresAuth: true } },
  { path: '/profile', component: ProfilePage, meta: { requiresAuth: true } },
  { path: '/admin/account', component: ProfilePage, meta: { requiresAuth: true, adminOnly: true } },
  { path: '/admin', component: AdminPage, meta: { requiresAuth: true, adminOnly: true, wideLayout: true } },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('../views/NotFoundPage.vue') }
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: focusRoute
})

router.beforeEach((to, from) => {
  cancelPageFocus()
  const token = getToken()
  if ((to.path === '/login' || to.path === '/register') && token) {
    return '/'
  }
  if (['/login', '/register'].includes(to.path) && !to.query.returnTo && !from.meta.requiresAuth) {
    const returnTo = safeLoginReturn(from.fullPath)
    if (returnTo) return { path: to.path, query: { returnTo } }
  }
  if (to.meta.requiresAuth && !token) {
    const returnTo = safeLoginReturn(to.fullPath)
    if (returnTo) return { path: '/login', query: { returnTo } }
    return '/login'
  }
  if (to.meta.adminOnly && getRole() !== 'ADMIN') {
    return '/login'
  }
  return true
})

const pageTitles = {
  '/': '首页', '/login': '登录', '/register': '注册',
  '/community': '帖子广场', '/community/post/:id': '帖子详情', '/community/post/:id/edit': '编辑帖子', '/community/publish': '发布帖子',
  '/bulletins': '社区快讯', '/bulletins/:id': '快讯详情', '/bulletins/publish': '发布快讯',
  '/activities': '同城约板', '/activities/publish': '发布活动', '/activities/:id': '活动详情',
  '/news/:id': '滑板资讯', '/places/:id': '场地详情', '/videos/:id': '视频教学',
  '/training-guidance': '我的训练指导', '/ai-coach': 'AI 滑板老师',
  '/board-studio': '装板工作室', '/parts': '滑板配件库',
  '/board-assistant': '选板助手', '/profile/board-plans': '我的选板方案',
  '/profile': '个人中心', '/users/:id': '板友主页', '/messages': '私信', '/messages/:conversationId': '私信对话',
  '/admin': '后台管理', '/admin/account': '管理账户设置', '/admin/training-guidance': '训练指导管理'
}

router.afterEach((to, from, failure) => {
  if (failure) return
  const key = to.matched[0]?.path
  const tab = { training: '训练计划', events: '赛事活动', equipment: '装备知识' }
  const section = { '#site-notices': '平台公告', '#skate-news': '滑板资讯', '#home-bulletins': '社区快讯' }
  let title = to.name === 'not-found' ? '页面不存在' : pageTitles[key] || 'SkateHub'
  if (key === '/') title = section[to.hash] || title
  if (key === '/skate') title = Object.hasOwn(tab, to.query.tab) ? tab[to.query.tab] : '学习路径及动作库'
  document.title = title + '｜滑板知识网站'
})

export default router
