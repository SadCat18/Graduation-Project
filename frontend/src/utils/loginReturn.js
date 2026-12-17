import { parseQuery, stringifyQuery } from 'vue-router'
import { safeBoardReturn } from '../board/state'
import { pickCommunityQuery } from './communityNavigation.mjs'
import { bulletinQuery } from './bulletinDisplay'

// Keep only known UI destinations and list state. Never hand the raw login
// parameter to the router, auto-submit an operation or replay a POST.
const simplePath = /^\/(?:training-guidance|ai-coach|messages(?:\/[1-9]\d*)?|profile|users\/[1-9]\d*|places\/[1-9]\d*|videos\/[1-9]\d*|news\/[1-9]\d*|activities(?:\/(?:publish|[1-9]\d*))?)$/
const communityPath = /^\/community(?:\/(?:publish|post\/[1-9]\d*))?$/
const bulletinPath = /^\/bulletins(?:\/(?:publish|[1-9]\d*))?$/

export function safeLoginReturn(value) {
  if (typeof value !== 'string' || value.length > 2400 || /[\\#\u0000-\u001f]/.test(value)) return ''
  if (safeBoardReturn(value)) return value
  const [path, rawQuery = ''] = value.split('?')
  const query = parseQuery(rawQuery)
  let params = {}
  if (communityPath.test(path)) params = pickCommunityQuery(query)
  else if (bulletinPath.test(path)) params = bulletinQuery(query)
  else if (path === '/skate') {
    if (['tricks', 'training', 'events', 'equipment'].includes(query.tab)) params.tab = query.tab
    if (typeof query.stage === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(query.stage)) params.stage = query.stage
    if (typeof query.trickId === 'string' && /^[1-9]\d*$/.test(query.trickId)) params.trickId = query.trickId
  } else if (!simplePath.test(path)) return ''
  if (['home', 'home-search'].includes(query.source) && /\/\d+$/.test(path)) params.source = query.source
  const suffix = stringifyQuery(params)
  return suffix ? path + '?' + suffix : path
}
