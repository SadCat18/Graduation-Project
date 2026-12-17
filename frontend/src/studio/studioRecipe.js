import { categories, variantKeyValid } from './studioDemo'
const recipeNames = Object.freeze({DECK:'d',TRUCK:'t',WHEEL:'w',BEARING:'b',GRIP:'g',HARDWARE:'h',RISER:'r'})
export const studioPath='/board-studio'
export function packageSelection(parts) {
  return {kind:'ASSEMBLY', items:categories.flatMap(category => variantKeyValid(parts[category]?.key)
    ? [{category,variantKey:parts[category].key}] : []) }
}
export function readBuild(query) {
  return Object.fromEntries(categories.flatMap(c => variantKeyValid(query[recipeNames[c]]) ? [[c,query[recipeNames[c]]]] : []))
}
export function recipePath(parts) {
  const params = new URLSearchParams()
  for (const {category,variantKey} of packageSelection(parts).items) params.set(recipeNames[category], variantKey)
  return params.size ? `${studioPath}?${params}` : studioPath
}
export function variantItem(row, category) {
  const {variant, product} = row || {}
  if (!variantKeyValid(variant?.key) || variant.active === false || variant.historicalOnly ||
      !product || product.category !== category || product.active === false) return null
  return { ...variant, key:variant.key, category, product, referenceOnly:false, demo:false,
    label:variant.label || product.model || variant.key, productKey:product.key || variant.productKey,
    displayQuotes:Array.isArray(row.displayQuotes) ? row.displayQuotes : [],
    sources:Array.isArray(variant.sources) ? variant.sources : (row.sources || []) }
}
