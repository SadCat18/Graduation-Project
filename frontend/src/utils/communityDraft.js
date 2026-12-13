import { watch } from 'vue'
import { getName, getRole, getToken } from './auth'

const LIMIT = 30000

export function draftKey(kind, role, name) {
  return kind && role && name ? `skate_composer_v1:${kind}:${encodeURIComponent(role)}:${encodeURIComponent(name)}` : ''
}

// Text only. A browser cannot restore a file selection after leaving the editor.
export function useCommunityDraft(kind, form, fields) {
  const key = getToken() ? draftKey(kind, getRole(), getName()) : ''
  const current = () => key && !!getToken() && key === draftKey(kind, getRole(), getName())
  let finished = false
  if (current()) {
    try {
      const raw = sessionStorage.getItem(key)
      if (raw && raw.length < LIMIT * 4) {
        const saved = JSON.parse(raw)
        for (const field of fields) {
          if (typeof saved?.[field] === 'string') form[field] = saved[field].slice(0, LIMIT)
        }
      }
    } catch (_) { /* storage denied or older invalid content */ }
  }
  watch(() => fields.map(field => form[field]), () => {
    if (finished || !current()) return
    try {
      if (!String(form.title || '').trim() && !String(form.content || '').trim()) sessionStorage.removeItem(key)
      else sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(fields.map(field => [field, String(form[field] || '').slice(0, LIMIT)]))))
    } catch (_) { /* editor remains usable if storage is unavailable */ }
  }, { flush: 'sync' })
  return () => {
    finished = true
    if (current()) {
      try { sessionStorage.removeItem(key) } catch (_) { /* no-op */ }
    }
  }
}
