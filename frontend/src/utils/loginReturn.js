import { parseQuery, stringifyQuery } from 'vue-router'
import { safeBoardReturn } from '../board/state'
import { pickCommunityQuery, pickPostContext } from './communityNavigation.mjs'
import { bulletinQuery } from './bulletinDisplay'

// Keep only known UI destinations and list state. Never hand the raw login
// parameter to the router, auto-submit an operation or replay a POST.
const simplePath = /^\/(?:training-guidance|ai-coach|admin\/account|messages(?:\/[1-9]\d*)?|profile|users\/[1-9]\d*|places\/[1-9]\d*|videos\/[1-9]\d*|news\/[1-9]\d*|activities(?:\/(?:publish|[1-9]\d*))?)$/
const communityPath = /^\/community(?:\/(?:publish|post\/[1-9]\d*(?:\/edit)?))?$/
const bulletinPath = /^\/bulletins(?:\/(?:publish|[1-9]\d*))?$/
const profileTabs = ['overview', 'content', 'activities', 'community', 'growth', 'notifications', 'creation', 'settings']
const profileContentViews = ['posts', 'collections', 'watchLater', 'activities']

export function safeLoginReturn(value) {
  if (typeof value !== 'string' || value.length > 2400 || /[\\\u0000-\u001f]/.test(value)) return ''
  const hashIndex = value.indexOf('#')
  const relative = hashIndex === -1 ? value : value.slice(0, hashIndex)
  const hash = hashIndex === -1 ? '' : value.slice(hashIndex)
  const [path, rawQuery = ''] = relative.split('?')
  if (hash && (path !== '/profile' || hash !== '#profile-video-library')) return ''
  if (safeBoardReturn(value) || value === '/board-studio') return value
  const query = parseQuery(rawQuery)
  let params = {}
  if (communityPath.test(path)) params = path.endsWith('/edit') ? pickPostContext(query) : pickCommunityQuery(query)
  else if (bulletinPath.test(path)) params = bulletinQuery(query)
  else if (path === '/profile') {
    if (profileTabs.includes(query.tab)) params.tab = query.tab
    if (params.tab === 'content' && profileContentViews.includes(query.view)) params.view = query.view
    if (hash && params.tab !== 'creation') return ''
  } else if (path === '/skate') {
    if (['tricks', 'training', 'events', 'equipment'].includes(query.tab)) params.tab = query.tab
    if (typeof query.stage === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(query.stage)) params.stage = query.stage
    if (typeof query.trickId === 'string' && /^[1-9]\d*$/.test(query.trickId)) params.trickId = query.trickId
  } else if (!simplePath.test(path)) return ''
  if (['home', 'home-search'].includes(query.source) && /\/\d+$/.test(path)) params.source = query.source
  const suffix = stringifyQuery(params)
  return path + (suffix ? '?' + suffix : '') + hash
}
