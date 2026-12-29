<script setup>
import { computed, nextTick, readonly, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import { localImageFallback } from './utils/imageFallback'
import AppIcon from './components/AppIcon.vue'
import SiteNavigation from './components/SiteNavigation.vue'
import AppToast from './components/AppToast.vue'
import { api } from './api'
import { clearAuth, getAuthChangedEventName, getName, getRole, getToken } from './utils/auth'
import { createMessageSseClient } from './utils/messageSse'
import AppSearch from './components/AppSearch.vue'
import { COLOR_MODE_KEY, readColorMode, writeColorMode, SOLID_MODE_KEY, readSolidMode, writeSolidMode } from './utils/colorMode'
import { focusContent } from './utils/pageFocus'
import { installToastAlertBridge, restoreToastAlertBridge } from './utils/toast'

const route = useRoute()
const router = useRouter()

const isAuthPage = computed(() => ['/login', '/register'].includes(route.path))
const useWideLayout = computed(() => route.meta.wideLayout === true)
const colorMode = ref(readColorMode())
const solidMode = ref(readSolidMode())
const appSearch = ref(null)
const accountMenu = ref(null)
const accountButton = ref(null)
const accountOpen = ref(false)
const scrolled = ref(false)
function updateHeader() { scrolled.value = window.scrollY > 4 }
const openSearch = run => appSearch.value.open(run)
provide('searchKeyword', ref(''))
provide('openSearch', openSearch)
provide('appColorMode', readonly(colorMode))

function toggleSolidMode() {
  solidMode.value = !solidMode.value
  writeSolidMode(solidMode.value)
}
function closeAccount(event) {
  if (event?.type === 'pointerdown' && accountMenu.value?.contains(event.target)) return
  if (event?.type === 'focusout' && (!event.relatedTarget || accountMenu.value?.contains(event.relatedTarget))) return
  accountOpen.value = false
  if (event?.key === 'Escape') accountButton.value?.focus()
}

function toggleColorMode() {
  colorMode.value = colorMode.value === 'dark' ? 'light' : 'dark'
  writeColorMode(colorMode.value)
}
function syncColorMode(event) {
  if (event.key === SOLID_MODE_KEY || event.key === null) solidMode.value = readSolidMode()
  if (event.key === COLOR_MODE_KEY || event.key === null) colorMode.value = readColorMode()
}
const isMessagesPage = computed(() => route.path.startsWith('/messages'))
const authState = ref({
  token: '',
  role: '',
  name: ''
})
const privateUnreadCount = ref(0)
const pmBanner = ref(null)
const pmSettings = ref({ inAppBanner: true, desktopNotify: false, soundEnabled: false })
let unreadTimer = null
let bannerTimer = null
let sseClient = null
const baseTitle = document.title || 'SkateHub'

function updateDocumentTitleBadge() {
  const clean = baseTitle.replace(/^\(\d+\+?\)\s*/, '')
  document.title = privateUnreadCount.value > 0
    ? `(${privateUnreadCount.value > 99 ? '99+' : privateUnreadCount.value}) ${clean}`
    : clean
}

function playMessageChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(740, ctx.currentTime)
    osc.frequency.exponentialRampToValueAtTime(988, ctx.currentTime + 0.1)
    gain.gain.setValueAtTime(0.06, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.24)
  } catch { /* ignore autoplay restriction */ }
}

function showPmBanner(payload) {
  if (!payload || payload.muted || pmSettings.value.inAppBanner === false) return
  const currentConvId = route.path.startsWith('/messages/') ? Number(route.params.conversationId) : null
  if (currentConvId && Number(payload.conversationId) === currentConvId && !document.hidden) return
  pmBanner.value = {
    conversationId: payload.conversationId,
    senderName: payload.senderName || '新私信',
    preview: payload.message?.content || '发来一条新消息'
  }
  clearTimeout(bannerTimer)
  bannerTimer = window.setTimeout(() => { pmBanner.value = null }, 3500)
  if (pmSettings.value.soundEnabled) playMessageChime()
  if (pmSettings.value.desktopNotify && document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      const n = new Notification(pmBanner.value.senderName, { body: pmBanner.value.preview })
      n.onclick = () => { window.focus(); router.push(`/messages/${payload.conversationId}`) }
    } catch { /* ignore */ }
  }
}

function openPmBanner() {
  const cid = pmBanner.value?.conversationId
  pmBanner.value = null
  if (cid) router.push(`/messages/${cid}`)
}

async function loadPmSettings() {
  if (!getToken()) return
  try {
    const s = await api.privateSettings?.()
    if (s) pmSettings.value = s
  } catch { /* optional */ }
}

function handlePmSettingsUpdated(event) {
  if (event?.detail) {
    pmSettings.value = { ...pmSettings.value, ...event.detail }
    if (pmSettings.value.inAppBanner === false) pmBanner.value = null
  }
}

function startSse() {
  sseClient?.stop()
  if (!getToken()) return
  sseClient = createMessageSseClient({
    onEvent(name, payload) {
      window.dispatchEvent(new CustomEvent('skatehub:pm-sse', { detail: { name, payload } }))
      if (name === 'message.created') {
        const activeId = route.path.startsWith('/messages/') ? Number(route.params.conversationId) : null
        if (!activeId || Number(payload?.conversationId) !== activeId) {
          privateUnreadCount.value += 1
          updateDocumentTitleBadge()
        }
        showPmBanner(payload)
      }
    },
    onStateChange(state) {
      window.dispatchEvent(new CustomEvent('skatehub:pm-sse-state', { detail: { state } }))
    }
  })
  sseClient.start()
}

function syncAuthState() {
  authState.value = {
    token: getToken(),
    role: getRole(),
    name: getName()
  }
}

const hasToken = computed(() => !!authState.value.token)
const role = computed(() => authState.value.role)
const username = computed(() => authState.value.name)

async function goHome(event) {
  if (event && (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return
  event?.preventDefault()
  appSearch.value?.resetSearch()
  if (route.fullPath !== '/') await router.push('/')
  if (route.fullPath !== '/') return
  await nextTick()
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  focusContent(document.getElementById('home-title'), false)
}

function logout() {
  closeAccount()
  sseClient?.stop()
  pmBanner.value = null
  clearAuth()
  syncAuthState()
  privateUnreadCount.value = 0
  updateDocumentTitleBadge()
  router.replace('/login')
}

function handleAuthChange() {
  syncAuthState()
  loadPrivateUnreadCount()
  if (getToken()) {
    loadPmSettings()
    startSse()
  } else {
    sseClient?.stop()
    pmBanner.value = null
    updateDocumentTitleBadge()
  }
}

async function loadPrivateUnreadCount() {
  if (!getToken()) {
    privateUnreadCount.value = 0
    updateDocumentTitleBadge()
    return
  }
  try {
    const result = await api.privateUnreadCount()
    privateUnreadCount.value = Number(result?.unreadCount || 0)
  } catch (_) {
    privateUnreadCount.value = 0
  }
  updateDocumentTitleBadge()
}

function startUnreadPolling() {
  stopUnreadPolling()
  unreadTimer = window.setInterval(loadPrivateUnreadCount, 30000)
}

function stopUnreadPolling() {
  if (unreadTimer) {
    window.clearInterval(unreadTimer)
    unreadTimer = null
  }
}

onMounted(() => {
  syncAuthState()
  updateHeader()
  window.addEventListener('scroll', updateHeader, { passive: true })
  installToastAlertBridge()
  document.addEventListener('pointerdown', closeAccount)
  window.addEventListener('storage', handleAuthChange)
  window.addEventListener('storage', syncColorMode)
  window.addEventListener(getAuthChangedEventName(), handleAuthChange)
  window.addEventListener('skatehub:pm-settings-updated', handlePmSettingsUpdated)
  loadPrivateUnreadCount()
  loadPmSettings()
  startSse()
  startUnreadPolling()
})

onBeforeUnmount(() => {
  sseClient?.stop()
  clearTimeout(bannerTimer)
  window.removeEventListener('storage', handleAuthChange)
  window.removeEventListener('storage', syncColorMode)
  window.removeEventListener(getAuthChangedEventName(), handleAuthChange)
  window.removeEventListener('skatehub:pm-settings-updated', handlePmSettingsUpdated)
  stopUnreadPolling()
  window.removeEventListener('scroll', updateHeader)
  document.removeEventListener('pointerdown', closeAccount)
  restoreToastAlertBridge()
})

watch(() => route.fullPath, () => closeAccount())
watch(() => route.path, () => {
  loadPrivateUnreadCount()
})
</script>

<template>
  <div class="app-shell street-shell" :data-color-mode="colorMode" :data-solid="solidMode ? 'on' : 'off'">
    <header class="topbar" :class="{ scrolled, 'auth-topbar': isAuthPage, 'compact-account-topbar': hasToken && !isAuthPage }">
      <RouterLink to="/" custom v-slot="{ href }">
        <a class="brand lg-glass" :href="href" aria-label="滑板知识网站首页" @click="goHome">
          <svg aria-hidden="true" class="brand-icon" viewBox="0 0 24 24" fill="currentColor">
            <path d="M3 12q3.5 2.7 9 2.7 5.5 0 9-2.7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
            <circle cx="8" cy="17" r="1.4" /><circle cx="16" cy="17" r="1.4" />
          </svg>
          <span class="brand-name">SkateHub</span>
        </a>
      </RouterLink>

      <SiteNavigation v-if="!isAuthPage" @home="goHome" />

      <div class="nav-right lg-glass">
          <button v-if="!isAuthPage" class="icon-action" type="button" aria-label="打开全站搜索"
            aria-haspopup="dialog" title="全站搜索" @click="openSearch()"><AppIcon name="search" :size="19" /></button>
          <button type="button" class="icon-action theme-switch" aria-label="深色模式"
            :aria-pressed="colorMode === 'dark'" :title="colorMode === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
            @click="toggleColorMode"><AppIcon :name="colorMode === 'dark' ? 'sun' : 'moon'" :size="19" /></button>
          <button type="button" class="icon-action transparency-switch" aria-label="降低透明度" :aria-pressed="solidMode"
            :title="solidMode ? '恢复透明效果' : '降低透明度'" @click="toggleSolidMode">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.35" />
              <path d="M12 3.5a8.5 8.5 0 0 0 0 17Z" fill="currentColor" />
            </svg>
          </button>
        <template v-if="hasToken">
          <RouterLink class="icon-action inbox" to="/messages" :aria-label="privateUnreadCount ? '私信，' + privateUnreadCount + ' 条未读' : '私信'" title="私信">
            <AppIcon name="message" :size="20" />
            <span v-if="privateUnreadCount" aria-hidden="true">{{ privateUnreadCount > 99 ? '99+' : privateUnreadCount }}</span>
          </RouterLink>
          <RouterLink to="/profile" class="icon-action account-link" aria-label="个人中心" :title="username + ' · 个人中心'">
            <span class="user-name" :data-initial="Array.from(username || '我')[0]">{{ username }}</span>
          </RouterLink>
          <div ref="accountMenu" class="account" @focusout="closeAccount" @keydown.esc.prevent.stop="closeAccount">
            <button ref="accountButton" type="button" class="icon-action" aria-label="账户选项" aria-controls="account-menu"
              :aria-expanded="accountOpen" title="账户选项" @click="accountOpen = !accountOpen">
              <AppIcon class="account-more-icon" name="more" :size="18" />
              <span class="account-mobile-avatar" aria-hidden="true">{{ Array.from(username || '我')[0] }}</span>
            </button>
            <div v-if="accountOpen" id="account-menu" class="account-menu">
              <strong v-if="username">{{ username }}</strong>
              <RouterLink class="mobile-account-option" to="/profile"><AppIcon name="user" />个人中心</RouterLink>
              <button class="mobile-account-option" type="button" :aria-pressed="solidMode"
                @click="toggleSolidMode"><AppIcon name="circle" />降低透明度</button>
              <RouterLink v-if="role === 'ADMIN'" to="/admin"><AppIcon name="admin" />后台管理</RouterLink>
              <button type="button" @click="logout"><AppIcon name="logout" />退出登录</button>
            </div>
          </div>
        </template>
        <template v-else-if="!isAuthPage">
          <RouterLink class="auth-btn" to="/login">登录</RouterLink>
          <RouterLink class="auth-btn auth-btn-primary" to="/register">注册</RouterLink>
        </template>
      </div>
    </header>

    <main :class="['main-container', { 'main-container-wide': useWideLayout, 'main-container-messages': isMessagesPage }]">
      <RouterView v-slot="{ Component, route: viewRoute }">
        <KeepAlive include="HomePage,CommunityPage,ActivitiesPage,BulletinListPage">
          <component :is="Component" :key="isAuthPage ? 'auth' : isMessagesPage ? 'messages' : viewRoute.path" :data-route-path="viewRoute.path" />
        </KeepAlive>
      </RouterView>
    </main>

    <SiteNavigation v-if="!isAuthPage" class="mobile-bottom-nav" mobile @home="goHome" />
    <AppSearch ref="appSearch" />

    <footer class="site-footer">
      <a
        class="beian-link"
        href="https://beian.miit.gov.cn/"
        target="_blank"
        rel="noopener noreferrer"
      >
        浙ICP备2026040697号-1
      </a>
      <span class="footer-divider" aria-hidden="true">|</span>
      <a
        class="beian-link beian-police"
        href="https://beian.mps.gov.cn/#/query/webSearch?code=33080202000739"
        target="_blank"
        rel="noopener noreferrer"
      >
        <img
          class="police-icon"
          @error="localImageFallback($event, '/fallback/decoration.svg')"
          src="https://www.beian.gov.cn/img/ghs.png"
          alt=""
          width="20"
          height="20"
        >
        <span>浙公网安备33080202000739号</span>
      </a>
    </footer>

    <div v-if="pmBanner" class="pm-floating-banner" role="status" @click="openPmBanner">
      <div class="pm-banner-copy">
        <strong>{{ pmBanner.senderName }}</strong>
        <p>{{ pmBanner.preview }}</p>
      </div>
      <button type="button" class="pm-banner-close" aria-label="关闭提醒" @click.stop="pmBanner = null">×</button>
    </div>
    <AppToast />
  </div>
</template>

<style scoped>
.pm-floating-banner {
  position: fixed;
  top: 76px;
  right: 18px;
  z-index: 120;
  width: min(320px, calc(100vw - 32px));
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--night-surface, #ffffff);
  color: var(--text, #18181b);
  border: 1px solid var(--line, #e2e8f0);
  box-shadow: 0 14px 36px rgba(15, 23, 42, 0.22);
  cursor: pointer;
}
.pm-banner-copy { flex: 1; min-width: 0; }
.pm-banner-copy strong { display: block; font-size: 13px; margin-bottom: 2px; color: var(--accent, #0f766e); }
.pm-banner-copy p {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted, #475569);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pm-banner-close {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}
.app-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.site-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 16px 18px 22px;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.4;
  border-top: 1px solid var(--lg-border);
  background: var(--lg-bg);
}

.beian-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: inherit;
  transition: color 0.2s ease;
}

.beian-link:hover {
  color: var(--text);
}

.police-icon {
  width: 18px;
  height: 18px;
  flex: 0 0 auto;
}

.footer-divider {
  color: var(--lg-border);
}

.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  width: 100%;
  padding: max(12px, env(safe-area-inset-top)) calc((100% - var(--lg-width)) / 2) 10px;
  margin: 0 auto 13px;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 12px;
  pointer-events: none;
}
/* Preserve the three floating controls at rest. While scrolling, keep page
   headings from showing through the gaps or above the floating islands. */
.topbar.scrolled {
  pointer-events: auto;
  background: var(--lg-bg);
  box-shadow: 0 1px 0 var(--lg-border);
}
.topbar.scrolled > :is(.brand, .nav-right, .site-navigation) { box-shadow: none; }
.main-container :deep(:where(h1, h2, h3, section[id], [id][tabindex="-1"])) {
  scroll-margin-top: calc(98px + env(safe-area-inset-top));
}
.topbar > * { pointer-events: auto; }
.brand, .nav-right {
  display: inline-flex;
  gap: 3px;
  align-items: center;
  padding: 4px;
  min-height: 52px;
  border-radius: 999px;
  color: var(--lg-text);
}
.brand {
  justify-self: start;
  padding-right: 16px;
  gap: 10px;
  font-size: 19px;
  font-weight: 750;
  letter-spacing: -.045em;
}
.brand-icon {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--lg-coal);
  color: #d8ed9c;
  padding: 9px;
}
[data-color-mode="dark"] .brand-icon { background: var(--lg-primary); color: var(--lg-on-primary); }
.nav-right { justify-self: end; grid-column: -2; }
.icon-action, .auth-btn, .account-menu :is(a,button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border-radius: 999px;
  background: none;
  border: 0;
  box-shadow: none;
  font-size: 14px;
  color: var(--lg-text);
  font-weight: 650;
  white-space: nowrap;
}
.topbar button::before { display: none; }
.nav-right :is(button, a):is(:hover, [aria-expanded="true"], [aria-current="page"]),
.transparency-switch[aria-pressed="true"] { background: var(--lg-tone); color: var(--lg-text); }
[data-color-mode="dark"] .nav-right .auth-btn-primary:hover {
  background: var(--lg-primary-hover);
  color: var(--lg-on-primary);
}
.topbar :focus-visible { outline: 3px solid var(--lg-focus); outline-offset: 1px; }
.inbox, .account { position: relative; }
.inbox span {
  position: absolute;
  top: 0;
  right: 0;
  padding: 0 4px;
  min-width: 18px;
  line-height: 18px;
  border-radius: 99px;
  font-size: 11px;
  text-align: center;
  color: #fff;
  background: #b22e28;
}
.user-name {
  width: 34px;
  line-height: 34px;
  border-radius: 50%;
  background: var(--lg-primary);
  color: var(--lg-on-primary);
  text-align: center;
  overflow: hidden;
  font-size: 0;
}
.user-name::before {
  content: attr(data-initial);
  font-size: 14px;
}
.account { display: flex; }
.account .account-mobile-avatar, .account-menu .mobile-account-option { display: none; }
.account-mobile-avatar { width: 30px; height: 30px; border-radius: 50%; place-items: center; background: var(--lg-primary); color: var(--lg-on-primary); font-weight: 750; }
.account-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 12px);
  min-width: 188px;
  padding: 10px;
  border-radius: 20px;
  background: var(--lg-surface);
  border: 1px solid var(--lg-border);
  box-shadow: var(--shadow-md);
}
.account-menu strong {
  display: block;
  padding: 8px 12px 12px;
  border-bottom: 1px solid var(--lg-border);
  color: var(--lg-muted);
  font-size: 14px;
  overflow-wrap: anywhere;
}
.account-menu :is(a,button) { width: 100%; gap: 8px; justify-content: start; padding: 8px 12px; border-radius: 12px; }
.auth-btn { padding: 8px 13px; }
.auth-btn-primary { background: var(--lg-primary); color: var(--lg-on-primary); }
.main-container { flex: 1; }
.main-container-wide { max-width: 1680px; width: 100%; }
.main-container-messages { max-width: none; padding: 0; }
@media (min-width: 981px) and (max-width: 1240px) {
  .topbar:not(.auth-topbar) { grid-template-columns: auto minmax(0, 1fr) auto; }
}
@media (min-width: 981px) and (max-width: 1119px) {
  .topbar:not(.auth-topbar) .brand-name { display: none; }
  .topbar:not(.auth-topbar) .brand { padding: 4px; }
}
@media (max-width: 980px) {
  .topbar { grid-template-columns: auto 1fr; gap: 8px; }
  .app-shell:not(:has(.auth-topbar)) .site-footer { padding: 14px 14px calc(86px + env(safe-area-inset-bottom)); }
  .site-footer { font-size: 12px; gap: 6px; }
  .footer-divider { display: none; }
}
@media (max-width: 755px) {
  .topbar { padding-block: max(8px, env(safe-area-inset-top)) 8px; margin-bottom: 4px; }
  .topbar .brand, .topbar .nav-right { box-shadow: none; }
  .topbar .brand { gap: 5px; padding: 0 2px 0 0; min-height: 44px; background: none; border: 0; backdrop-filter: none; -webkit-backdrop-filter: none; }
  .topbar .brand-icon { width: 32px; height: 32px; }
  .topbar .brand-name { font-size: 17px; }
  .topbar .nav-right { gap: 0; }
  .compact-account-topbar .nav-right > :is(.account-link, .transparency-switch),
  .compact-account-topbar .account-more-icon { display: none; }
  .compact-account-topbar .account .account-mobile-avatar { display: grid; }
  .compact-account-topbar .account-menu .mobile-account-option { display: inline-flex; }
}
@media (max-width: 510px) {
  .topbar:not(.auth-topbar, .compact-account-topbar) .brand-name { display: none; }
  .topbar:not(.auth-topbar) .brand { padding-right: 4px; }
  .nav-right { gap: 0; }
  .auth-btn { padding-inline: 9px; }
}
@media (max-width: 365px) {
  .icon-action { min-width: 44px; }
  .topbar { padding-inline: 8px; gap: 4px; }
  .topbar .brand-name { font-size: 16px; }
}
</style>
