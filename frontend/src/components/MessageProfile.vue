<template>
  <dialog ref="panel" class="contact-card" aria-label="头像资料" @cancel.prevent="back" @click.self="back">
    <div :class="{ expanded: zoom }">
      <button type="button" class="back" :aria-label="zoom ? '返回资料' : '关闭资料'" @click="back" autofocus>
        {{ zoom ? '返回' : '关闭' }}
      </button>
      <button ref="photo" type="button" class="photo" :class="{ zoom }"
        :aria-label="zoom ? '缩小头像' : '放大头像'" @click="zoom = !zoom">
        <img :src="avatar" alt="" @error="avatar = fallback" />
      </button>
      <template v-if="!zoom">
        <h2>{{ name }}</h2>
        <strong v-if="style">{{ style }}</strong>
        <p v-if="bio">{{ bio }}</p>
        <p v-if="status" role="status">{{ status }}</p>
        <RouterLink v-if="mine || userId" :to="mine ? '/profile' : '/users/' + userId"
          target="_blank" rel="noopener noreferrer">{{ mine ? '个人中心' : '查看公开主页' }} ↗</RouterLink>
      </template>
    </div>
  </dialog>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../api'
import { getToken } from '../utils/auth'
import { normalizeMediaUrl } from '../utils/url'

const props = defineProps({ contact: { type: Object, required: true } })
const emit = defineEmits(['close'])
const { mine, conversation } = props.contact
const id = Number(conversation?.otherUserId)
const userId = !mine && conversation?.otherRole === 'USER' && Number.isSafeInteger(id) && id > 0 ? id : null
const fallback = '/fallback/avatar.svg'
const avatar = ref(props.contact.avatar)
const name = ref(mine ? '我' : conversation?.otherRole === 'ADMIN' ? '管理员' : conversation?.otherUsername || '滑手')
const style = ref('')
const bio = ref('')
const status = ref('')
const panel = ref(null)
const photo = ref(null)
const zoom = ref(false)

function back() {
  if (!zoom.value) return emit('close')
  zoom.value = false
  photo.value.focus()
}

onMounted(async () => {
  panel.value.showModal()
  if (!userId) return
  const owner = getToken()
  status.value = '正在加载…'
  try {
    const data = await api.publicUserProfile(userId)
    if (!panel.value?.open || owner !== getToken()) return
    if (Number(data?.userId) !== userId) throw new Error('Invalid profile')
    name.value = data.username || name.value
    avatar.value = normalizeMediaUrl(data.avatar) || fallback
    style.value = data.skateStyle
    bio.value = data.bio
    status.value = ''
  } catch {
    if (panel.value?.open && owner === getToken()) status.value = '暂时无法加载资料'
  }
})
onBeforeUnmount(() => panel.value.close())
</script>

<style scoped>
.contact-card {
  margin: auto;
  padding: 0;
  max-width: 92vw;
  max-height: 88dvh;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: var(--night-surface, #fff);
  color: var(--text);
  box-shadow: 0 16px 60px #0003;
}
.contact-card::backdrop { background: #050b16a6; }
.contact-card > div { width: min(350px, 90vw); padding: 12px 20px 24px; text-align: center; overflow-wrap: anywhere; }
.contact-card > .expanded { width: min(86vw, 78dvh); padding: 10px; }
.contact-card button { display: block; border: 0; background: none; box-shadow: none; color: inherit; }
.contact-card button::before { display: none; }
.back { margin-left: auto; min-height: 44px; padding: 0 8px; }
.photo { padding: 0; margin: auto; width: 104px; border-radius: 50%; cursor: zoom-in; }
.photo img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: inherit; }
.photo.zoom { width: 100%; border-radius: 10px; cursor: zoom-out; }
.zoom img { object-fit: contain; max-height: 70dvh; }
h2 { font-size: 22px; margin: 16px 0 8px; }
strong { color: var(--accent); font-size: 14px; }
p { margin: 10px 0 0; line-height: 1.6; color: var(--text-soft); white-space: pre-wrap; }
a { display: block; margin-top: 20px; padding: 12px; background: var(--surface-muted); border-radius: 12px; color: var(--text); font-weight: 600; }
</style>
