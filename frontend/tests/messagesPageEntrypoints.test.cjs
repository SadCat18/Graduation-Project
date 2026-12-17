const assert = require('assert')
const fs = require('fs')
const path = require('path')

function read(file) {
  return fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8')
}

function assertIncludes(source, needle, message) {
  if (!source.includes(needle)) throw new Error(message)
}

function assertExcludes(source, needle, message) {
  if (source.includes(needle)) throw new Error(message)
}

const router = read('src/router/index.js')
assertIncludes(router, 'MessagesPage', 'router must lazy-load MessagesPage')
assertIncludes(router, "path: '/messages'", 'router must expose /messages')
assertIncludes(router, "path: '/messages/:conversationId'", 'router must expose /messages/:conversationId')

const app = read('src/App.vue')
const accountControls = app.match(/<template v-if="hasToken">([\s\S]*?)<\/template>/)?.[1] || ''
const messagesLink = accountControls.match(/<RouterLink\b[^>]*\bto="\/messages"[^>]*>[\s\S]*?<\/RouterLink>/)?.[0] || ''
assert.match(messagesLink, /title="私信"/, 'signed-in header must expose a direct, discoverable messages link')
assert.match(messagesLink, /:aria-label="[^"]*privateUnreadCount[^"]*私信[^"]*未读[^"]*"/, 'messages link should announce unread count')
assert.match(messagesLink, /<AppIcon name="message"/, 'messages navigation must use message icon')
assert.match(messagesLink, /<span v-if="privateUnreadCount"[^>]*>\{\{[^}]*privateUnreadCount[^}]*\}\}/, 'messages navigation must show the unread badge')
assertIncludes(app, 'api.privateUnreadCount', 'top navigation must fetch private message unread count')
assert.match(accountControls, /to="\/messages"[\s\S]*to="\/profile"[^>]*aria-label="个人中心"/,
  'personal center must remain available after messages')

const profile = read('src/views/ProfilePage.vue')
assertExcludes(profile, 'api.privateMessages', 'ProfilePage must not fetch private message thread content')
assertExcludes(profile, 'sendPrivateMessage', 'ProfilePage must not send private messages')
assertExcludes(profile, 'route.query.conversationId', 'ProfilePage must not read conversation query parameters')
assertExcludes(profile, '私信会话', 'ProfilePage must not render private conversation panel')
assertIncludes(profile, 'followersList', 'ProfilePage must still show followers')
assertIncludes(profile, 'followingList', 'ProfilePage must still show following')

console.log('messages page entrypoints contract passed')
