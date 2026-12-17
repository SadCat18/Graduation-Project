<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { warmRouteChunk } from '../utils/routePrefetch'
import AppIcon from './AppIcon.vue'

defineProps({ mobile: Boolean })
const emit = defineEmits(['home'])
const route = useRoute()
const router = useRouter()
const root = ref(null)
const open = ref('')
const groups = [
  { title: '社区', icon: 'community', links: [['帖子广场', '/community'], ['社区快讯', '/bulletins'], ['滑板资讯', '/#skate-news'], ['平台公告', '/#site-notices']] },
  { title: '学滑板', icon: 'skateboard', links: [['学习路径及动作库', '/skate?tab=tricks'], ['训练计划', '/skate?tab=training'], ['我的训练指导', '/training-guidance'], ['AI滑板老师', '/ai-coach']] },
  { title: '选装备', icon: 'box', links: [['选板助手', '/board-assistant'], ['装备知识', '/skate?tab=equipment'], ['我的方案', '/profile/board-plans']] },
  { title: '去滑板', icon: 'location', links: [['同城约板', '/activities'], ['同城场地', '/activities?panel=map#city-places'], ['赛事活动', '/skate?tab=events']] }
]

function close(restore = false) {
  const title = open.value
  open.value = ''
  if (restore && title) root.value?.querySelector(`[data-group="${title}"]`)?.focus()
}
function outside(event) {
  if (!root.value?.contains(event.target)) close()
}
function leaveGroup(event, title) {
  // Safari may report null when tapping a button. Outside pointer events
  // are handled independently, so the link still gets its click.
  if (open.value === title && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close()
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
watch(() => route.fullPath, () => close())
onMounted(() => document.addEventListener('pointerdown', outside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside))
</script>

<template>
  <nav ref="root" class="site-navigation" :class="mobile ? 'site-navigation-mobile' : 'lg-glass'"
    :aria-label="mobile ? '移动端主导航' : '主导航'" @keydown.esc.prevent.stop="close(true)">
    <RouterLink to="/" custom v-slot="{ href }">
      <a :href="href" class="site-personal" :aria-current="isCurrent('/') ? 'page' : undefined"
        @click="emit('home', $event)"><AppIcon v-if="mobile" name="home" :size="17" />首页</a>
    </RouterLink>
    <div v-for="group in groups" :key="group.title" class="site-nav-group" @focusout="leaveGroup($event, group.title)">
      <button type="button" :data-group="group.title" :class="{ 'has-current': activeGroup(group) }"
        :aria-expanded="open === group.title" :aria-controls="(mobile ? 'mobile' : 'desktop') + '-nav-' + group.title"
        @click="open === group.title ? close(true) : open = group.title"><AppIcon v-if="mobile" :name="group.icon" :size="17" />{{ group.title }}</button>
      <div v-if="open === group.title" :id="(mobile ? 'mobile' : 'desktop') + '-nav-' + group.title" class="site-subnav">
        <RouterLink v-for="[label, to] in group.links" :key="to" :to="to" custom v-slot="{ href, navigate }">
          <a :href="href" :aria-current="isCurrent(to) ? 'page' : undefined" @mouseenter="prefetch(to)"
            @focus="prefetch(to)" @touchstart.passive="prefetch(to)" @click="navigate($event); close()">{{ label }}</a>
        </RouterLink>
        <button type="button" @click="close(true)">关闭{{ group.title }}导航</button>
      </div>
    </div>
  </nav>
</template>

<style scoped>
.site-navigation {
  display: flex;
  gap: 3px;
  align-items: center;
  padding: 4px;
  border-radius: 999px;
}
.site-nav-group { position: relative; }
.site-navigation :is(button, a) {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 8px 13px;
  color: var(--lg-text);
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
.site-navigation :is(a,button):is(:hover,[aria-expanded="true"]):not(.has-current,[aria-current]) { background: var(--lg-tone); }
.site-navigation > .site-personal[aria-current],
.site-navigation .site-nav-group > button.has-current {
  background: #102c27;
  color: #f1f7ea;
}
[data-color-mode="dark"] .site-navigation .site-personal[aria-current],
[data-color-mode="dark"] .site-navigation .site-nav-group > button.has-current {
  color: var(--lg-on-primary);
  background: var(--lg-primary);
}
.site-navigation .site-subnav {
  position: absolute;
  top: calc(100% + 12px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 5;
  display: grid;
  gap: 4px;
  min-width: 210px;
  max-height: calc(100dvh - 100px);
  overflow: auto;
  padding: 10px;
  border: 1px solid var(--lg-border);
  border-radius: 20px;
  background: var(--lg-surface);
  box-shadow: var(--shadow-md);
}
.site-subnav :is(button,a) { border-radius: 12px; font-weight: 550; }
.site-subnav button { color: var(--lg-muted); font-size: 13px; }
.site-subnav a[aria-current] { color: var(--lg-accent); background: var(--lg-tone); font-weight: 750; }
.site-navigation :focus-visible { outline: 3px solid var(--lg-focus); outline-offset: 1px; }
.site-navigation-mobile { display: none; }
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
  .site-navigation-mobile.site-navigation .site-nav-group > button.has-current {
    background: var(--lg-tone);
    color: var(--lg-text);
  }
  .site-navigation-mobile .site-nav-group { position: static; }
  .site-navigation-mobile .site-subnav {
    top: auto; bottom: calc(100% + 10px); left: 0; right: 0; transform: none;
    max-height: min(60dvh, 380px);
  }
}
</style>
