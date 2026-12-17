<script setup>
import { computed, ref, watch } from 'vue'
import EquipmentTypeArt from '../EquipmentTypeArt.vue'
import AppIcon from '../AppIcon.vue'
import { studioArtColor, studioCategoryLabels, studioChannels, studioImage,
  studioItemTitle, studioSpecRows, studioChoice } from '../../studio/catalog'

const props = defineProps({
  card: {type:Object,required:true}, selectedKey:String, preferredKey:String, locked:Boolean,
  actionLabel: {type:String,default:'加入组装'}, allowComplete:Boolean, compact:Boolean
})
const emit = defineEmits(['pick','compare'])
const choice = ref(''), imageFailed = ref(false), expanded = ref(false)
watch(()=>[props.card, props.selectedKey, props.preferredKey],()=>{
  const { variants } = props.card
  const maybe = [props.preferredKey,props.selectedKey,choice.value].find(key=>key && variants.some(row=>row.key===key))
  choice.value = maybe || variants[0]?.key || ''
}, {immediate:true})
const product = computed(()=>props.card.product)
const item = computed(()=>props.card.variants.find(row=>row.key === choice.value))
const primaryPhoto = computed(()=>studioImage(product.value))
watch(primaryPhoto,()=>{ imageFailed.value = false })
const stats = computed(()=>studioSpecRows(item.value))
const channels = computed(()=>studioChannels(item.value))
const isSelected = computed(()=>!!item.value && item.value.key === props.selectedKey)
const holdsSelection = computed(()=>props.card.variants.some(row=>row.key === props.selectedKey))
const canPick = computed(()=>!!item.value && !props.locked && !isSelected.value
  && (props.allowComplete || product.value.category!=='COMPLETE'))
const categoryLabel = computed(()=>studioCategoryLabels[product.value.category])
const productTitle = computed(()=>studioItemTitle(product.value))
</script>

<template>
  <article :class="['studio-part-card', { 'is-picked':isSelected, 'is-compact':compact }]" :style="studioArtColor(product.category)">
    <div class="studio-part-top">
      <div class="studio-part-art">
        <img v-if="primaryPhoto && !imageFailed" :src="primaryPhoto" :alt="productTitle" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="imageFailed = true" />
        <EquipmentTypeArt v-else :category="categoryLabel === '桥钉' ? '螺丝' : categoryLabel" />
      </div>
      <div class="studio-part-content">
        <span v-if="!compact" class="studio-part-note">{{ categoryLabel }}</span>
        <h3>{{ productTitle }}</h3>
        <select v-if="card.variants.length > 1" v-model="choice" :aria-label="`选择 ${productTitle} 规格`">
          <option v-for="variant in card.variants" :key="variant.key" :value="variant.key">
            {{ studioChoice(variant, card.variants) }}{{ variant.key === selectedKey && !isSelected ? '（已装）' : '' }}
          </option>
        </select>
        <p v-else-if="stats.length" class="studio-part-note">{{ studioChoice(item) }}</p>
        <p v-else-if="!item" class="studio-part-note">暂无可选规格</p>
      </div>
      <span v-if="isSelected" class="studio-picked" role="img" aria-label="已装上"><AppIcon name="check" :size="19" :stroke="2.5" /></span>
      <button v-else-if="compact && item" type="button" class="studio-part-pick" :disabled="!canPick"
        :aria-label="actionLabel" :title="actionLabel" @click="emit('pick',item)"><AppIcon name="plus" :size="20" /></button>
    </div>
    <footer v-if="item" class="studio-part-actions">
      <button type="button" class="studio-detail-toggle" :aria-expanded="expanded" :aria-controls="'studio-details-' + product.key" @click="expanded = !expanded">
        详情 <svg width="13" height="13" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.6" fill="none" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg>
      </button>
      <button v-if="!item.demo || compact" type="button" class="studio-part-compare" @click="emit('compare',item)">对比</button>
      <slot v-if="holdsSelection && (isSelected || locked)" name="lock" />
      <button v-if="!compact && !isSelected" type="button" class="studio-part-pick" :disabled="!canPick" @click="emit('pick',item)">{{ actionLabel }}</button>
    </footer>
    <div v-if="item" v-show="expanded" :id="'studio-details-' + product.key" class="studio-part-details">
      <dl v-if="stats.length" class="studio-part-stats">
        <div v-for="row in stats" :key="row.key"><dt>{{ row.label }}</dt><dd>{{ row.value }}</dd></div>
      </dl>
      <p v-if="product.description" class="studio-description">{{ product.description }}</p>
      <p v-if="!stats.length && !product.description && !channels.length" class="studio-part-note">暂无更多信息</p>
      <ul v-if="channels.length" class="studio-buy-links">
        <li v-for="(channel,i) in channels" :key="channel.href || i">
          <a v-if="channel.href" :href="channel.href" rel="noopener noreferrer" target="_blank">{{ channel.label }} <AppIcon name="link" :size="13" /></a>
          <span v-else>{{ channel.label }}</span>
          <span class="studio-part-note">{{ [channel.domain,channel.checkedAt].filter(Boolean).join(' · ') }}</span>
          <span v-if="channel.price" class="studio-part-note">{{ channel.priceKind || '记录价' }} {{ channel.price }}<template v-if="channel.packaging"> · {{ channel.packaging }}</template></span>
          <span v-if="channel.note" class="studio-part-note">{{ channel.note }}</span>
        </li>
      </ul>
      <slot v-if="isSelected" name="remove" />
    </div>
  </article>
</template>

<style scoped>
.studio-part-card {
  min-width: 0; padding: 14px 14px 6px; border: 1px solid var(--lg-border); border-radius: 16px;
  background: var(--lg-surface); color: var(--lg-text);
}
.studio-part-card.is-compact { padding: 13px 12px 3px; border: 0; background: transparent; }
.studio-part-card.is-picked { background: color-mix(in srgb, var(--lg-accent) 9%, var(--lg-surface)); }
.studio-part-top { display: grid; grid-template-columns: clamp(64px, 25%, 110px) minmax(0,1fr); gap: 12px; align-items: center; }
.is-compact .studio-part-top { grid-template-columns: clamp(56px, 20%, 80px) minmax(0,1fr) auto; gap: 10px; }
.studio-part-art {
  isolation: isolate; aspect-ratio: 1; position: relative; overflow: hidden; border-radius: 12px;
  background: radial-gradient(ellipse at 30% 20%,rgb(var(--part-rgb) / .18),transparent 90%),var(--lg-soft);
}
.studio-part-art img { width: 100%; height: 100%; display: block; object-fit: contain; }
.studio-part-art :deep(.equipment-type-art) { padding: 0; background: none; display: grid; place-items: center; height: 100%; color: var(--lg-accent); }
.studio-part-art :deep(svg) { width: 112%; height: 85%; max-height: 80px; }
.studio-part-art :deep(figcaption) { display: none; }
.studio-part-content { min-width: 0; }
.studio-part-content h3 { font-size: 15px; font-weight: 650; line-height: 1.4; letter-spacing: -.01em; margin: 0; overflow-wrap: anywhere; }
.studio-part-content select {
  display: block; box-sizing: border-box; width: 100%; max-width: 240px; min-width: 0; min-height: 44px; height: auto;
  margin: 3px 0 0; padding: 5px 24px 5px 8px; white-space: nowrap; text-overflow: ellipsis;
  font-size: 13px; color: var(--lg-text); background-color: var(--lg-surface); border: 1px solid var(--lg-border); border-radius: 10px;
}
.studio-part-note,.studio-description { color: var(--lg-muted); font-size: 13px; margin: 0; line-height: 1.5; overflow-wrap: anywhere; }
.studio-part-content p { margin-top: 5px; }
.studio-part-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 0 8px; margin-top: 2px; }
.studio-part-card button,.studio-picked {
  min-width: 44px;min-height: 44px; padding: 0 6px; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  font-size: 13px; font-weight: 520; border-radius: 9px; border: none; margin: 0; background: transparent; color: var(--lg-muted);
}
.studio-part-card button:not(:disabled):hover { background: var(--lg-soft); color: var(--lg-accent); }
.studio-part-actions .studio-part-pick,.is-compact .studio-part-top .studio-part-pick:not(:disabled):hover {
  background: var(--lg-primary); color: var(--lg-on-primary); padding-inline: 12px; margin-left: auto;
}
.is-compact .studio-part-top .studio-part-pick,.studio-picked { background: var(--lg-soft); border-radius: 50%; color: var(--lg-text); }
.is-compact .studio-part-top .studio-part-pick:not(:disabled):hover { padding-inline: 0; margin-left: 0; }
.studio-picked { color: var(--lg-accent); background: transparent; }
.studio-part-card button:disabled { opacity: .42; cursor: not-allowed; }
.studio-detail-toggle[aria-expanded=true] svg { rotate: 180deg; }
.studio-part-details { padding: 10px 3px; border-top: 1px solid var(--lg-border); }
.studio-part-stats { display: grid; gap: 5px; margin: 0 0 8px; min-width: 0; }
.studio-part-stats div { display: flex; column-gap: 12px; align-items: baseline; justify-content: space-between; }
.studio-part-stats dt,.studio-part-stats dd { font-size: 13px; margin: 0; overflow-wrap: anywhere; }
.studio-part-stats dt { color: var(--lg-muted); flex: none; }
.studio-part-stats dd { font-weight: 620; text-align: end; }
.studio-buy-links { margin: 8px 0 0; padding: 0; list-style: none; display: grid; gap: 6px; }
.studio-buy-links li { display: grid; gap: 2px; font-size: 13px; overflow-wrap: anywhere; }
.studio-buy-links a {
  min-height: 44px; font-weight: 650; display: inline-flex; align-items: center; flex-wrap: wrap;
  gap: 4px; width: fit-content; max-width: 100%; color: var(--lg-accent);
}
.studio-part-card :is(button,select,a):focus-visible { outline: 2px solid var(--lg-focus); outline-offset: 2px; }
@media (max-width: 390px) {
  .studio-part-card.is-compact { padding-inline: 8px; }
  .is-compact .studio-part-top { grid-template-columns: 52px minmax(0,1fr) auto; gap: 7px; }
  .studio-part-content h3 { font-size: 14px; }
}
</style>
