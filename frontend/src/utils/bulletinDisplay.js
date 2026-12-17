import { BULLETIN_TYPES } from '../constants/bulletin'
import { bulletinTiming } from './publicDisplay'

const timeSensitive = new Set(['活动通知', '赛事快讯', '同城动态', '场地通知'])

// Publication age, NOT an expiry decision. Existing relative notices get the
// shorter window; no event date or location is inferred from a free-text post.
export function isHistoricalBulletin(item, now = Date.now()) {
  if (!item?.createTime) return false
  const time = Date.parse(item.createTime)
  return Number.isFinite(time) && (
    (timeSensitive.has(item.bulletinType) && now - time > 30 * 86400000) ||
    bulletinTiming(item, now).startsWith('历史')
  )
}

export function bulletinStatus(item) {
  if (bulletinTiming(item).startsWith('历史')) return '历史活动通知'
  return isHistoricalBulletin(item) ? '往期快讯' : (item.bulletinType || '社区快讯')
}

// Only carry known list state to a detail, submission, or login return URL.
export function bulletinQuery(query, maxPage = Number.MAX_SAFE_INTEGER) {
  const clean = {}
  if (BULLETIN_TYPES.includes(query.type)) clean.type = query.type
  if (query.sort === 'hot') clean.sort = 'hot'
  if (query.archive === '1') clean.archive = '1'
  if (typeof query.page === 'string' && /^[1-9]\d*$/.test(query.page) && Number.isSafeInteger(Number(query.page))) {
    const page = Math.min(Number(query.page), maxPage)
    if (page > 1) clean.page = String(page)
  }
  return clean
}
