import { ACTIVITY_STATUS, normalizeActivityStatus } from '../constants/activity'
import { chinaTimestamp } from './chinaTime'

export const ACTIVITY_EXPIRY_FILTER = {
  ACTIVE: 'active',
  EXPIRED: 'expired'
}

export function isActivityExpired(item, now = Date.now()) {
  const status = normalizeActivityStatus(item?.activityStatus ?? item?.status)
  return status === ACTIVITY_STATUS.ENDED || chinaTimestamp(item?.activityTime) < now
}

export function filterActivitiesByExpiry(items, expiryFilter = ACTIVITY_EXPIRY_FILTER.ACTIVE, now = Date.now()) {
  return (items || []).filter((item) => {
    const status = normalizeActivityStatus(item.activityStatus ?? item.status)
    if (status === ACTIVITY_STATUS.CANCELED) return false
    const expired = isActivityExpired(item, now)
    return expiryFilter === ACTIVITY_EXPIRY_FILTER.EXPIRED ? expired : !expired
  })
}

export function canSignActivity(item, now = Date.now()) {
  const status = normalizeActivityStatus(item?.activityStatus ?? item?.status)
  return Boolean(item) && !item.signed && !item.full && item.canJoin !== false &&
    Number.isFinite(chinaTimestamp(item.activityTime)) && !isActivityExpired(item, now) && status === ACTIVITY_STATUS.SIGNUP_OPEN
}

export function canCancelSignActivity(item, now = Date.now()) {
  if (!item?.signed || item.canCancelSign === false || !Number.isFinite(chinaTimestamp(item.activityTime)) || isActivityExpired(item, now)) return false
  const status = normalizeActivityStatus(item.activityStatus ?? item.status)
  return status !== ACTIVITY_STATUS.CANCELED && status !== ACTIVITY_STATUS.ENDED
}

export function getActivityStatusLabel(item, now = Date.now()) {
  const status = normalizeActivityStatus(item?.activityStatus ?? item?.status)
  if (status === ACTIVITY_STATUS.CANCELED) return '已取消'
  if (isActivityExpired(item, now)) return '已结束'
  if (item?.full) return '已满员'
  if (!Number.isFinite(chinaTimestamp(item?.activityTime))) return '时间待确认'
  return null
}
