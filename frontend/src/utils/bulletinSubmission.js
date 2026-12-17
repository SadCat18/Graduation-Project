import { BULLETIN_TYPES } from '../constants/bulletin'

// The API accepts only title, bulletinType, content and imageUrls. Show this
// text to the author, then submit it once as the first paragraph. These fields
// are not a source for automatic expiry, sign-up or local sorting.
export function bulletinFields(type) {
  if (!['活动通知', '赛事快讯', '场地通知', '同城动态'].includes(type)) return []
  const fields = [{ key: 'region', label: '地区', required: true, type: 'text' }]
  if (type === '同城动态') return fields
  fields.push(
    { key: 'start', label: type === '场地通知' ? '生效时间' : '开始时间', required: true, type: 'datetime-local' },
    { key: 'end', label: '结束时间', required: type === '活动通知', type: 'datetime-local' }
  )
  if (type !== '场地通知') fields.push({ key: 'deadline', label: '报名截止', required: false, type: 'datetime-local' })
  return fields
}

export function bulletinIntro(form) {
  return bulletinFields(form.bulletinType)
    .filter(field => form[field.key]?.trim())
    .map(field => {
      const value = form[field.key].trim()
      return field.label + '：' + (field.type === 'datetime-local' ? value.replace('T', ' ') : value)
    })
    .join('\n')
}

function validLocalTime(value) {
  // Calendar check only; do not convert a local event time to a different zone.
  const time = Date.parse(value + 'Z')
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 16) === value
}

export function prepareBulletin(form) {
  const errors = {}
  const title = form.title.trim()
  const bulletinType = form.bulletinType
  const content = [bulletinIntro(form), form.content.trim()].filter(Boolean).join('\n\n')
  if (!title) errors.title = '请填写标题。'
  else if (title.length > 100) errors.title = '标题不能超过 100 字。'
  if (!BULLETIN_TYPES.includes(bulletinType)) errors.bulletinType = '请选择快讯类型。'
  const fields = bulletinFields(bulletinType)
  for (const field of fields) {
    const value = form[field.key]?.trim()
    if (!value && field.required) errors[field.key] = '请填写' + field.label + '。'
    else if (value && field.type === 'datetime-local' && !validLocalTime(value)) errors[field.key] = '请填写有效的日期和时间。'
  }
  if (fields.some(field => field.key === 'end') && form.start && form.end && !errors.start && !errors.end && form.end <= form.start) {
    errors.end = '结束时间须晚于开始时间。'
  }
  if (fields.some(field => field.key === 'deadline') && form.deadline && !errors.deadline && form.deadline > (form.end || form.start) && !errors.start && !errors.end) {
    errors.deadline = form.end ? '报名截止不能晚于结束时间。' : '请确认报名截止时间，或补充结束时间。'
  }
  if (!form.content.trim()) errors.content = '请填写快讯内容。'
  else if (content.length > 5000) errors.content = '正文连同时间和地区不能超过 5000 字。'
  return { errors, payload: { title, bulletinType, content, imageUrls: form.imageUrls } }
}
