import { categories, variantKeyValid } from './studioDemo'
const recipeNames = Object.freeze({DECK:'d',TRUCK:'t',WHEEL:'w',BEARING:'b',GRIP:'g',HARDWARE:'h',RISER:'r'})
const validPurposes = new Set(['BALANCED', 'ACTION', 'CRUISE'])
const validSurfaces = new Set(['SMOOTH', 'ROUGH', 'MIXED'])
const validPrefs = new Set(['EASY_START', 'COMFORT', 'VALUE', 'UNSURE'])
export const studioPath='/board-studio'
export function packageSelection(parts) {
  return {kind:'ASSEMBLY', items:categories.flatMap(category => variantKeyValid(parts[category]?.key)
    ? [{category,variantKey:parts[category].key}] : []) }
}
export function readBuild(query) {
  return Object.fromEntries(categories.flatMap(c => variantKeyValid(query[recipeNames[c]]) ? [[c,query[recipeNames[c]]]] : []))
}
export function readDemandQuery(query) {
  if (!query || typeof query !== 'object') return null
  const out = {}
  let found = false
  const rawBudget = Number(query.budget)
  if (Number.isSafeInteger(rawBudget) && rawBudget > 0 && rawBudget <= 1_000_000_000_000) {
    out.budgetCents = rawBudget
    found = true
  }
  if (validPurposes.has(query.purpose)) {
    out.purpose = query.purpose
    found = true
  }
  if (validSurfaces.has(query.surface)) {
    out.surface = query.surface
    found = true
  }
  if (validPrefs.has(query.pref)) {
    out.preference = query.pref
    found = true
  }
  return found ? out : null
}
export function recipePath(parts, demand = null) {
  const params = new URLSearchParams()
  for (const {category,variantKey} of packageSelection(parts).items) params.set(recipeNames[category], variantKey)
  if (demand && typeof demand === 'object') {
    const budget = Number(demand.budgetCents)
    if (Number.isSafeInteger(budget) && budget > 0 && budget <= 1_000_000_000_000) params.set('budget', String(budget))
    if (validPurposes.has(demand.purpose)) params.set('purpose', demand.purpose)
    const surf = demand.studioSurface || demand.surface
    if (validSurfaces.has(surf)) params.set('surface', surf)
    if (validPrefs.has(demand.preference)) params.set('pref', demand.preference)
  }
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
