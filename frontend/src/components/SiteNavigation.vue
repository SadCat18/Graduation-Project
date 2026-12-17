<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { warmRouteChunk } from '../utils/routePrefetch'
import AppIcon from './AppIcon.vue'

const props = defineProps({ mobile: Boolean })
const emit = defineEmits(['home'])
const route = useRoute()
const router = useRouter()
const root = ref(null)
const open = ref('')
const groups = [
  { title: '社区', icon: 'message', links: [
    ['帖子广场', '/community', 'comments', '晒练习，聊装备'],
    ['社区快讯', '/bulletins', 'banner', '同城动态与场地通知'],
    ['滑板资讯', '/#skate-news', 'news', '新品与赛事动态'],
    ['平台公告', '/#site-notices', 'notice', '社区规则与更新']
  ] },
  { title: '学滑板', icon: 'skateboard', links: [
    ['学习路径及动作库', '/skate?tab=tricks', 'skateboard', '从上板到进阶动作'],
    ['训练计划', '/skate?tab=training', 'activity', '选计划，跟练打卡'],
    ['我的训练指导', '/training-guidance', 'target', '查看个人练习安排'],
    ['AI滑板老师', '/ai-coach', 'message', '问动作，找练习方法']
  ] },
  { title: '选装备', icon: 'box', links: [
    ['选板助手', '/board-assistant', 'skateboard', '按预算和用途挑滑板'],
    ['装板工作室', '/board-studio', 'skateboard', '旋转示范板，自己换配件'],
    ['配件库', '/parts', 'box', '找规格、比较型号和渠道'],
    ['装备知识', '/skate?tab=equipment', 'box', '看配件与护具介绍'],
    ['我的方案', '/profile/board-plans', 'collect', '回看保存的搭配']
  ] },
  { title: '去滑板', icon: 'location', links: [
    ['同城约板', '/activities', 'users', '找伙伴，发起约板'],
    ['同城场地', '/activities?panel=map#city-places', 'map', '在地图上找练习地点'],
    ['赛事活动', '/skate?tab=events', 'trophy', '看赛程与报名信息']
  ] }
]

// Hover is a preview, not a click. A click on the chevron after dwelling
// on a primary link must keep the picker open instead of cancelling it.
let hoverTimer
let pinned = false
let breakpoint
function clearHover() {
  window.clearTimeout(hoverTimer)
}
function close(restore = false) {
  clearHover()
  const title = open.value
  open.value = ''
  pinned = false
  if (restore && title) root.value?.querySelector(`[data-group="${title}"]`)?.focus({ preventScroll: true })
}
function reveal(title, pin) {
  clearHover()
  open.value = title
  pinned = pin
}
function toggle(title) {
  if (open.value === title && pinned) close(true)
  else reveal(title, true)
}
function preview(event, title) {
  if (props.mobile || event.pointerType !== 'mouse') return
  clearHover()
  if (open.value === title || root.value?.querySelector('.site-subnav :focus-visible')) return
  hoverTimer = window.setTimeout(() => reveal(title, false), 95)
}
function depart(event) {
  if (props.mobile || event.pointerType !== 'mouse') return
  clearHover()
  if (pinned || !open.value) return
  hoverTimer = window.setTimeout(() => {
    if (!root.value?.querySelector('.site-nav-group :focus-visible')) close()
  }, 190)
}
function outside(event) {
  if (!root.value?.contains(event.target)) close()
}
function leaveGroup(event, title) {
  // Safari can report null when tapping a button; let pointerdown handle it.
  if (open.value === title && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close()
}
function escape(event) {
  if (event.key === 'Escape' && open.value) close(root.value?.contains(event.target))
}
function hideMenu() { close() }
async function enterLinks(title) {
  reveal(title, true)
  await nextTick()
  root.value?.querySelector('.site-subnav a')?.focus()
}
function isCurrent(to) {
  const target = router.resolve(to)
  if (route.path !== target.path) return false
  if (route.path === '/skate') {
    const tab = ['equipment', 'training', 'events'].includes(route.query.tab) ? route.query.tab : 'tricks'
    return tab === target.query.tab
  }
  if (route.path === '/activities') {
    return (route.query.panel === 'map' || route.hash === '#city-places') === (target.query.panel === 'map')
  }
  return route.hash === target.hash
}
function activeGroup(group) {
  if (group.links.some(([, to]) => isCurrent(to))) return true
  if (group.title === '社区') return /^\/(?:community|bulletins|news|users)\//.test(route.path) || route.hash === '#home-bulletins'
  if (group.title === '学滑板') return route.path.startsWith('/videos/')
  return group.title === '去滑板' && /^\/(?:places|activities)\//.test(route.path)
}
function prefetch(to) { warmRouteChunk(to.split(/[?#]/)[0]) }
watch(() => route.fullPath, hideMenu)
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('focusin', outside)
  document.addEventListener('keydown', escape)
  breakpoint = window.matchMedia('(max-width: 980px)')
  breakpoint.addEventListener?.('change', hideMenu)
})
onBeforeUnmount(() => {
  clearHover()
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('focusin', outside)
  document.removeEventListener('keydown', escape)
  breakpoint?.removeEventListener?.('change', hideMenu)
})
</script>

<template>
  <nav ref="root" class="site-navigation" :class="mobile ? 'site-navigation-mobile' : 'lg-glass'"
    :aria-label="mobile ? '移动端主导航' : '主导航'">
    <RouterLink to="/" custom v-slot="{ href }">
      <a :href="href" class="site-personal" :aria-current="isCurrent('/') ? 'page' : undefined"
        @click="close(); emit('home', $event)"><AppIcon name="home" :size="17" />首页</a>
    </RouterLink>
    <div v-for="group in groups" :key="group.title" class="site-nav-group"
      :class="{ 'has-current': activeGroup(group), 'is-open': open === group.title }"
      @pointerenter="preview($event, group.title)" @pointerleave="depart"
      @focusout="leaveGroup($event, group.title)" @keydown.esc.prevent.stop="close(true)">
      <RouterLink v-if="!mobile" :to="group.links[0][1]" custom v-slot="{ href, navigate }">
        <a class="direct-link" :href="href" :aria-current="activeGroup(group) ? 'location' : undefined"
          @focus="prefetch(group.links[0][1])" @keydown.down.prevent="enterLinks(group.title)"
          @click="navigate($event); close()">
          <AppIcon :name="group.icon" :size="17" />{{ group.title }}
        </a>
      </RouterLink>
      <button type="button" class="group-trigger" :data-group="group.title" :aria-label="group.title"
        :aria-expanded="open === group.title" :aria-controls="(mobile ? 'mobile' : 'desktop') + '-nav-' + group.title"
        @keydown.down.prevent="enterLinks(group.title)" @click="toggle(group.title)">
        <template v-if="mobile"><AppIcon :name="group.icon" :size="18" />{{ group.title }}</template>
        <svg v-else class="chevron" aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none">
          <path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <div v-if="open === group.title" :id="(mobile ? 'mobile' : 'desktop') + '-nav-' + group.title"
        class="site-subnav" :class="{ 'three-choices': group.links.length === 3 }">
        <span class="subnav-title">{{ group.title }}</span>
        <RouterLink v-for="[label, to, icon, hint] in group.links" :key="to" :to="to" custom v-slot="{ href, navigate }">
          <a :href="href" :aria-label="label" :aria-current="isCurrent(to) ? 'page' : undefined" @mouseenter="prefetch(to)"
            @focus="prefetch(to)" @touchstart.passive="prefetch(to)" @click="navigate($event); close()">
            <span class="destination-icon"><AppIcon :name="icon" :size="19" /></span>
            <span class="destination-copy"><strong>{{ label }}</strong><small>{{ hint }}</small></span>
            <AppIcon v-if="isCurrent(to)" class="destination-current" name="check" :size="16" />
          </a>
        </RouterLink>
        <button v-if="mobile" type="button" class="close-picker" :aria-label="'关闭' + group.title + '导航'" @click="close(true)">
          <AppIcon name="x" :size="18" />
        </button>
      </div>
    </div>
  </nav>
</template>

<style scoped>
.site-navigation {
  display: flex;
  justify-self: center;
  gap: 3px;
  align-items: center;
  padding: 4px;
  border-radius: 999px;
}
.site-nav-group { display: flex; align-items: center; position: relative; border-radius: 999px; }
.site-navigation :is(button, a) {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 8px 13px;
  color: inherit;
  background: none;
  border: 0;
  border-radius: 999px;
  box-shadow: none;
  font-size: 14px;
  line-height: 1.35;
  font-weight: 650;
  white-space: nowrap;
  transition: background-color .18s, color .18s;
}
.site-navigation button::before { display: none; }
.site-navigation .direct-link { padding-inline: 12px 3px; border-radius: 24px 8px 8px 24px; }
.site-navigation .group-trigger { padding: 0; width: 30px; justify-content: center; border-radius: 8px 24px 24px 8px; }
.chevron { opacity: .72; transition: transform .2s; }
.is-open .chevron { transform: rotate(180deg); }
.site-navigation > a:hover, .site-nav-group:is(:hover,.is-open) { background: var(--lg-tone); }
.site-navigation .group-trigger:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
.site-navigation > .site-personal[aria-current], .site-navigation .has-current { background: #102c27; color: #f1f7ea; }
[data-color-mode="dark"] .site-navigation .site-personal[aria-current],
[data-color-mode="dark"] .site-navigation .has-current {
  color: var(--lg-on-primary);
  background: var(--lg-primary);
}
/* A bridge covers the small visual gap so diagonal pointer paths reach the panel. */
.site-nav-group.is-open::after {
  content: "";
  position: absolute;
  top: 100%;
  height: 12px;
  left: -40px;
  right: -40px;
}
/* Nested backdrop filters cannot sample the page through a filtered parent.
   The header has its own backing, so let the open panel own the blur. */
.site-navigation:has(.is-open) { backdrop-filter: none; -webkit-backdrop-filter: none; }
.site-navigation .site-subnav {
  position: absolute;
  top: calc(100% + 12px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 5;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
  width: 468px;
  max-height: calc(100dvh - 90px);
  overflow: auto;
  overscroll-behavior: contain;
  padding: 8px 10px 11px;
  color: var(--lg-text);
  border: 1px solid var(--lg-border);
  border-radius: 23px;
  background: var(--lg-surface);
  background: linear-gradient(145deg, color-mix(in srgb, var(--lg-glass) 50%, var(--lg-surface)),
    color-mix(in srgb, var(--lg-glass) 76%, var(--lg-surface)));
  -webkit-backdrop-filter: var(--lg-filter);
  backdrop-filter: var(--lg-filter);
  box-shadow: 0 16px 45px #0a28201c, 0 2px 8px #0a282009, inset 0 1px 0 var(--lg-edge);
  transform-origin: top center;
  animation: reveal-picker .17s ease-out;
}
@keyframes reveal-picker { from { opacity: 0; translate: 0 -4px; scale: .987; } }
@media (prefers-reduced-motion: reduce) {
  .site-navigation .site-subnav { animation: none; }
  .chevron { transition: none; }
}
.subnav-title {
  grid-column: 1/-1;
  padding: 6px 12px;
  font-size: 14px;
  font-weight: 650;
  line-height: 24px;
  color: var(--lg-muted);
}
.site-subnav.three-choices a:first-of-type { grid-column: 1/-1; }
.site-navigation .site-subnav a { gap: 11px; padding: 11px 10px; border-radius: 15px; white-space: normal; }
.site-subnav a:is(:hover,:focus-visible), .site-subnav .close-picker:hover { background: var(--lg-soft); }
.site-subnav a[aria-current] { color: var(--lg-accent); background: var(--lg-tone); }
.destination-icon {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 37px;
  height: 37px;
  border-radius: 13px;
  background: var(--lg-tone);
  color: var(--lg-accent);
}
.site-subnav a:is(:hover, :focus-visible, [aria-current]) .destination-icon {
  color: var(--lg-on-primary);
  background: var(--lg-primary);
}
.destination-copy { display: grid; gap: 3px; }
.destination-copy strong { font-size: 15px; line-height: 1.35; font-weight: 680; }
.destination-copy small { font-size: 13px; line-height: 1.45; font-weight: 400; color: var(--lg-muted); }
/* Keep the small copy legible even when the panel sits over the dark hero. */
.site-subnav :is(.subnav-title, .destination-copy small) { color: color-mix(in srgb, var(--lg-muted) 80%, var(--lg-text)); }
.destination-current { margin-left: auto; flex-shrink: 0; }
.site-navigation .close-picker {
  position: absolute;
  top: 4px;
  right: 7px;
  width: 44px;
  height: 44px;
  padding: 0;
  justify-content: center;
  color: var(--lg-muted);
}
.site-navigation :focus-visible { outline: 3px solid var(--lg-focus); outline-offset: 1px; }
.site-navigation-mobile { display: none; }
@media (min-width: 981px) and (pointer: coarse) {
  .site-navigation .group-trigger { width: 44px; }
  .site-navigation .direct-link { padding-left: 9px; }
}
@media (min-width: 981px) and (max-width: 1119px) {
  .site-nav-group:first-of-type .site-subnav { left: 100%; }
}
@media (min-width: 981px) and (max-width: 1119px) and (pointer: coarse) {
  .site-navigation .site-personal svg { display: none; }
}
@media (max-width: 980px) {
  .site-navigation:not(.site-navigation-mobile) { display: none; }
  .site-navigation-mobile {
    display: flex;
    position: fixed;
    bottom: max(8px, env(safe-area-inset-bottom));
    left: 50%;
    transform: translateX(-50%);
    z-index: 40;
    width: min(460px, 100% - 20px);
    justify-content: space-between;
    gap: 2px;
    padding: 4px;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background: var(--lg-surface);
    border: 1px solid var(--lg-border);
    box-shadow: 0 5px 18px #10291e18;
    border-radius: 18px;
  }
  .site-navigation-mobile > * { flex: 1; }
  .site-navigation-mobile :is(.site-personal, .site-nav-group > button) {
    justify-content: center;
    flex-direction: column;
    gap: 3px;
    min-height: 47px;
    padding: 4px 2px;
    color: var(--lg-muted);
    font-size: 12px;
    line-height: 1.25;
    border-radius: 13px;
    width: 100%;
  }
  .site-navigation-mobile.site-navigation > .site-personal[aria-current],
  .site-navigation-mobile.site-navigation .site-nav-group:is(.has-current, .is-open) {
    background: var(--lg-tone);
    color: var(--lg-text);
    border-radius: 13px;
  }
  .site-navigation-mobile .site-nav-group:is(.has-current, .is-open) > button { color: var(--lg-text); }
  .site-navigation-mobile .site-nav-group.is-open > button { background: var(--lg-primary); color: var(--lg-on-primary); }
  [data-color-mode="dark"] .site-navigation-mobile .site-nav-group:is(.has-current,:not(.is-open):hover) > button svg,
  [data-color-mode="dark"] .site-navigation-mobile > .site-personal[aria-current] svg { color: var(--lg-accent); }
  .site-navigation-mobile .site-nav-group { position: static; }
  .site-navigation-mobile .site-nav-group::after { display: none; }
  .site-navigation-mobile .site-subnav {
    top: auto; bottom: calc(100% + 10px); left: 0; transform: none; transform-origin: bottom center;
    max-height: min(65dvh, calc(100dvh - 178px - env(safe-area-inset-bottom)));
    width: 100%;
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }
  .site-navigation-mobile .site-subnav a { padding-block: 9px; }
}
</style>
