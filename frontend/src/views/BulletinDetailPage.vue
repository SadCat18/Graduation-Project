<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import AppIcon from '../components/AppIcon.vue'
import SocialModal from '../components/SocialModal.vue'
import { absoluteDate } from '../utils/publicDisplay'
import { bulletinQuery, bulletinStatus, isHistoricalBulletin } from '../utils/bulletinDisplay'
import { useEditorialBack, useEditorialDetail } from '../utils/editorialNavigation'
import { parseImages } from '../utils/url'
import { getToken } from '../utils/auth'
import './editorial.css'

const route = useRoute()
const router = useRouter()
const { label, goBack } = useEditorialBack('bulletin')
const { detail, loading, failed, load } = useEditorialDetail(api.bulletinDetail, item => item.title || '社区快讯')
const images = computed(() => parseImages(detail.value?.imageUrls))
const reasons = ['广告', '辱骂', '人身攻击', '虚假信息', '违法违规', '其他']
const reporting = ref(false)
const busy = ref(false)
const sent = ref(false)
const reason = ref('')
const note = ref('')
const error = ref('')

function openReport() {
  if (sent.value || busy.value) return
  if (!getToken()) {
    const query = bulletinQuery(route.query)
    if (['home', 'home-search'].includes(route.query.source)) query.source = route.query.source
    const returnTo = router.resolve({ path: route.path, query }).fullPath
    router.push({ path: '/login', query: { returnTo } })
    return
  }
  reason.value = note.value = error.value = ''
  reporting.value = true
}

async function submitReport() {
  if (!reporting.value || busy.value || sent.value || !reasons.includes(reason.value) || !detail.value?.bulletinId) return
  busy.value = true
  error.value = ''
  try {
    await api.createReport({
      targetType: 'BULLETIN',
      targetId: detail.value.bulletinId,
      reason: reason.value,
      detail: note.value.trim()
    })
    sent.value = true
    reporting.value = false
  } catch (err) {
    error.value = err?.message || '举报尚未提交，请稍后重试。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="editorial ed-reader">
    <article class="ed-surface ed-article">
      <div class="ed-toolbar">
        <button type="button" class="ed-back" @click="goBack"><AppIcon name="arrow-left" />{{ label }}</button>
        <button v-if="detail" type="button" class="ed-btn report-trigger" :aria-disabled="sent" @click="openReport">
          {{ sent ? '已提交举报' : '举报快讯' }}
        </button>
      </div>
      <p v-if="loading" class="ed-hint" role="status">正在加载快讯…</p>
      <div v-else-if="!detail" class="ed-state">
        <p role="alert">{{ failed ? '暂时无法读取这条快讯。' : '这条快讯不存在或暂未公开。' }}</p>
        <button v-if="failed" class="ed-btn" type="button" @click="load">重新加载</button>
      </div>
      <template v-else>
        <p v-if="sent" class="report-success ed-hint" role="status">举报已提交，管理员将核查这条快讯。</p>
        <p class="ed-kicker">{{ detail.bulletinType || '社区快讯' }}</p>
        <h1>{{ detail.title }}</h1>
        <p class="ed-meta">
          <span>{{ absoluteDate(detail.createTime) }}{{ isHistoricalBulletin(detail) ? ' · ' + bulletinStatus(detail) : '' }}</span>
          <span>· {{ detail.publisherName || '匿名发布' }}</span>
        </p>
        <p v-if="isHistoricalBulletin(detail)" class="period-note ed-hint">往期消息，出发前请向发布方核实时间和地点。</p>
        <p class="ed-body">{{ detail.content }}</p>
        <img v-for="(image, index) in images" :key="index" :src="image" class="ed-image"
          :alt="'快讯配图 ' + (index + 1)" loading="lazy" decoding="async" />
      </template>
    </article>

    <SocialModal v-if="detail" :visible="reporting" title="举报快讯" :locked="busy" @close="reporting = false">
      <form class="bulletin-report" @submit.prevent="submitReport">
        <p>举报对象：<strong>{{ detail.title }}</strong></p>
        <label for="bulletin-reason">举报原因（必选）</label>
        <select id="bulletin-reason" v-model="reason" required class="ed-field" :disabled="busy">
          <option value="" disabled>选择举报原因</option>
          <option v-for="item in reasons" :key="item">{{ item }}</option>
        </select>
        <label for="bulletin-note">补充说明（选填）</label>
        <textarea id="bulletin-note" v-model="note" class="ed-field" maxlength="1000" rows="4" :disabled="busy" />
        <p class="ed-hint">管理员会核查举报，提交后不会立即删除快讯。</p>
        <p v-if="error" class="ed-error" role="alert">{{ error }}</p>
        <div class="report-actions">
          <button type="button" class="ed-btn" :disabled="busy" @click="reporting = false">取消</button>
          <button type="submit" class="ed-btn ed-primary" :disabled="busy || !reason">{{ busy ? '正在提交…' : '提交举报' }}</button>
        </div>
      </form>
    </SocialModal>
  </section>
</template>

<style scoped>
.report-trigger { background: transparent; color: var(--ed-muted); border-color: transparent; padding-inline: 6px; }
.report-trigger[aria-disabled=true] { cursor: default; }
.report-success { margin-bottom: 16px; }
.period-note { margin-top: 12px; padding: 9px 11px; border-radius: 10px; background: var(--ed-soft); }
.bulletin-report { display: grid; gap: 10px; }
.bulletin-report label { margin-top: 6px; font-size: 15px; font-weight: 640; }
.report-actions { display: flex; justify-content: end; gap: 10px; margin-top: 8px; }
</style>
