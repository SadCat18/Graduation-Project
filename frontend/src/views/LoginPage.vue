<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import { api } from '../api'
import { setAuth } from '../utils/auth'
import { safeLoginReturn } from '../utils/loginReturn'

const router = useRouter()
const route = useRoute()
const registering = computed(() => route.path === '/register')
const returnTo = computed(() => safeLoginReturn(route.query.returnTo))
const admin = ref(false)
const heading = ref(null)
const loginForm = ref({ account: '', password: '', captchaCode: '', captchaId: '' })
const loginCaptchaSrc = ref('')
const registerForm = ref({ username: '', phone: '', password: '', confirmPassword: '' })
const busy = ref(false)
const createdName = ref('')
const error = ref('')
let requestId = 0

const intro = computed(() => {
  if (registering.value) return '加入社区，分享练习，也结识一起滑板的人。'
  if (admin.value) return '请使用管理员账号登录。'
  if (returnTo.value.startsWith('/community/publish')) return '登录后继续发帖，原来的分类会保留。'
  if (returnTo.value.startsWith('/bulletins/publish')) return '登录后继续发布快讯。'
  if (returnTo.value.startsWith('/activities/publish')) return '登录后继续发起同城约板。'
  return '登录后可发帖、记录练习，和板友交流。'
})

function refreshCaptcha() {
  const id = String(Date.now()) + Math.random().toString(36).slice(2, 10)
  loginForm.value.captchaCode = ''
  loginForm.value.captchaId = id
  loginCaptchaSrc.value = '/api/auth/captcha?captchaId=' + id + '&t=' + Date.now()
}

function switchRole() {
  admin.value = !admin.value
  error.value = ''
  createdName.value = ''
  loginForm.value.account = ''
  loginForm.value.password = ''
  refreshCaptcha()
  nextTick(() => heading.value?.focus({ preventScroll: true }))
}

function authRoute(path) {
  return { path, query: returnTo.value ? { returnTo: returnTo.value } : {} }
}

watch(() => route.path, path => {
  requestId++
  busy.value = false
  error.value = ''
  admin.value = false
  loginForm.value.password = ''
  registerForm.value.password = ''
  registerForm.value.confirmPassword = ''
  if (path === '/login') refreshCaptcha()
  else createdName.value = ''
}, { immediate: true })
onBeforeUnmount(() => { requestId++ })

async function submitLogin() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const id = ++requestId
  try {
    const account = loginForm.value.account.trim()
    const loginType = /^1\d{10}$/.test(account) && account !== createdName.value ? 'phone' : 'username'
    const data = admin.value
      ? await api.adminLogin({ ...loginForm.value, account })
      : await api.userLogin({ ...loginForm.value, account, loginType })
    if (requestId !== id) return
    setAuth(data.token, data.role, data.name)
    await router.replace(returnTo.value || (data.role === 'ADMIN' ? '/admin' : '/'))
  } catch (e) {
    if (requestId !== id) return
    error.value = e.message || '登录失败，请检查账号、密码和验证码。'
    refreshCaptcha()
  } finally {
    if (requestId === id) busy.value = false
  }
}

async function submitRegister() {
  if (busy.value) return
  const { username, phone, password, confirmPassword } = registerForm.value
  if (!/^1\d{10}$/.test(phone)) { error.value = '请输入 11 位手机号。'; return }
  if (password !== confirmPassword) { error.value = '两次输入的密码不一致。'; return }
  const id = ++requestId
  busy.value = true
  error.value = ''
  try {
    await api.register({ username, phone, password })
    if (requestId !== id) return
    createdName.value = username
    loginForm.value.account = username
    registerForm.value = { username: '', phone: '', password: '', confirmPassword: '' }
    await router.replace(authRoute('/login'))
  } catch (e) {
    if (requestId === id) error.value = e.message || '注册失败，请稍后重试。'
  } finally {
    if (requestId === id) busy.value = false
  }
}
</script>

<template>
  <div class="auth-shell">
    <section class="auth-card" aria-labelledby="auth-title">
      <RouterLink class="home-link" to="/"><AppIcon name="arrow-left" :size="17" />返回首页</RouterLink>
      <h1 id="auth-title" ref="heading" tabindex="-1">{{ registering ? '创建账号' : admin ? '管理员登录' : '登录' }}</h1>
      <p class="auth-intro">{{ intro }}</p>
      <p v-if="createdName" role="status" class="auth-success">账号已创建，登录后继续。</p>

      <form v-if="!registering" class="form-scene login-scene" @submit.prevent="submitLogin">
        <div class="field">
          <label for="account">{{ admin ? '管理员账号' : '账号' }}</label>
          <input id="account" v-model.trim="loginForm.account" autocomplete="username" name="account" required
            :placeholder="admin ? '请输入管理员账号' : '请输入用户名或手机号'" />
        </div>
        <div class="field">
          <label for="password">密码</label>
          <input id="password" v-model="loginForm.password" type="password" name="password" required
            autocomplete="current-password" placeholder="请输入密码" />
        </div>
        <div class="field">
          <label for="captcha">验证码</label>
          <div class="captcha-row">
            <input id="captcha" v-model.trim="loginForm.captchaCode" name="captcha" required class="captcha-input"
              autocomplete="off" placeholder="请输入验证码" maxlength="4" />
            <button type="button" class="captcha-refresh" aria-label="看不清？换一张验证码" title="点击刷新验证码"
              :disabled="busy" @click="refreshCaptcha">
              <img class="captcha-image" :src="loginCaptchaSrc" alt="验证码" width="110" height="44" />
              <AppIcon name="refresh" :size="17" />
            </button>
          </div>
        </div>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <button type="submit" class="submit-btn" :disabled="busy">{{ busy ? '登录中…' : '立即登录' }}</button>
        <div class="login-links">
          <button type="button" class="role-switch" :disabled="busy" @click="switchRole">
            {{ admin ? '用户登录' : '管理员登录' }}
          </button>
          <p v-if="!admin">没有账号？<RouterLink class="jump-link" :to="authRoute('/register')">马上注册</RouterLink></p>
        </div>
      </form>

      <form v-else class="form-scene register-scene" @submit.prevent="submitRegister">
        <div class="field">
          <label for="username">用户名</label>
          <input id="username" v-model.trim="registerForm.username" name="username" required minlength="2" maxlength="20"
            autocomplete="username" placeholder="请输入用户名" aria-describedby="username-help" />
          <small id="username-help">2–20 位，可用中文、字母、数字、下划线和短横线。</small>
        </div>
        <div class="field">
          <label for="phone">手机号</label>
          <input id="phone" v-model.trim="registerForm.phone" type="tel" autocomplete="tel" inputmode="numeric"
            required maxlength="11" name="phone" placeholder="请输入11位手机号" />
        </div>
        <div class="field">
          <label for="new-password">密码</label>
          <input id="new-password" v-model="registerForm.password" type="password" required minlength="8" maxlength="20"
            autocomplete="new-password" name="new-password" placeholder="请设置密码" aria-describedby="password-help" />
          <small id="password-help">8–20 位，包含字母和数字，不要包含手机号后六位。</small>
        </div>
        <div class="field">
          <label for="confirm-password">确认密码</label>
          <input id="confirm-password" v-model="registerForm.confirmPassword" type="password" required
            autocomplete="new-password" name="confirm-password" placeholder="请再次输入密码" />
        </div>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <button type="submit" class="submit-btn register-submit-btn" :disabled="busy">{{ busy ? '提交中…' : '立即注册' }}</button>
        <p class="jump-tip">已有账号？<RouterLink class="jump-link" :to="authRoute('/login')">立即登录</RouterLink></p>
      </form>
    </section>
  </div>
</template>

<style scoped>
.auth-shell { display: grid; justify-items: center; padding-top: clamp(0px, calc(7vh - 48px), 48px); }
.auth-card {
  width: min(480px, 100%);
  min-width: 0;
  padding: 20px 32px 24px;
  border: 1px solid var(--lg-border);
  border-radius: 24px;
  background: var(--lg-surface);
}
.auth-card :is(p,h1) { margin: 0; }
.auth-card h1 { margin: 12px 0 8px; font-size: 32px; line-height: 40px; letter-spacing: -.035em; }
.auth-card h1:focus-visible { outline: 3px solid var(--lg-focus); outline-offset: 3px; }
.auth-intro { color: var(--lg-muted); font-size: 15px; }
.auth-card .auth-success { margin-top: 16px; padding: 10px 14px; border-radius: 12px; color: var(--lg-accent); background: var(--lg-tone); }
.form-scene { display: grid; gap: 16px; margin-top: 24px; }
.field { display: grid; gap: 6px; min-width: 0; }
.field label { font-size: 15px; line-height: 22px; font-weight: 670; }
.field :is(input, button) { min-width: 0; min-height: 48px; border-radius: 12px; }
.field small { color: var(--lg-muted); font-size: 13px; line-height: 20px; }
.captcha-row { display: grid; grid-template-columns: minmax(0, 1fr) max-content; align-items: center; gap: 12px; }
.captcha-refresh { justify-self: start; display: inline-flex; gap: 8px; align-items: center; padding: 0 8px 0 0; background: var(--lg-soft); }
.captcha-image { display: block; object-fit: contain; background: #fff; color: #142319; }
.auth-card .submit-btn {
  min-height: 48px;
  margin-top: 6px;
  background: var(--lg-primary);
  color: var(--lg-on-primary);
  border: 0;
  border-radius: 12px;
  font-weight: 720;
}
.submit-btn:hover { filter: brightness(.95); }
.login-links { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; align-items: center; }
.login-links, .jump-tip { color: var(--lg-muted); font-size: 14px; text-align: center; }
.home-link, .role-switch, .jump-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  font-size: 14px;
  color: var(--lg-accent);
  font-weight: 650;
}
.auth-card :is(a, .role-switch):hover { text-decoration: underline; text-underline-offset: 4px; }
.role-switch { padding: 0; color: var(--lg-muted); border: 0; background: none; font-weight: 500; }
@media (max-width: 520px) {
  .auth-card { padding: 14px 18px 18px; border-radius: 20px; }
  .auth-card h1 { margin-top: 4px; font-size: 28px; line-height: 36px; }
  .captcha-row { gap: 8px; }
  .captcha-refresh { gap: 5px; padding-right: 6px; }
  .captcha-image { width: 86px; }
}
@media (max-width: 360px) {
  .captcha-row { grid-template-columns: minmax(0, 1fr); }
}
</style>
