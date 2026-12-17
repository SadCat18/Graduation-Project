import { communityEquipmentId } from './communityNavigation.mjs'

export const postFields = ['title', 'category', 'content']
export const postLimits = { title: 100, category: 20, minContent: 8, content: 20000, images: 1000, polishContent: 10000, imageCount: 9 }
export const imageAccept = '.jpg,.jpeg,.png,.gif,.webp,.bmp'
const imageTypes = {
  jpg: ['image/jpeg'], jpeg: ['image/jpeg'], png: ['image/png'], gif: ['image/gif'],
  webp: ['image/webp'], bmp: ['image/bmp', 'image/x-ms-bmp']
}
export const postText = value => typeof value === 'string' ? value.trim() : ''
export const visiblePostLength = value => postText(value).replace(/[\t\n\v\f\r ]+/g, '').length
export const validPostCategory = value => /^[\p{Script=Han}A-Za-z0-9_\-\s]*$/u.test(value)
export const existingPostImages = value => typeof value === 'string' ? value.split(',').map(postText).filter(Boolean) : []

export function canSelectPostImage(file) {
  const ext = file.name.split('.').pop().toLowerCase()
  return Boolean(file.size && file.size <= 10 * 1024 * 1024 && Object.hasOwn(imageTypes, ext) && (!file.type || imageTypes[ext].includes(file.type)))
}

export function postSnapshot(data, images = []) {
  return {
    ...Object.fromEntries(postFields.map(field => [field, typeof data[field] === 'string' ? data[field] : ''])),
    images: [...images],
    equipmentId: communityEquipmentId(data.equipmentId) || null
  }
}

export function cleanPolishResult(source, result, allowedCategories) {
  const possible = (field, max) => {
    const candidate = postText(result?.[field])
    const original = postText(source[field])
    return candidate && candidate.length <= max && candidate !== original ? candidate : ''
  }
  const category = possible('category', postLimits.category)
  return {
    title: postText(source.title) ? possible('title', postLimits.title) : '',
    category: allowedCategories.includes(category) && validPostCategory(category) ? category : '',
    content: postText(source.content) ? possible('content', postLimits.content) : '',
    summary: postText(result?.summary).slice(0, 1000),
    riskTips: Array.isArray(result?.riskTips) ? result.riskTips.map(postText).filter(text => text && text.length <= 300).slice(0, 6) : []
  }
}
