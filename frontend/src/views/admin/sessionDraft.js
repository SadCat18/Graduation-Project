import { getRole, getToken } from '../../utils/auth'

const prefix = 'skatehub.admin-draft.'
export async function adminDraftKey(scope) {
  const token = getToken()
  if (getRole() !== 'ADMIN' || !token || !globalThis.crypto?.subtle) return ''
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  // Do not store a credential. Keep drafts in this tab and only for the same authenticated session.
  return prefix + [...digest.slice(0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join('') + '.' + scope
}
export function readAdminDraft(key) {
  if (!key) return null
  try { return JSON.parse(sessionStorage.getItem(key) || 'null') } catch (_) { return null }
}
export function writeAdminDraft(key, value) {
  if (!key) return false
  try {
    if (value == null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(value))
    return true
  } catch (_) { return false }
}
