<script setup>
import { onMounted, ref } from 'vue'
import { api } from '../api'
const favorites = ref([]), loading = ref(true), failed = ref(false), removing = ref(null), removeFailed = ref(false)
async function load() {
  loading.value = true; failed.value = false
  try {
    const result = await api.equipmentFavorites()
    if (!Array.isArray(result)) throw new Error()
    favorites.value = result.filter(item => item.equipment?.equipmentId)
  } catch { failed.value = true }
  finally { loading.value = false }
}
async function remove(id) {
  if (removing.value) return
  removing.value = id; removeFailed.value = false
  try {
    await api.unfavoriteEquipment(id)
    favorites.value = favorites.value.filter(item => item.equipment.equipmentId !== id)
  } catch { removeFailed.value = true }
  finally { removing.value = null }
}
onMounted(load)
</script>

<template>
  <section aria-label="收藏的装备">
    <p v-if="loading" role="status">正在加载装备收藏…</p>
    <p v-else-if="failed" role="alert">装备收藏暂时无法加载。 <button type="button" @click="load">重试</button></p>
    <div v-else-if="!favorites.length" class="empty-tip">还没有收藏装备。<RouterLink to="/skate?tab=equipment">看看装备库</RouterLink></div>
    <p v-if="removeFailed" role="alert">收藏没有移除，请重试。</p>
    <article v-for="{equipment} in favorites" :key="equipment.equipmentId" class="equipment-saved">
      <div>
        <RouterLink :to="{path:'/skate',query:{tab:'equipment',equipmentId:String(equipment.equipmentId)}}">{{ equipment.equipmentName }}</RouterLink>
        <p class="muted">{{ [equipment.category,equipment.brand].filter(Boolean).join(' · ') }}</p>
      </div>
      <button type="button" :disabled="!!removing" class="btn-soft" @click="remove(equipment.equipmentId)">{{ removing === equipment.equipmentId ? '移除中…' : '移除收藏' }}</button>
    </article>
  </section>
</template>

<style scoped>
.equipment-saved{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid var(--lg-border);overflow-wrap:anywhere}
.equipment-saved a{font-weight:650}
.equipment-saved p{margin:3px 0 0}
.equipment-saved button{min-height:44px;flex:none}
</style>
