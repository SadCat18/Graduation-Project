<script setup>
import { computed, ref, watch } from 'vue'
import EquipmentTypeArt from '../EquipmentTypeArt.vue'
import AppIcon from '../AppIcon.vue'
import {studioArtColor,studioCategoryLabels,studioChannels,studioImage,
  studioItemTitle,studioSpecRows,studioVariantSummary} from '../../studio/catalog'

const props=defineProps({
  card:{type:Object,required:true}, selectedKey:String, preferredKey:String, locked:Boolean,
  actionLabel:{type:String,default:'加入组装'}, allowComplete:Boolean
})
const emit=defineEmits(['pick','compare'])
const choice=ref(''), imageFailed=ref(false)
watch(()=>[props.card, props.selectedKey, props.preferredKey],()=>{
  const {variants}=props.card
  const maybe=[props.preferredKey,props.selectedKey,choice.value].find(key=>key&&variants.some(row=>row.key===key))
  choice.value=maybe||variants[0]?.key||''
}, {immediate:true})
const product=computed(()=>props.card.product)
const item=computed(()=>props.card.variants.find(row=>row.key===choice.value))
const primaryPhoto=computed(()=>studioImage(product.value))
watch(primaryPhoto,()=>{imageFailed.value=false})
const stats=computed(()=>studioSpecRows(item.value).slice(0,4))
const channels=computed(()=>studioChannels(item.value))
const checkedChannel=computed(()=>channels.value.find(row=>row.active)||null)
const isSelected=computed(()=>!!item.value && item.value.key===props.selectedKey)
const canPick=computed(()=>!!item.value && (!props.locked) && !isSelected.value
  && (props.allowComplete || product.value.category!=='COMPLETE'))
const categoryLabel=computed(()=>studioCategoryLabels[product.value.category])
const sourceCaption=computed(()=>item.value?.demo?'非商品示例'
  : item.value?.verificationStatus==='VERIFIED'?'有核对规格':'来源记录 · 规格可核对')
</script>

<template>
  <article :class="['studio-part-card', { 'is-picked':isSelected, 'is-demo':product.demo }]" :style="studioArtColor(product.category)">
    <div class="studio-part-top">
      <div class="studio-part-art">
        <img v-if="primaryPhoto && !imageFailed" :src="primaryPhoto" :alt="studioItemTitle(product)" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="imageFailed = true" />
        <EquipmentTypeArt v-else :category="categoryLabel==='桥钉' ? '螺丝' : categoryLabel" />
        <span v-if="!primaryPhoto || imageFailed" class="studio-art-label">类别示意</span>
      </div>
      <div class="studio-part-content">
        <div class="studio-part-kicker">
          <span>{{ categoryLabel }}<template v-if="product.brand && !product.demo"> · {{ product.brand }}</template></span>
          <span v-if="product.demo">仅示意</span><span v-else-if="isSelected">本套已选</span>
        </div>
        <h3>{{ studioItemTitle(product) }}</h3>
        <div v-if="card.variants.length > 1" class="studio-options">
          <label :for="'studio-option-'+product.key">规格 <span>{{ card.variants.length }} 个</span></label>
          <select :id="'studio-option-'+product.key" v-model="choice" :aria-label="`选择 ${studioItemTitle(product)} 规格`">
            <option v-for="variant in card.variants" :key="variant.key" :value="variant.key">{{ studioVariantSummary(variant) }}</option>
          </select>
        </div>
        <p v-else-if="stats.length === 0" class="studio-part-note">{{ item ? '尺寸参数待核对' : '该型号暂无可选规格' }}</p>
        <dl v-if="stats.length" class="studio-part-stats">
          <div v-for="row in stats" :key="row.key"><dt>{{ row.label }}</dt><dd>{{ row.value }}</dd></div>
        </dl>
      </div>
    </div>

    <footer v-if="item" class="studio-part-actions">
      <span v-if="checkedChannel" class="studio-part-state"><span aria-hidden="true"></span>有已核对渠道</span>
      <span v-else class="studio-part-note">{{ sourceCaption }}</span>
      <div class="studio-buttons">
        <button v-if="!item.demo" type="button" class="studio-part-compare" @click="emit('compare',item)">对比</button>
        <button type="button" class="studio-part-pick" :disabled="!canPick" @click="emit('pick',item)">
          <AppIcon v-if="!isSelected" name="plus" :size="16" />{{ isSelected ? '已加入' : actionLabel }}
        </button>
      </div>
    </footer>

    <details v-if="!product.demo && (product.description || channels.length)" class="studio-part-details">
      <summary>资料与外链 <span v-if="channels.length">{{ channels.length }}</span></summary>
      <p v-if="product.description" class="studio-part-description">{{ product.description }}</p>
      <p v-if="!checkedChannel" class="studio-part-note">暂无已核对的国内规格购买链接。</p>
      <ul v-if="channels.length" class="studio-buy-links">
        <li v-for="(channel,i) in channels" :key="channel.href || i">
          <a v-if="channel.href" :href="channel.href" rel="noopener noreferrer" target="_blank">{{ channel.label }} <AppIcon name="link" :size="13" /></a>
          <span v-else>{{ channel.label }}</span>
          <span class="studio-part-note">{{ [channel.domain,channel.checkedAt && '核对 '+channel.checkedAt].filter(Boolean).join(' · ') }}</span>
          <span v-if="channel.price" class="studio-part-note">{{ channel.priceKind || '原记录' }} {{ channel.price }}<template v-if="channel.packaging"> · {{ channel.packaging }}</template></span>
          <span v-if="channel.note" class="studio-part-note">{{ channel.note }}</span>
        </li>
      </ul>
    </details>
  </article>
</template>

<style scoped>
.studio-part-card {
  min-width:0; overflow:hidden; border:1px solid var(--lg-border,#d8e0d8); border-radius:15px;
  background:var(--lg-surface,#fff); color:var(--lg-text,#172420);
}
.studio-part-card.is-picked { border-color:var(--lg-accent,#175f52); }
.studio-part-top { display:grid; grid-template-columns:clamp(72px,24%,116px) minmax(0,1fr); gap:12px; align-items:start; padding:12px; }
.studio-part-art {
  isolation:isolate; aspect-ratio:1/1; position:relative; overflow:hidden; border-radius:11px;
  background:radial-gradient(ellipse at 30% 20%,rgb(var(--part-rgb) / .23),transparent 80%),var(--lg-soft,#eef1ec);
}
.studio-part-art img { width:100%; height:100%; display:block; object-fit:contain; }
.studio-part-art :deep(.equipment-type-art) { padding:0; background:none; display:grid; place-items:center; height:100%; color:var(--lg-accent,#175f52); }
.studio-part-art :deep(svg) { width:116%; height:84%; max-height:80px; margin-top:-6%; }
.studio-part-art :deep(figcaption) { display:none; }
.studio-art-label { position:absolute; bottom:6px; inset-inline:0; text-align:center; font-size:10px; letter-spacing:.04em; color:var(--lg-muted,#4b6056); }
.studio-part-content { min-width:0; }
.studio-part-kicker { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:2px 8px; color:var(--lg-muted,#4b6056); font-size:.74rem; line-height:1.35; }
.studio-part-kicker span+span { color:var(--lg-accent,#175f52); }
.studio-part-content h3 { font-size:.98rem; line-height:1.35; letter-spacing:-.015em; margin:4px 0 7px; overflow-wrap:anywhere; }
.studio-options label { font-size:.74rem; font-weight:650; color:var(--lg-muted,#4b6056); margin:0 0 2px; display:flex; gap:6px; align-items:baseline; }
.studio-options label span { font-weight:400; }
.studio-options select {
  display:block; box-sizing:border-box; width:100%; min-width:0; min-height:44px; height:auto; padding:5px 25px 5px 8px;
  margin:0; white-space:nowrap; text-overflow:ellipsis; font-size:.8rem; color:var(--lg-text,#172420);
  background-color:var(--lg-surface,#fff); border:1px solid var(--lg-input-border,#809188); border-radius:8px;
}
.studio-part-stats { display:flex; flex-wrap:wrap; gap:5px 11px; margin:6px 0 0; min-width:0; }
.studio-part-stats div { display:flex; flex-wrap:wrap; column-gap:4px; min-width:0; align-items:baseline; }
.studio-part-stats dt,.studio-part-stats dd { font-size:.74rem; margin:0; overflow-wrap:anywhere; }
.studio-part-stats dt,.studio-part-note { color:var(--lg-muted,#4b6056); font-size:.76rem; line-height:1.4; }
.studio-part-stats dd { font-weight:650; }
.studio-part-note { margin:0; }
.studio-part-actions {
  display:flex; align-items:center; flex-wrap:wrap; justify-content:space-between; gap:8px;
  border-top:1px solid var(--lg-border,#d8e0d8); padding:7px 12px;
}
.studio-part-state { font-size:.75rem; display:inline-flex; align-items:center; gap:5px; color:var(--lg-accent,#175f52); }
.studio-part-state span { background:currentColor; border-radius:50%; width:6px; height:6px; }
.studio-buttons { display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-left:auto; }
.studio-buttons button {
  min-height:44px; padding:6px 10px; display:inline-flex; align-items:center; justify-content:center; gap:4px;
  font-size:.8rem; font-weight:700; border-radius:9px; border:1px solid transparent; margin:0;
}
.studio-buttons .studio-part-compare { background:var(--lg-soft,#eef1ec); color:var(--lg-text,#172420); }
.studio-buttons .studio-part-pick { background:var(--lg-primary,#cce785); color:var(--lg-on-primary,#142319); }
.studio-buttons button:disabled { opacity:.62; }
.studio-part-details { padding:0 12px 6px; }
.studio-part-details summary {
  color:var(--lg-muted,#4b6056); cursor:pointer; min-height:42px; line-height:42px; font-size:.78rem; font-weight:650;
}
.studio-part-details summary span { margin-left:4px; font-weight:400; }
.studio-part-description { margin:0 0 8px; font-size:.85rem; line-height:1.55; overflow-wrap:anywhere; }
.studio-buy-links { margin:8px 0; padding:0; list-style:none; display:grid; gap:8px; }
.studio-buy-links li {
  display:grid; gap:3px; border:1px solid var(--lg-border,#d8e0d8); border-radius:8px; padding:4px 9px 7px;
  font-size:.8rem; overflow-wrap:anywhere;
}
.studio-buy-links a {
  min-height:44px; padding:4px 0; font-weight:650; display:inline-flex; align-items:center; flex-wrap:wrap;
  gap:4px; width:fit-content; max-width:100%; color:var(--lg-accent,#175f52);
}
.studio-part-card :is(button,select,summary,a):focus-visible { outline:2px solid var(--lg-focus,#166153); outline-offset:2px; }
@media (max-width:380px) { .studio-part-top { gap:8px; padding:9px; } .studio-part-actions { padding:6px 9px; } }
</style>
