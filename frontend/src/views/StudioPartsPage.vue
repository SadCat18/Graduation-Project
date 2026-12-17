<script setup>
import { computed, nextTick, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import StudioPartsPicker from '../components/studio/StudioPartsPicker.vue'
import AppIcon from '../components/AppIcon.vue'
import {studioCategory,studioCategoryLabels,studioChannels,studioItemTitle,
  studioKey,studioSpecRows,studioVariantSummary} from '../studio/catalog'
import { recipePath, studioPath } from '../studio/studioRecipe'
import { chooseBrowsePart, hasBrowseDraft } from '../studio/studioBrowseSession'

const router=useRouter(), route=useRoute()
const category=computed(()=>studioCategory(route.query.category))
const firstVariant=computed(()=>studioKey(route.query.variant))
const returning=computed(()=>route.query.from==='studio' && hasBrowseDraft())
const returnRoute={path:studioPath,query:{browse:'return'}}
const compared=ref([]), announcement=ref(''), compareHeading=ref(null)
const comparisonCategory=computed(()=>compared.value[0]?.category)
const fields=computed(()=>Array.from(new Map(compared.value.flatMap(item=>studioSpecRows(item,true).map(row=>[row.key,row.label])))))
const itemSpecs=item=>Object.fromEntries(studioSpecRows(item,true).map(row=>[row.key,row.value]))
const differences=computed(()=>new Set(fields.value.filter(([key])=>{
  const values=compared.value.map(item=>itemSpecs(item)[key]).filter(value=>value&&value!=='待核对')
  return new Set(values).size>1
}).map(([key])=>key)))
const notes={
  DECK:'重点看板宽和轴距。同宽度也可能是不同轴距、不同板型。',
  TRUCK:'优先比较轴宽和桥高。',
  WHEEL:'先比轮径和接地宽；只有同一硬度体系的硬度值才适合直接对照。',
  BEARING:'对比轴承材质与每套数量。',
  GRIP:'按砂纸宽和长与实际板面比较，同宽不代表能覆盖同长度。',
  HARDWARE:'区分长度、头型与包装，装垫片时请再次核对螺丝长度。',
  RISER:'垫片越厚，通常需要的桥钉越长。',
  COMPLETE:'先比较整板宽度。'
}
const bodyNote=computed(()=>{
  const base=notes[comparisonCategory.value] || ''
  if (comparisonCategory.value==='TRUCK' && compared.value.length===2) {
    const widths=compared.value.map(item=>item.specs?.axleWidthInch)
    if (widths.every(value=>typeof value==='number'&&Number.isFinite(value)&&value>0) && widths[0]!==widths[1]) {
      return `${base} 这两款轴宽居中安装时，每侧约相差 ${(Math.abs(widths[0]-widths[1])*12.7).toFixed(1)} mm。`
    }
  }
  return base
})
function pick(item) {
  if (item.demo||!studioKey(item.key)||!studioCategory(item.category)) return
  if (route.query.from==='studio' && hasBrowseDraft()) {
    if (!chooseBrowsePart(item)) {
      announcement.value='这件配件已锁定，请回工作室解锁后再换。'
      return
    }
    router.push(returnRoute)
    return
  }
  if (item.category==='COMPLETE') { router.push('/board-assistant'); return }
  router.push(recipePath({[item.category]:item}))
}
function compare(item) {
  if (item.demo||!studioKey(item.key)||!studioCategory(item.category)) return
  if (compared.value.some(row=>row.key===item.key)) {
    announcement.value='这项规格已在对比中。'; return
  }
  if (comparisonCategory.value && comparisonCategory.value!==item.category) {
    announcement.value=`当前在比较${studioCategoryLabels[comparisonCategory.value]}。先清空，再比较其他配件。`
    return
  }
  if (compared.value.length>=3) { announcement.value='最多对比三个规格，移除一个后再加入。'; return }
  compared.value=[...compared.value,item]
  announcement.value=`已加入对比，共 ${compared.value.length} 项。`
}
async function openComparison() {
  await nextTick()
  compareHeading.value?.focus({preventScroll:true})
  compareHeading.value?.scrollIntoView({block:'start'})
}
function remove(item) {
  compared.value=compared.value.filter(row=>row.key!==item.key)
  announcement.value='已移除这项规格。'
}
function clear() {
  compared.value=[]
  announcement.value='已清空对比。'
}
function channelSummary(item) {
  const rows = studioChannels(item)
  const known=rows.filter(row=>row.active).length
  return known ? `${known} 个国内渠道` : rows.length ? '暂无国内渠道' : '暂无渠道资料'
}
</script>

<template>
  <section class="studio-parts-page" aria-label="滑板配件库">
    <header class="parts-hero">
      <div class="parts-hero-copy">
        <h1>滑板配件库</h1>
      </div>
      <RouterLink :to="returning ? returnRoute : studioPath" class="parts-hero-link">
        <AppIcon :name="returning ? 'arrow-left' : 'target'" :size="18" /> {{ returning ? '返回当前搭配' : '去装板' }}
      </RouterLink>
    </header>
    <div v-if="compared.length" class="parts-compare-tray">
      <strong>规格对比 · {{ compared.length }} / 3</strong>
      <span>{{ compared.map(studioVariantSummary).join(' / ') }}</span>
      <button type="button" @click="openComparison">查看对比</button>
    </div>
    <p v-if="announcement" class="parts-page-announcement" role="status">{{ announcement }}</p>
    <StudioPartsPicker :category="category" :initial-variant="firstVariant" :action-label="returning ? '换成此件' : '去搭配'"
      :assembly-only="returning" browse @pick="pick" @compare="compare" />
    <section v-if="compared.length" class="parts-compare-panel">
      <header>
        <div><h2 ref="compareHeading" tabindex="-1">规格对照</h2><p>{{ bodyNote }}</p></div>
        <button type="button" @click="clear">清空对比</button>
      </header>
      <p v-if="compared.length<2" class="parts-page-announcement">再点一个同类配件的「对比」，就能看见差异。</p>
      <div class="parts-compare-grid" :style="{ '--compare-count': compared.length }">
        <article v-for="item in compared" :key="item.key">
          <div><p>{{ studioCategoryLabels[item.category] }}</p><h3>{{ studioItemTitle(item) }}</h3></div>
          <dl>
             <div v-for="[key,label] in fields" :key="key" :class="{ 'different-spec':differences.has(key) }"><dt>{{ label }}<template v-if="differences.has(key)"> · 有差异</template></dt><dd>{{ itemSpecs(item)[key] || '待核对' }}</dd></div>
             <div><dt>外部渠道</dt><dd>{{ channelSummary(item) }}</dd></div>
          </dl>
          <div class="parts-compare-actions">
            <button type="button" @click="remove(item)" :aria-label="`移除 ${studioVariantSummary(item)}`">移除</button>
            <button type="button" class="parts-compare-pick" @click="pick(item)">{{ returning ? '换成此件' : '去搭配' }}</button>
          </div>
        </article>
      </div>
    </section>
  </section>
</template>

<style scoped>
.studio-parts-page { width:min(100%,1240px); margin:0 auto; display:grid; gap:18px; min-width:0; color:var(--lg-text,#172420); }
.parts-hero { display:flex; align-items:center; justify-content:space-between; gap:12px; color:var(--lg-text); padding-top:16px; }
.parts-hero h1 { font-size:clamp(21px, 2.4vw, 34px); margin:0; letter-spacing:-.04em; line-height:1.2; font-weight:730; }
.parts-hero-link,.parts-compare-panel button,.parts-compare-tray button {
  box-sizing:border-box; border-radius:10px; display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:44px;
  padding:6px 11px; border:1px solid var(--lg-border,#d8e0d8); background:var(--lg-surface,#fff); color:var(--lg-text,#172420);
  text-decoration:none; font-size:.81rem; font-weight:680;
}
.parts-hero-link,.parts-compare-actions .parts-compare-pick {
  background:var(--lg-primary,#cce785); color:var(--lg-on-primary,#142319); border-color:transparent;
}
.parts-compare-tray {
  display:flex; align-items:center; flex-wrap:wrap; gap:7px 12px; border:1px solid var(--lg-border,#d8e0d8);
  border-radius:11px; padding:7px 9px 7px 12px; background:var(--lg-soft,#eef1ec); font-size:.82rem; min-width:0;
}
.parts-compare-tray span { flex:1; min-width:min(165px,100%); color:var(--lg-muted,#4b6056); overflow-wrap:anywhere; }
.parts-page-announcement { padding:8px 11px; margin:0; background:var(--lg-soft,#eef1ec); border-radius:8px; color:var(--lg-muted,#4b6056); font-size:.82rem; }
.parts-compare-panel { padding:clamp(12px,3vw,24px); border:1px solid var(--lg-border,#d8e0d8); background:var(--lg-surface,#fff); border-radius:16px; min-width:0; }
.parts-compare-panel header { display:flex; flex-wrap:wrap; align-items:start; justify-content:space-between; gap:7px; }
.parts-compare-panel h2 { margin:0; font-size:1.13rem; scroll-margin-top:110px; }
.parts-compare-panel p { margin:4px 0; color:var(--lg-muted,#4b6056); font-size:.78rem; line-height:1.55; }
.parts-compare-grid { display:grid; grid-template-columns:repeat(var(--compare-count),minmax(0,1fr)); gap:8px; margin-top:8px; }
.parts-compare-grid article { border:1px solid var(--lg-border,#d8e0d8); border-radius:10px; padding:9px; display:grid; gap:6px; min-width:0; }
.parts-compare-grid h3 { margin:0; font-size:.91rem; overflow-wrap:anywhere; }
.parts-compare-grid dl { margin:0; display:grid; gap:5px; }
.parts-compare-grid dl div { border-top:1px solid var(--lg-border,#d8e0d8); padding-top:4px; }
.parts-compare-grid dt,.parts-compare-grid dd { margin:0; font-size:.76rem; overflow-wrap:anywhere; }
.parts-compare-grid dt { color:var(--lg-muted,#4b6056); }
.parts-compare-grid dd { font-weight:650; }
.parts-compare-grid .different-spec dd { color:var(--lg-accent,#175f52); }
.parts-compare-actions { display:flex; flex-wrap:wrap; align-items:center; gap:4px; }
.parts-compare-actions button { padding:5px 6px; }
.studio-parts-page :is(button,a):focus-visible,.parts-compare-panel h2:focus { outline:2px solid var(--lg-focus,#166153); outline-offset:2px; }
@media(max-width:540px) {
  .parts-compare-grid { grid-template-columns:repeat(auto-fit,minmax(min(118px,100%),1fr)); }
}
</style>
