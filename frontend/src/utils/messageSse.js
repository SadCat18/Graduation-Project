import { getToken } from './auth'

/**
 * Authenticated fetch-based SSE client for /api/messages/stream.
 * Keeps JWT strictly in the Authorization header (never in URL query string),
 * parses standard SSE event/data frames, and backs off exponentially on disconnects.
 */
export function createMessageSseClient({ onEvent, onStateChange } = {}) {
  let controller = null
  let retryTimer = null
  let stopped = true
  let attempt = 0
  let state = 'idle'

  function setState(next) {
    if (state !== next) {
      state = next
      onStateChange?.(next)
    }
  }

  function scheduleReconnect() {
    if (stopped || document.hidden || !getToken()) return
    const delay = Math.min(30000, 1000 * Math.pow(2, Math.min(attempt, 5)))
    attempt += 1
    setState('reconnecting')
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => {
      if (!stopped) connect()
    }, delay)
  }

  async function connect() {
    if (stopped) return
    const token = getToken()
    if (!token || typeof fetch !== 'function') {
      setState('fallback')
      return
    }
    controller?.abort()
    controller = new AbortController()
    try {
      const response = await fetch('/api/messages/stream', {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`
        },
        mode: 'same-origin',
        cache: 'no-store',
        signal: controller.signal
      })
      if (!response.ok || !response.body) {
        if (response.status === 401 || response.status === 403) {
          setState('fallback')
          return
        }
        throw new Error(`SSE HTTP ${response.status}`)
      }
      attempt = 0
      setState('connected')
      const reader = response.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let buffer = ''
      let eventName = 'message'
      let dataLines = []

      const flush = () => {
        if (!dataLines.length) {
          eventName = 'message'
          return
        }
        const raw = dataLines.join('\n')
        dataLines = []
        const name = eventName || 'message'
        eventName = 'message'
        if (name === 'ping' || name === 'connected') return
        try {
          onEvent?.(name, JSON.parse(raw))
        } catch {
          onEvent?.(name, raw)
        }
      }

      while (!stopped) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (line === '') {
            flush()
          } else if (line.startsWith('event:')) {
            eventName = line.slice(6).trim()
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart())
          }
        }
      }
      if (!stopped) scheduleReconnect()
    } catch (err) {
      if (stopped || err?.name === 'AbortError') return
      scheduleReconnect()
    }
  }

  return {
    start() {
      if (!stopped) return
      stopped = false
      attempt = 0
      connect()
    },
    stop() {
      stopped = true
      clearTimeout(retryTimer)
      retryTimer = null
      controller?.abort()
      controller = null
      setState('idle')
    },
    getState: () => state
  }
}
