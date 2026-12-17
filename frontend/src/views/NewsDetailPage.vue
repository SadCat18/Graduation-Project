<script setup>
import { computed, ref } from 'vue'
import { api } from '../api'
import AppIcon from '../components/AppIcon.vue'
import { useEditorialBack, useEditorialDetail } from '../utils/editorialNavigation'
import { absoluteDate } from '../utils/publicDisplay'
import { normalizeMediaUrl } from '../utils/url'
import './editorial.css'

const { label, goBack } = useEditorialBack('news')
const { detail, loading, failed, load } = useEditorialDetail(api.newsDetail, titleOf)
const coverFailed = ref(false)
const displayTitle = computed(() => titleOf(detail.value))
const sourceUrl = computed(() => {
  try {
    const url = new URL(String(detail.value?.sourceUrl || '').trim())
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null
  } catch {
    return null
  }
})

const sourceName = computed(() => inline(detail.value?.sourceName) || sourceUrl.value?.hostname || '')
const category = computed(() => inline(detail.value?.category || detail.value?.aiCategory) || '滑板资讯')
const cover = computed(() => coverFailed.value ? '' : normalizeMediaUrl(detail.value?.cover))
const paragraphs = computed(() => {
  const item = detail.value
  const text = cleanNewsText(item?.content || item?.aiTranslatedContent || item?.originContent)
  return text.split(/\n+/).filter(line => line && line !== displayTitle.value && line !== item?.sourceUrl)
})
const summary = computed(() => {
  const item = detail.value
  const text = inline(item?.summary || item?.aiSummary || item?.originSummary)
  return text === displayTitle.value || paragraphs.value[0]?.startsWith(text) ? '' : text
})

function titleOf(item) {
  return inline(item?.title || item?.originTitle) || '滑板资讯'
}

function inline(value) {
  return cleanNewsText(value).replace(/\s+/g, ' ')
}

function cleanNewsText(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  const cleaned = decodeEntities(decodeEntities(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim()
  // Social embeds are not article text. Never render third-party scripts.
  if (/instagram-media|instagram\.com\/embed\.js/i.test(raw) && cleaned.length > 180) return ''
  return cleaned
}

function decodeEntities(value) {
  const textarea = document.createElement('textarea')
  textarea.innerHTML = value
  return textarea.value
}
</script>

<template>
  <section class="editorial ed-reader news-detail-page">
    <article class="ed-surface ed-article">
      <div class="ed-toolbar">
        <button type="button" class="ed-back" @click="goBack"><AppIcon name="arrow-left" />{{ label }}</button>
      </div>
      <p v-if="loading" class="ed-hint" role="status">正在加载资讯…</p>
      <div v-else-if="!detail" class="ed-state">
        <p role="alert">{{ failed ? '暂时无法读取这篇资讯。' : '这篇资讯不存在或暂未公开。' }}</p>
        <button v-if="failed" class="ed-btn" type="button" @click="load">重新加载</button>
      </div>
      <template v-else>
        <p class="ed-kicker">{{ category }}</p>
        <h1>{{ displayTitle }}</h1>
        <p class="ed-meta">
          <time :datetime="detail.createTime">{{ absoluteDate(detail.createTime) }}</time>
          <span v-if="sourceName">· {{ sourceName }}</span>
        </p>
        <p v-if="summary" class="news-summary">{{ summary }}</p>
        <div v-if="paragraphs.length" class="ed-body">
          <p v-for="(paragraph, index) in paragraphs" :key="index">{{ paragraph }}</p>
        </div>
        <p v-else-if="!summary" class="ed-body">{{ sourceUrl ? '完整内容请见原文。' : '暂无可阅读的正文。' }}</p>
        <a v-if="sourceUrl" :href="sourceUrl.href" class="ed-link source-link" target="_blank" rel="noopener noreferrer">
          在 {{ sourceName }} 查看原文<span aria-hidden="true"> ↗</span>
        </a>
        <img v-if="cover" :src="cover" alt="" class="ed-image" loading="lazy" decoding="async" @error="coverFailed = true" />
      </template>
    </article>
  </section>
</template>

<style scoped>
.news-summary {
  margin-top: 15px;
  padding-left: 11px;
  border-left: 3px solid var(--ed-accent);
  color: var(--ed-muted);
  line-height: 1.75;
}
.news-detail-page .ed-image { max-height: min(34vh, 300px); margin-top: 15px; }
.source-link {
  display: block;
  margin-top: 16px;
  padding-top: 10px;
  border-top: 1px solid var(--ed-line);
  min-height: 44px;
  font-size: 15px;
}
</style>
