<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { boardApi } from '../api/board'
import { getRole, getToken } from '../utils/auth'
import { errorText, labelState, requestGate } from '../board/state'
import BoardEvaluation from '../components/board/BoardEvaluation.vue'
import BoardPricing from '../components/board/BoardPricing.vue'
import '../board/board.css'
import '../board/workspace.css'
import { formatChinaTime } from '../utils/chinaTime'
const router = useRouter(), gate = requestGate()
const list = ref([]), total = ref(0), page = ref(1), detail = ref(null), busy = ref(false), error = ref(''), notice = ref(''), name = ref(''), note = ref(''), deleting = ref(false)
function allowed() {
  if (!getToken()) { router.replace({ path: '/login', query: { returnTo: '/profile/board-plans' } }); return false }
  if (getRole() !== 'USER') { error.value = '我的方案仅限用户身份；管理员不能访问个人方案'; return false }
  return true
}
function fail(e) { error.value = errorText(e); if (e.status === 401) router.replace({ path: '/login', query: { returnTo: '/profile/board-plans' } }) }
async function load(nextPage = page.value) {
  if (!allowed()) return
  const id = gate.next(); busy.value = true; error.value = ''; detail.value = null; deleting.value = false; page.value = nextPage
  try { const data = await boardApi.plans({ page: nextPage, size: 10 }); if (gate.current(id)) { list.value = data.list; total.value = data.total } }
  catch(e) { if(gate.current(id)) fail(e) }
  finally { if(gate.current(id)) busy.value = false }
}
async function open(key) {
  if (!allowed()) return
  const id=gate.next(); busy.value=true; error.value=''; notice.value=''; detail.value=null; deleting.value=false
  try { const data=await boardApi.plan(key); if(gate.current(id)) { detail.value=data; name.value=data.snapshot.name; note.value=data.snapshot.note || '' } }
  catch(e) { if(gate.current(id)) fail(e) }
  finally { if(gate.current(id)) busy.value=false }
}
async function mutate(action) {
  if(busy.value || !detail.value || !allowed() || (action !== 'delete' && !name.value.trim())) return
  const key=detail.value.snapshot.key, id=gate.next(); busy.value=true; error.value=''; notice.value=''
  try {
    const data=action === 'rename' ? await boardApi.rename(key,{name:name.value.trim(),note:note.value}) : action === 'copy' ? await boardApi.copy(key,{name:`${name.value.slice(0,74)}（副本）`,note:note.value}) : await boardApi.remove(key)
    if(!gate.current(id)) return
    if(action !== 'delete' && !data?.key) throw new Error('未返回方案凭据，无法确认操作完成')
    if(action === 'rename') { detail.value.snapshot = { ...detail.value.snapshot, name:data.name, note:data.note }; notice.value='名称与备注已更新' }
    else if(action === 'copy') { detail.value={snapshot:data,latestEvaluation:null}; name.value=data.name; note.value=data.note || ''; notice.value='已复制历史方案，价格保留原快照；查看最新状态需重新打开详情。' }
    else { detail.value=null; notice.value='方案已删除'; busy.value=false; await load(1) }
    deleting.value=false
  } catch(e) { if(gate.current(id)) fail(e) }
  finally { if(gate.current(id)) busy.value=false }
}
onMounted(() => load())
onBeforeUnmount(() => gate.invalidate())
</script>
<template>
  <div class="board-page gear-workspace">
    <header class="board-head">
      <div>
        <p class="gear-kicker">选装备 / 选板助手</p>
        <h1>我的方案</h1>
        <p class="muted">查看保存价格与最新估价，原方案不会被改写。</p>
      </div>
      <RouterLink to="/board-assistant">继续选板</RouterLink>
    </header>
    <p v-if="busy" class="muted" role="status"><span class="gear-spinner" aria-hidden="true" /> {{ detail ? '正在更新方案…' : '正在读取方案…' }}</p>
    <p v-if="error" role="alert" class="board-error">{{ error }}</p>
    <p v-if="notice" role="status" class="board-notice">{{ notice }}</p>
    <section v-if="!detail" class="card">
      <p v-if="!busy && !list.length && !error">还没有保存方案。<RouterLink to="/board-assistant">去选第一套滑板</RouterLink></p>
      <button v-if="error" :disabled="busy" @click="load()">重新读取方案</button>
      <article v-for="plan in list" :key="plan.key" class="gear-snapshot">
        <div>
          <h2>{{ plan.name }}</h2>
          <p class="muted">{{ formatChinaTime(plan.createdAt) }} · {{ labelState(plan.snapshotState) }}</p>
          <p v-if="plan.historicalCopy">历史价格副本</p>
          <p v-if="plan.note">{{ plan.note }}</p>
        </div>
        <BoardPricing :evaluation="plan" :sources="false" />
        <button :disabled="busy" @click="open(plan.key)">查看{{ plan.name }}</button>
      </article>
      <div v-if="total > 10" class="board-actions">
        <button :disabled="busy || page === 1" @click="load(page-1)">上一页</button>
        <span>第{{ page }}页 / {{ total }}套</span>
        <button :disabled="busy || page*10 >= total" @click="load(page+1)">下一页</button>
      </div>
    </section>
    <template v-else>
      <div class="gear-save-actions">
        <button :disabled="busy" @click="load()">返回方案列表</button>
        <RouterLink v-if="detail.snapshot.kind === 'ASSEMBLY'" :to="{ path:'/board-studio',query:{plan:detail.snapshot.key} }">打开到装板工作室</RouterLink>
      </div>
      <div class="gear-versions">
        <section class="card" data-testid="saved-snapshot">
          <h2>保存时快照 · {{ detail.snapshot.name }}</h2>
          <p class="muted">保存于 {{ formatChinaTime(detail.snapshot.createdAt) }}</p>
          <p v-if="detail.snapshot.historicalCopy">历史方案副本保留原快照价格；不表示当前可购买价格。</p>
          <BoardEvaluation :evaluation="detail.snapshot" condensed />
        </section>
        <section class="card" data-testid="latest-evaluation">
          <h2>最新重新计算</h2>
          <BoardEvaluation v-if="detail.latestEvaluation" :evaluation="detail.latestEvaluation" condensed />
          <template v-else>
            <p>尚未读取最新状态。</p>
            <button :disabled="busy" @click="open(detail.snapshot.key)">查看最新估价</button>
          </template>
        </section>
      </div>
      <form class="card board-form" @submit.prevent="mutate('rename')">
        <label>方案名称<input v-model="name" required maxlength="80" :disabled="busy" /></label>
        <label>备注<textarea v-model="note" maxlength="1000" :disabled="busy" /></label>
        <div class="gear-save-actions">
          <button class="btn-primary" :disabled="busy || !name.trim()">保存名称与备注</button>
          <button type="button" :disabled="busy || !name.trim()" @click="mutate('copy')">复制历史方案</button>
          <button type="button" class="gear-delete" :disabled="busy" @click="deleting = true">删除方案</button>
        </div>
        <div v-if="deleting" class="gear-save-actions board-error" role="alert">
          <p>确认删除本人方案“{{ detail.snapshot.name }}”？</p>
          <button type="button" :disabled="busy" @click="deleting = false">取消删除</button>
          <button type="button" class="gear-delete" :disabled="busy" @click="mutate('delete')">确认删除</button>
        </div>
      </form>
    </template>
  </div>
</template>
