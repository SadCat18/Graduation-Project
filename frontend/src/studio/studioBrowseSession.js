import { getToken } from '../utils/auth'
import { categories, variantKeyValid } from './studioDemo'

// In-memory per tab, never copied into a public URL or shared across sign-in changes.
let pending=null
const lifetime=15*60*1000
const live=()=>{
  if (!pending || pending.auth!==getToken() || Date.now()-pending.at>lifetime) pending=null
  return pending
}
export function beginBrowseDraft(value) {
  pending={value,auth:getToken(),at:Date.now(),part:null}
}
export function hasBrowseDraft() {return !!live()}
export function chooseBrowsePart(item) {
  const draft=live()
  if(!draft||!categories.includes(item?.category)||!variantKeyValid(item.key)||item.demo||
    item.active===false||item.historicalOnly||draft.value.locked.has(item.category)) return false
  draft.part=item
  return true
}
export function takeBrowseDraft() {
  const saved=live()
  if(!saved)return null
  pending=null
  return { ...saved.value, picked:saved.part }
}
