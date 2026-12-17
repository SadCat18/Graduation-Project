<script setup>
import { computed, nextTick, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api'
import AppIcon from '../components/AppIcon.vue'
import { BULLETIN_TYPES } from '../constants/bulletin'
import { getRole } from '../utils/auth'
import { bulletinFields, bulletinIntro, prepareBulletin } from '../utils/bulletinSubmission'
import { useCommunityDraft } from '../utils/communityDraft'
import { useEditorialBack } from '../utils/editorialNavigation'
import { notify } from '../utils/toast'
import './editorial.css'

const route = useRoute()
const { label, goBack } = useEditorialBack('publish')
const form = reactive({
  title: '', bulletinType: BULLETIN_TYPES[0], content: '', imageUrls: '',
  region: '', start: '', end: '', deadline: ''
})
const finishDraft = useCommunityDraft('bulletin', form, ['title', 'bulletinType', 'content', 'region', 'start', 'end', 'deadline'])
const eventFields = computed(() => bulletinFields(form.bulletinType))
const intro = computed(() => bulletinIntro(form))
const result = computed(() => prepareBulletin(form))
const attempted = ref(false)
const errors = computed(() => attempted.value ? result.value.errors : {})
const fileInput = ref(null)
const links = ref('')
const preview = computed(() => form.imageUrls ? form.imageUrls.split(',') : [])
const uploading = ref(false)
const submitting = ref(false)
const sent = ref(false)
const imageError = ref('')
const submitError = ref('')
const advanced = ref(null)

function addImages(urls) {
  const next = [...new Set([...preview.value, ...urls])].join(',')
  if (next.length > 4000) {
    imageError.value = '图片地址总长度超过 4000 字符，请减少图片数量。'
    return false
  }
  form.imageUrls = next
  imageError.value = ''
  return true
}

function removeImage(index) {
  form.imageUrls = preview.value.filter((_, i) => i !== index).join(',')
  imageError.value = ''
}

function addLinks() {
  const urls = links.value.split(',').map(item => item.trim()).filter(Boolean)
  const valid = urls.length && urls.every(value => {
    try {
      const url = new URL(value)
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
    } catch {
      return false
    }
  })
  if (!valid) {
    imageError.value = '请填写以 https:// 或 http:// 开头的完整图片链接。'
    return false
  }
  if (!addImages(urls)) return false
  links.value = ''
  return true
}

async function uploadImage(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || uploading.value || submitting.value) return
  imageError.value = ''
  if (!file.type.startsWith('image/') || !/\.(jpe?g|png|gif|webp|bmp)$/i.test(file.name)) {
    imageError.value = '请选择 JPG、PNG、GIF、WebP 或 BMP 图片。'
    return
  }
  if (!file.size || file.size > 10 * 1024 * 1024) {
    imageError.value = '图片不能为空，且不能超过 10 MB。'
    return
  }
  uploading.value = true
  try {
    const url = await api.uploadPostImage(file)
    if (!url) throw new Error()
    addImages([url])
  } catch {
    imageError.value = '图片未上传，请检查文件后重试。'
  } finally {
    uploading.value = false
  }
}

async function focusError(key) {
  await nextTick()
  const field = document.getElementById('bulletin-' + key)
  field?.focus({ preventScroll: true })
  field?.scrollIntoView?.({ block: 'center' })
}

async function submit() {
  if (submitting.value || sent.value || uploading.value) return
  submitError.value = ''
  attempted.value = true
  const first = Object.keys(errors.value)[0]
  if (first) return focusError(first)
  if (links.value.trim() && !addLinks()) {
    advanced.value.open = true
    return focusError('links')
  }
  submitting.value = true
  try {
    await api.createBulletin(result.value.payload)
    sent.value = true
    finishDraft()
    notify('快讯已提交，审核通过后展示。', 'success')
    if (route.path === '/bulletins/publish') goBack()
  } catch (err) {
    submitError.value = err?.message || '快讯未提交，请稍后重试。'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="editorial bulletin-editor">
    <form class="ed-surface compose" novalidate @submit.prevent="submit">
      <header>
        <button class="ed-back" type="button" :disabled="submitting" @click="goBack"><AppIcon name="arrow-left" />{{ label }}</button>
        <h1>发布社区快讯</h1>
        <p class="ed-hint">需发布权限，审核通过后公开。</p>
      </header>

      <fieldset :disabled="submitting || sent">
        <div class="compose-basics">
          <div class="field">
            <label for="bulletin-title">标题</label>
            <input id="bulletin-title" v-model="form.title" class="ed-field" maxlength="100" required
              placeholder="例如：东郊滑板场周六开放时间调整" :aria-invalid="!!errors.title"
              :aria-describedby="errors.title ? 'title-error' : undefined" />
            <p v-if="errors.title" id="title-error" class="ed-error" role="alert">{{ errors.title }}</p>
          </div>

          <div class="field">
            <label for="bulletin-bulletinType">快讯类型</label>
            <select id="bulletin-bulletinType" v-model="form.bulletinType" class="ed-field" required
              :aria-invalid="!!errors.bulletinType" :aria-describedby="errors.bulletinType ? 'type-error' : undefined">
              <option v-for="type in BULLETIN_TYPES" :key="type" :value="type">
                {{ type === '官方公告' && getRole() !== 'ADMIN' ? '公告投稿（需审核）' : type }}
              </option>
            </select>
            <p v-if="errors.bulletinType" id="type-error" class="ed-error" role="alert">{{ errors.bulletinType }}</p>
          </div>
        </div>

        <section v-if="eventFields.length" class="event-fields" aria-label="时间和地区">
          <div v-for="field in eventFields" :key="field.key" class="field">
            <label :for="'bulletin-' + field.key">{{ field.label }}{{ field.required ? '' : '（选填）' }}</label>
            <input :id="'bulletin-' + field.key" v-model="form[field.key]" class="ed-field" :type="field.type"
              :required="field.required" :placeholder="field.key === 'region' ? '城市和区县，如成都市成华区' : undefined"
              :maxlength="field.key === 'region' ? 80 : undefined"
              :aria-invalid="!!errors[field.key]" :aria-describedby="errors[field.key] ? field.key + '-error' : undefined" />
            <p v-if="errors[field.key]" :id="field.key + '-error'" class="ed-error" role="alert">{{ errors[field.key] }}</p>
          </div>
          <p class="ed-hint event-hint">这些信息会写入正文开头，随快讯一起送审。</p>
        </section>

        <div class="field">
          <div class="field-head">
            <label for="bulletin-content">快讯内容</label>
            <span class="ed-meta">{{ result.payload.content.length }} / 5000</span>
          </div>
          <p v-if="intro" id="intro-preview" class="intro-preview ed-hint">{{ intro }}</p>
          <textarea id="bulletin-content" v-model="form.content" class="ed-field" rows="4" maxlength="5000" required
            placeholder="写清具体安排、参加方式和注意事项。" :aria-invalid="!!errors.content"
            :aria-describedby="errors.content ? 'content-error' : intro ? 'intro-preview' : undefined" />
          <p v-if="errors.content" id="content-error" class="ed-error" role="alert">{{ errors.content }}</p>
        </div>

        <div class="field">
          <div class="upload-actions">
            <input ref="fileInput" type="file" hidden aria-label="选择本地图片" accept=".jpg,.jpeg,.png,.gif,.webp,.bmp" @change="uploadImage" />
            <button class="ed-btn" type="button" :disabled="uploading" @click="fileInput?.click()">
              <AppIcon name="image" />{{ uploading ? '正在上传…' : '添加图片（选填）' }}
            </button>
            <span class="ed-meta">JPG、PNG、GIF、WebP、BMP，单张不超过 10 MB</span>
          </div>
          <div v-if="preview.length" class="thumbnails">
            <div v-for="(img, index) in preview" :key="img">
              <img :src="img" :alt="'图片预览 ' + (index + 1)" referrerpolicy="no-referrer" />
              <button class="ed-btn" type="button" :aria-label="'移除第 ' + (index + 1) + ' 张图片'" @click="removeImage(index)">移除</button>
            </div>
          </div>
          <details ref="advanced">
            <summary>使用图片链接</summary>
            <label for="bulletin-links" class="ed-hint">图片链接（多个用英文逗号分隔）</label>
            <div class="link-row">
              <input id="bulletin-links" v-model="links" class="ed-field" inputmode="url" placeholder="https://"
                @input="imageError = ''" @keydown.enter.prevent="addLinks" />
              <button type="button" class="ed-btn" :disabled="!links.trim() || uploading" @click="addLinks">添加链接</button>
            </div>
          </details>
          <p v-if="imageError" class="ed-error" role="alert">{{ imageError }}</p>
        </div>
      </fieldset>
      <p v-if="submitError" class="ed-error" role="alert">{{ submitError }}</p>
      <div class="submit-actions">
        <button class="ed-btn ed-primary" type="submit" :disabled="submitting || uploading || sent">
          {{ sent ? '已提交审核' : submitting ? '提交中…' : '提交审核' }}
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.bulletin-editor { max-width: 780px; margin-inline: auto; }
.bulletin-editor .compose { padding: clamp(14px, 2.5vw, 26px); }
.compose h1 { font-size: clamp(24px, 2.6vw, 32px); margin: 3px 0 5px; }
.compose, .compose fieldset { display: grid; gap: 16px; }
.compose-basics { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 170px); gap: 10px; }
.compose fieldset { min-width: 0; border: none; padding: 0; margin: 0; }
.field { display: grid; align-content: start; gap: 7px; min-width: 0; }
.field-head, .upload-actions, .link-row, .submit-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.field > label, .field-head label { font-size: 15px; font-weight: 650; }
.event-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.event-hint { grid-column: 1 / -1; }
.intro-preview { padding: 12px 16px; border-radius: 12px; background: var(--ed-soft); white-space: pre-line; }
.upload-actions { justify-content: start; flex-wrap: wrap; }
.thumbnails { display: flex; flex-wrap: wrap; gap: 12px; }
.thumbnails img { display: block; width: 98px; height: 80px; object-fit: cover; border-radius: 12px; }
.thumbnails button { color: var(--danger); width: 100%; border-color: transparent; }
summary { cursor: pointer; font-size: 14px; font-weight: 600; color: var(--ed-accent); padding-block: 11px; }
.link-row { margin-top: 6px; }
.submit-actions { padding-top: 13px; justify-content: end; border-top: 1px solid var(--ed-line); }
.submit-actions .ed-primary { min-width: 124px; }
@media (max-width: 600px) {
  .event-fields, .compose-basics { grid-template-columns: 1fr; }
  .submit-actions .ed-primary { width: 100%; }
}
</style>
