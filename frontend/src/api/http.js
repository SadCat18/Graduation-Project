import axios from 'axios'
import { clearAuth, getToken } from '../utils/auth'

const http = axios.create({
  baseURL: '/',
  timeout: 10000
})

function getResponseMessage(responseBody) {
  if (!responseBody) return ''
  if (typeof responseBody === 'string') return responseBody
  const message = responseBody?.message || responseBody?.error
  return message || ''
}

http.interceptors.request.use((config) => {
  const token = getToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
}, undefined, { synchronous: true })

// A permission error is not a sign-out. A delayed 401 also belongs only
// to the bearer token sent with that request, not a later login.
function expireRequestSession(config) {
  const token = getToken()
  if (!token || config?.headers?.Authorization !== `Bearer ${token}`) return
  clearAuth()
  if (!['/login', '/register'].includes(window.location.pathname)) {
    window.location.href = '/login'
  }
}

http.interceptors.response.use(
  (response) => {
    const body = response.data
    if (body.code === 401) expireRequestSession(response.config)
    if (body.code !== 200) {
      return Promise.reject(new Error(body.message || '请求失败'))
    }
    return body.data
  },
  (error) => {
    if (error?.code === 'ECONNABORTED' || String(error?.message || '').includes('timeout')) {
      return Promise.reject(new Error('请求超时，请稍后重试'))
    }
    const status = error?.response?.status
    const responseBody = error?.response?.data
    const message = getResponseMessage(responseBody) || error?.message || '请求失败'
    if (status === 401) expireRequestSession(error.config || error.response?.config)
    const err = new Error(message)
    if (status != null) err.status = status
    return Promise.reject(err)
  }
)

export default http
