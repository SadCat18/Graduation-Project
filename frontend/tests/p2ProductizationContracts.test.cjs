const assert = require('assert')
const fs = require('fs')
const path = require('path')

const read = relative => fs.readFileSync(path.resolve(__dirname, relative), 'utf8')
const videoWatch = read('../src/views/VideoWatchPage.vue')
const activityDetail = read('../src/views/ActivityDetailPage.vue')
const profile = read('../src/views/ProfilePage.vue')

assert.match(videoWatch, /creatorSeries/, 'video watch page should render creator series metadata')
assert.match(videoWatch, /video\.value\?\.trickTags/, 'read server-side tags from the watch detail')
assert.match(videoWatch, /aria-label="动作标签"[^>]*>\s*<li\s+v-for="tag in trickTags"/, 'display actual server-side trick tags')

assert.match(videoWatch, /video\.value\?\.qualityScore/, 'read saved metadata completeness score')
assert.match(videoWatch, /v-if="qualityScore !== null"[^>]*>资料完整度：\{\{ qualityScore \}\}\/100/, 'display valid metadata completeness, not an invented teaching rating')


assert.match(activityDetail, /safetyCompanion/, 'activity detail should render safety companion data')
assert.match(activityDetail, /shareLocationHint/, 'activity safety companion should mention location sharing')
assert.match(activityDetail, /arrivalConfirmationHint/, 'activity safety companion should mention arrival confirmation')

assert.match(profile, /videoForm\s*=\s*reactive\([^)]*creatorSeries/s, 'creator upload form should include series metadata')
assert.match(profile, /videoForm\s*=\s*reactive\([^)]*trickTags/s, 'creator upload form should include trick tags metadata')
assert.match(profile, /creatorSeries:\s*videoForm\.creatorSeries\.trim\(\)/, 'video create payload should submit creator series')
assert.match(profile, /trickTags:\s*videoForm\.trickTags\.trim\(\)/, 'video create payload should submit trick tags')

console.log('p2 productization frontend contracts passed')
