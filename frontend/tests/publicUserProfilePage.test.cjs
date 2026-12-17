const fs = require('fs')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const path = require('path')

function read(file) {
  return fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
}

function assertIncludes(source, needle, message) {
  if (!source.includes(needle)) throw new Error(message)
}

const router = read('src/router/index.js')
assertIncludes(router, 'UserProfilePage', 'router must lazy-load UserProfilePage')
assertIncludes(router, "path: '/users/:id'", 'router must expose /users/:id')

const page = read('src/views/UserProfilePage.vue')
assertIncludes(page, 'api.publicUserProfile', 'page must load public profile')
assertIncludes(page, 'api.publicUserPosts', 'page must load public posts')
assertIncludes(page, 'api.profile()', 'page must load signed-in user before deciding self state')
assertIncludes(page, 'api.createConversation', 'page must start private conversation')
assertIncludes(page, 'postFromUser(post.postId, profile.userId)', 'post title links to detail with its original author page')
assertIncludes(page, "router.push(conversationId ? `/messages/${conversationId}` : '/messages')", 'page must jump to standalone message conversation')
assertIncludes(page, 'to="/profile?tab=settings">编辑资料</RouterLink>', 'self profile links to settings')

import(pathToFileURL(path.join(__dirname, '../src/utils/communityNavigation.mjs')).href).then(({ postFromUser, postReturnDestination }) => {
  const post = postFromUser(36, 7)
  assert.deepEqual(post, { path: '/community/post/36', query: { source: 'public-user', user: '7' } })
  assert.deepEqual(postReturnDestination(post.query).to, { path: '/users/7' })
  assert.equal(postReturnDestination({ source: 'public-user', user: '//example.invalid' }).to.path, '/community')
  console.log('public user profile page contract passed')
}).catch(error => { console.error(error); process.exitCode = 1 })
