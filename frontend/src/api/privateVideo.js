import { ensureVideoContext, getAuthChangedEventName, getToken } from '../utils/auth'

// Closing and reopening the same path must not let a late DELETE clear a fresh cookie.
const pending = new Map()
function serialize(path, operation) {
  if (navigator.locks) return navigator.locks.request(path, operation)
  const task = (pending.get(path) || Promise.resolve()).then(operation)
  const done = task.catch(() => {}).finally(() => {
    if (pending.get(path) === done) pending.delete(path)
  })
  pending.set(path, done)
  return task
}

export function videoAccess({ conversationId, messageId }, invalidate) {
  const token = getToken()
  if (!token || ![conversationId, messageId].every(id => /^\d+$/.test(id))) throw new Error()
  const path = `/api/messages/conversations/${conversationId}/messages/${messageId}/video`
  const context = ensureVideoContext()
  const session = new AbortController()
  const valid = () => !session.signal.aborted && getToken() === token && localStorage.getItem('pm_video_context') === context
  const changed = () => { if (!valid()) invalidate() }
  window.addEventListener(getAuthChangedEventName(), changed)
  window.addEventListener('storage', changed)
  let loading, downloaded = 0

  // Media 401s expire this grant only. Never route them through the login interceptor.
  async function request(method) {
    const controller = new AbortController()
    const abort = () => controller.abort()
    if (method === 'POST') session.signal.addEventListener('abort', abort)
    const timer = setTimeout(abort, 12000)
    try {
      const response = await fetch(path, {
        method, mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
        headers: { Authorization: 'Bearer ' + token }, signal: controller.signal
      })
      if (method === 'DELETE') return
      if (!response.ok) throw new Error()
      const { code, data } = await response.json()
      if (!valid() || code !== 200 || data?.url !== path || data.downloadUrl !== path + '?download=true' ||
          !Number.isInteger(data.expiresInSeconds) || data.expiresInSeconds <= 0) throw new Error()
      return data
    } finally {
      clearTimeout(timer)
      session.signal.removeEventListener('abort', abort)
    }
  }

  return {
    authorize() {
      loading ||= serialize(path, () => {
        if (!valid() || document.hidden) throw new Error()
        return request('POST')
      }).finally(() => { loading = null })
      return loading
    },
    downloading() { downloaded = Date.now() },
    close() {
      session.abort()
      window.removeEventListener('storage', changed)
      window.removeEventListener(getAuthChangedEventName(), changed)
      serialize(path, async () => {
        const remaining = downloaded + 1500 - Date.now()
        if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining))
        await request('DELETE')
      }).catch(() => { /* The server also expires grants automatically. */ })
    }
  }
}
