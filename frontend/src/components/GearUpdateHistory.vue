<script setup>
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api'

const route = useRoute(), history = ref(null)
const rows = ref([]), loaded = ref(false), loading = ref(false), error = ref(false)
const page = ref(1), size = 10, total = ref(0)
const statuses = { PENDING:'待审核', APPROVED:'已采纳', PUBLISHED:'已发布', REJECTED:'未采纳' }
async function load(requested = 1) {
  if (loading.value) return
  loading.value = true; error.value = false
  try {
    const data = await api.myGearUpdates({page:requested,size})
    if (!Array.isArray(data?.list)) throw new Error()
    rows.value = data.list; total.value = data.total; page.value = requested; loaded.value = true
  } catch { error.value = true }
  finally { loading.value = false }
}
onMounted(() => { if (route.hash === '#gear-review-history' && history.value) history.value.open = true })
function open(event) {
  if (event.currentTarget.open && !loaded.value) void load()
}
</script>

<template>
  <details ref="history" id="gear-review-history" class="gear-history" @toggle="open">
    <summary>我的装备纠错和补充</summary>
    <p v-if="loading" role="status">正在查询提交记录…</p>
    <p v-else-if="error" role="alert">提交记录暂时无法查看。 <button type="button" @click="load(page)">重试</button></p>
    <p v-else-if="loaded && !rows.length" class="muted">还没有提交装备线索。</p>
    <article v-for="row in rows" :key="row.id">
      <div><strong>{{ row.title }}</strong><span class="muted">{{ statuses[row.status] || '状态待同步' }}</span></div>
      <p v-if="row.reviewNote" class="muted">{{ row.reviewNote }}</p>
      <RouterLink v-if="row.publishedEquipmentId" :to="{path:'/skate',query:{tab:'equipment',equipmentId:String(row.publishedEquipmentId)}}">查看已更新的资料</RouterLink>
    </article>
    <nav v-if="total > size" aria-label="装备线索翻页">
      <button type="button" :disabled="loading || page <= 1" @click="load(page - 1)">上一页</button>
      <button type="button" :disabled="loading || page * size >= total" @click="load(page + 1)">下一页</button>
    </nav>
  </details>
</template>

<style scoped>
.gear-history{margin-top:14px;border-top:1px solid var(--lg-border)}
.gear-history summary{cursor:pointer;line-height:24px;padding:10px 0;font-weight:620}
.gear-history article{padding:10px 0;border-bottom:1px solid var(--lg-border);overflow-wrap:anywhere}
.gear-history article div{display:flex;flex-wrap:wrap;gap:6px 12px;justify-content:space-between}
.gear-history :is(button,a){min-height:44px}
.gear-history article a{display:inline-flex;align-items:center}
.gear-history nav{display:flex;gap:8px;margin-top:8px}
</style>
