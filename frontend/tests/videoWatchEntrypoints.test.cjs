const assert = require('assert')
const fs = require('fs')
const path = require('path')

const coachPath = path.resolve(__dirname, '../src/views/AiCoachPage.vue')
const profilePath = path.resolve(__dirname, '../src/views/ProfilePage.vue')

const coachSource = fs.readFileSync(coachPath, 'utf8')
const profileSource = fs.readFileSync(profilePath, 'utf8')

assert.match(coachSource, /function openVideo\(video\)/, 'AI coach opens a full video object')
const coachOpener = coachSource.slice(coachSource.indexOf('function openVideo(video)'), coachSource.indexOf('function resourceLabel'))
assert.match(coachOpener, /Number\(video\?\.videoId\)/, 'AI coach derives a station ID from the chosen video entry')
assert.match(coachOpener, /Number\.isSafeInteger\(videoId\)\s*&&\s*videoId\s*>\s*0/, 'AI coach rejects unavailable or non-station video IDs')
assert.match(coachOpener, /path:\s*'\/videos\/'\s*\+\s*videoId/, 'AI coach routes videos into the station watch page')
assert.match(coachOpener, /query:\s*\{\s*from:\s*'ai-coach'[^\n]*session:\s*activeSessionId\.value/, 'AI coach keeps its source and selected session when opening a video')
assert.doesNotMatch(coachOpener, /window\.open|(?:window\.)?location\.(?:href|assign|replace)/, 'AI coach cannot navigate to raw media or an external URL')
assert.match(coachSource, /@click="openVideo\(video\)"/, 'AI coach passes the selected video object to the opener')

assert.match(profileSource, /function goVideoWatch\(videoId\)/, 'profile page exposes a video watch navigation helper')
assert.match(profileSource, /path:\s*`\/videos\/\$\{videoId\}`/, 'profile page routes videos into the station watch page')
assert.match(profileSource, /query:\s*\{\s*from:\s*'profile-videos'\s*\}/, 'profile video library keeps its source when opening a video')
assert.match(profileSource, /@click="goVideoWatch\(v\.videoId\)"/, 'profile teaching videos link to the watch page')
