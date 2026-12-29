<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { studyParts } from '../../studio/studioDemo'
import StudioProjection from './StudioProjection.vue'
import { normalizeBoardScene, normalizeStageView, STUDIO_SLOTS } from '../../studio/sceneDimensions'

const props = defineProps({
  selection: { type: Object, default: () => ({}) },
  view: { type: String, default: 'assembled' },
  activeCategory: { type: String, default: 'DECK' },
  interactive: { type: Boolean, default: true },
  picking: Boolean
})
const emit = defineEmits(['select', 'available'])
const stage = ref(null), canvas = ref(null), hotspots = ref({}), hovered = ref('')
const modelKeys = ref({})
const renderState = ref(props.interactive ? 'loading' : 'static')
const descriptor = useId()
const view = computed(() => normalizeStageView(props.view))
const viewName = computed(() => ({ assembled:'斜视', top:'俯视', exploded:'拆解', side:'侧视' })[view.value])
const photo = computed(() => '/board-studio/' + (view.value === 'assembled' ? 'hero' : view.value) + '.webp')
const sceneSpec = computed(() => normalizeBoardScene(props.selection))
const stageEmpty = computed(() => !Object.values(sceneSpec.value.present).some(Boolean))
const highlightedCategory = computed(() => props.picking ? props.activeCategory : '')
const baseSlots = Object.keys(STUDIO_SLOTS).filter(key => key !== 'RISER')
const referencePoster = computed(() => {
  const { present, assumed, dimensions:d } = sceneSpec.value
  return renderState.value !== 'live' && !assumed.length
    && baseSlots.every(key => present[key] && props.selection[key].key === studyParts[key]?.[0]?.key) && !present.RISER
    && Math.abs(d.deckWidth-20.955)<.001 && Math.abs(d.deckLength-81.153)<.001
    && Math.abs(d.deckWheelbase-36.195)<.001 && Math.abs(d.axleWidth-20.955)<.001
    && d.truckHeight===5.5 && d.wheelDiameter===5.2 && d.wheelWidth===3.2
})
const posterPositions = {
  assembled:{DECK:[568,249],TRUCK:[291,415],WHEEL:[315,452],GRIP:[448,321],BEARING:[719,420],HARDWARE:[644,306]},
  top:{DECK:[770,343],GRIP:[473,353],HARDWARE:[666,322]},
  side:{DECK:[530,327],TRUCK:[268,364],WHEEL:[255,397],BEARING:[692,395],GRIP:[484,329]},
  exploded:{DECK:[514,304],TRUCK:[586,476],WHEEL:[542,549],BEARING:[451,250]}
}
const posterHotspots = computed(() => {
  const lookup=posterPositions[view.value] || {}
  const keys=[props.activeCategory,'DECK','TRUCK','WHEEL']
  return [...new Set(keys)].filter(key => lookup[key]).map(key=>({key,point:lookup[key],label:STUDIO_SLOTS[key]}))
})
const showHotspots = computed(() => {
  const use = renderState.value === 'live' ? hotspots.value : null
  if (!use) return []
  const featured = [hovered.value, highlightedCategory.value]
  if (props.picking && view.value === 'exploded') featured.push('DECK','TRUCK','WHEEL')
  return [...new Set(featured)].filter(key => STUDIO_SLOTS[key] && use[key]).map(key => ({
    key, label: STUDIO_SLOTS[key], x: use[key][0], y: use[key][1]
  }))
})
let engine = null, mounted = false, near = false, onPage = true, booting = false, ticket = 0, drag = null
let resizeObserver, intersectionObserver, motion, lastAnchorKey = ''

function clearFrame() {
  modelKeys.value = {}
  if (stage.value) {
    delete stage.value.dataset.cameraPose
    delete stage.value.dataset.frameCount
  }
}
function fail() {
  if (!mounted || !props.interactive) return
  renderState.value = 'fallback'
  clearFrame()
  emit('available', false)
  if (engine) { engine.dispose(); engine = null }
  drag = null
}
async function start() {
  if (!mounted || !near || !props.interactive || engine || booting || renderState.value === 'fallback') return
  booting = true
  const current = ++ticket
  try {
    // Do not request or parse the engine at all on a browser that cannot provide WebGL 2.
    const webgl = canvas.value?.getContext('webgl2', {
      alpha:true, antialias:true, powerPreference:'default', depth:true
    })
    if (!webgl) { fail(); return }
    // The product route and the poster paint before the renderer is downloaded.
    const { createStageRenderer } = await import(/* webpackChunkName: "skate-board-3d" */ '../../studio/sceneRenderer')
    await nextTick()
    if (current !== ticket || !mounted || !near || !props.interactive || !canvas.value) return
    engine = createStageRenderer(canvas.value, {
      view: view.value, selection: props.selection, activeCategory: highlightedCategory.value, reduced: motion?.matches,
      ready() {
        if (!mounted || current !== ticket) return
        renderState.value = 'live'; emit('available', true)
      },
      frame(projected, count, models, pose) {
        if (!mounted || current !== ticket) return
        const key = JSON.stringify(projected)
        if (lastAnchorKey !== key) { lastAnchorKey = key; hotspots.value = projected }
        // A read-only observable render count supports idle-frame regression tests.
        if (['DECK','TRUCK','WHEEL'].some(slot => modelKeys.value[slot] !== models[slot])) modelKeys.value = models
        if (stage.value) {
          stage.value.dataset.frameCount = String(count)
          stage.value.dataset.cameraPose = pose
        }
      },
      failure: fail
    })
    engine.setVisible(near && onPage)
  } catch {
    if (current === ticket) fail()
  } finally {
    booting = false
    if (current !== ticket && props.interactive && mounted && near && !engine && renderState.value !== 'fallback') void start()
  }
}

function retry() {
  renderState.value = 'loading'
  // On context loss remount the canvas, never reuse the lost GL context.
  ++ticket
  nextTick(start)
}
defineExpose({ retry })
const canvasKey = computed(() => renderState.value === 'fallback' ? 'fallback' : 'scene')

function resized() { engine?.resize() }
function visible() {
  onPage = document.visibilityState !== 'hidden'
  engine?.setVisible(near && onPage)
}
function motionChanged(event) { engine?.reducedMotion(event.matches) }

onMounted(() => {
  mounted = true
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(resized)
    resizeObserver.observe(stage.value)
  } else window.addEventListener('resize', resized)
  motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  if (motion?.addEventListener) motion.addEventListener('change', motionChanged)
  else motion?.addListener?.(motionChanged)
  document.addEventListener('visibilitychange', visible); visible()
  if (typeof IntersectionObserver !== 'undefined') {
    intersectionObserver = new IntersectionObserver(([entry]) => {
      near = entry.isIntersecting
      engine?.setVisible(near && onPage)
      if (near) void start()
    }, { rootMargin: '40px' })
    intersectionObserver.observe(stage.value)
  } else { near = true; void start() }
})

onBeforeUnmount(() => {
  mounted = false; ++ticket
  resizeObserver?.disconnect(); intersectionObserver?.disconnect()
  window.removeEventListener('resize', resized)
  document.removeEventListener('visibilitychange', visible)
  if (motion?.removeEventListener) motion.removeEventListener('change', motionChanged)
  else motion?.removeListener?.(motionChanged)
  engine?.dispose(); engine = null; drag = null
})

watch(() => props.interactive, enabled => {
  if (!enabled) {
    ++ticket
    engine?.dispose(); engine = null; drag = null; renderState.value = 'static'; clearFrame()
  } else { renderState.value = 'loading'; nextTick(start) }
})
watch(view, value => engine?.setView(value))
watch(highlightedCategory, value => engine?.setActive(value))
watch([() => props.selection, () => sceneSpec.value.signature], () => engine?.setSelection(props.selection))

function select(key) {
  if (STUDIO_SLOTS[key]) emit('select', key)
}
function startDrag(event) {
  if (!engine || renderState.value !== 'live' || !event.isPrimary || (event.pointerType !== 'touch' && event.button !== 0)) return
  drag = { id:event.pointerId, x:event.clientX, y:event.clientY, fromX:event.clientX, fromY:event.clientY, moved:false }
}
function dragMouse(event) {
  if (!engine || renderState.value !== 'live') return
  if (!drag || drag.id !== event.pointerId) {
    if (event.pointerType === 'mouse') hovered.value = engine.pick(event.clientX, event.clientY)
    return
  }
  const dist = Math.hypot(event.clientX-drag.fromX, event.clientY-drag.fromY)
  if (!drag.moved && dist >= 5) {
    if (event.pointerType === 'touch' && Math.abs(event.clientY-drag.fromY) > Math.abs(event.clientX-drag.fromX)) return
    drag.moved = true; hovered.value = ''
    event.currentTarget.setPointerCapture?.(event.pointerId)
    engine.setDragging(true)
  }
  if (drag.moved) engine.orbit(event.clientX-drag.x, event.clientY-drag.y)
  drag.x=event.clientX; drag.y=event.clientY
}
function finishDrag(event, cancel = false) {
  if (!drag || drag.id !== event.pointerId) return
  if (!cancel && !drag.moved && Math.hypot(event.clientX-drag.fromX,event.clientY-drag.fromY) < 5) {
    const key = engine?.pick(event.clientX,event.clientY)
    if (key) select(key)
  }
  if (drag.moved) engine?.setDragging(false)
  drag = null
}
function keyboard(event) {
  if (!engine || renderState.value !== 'live' || event.altKey || event.ctrlKey || event.metaKey) return
  const directions = { ArrowLeft:[-15,0], ArrowRight:[15,0], ArrowUp:[0,-11], ArrowDown:[0,11] }
  if (directions[event.key]) { event.preventDefault(); engine.orbit(...directions[event.key]) }
  if (event.key === 'Home') { event.preventDefault(); engine.setView(view.value) }
}
</script>

<template>
  <figure ref="stage" class="board-stage" data-testid="board-stage"
    :data-render-state="renderState" :data-view="view"
    :data-model-deck="modelKeys.DECK" :data-model-truck="modelKeys.TRUCK" :data-model-wheel="modelKeys.WHEEL"
    :data-deck-width="sceneSpec.dimensions.deckWidth.toFixed(3)"
    :data-axle-width="sceneSpec.dimensions.axleWidth.toFixed(3)"
    :data-wheel-diameter="sceneSpec.dimensions.wheelDiameter.toFixed(2)">
    <div class="board-stage-visual">
      <template v-if="referencePoster">
        <img class="board-stage-poster" data-testid="studio-stage-fallback" :src="photo" alt="" draggable="false"
          loading="eager" decoding="sync" :fetchpriority="view === 'assembled' ? 'high' : 'auto'" aria-hidden="true">
        <svg class="board-stage-poster-picks" viewBox="0 0 960 688" aria-label="示范板的配件位置">
          <g v-for="hotspot in posterHotspots" :key="hotspot.key" :transform="'translate('+hotspot.point.join(' ')+')'"
            role="button" tabindex="0" :aria-label="'选择'+hotspot.label" :aria-pressed="highlightedCategory === hotspot.key"
            @click="select(hotspot.key)" @keydown.enter.prevent="select(hotspot.key)" @keydown.space.prevent="select(hotspot.key)">
            <circle r="7" class="poster-hit" /><circle r="6" class="poster-mark" /><title>选择{{ hotspot.label }}</title>
          </g>
        </svg>
      </template>
      <StudioProjection v-else-if="renderState !== 'live'" data-testid="studio-stage-fallback"
        :view="view" :scene="sceneSpec" :active-category="activeCategory" :picking="picking" @select="select" />
      <p v-if="renderState === 'live' && stageEmpty" class="board-stage-empty">还没选配件</p>
      <canvas v-if="interactive && renderState !== 'fallback'" :key="canvasKey" ref="canvas"
        class="board-stage-canvas" :class="{ready: renderState === 'live'}"
        data-testid="studio-renderer" :aria-label="'滑板 3D '+viewName"
        :aria-describedby="descriptor" :aria-hidden="renderState !== 'live' ? 'true' : undefined"
        :tabindex="renderState === 'live' ? 0 : -1" @keydown="keyboard"
        @pointerdown="startDrag" @pointermove="dragMouse" @pointerup="finishDrag"
        @pointercancel="finishDrag($event,true)" @lostpointercapture="finishDrag($event,true)"
        @pointerleave="hovered = ''; if (!drag?.moved) drag = null"></canvas>
      <button v-for="hotspot in showHotspots" :key="hotspot.key" type="button"
        class="board-hotspot" :class="{selected: highlightedCategory === hotspot.key, 'flip-label': hotspot.x > 84}"
        :style="{left: hotspot.x+'%', top: hotspot.y+'%'}" :aria-label="'选择'+hotspot.label"
        :aria-pressed="highlightedCategory === hotspot.key" @click="select(hotspot.key)">
        <span class="board-hotspot-dot" aria-hidden="true"></span>
        <span class="board-hotspot-text" aria-hidden="true">{{ hotspot.label }}</span>
      </button>
    </div>
    <figcaption :id="descriptor" class="board-stage-caption">
      <span v-if="renderState === 'loading'" role="status">载入 3D…</span>
      <span v-else-if="renderState === 'fallback'" role="status">当前环境不支持实时 3D，已切换为二维示意预览，原选配件已保留。</span>
      <span v-else class="board-stage-help">{{ renderState === 'live' ? '拖动或使用方向键旋转，点按选择配件。' : '滑板预览图，点按选择配件。' }}</span>
    </figcaption>
  </figure>
</template>

<style scoped>
.board-stage{width:100%;height:100%;position:relative;isolation:isolate;margin:0;min-width:0;min-height:0;
  --stage-line:color-mix(in srgb,var(--lg-accent,#357365) 19%,transparent);
  --stage-ink:var(--lg-text,#243f36);
  color:var(--stage-ink);overflow:hidden;border-radius:inherit}
.board-stage-visual{position:absolute;inset:2% 2.5% 4%;isolation:isolate}
.board-stage-empty{position:absolute;inset:50% 0 auto;margin:0;text-align:center;color:var(--lg-muted);font-size:14px;pointer-events:none}
.board-stage-poster,.board-stage-poster-picks,.board-stage-canvas{position:absolute;inset:0;width:100%;height:100%;user-select:none;-webkit-user-select:none}
.board-stage-poster{object-fit:contain;pointer-events:none}
.board-stage-poster-picks{pointer-events:none}
.board-stage-poster-picks g{cursor:pointer;outline:none}
.board-stage-poster-picks .poster-hit{fill:transparent;stroke:transparent;stroke-width:34px;vector-effect:non-scaling-stroke;pointer-events:all}
.board-stage-poster-picks .poster-mark{opacity:0;fill:#225644;stroke:#e5f5e9;stroke-width:1.6px;vector-effect:non-scaling-stroke;pointer-events:none}
.board-stage-poster-picks g:is(:hover,:focus-visible,[aria-pressed="true"]) .poster-mark{opacity:1;fill:#c7f2c0;stroke:#2b553e;stroke-width:3px}
.board-stage-canvas{opacity:0;pointer-events:none;touch-action:pan-y;cursor:grab;outline:none}
.board-stage-canvas.ready{opacity:1;pointer-events:auto}
.board-stage-canvas:focus-visible{box-shadow:inset 0 0 0 2px var(--lg-focus,#175f52);border-radius:12px}
.board-stage-canvas:active{cursor:grabbing}
.board-stage-caption{position:absolute;inset:auto 14px 10px;font-size:12px;line-height:1.5;color:var(--lg-muted,#4b6056);pointer-events:none}
.board-stage-help{position:absolute;inline-size:1px;block-size:1px;clip-path:inset(50%);overflow:hidden;white-space:nowrap}
.board-hotspot{position:absolute;z-index:2;padding:0;translate:-50% -50%;transform:none;transition:none;overflow:visible;
  display:grid;place-items:center;background:none;border:0;box-shadow:none;width:40px;height:40px;color:var(--stage-ink);cursor:pointer}
.board-hotspot::before{content:none}
.board-hotspot:focus-visible{outline:2px solid var(--lg-focus,#175f52);border-radius:50%}
.board-hotspot-dot{width:11px;height:11px;display:block;border:2px solid #f4faf5;border-radius:50%;background:#225644;
  box-shadow:0 0 0 3px #3a876a50,0 2px 6px #102f2680}
.board-hotspot.selected .board-hotspot-dot{background:#aeefba;border-color:#244e39;box-shadow:0 0 0 4px #a4eab27a,0 2px 6px #102f2680}
.board-hotspot-text{position:absolute;left:calc(50% + 9px);top:50%;transform:translateY(-50%);white-space:nowrap;
  padding:4px 7px;border:1px solid var(--stage-line);border-radius:7px;background:var(--lg-surface,#fff);
  color:var(--stage-ink);font-size:10px;font-weight:650;line-height:1.2;box-shadow:0 2px 8px #142e2328;
  visibility:hidden;pointer-events:none}
.board-hotspot.flip-label .board-hotspot-text{left:auto;right:calc(50% + 9px)}
.board-hotspot:is(.selected,:focus-visible,:hover) .board-hotspot-text{visibility:visible}
@media(max-width:620px){
  .board-stage-visual{inset:0 2% 2%}
  .board-hotspot{width:44px;height:44px}
}
</style>
