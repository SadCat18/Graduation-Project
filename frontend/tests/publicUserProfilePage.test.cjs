const fs = require('fs')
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
assertIncludes(page, '<RouterLink :to="`/community/post/${post.postId}`">{{ post.title }}</RouterLink>', 'post title links to post detail')
assertIncludes(page, "router.push(conversationId ? `/messages/${conversationId}` : '/messages')", 'page must jump to standalone message conversation')
assertIncludes(page, 'to="/profile?tab=settings">编辑资料</RouterLink>', 'self profile links to settings')

console.log('public user profile page contract passed')
