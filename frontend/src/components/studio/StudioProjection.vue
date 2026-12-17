<script setup>
import { computed } from 'vue'
import { STUDIO_SLOTS } from '../../studio/sceneDimensions'
import { projectBoardDiagram } from '../../studio/sceneProjection'
const props = defineProps({ scene:{type:Object, required:true},view:String,activeCategory:String,picking:Boolean })
const emit = defineEmits(['select'])
const view = computed(() => projectBoardDiagram(props.scene,props.view))
const labels = computed(() => {
  const active = props.activeCategory, lookup = view.value.labels
  const keys = props.view==='exploded' ? [active,'DECK','TRUCK','WHEEL'] : [active,'DECK']
  return [...new Set(keys)].filter(key => lookup[key] && STUDIO_SLOTS[key]).map(key=>({ key, point:lookup[key], label:STUDIO_SLOTS[key] }))
})
</script>

<template>
  <div class="stage-projection">
    <svg :viewBox="'0 0 '+view.width+' '+view.height" aria-label="滑板预览图">
      <path v-for="(poly,i) in view.polys" :key="poly.category+'-'+i" :d="poly.d" :class="poly.cls"
        :data-projected-part="poly.category" @click="emit('select',poly.category)" />
      <g v-for="{key,point,label} in labels" :key="key" class="projection-target" role="button" tabindex="0"
        :aria-label="'选择'+label" :aria-pressed="picking && key === activeCategory" :transform="'translate('+point.join(' ')+')'"
        @click="emit('select',key)" @keydown.enter.prevent="emit('select',key)" @keydown.space.prevent="emit('select',key)">
        <circle r="15" class="projection-hitbox" />
        <circle r="4" class="projection-marker" />
        <title>选择{{ label }}</title>
      </g>
    </svg>
    <p v-if="view.empty">还没选配件</p>
  </div>
</template>

<style scoped>
.stage-projection{width:100%;height:100%;position:relative;display:grid;place-items:center;
  --line:color-mix(in srgb,#173e31 65%,var(--lg-text,#254b3b));--rail:#ad8057;--rim:#faf0d6;
  --urethane:#d9c49a;--gear:#819993;--accent:var(--lg-accent,#1e6150)}
.stage-projection svg{width:100%;height:100%;display:block;overflow:visible}
.stage-projection path{vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-width:1;stroke:var(--line);cursor:pointer}
.stage-projection path:is(.wheel-wall,.deck-rail){stroke:none}
.stage-projection .deck-wood{fill:#b69a72;stroke:#726047}
.stage-projection .deck-rail{fill:var(--rail)}
.stage-projection .deck-lacquer{fill:#356355;stroke:var(--line)}
.stage-projection .deck-outline{fill:color-mix(in srgb,var(--lg-surface,#fff) 35%,transparent);
  stroke:var(--accent);stroke-width:1.4;stroke-dasharray:4 6;opacity:.65}
.stage-projection .grip{fill:#343b38;stroke:#7d8c81}
.stage-projection .truck,.stage-projection .bearing{fill:#9eb0ac}
.stage-projection .truck-pivot,.stage-projection .truck-axle{fill:none;stroke:var(--gear);stroke-linecap:round;stroke-width:4}
.stage-projection .riser,.stage-projection .bearing-inner{fill:#4a685e}
.stage-projection .wheel-wall{fill:var(--urethane)}
.stage-projection .wheel-face{fill:var(--rim);stroke-width:1}
.stage-projection .wheel-ink{fill:none;stroke:#7d9879;stroke-width:.9}
.stage-projection .hardware{fill:#b9b7a7;stroke:#283631}
.projection-target{cursor:pointer;outline:none}
.projection-target .projection-hitbox{fill:transparent;stroke:none}
.projection-target .projection-marker{opacity:0;fill:#225644;stroke:#e0f2e4;stroke-width:1.5;vector-effect:non-scaling-stroke}
.projection-target:is(:hover,:focus-visible,[aria-pressed="true"]) .projection-marker{opacity:1;fill:#cef2be;stroke:#295440;stroke-width:2.5}
.stage-projection p{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);margin:0;font-size:13px;font-weight:650;
  white-space:nowrap;color:var(--lg-muted,#4b6056);pointer-events:none}
</style>
