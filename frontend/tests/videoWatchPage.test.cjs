const assert = require('assert')
const fs = require('fs')
const path = require('path')

const viewPath = path.resolve(__dirname, '../src/views/VideoWatchPage.vue')
const routerPath = path.resolve(__dirname, '../src/router/index.js')
const apiPath = path.resolve(__dirname, '../src/api/index.js')

assert.ok(fs.existsSync(viewPath), 'adds a dedicated video watch page')

const viewSource = fs.readFileSync(viewPath, 'utf8')
const routerSource = fs.readFileSync(routerPath, 'utf8')
const apiSource = fs.readFileSync(apiPath, 'utf8')

assert.match(routerSource, /\/videos\/:id/, 'registers the station video watch route')
assert.match(apiSource, /videoDetail:\s*\(id\)\s*=>\s*http\.get\(`\/api\/public\/videos\/\$\{id\}`\)/, 'adds a public video detail api')
assert.match(viewSource, /<video[\s\S]*controls/, 'renders a real video player with native controls')
assert.match(viewSource, /<div class="watch-action-bar" role="group" aria-label="视频操作">[\s\S]*?@click="copyVideoLink"[\s\S]*?:to="coachRoute"/, 'mobile watch actions keep copy and coach available')
assert.match(viewSource, /@media\s*\(max-width:\s*980px\)\s*\{[\s\S]*?\.watch-action-bar\{[^}]*display:flex/, 'watch actions appear above mobile navigation only at narrow widths')
assert.match(viewSource, /navigator\.clipboard\.writeText\(lessonUrl\(\)\)/, 'copies the canonical station lesson link instead of the raw player or placeholder URL')
assert.match(viewSource, /path:\s*'\/ai-coach'[^\n]*\n\s*lesson:\s*String\(id\.value\)/, 'keeps AI coach routing tied to this lesson')
assert.match(viewSource, /'profile-videos':\s*\{\s*path:\s*'\/profile'/, 'returns profile videos to the creation center')
assert.match(viewSource, /function openRelated\(item\)\s*\{\s*router\.push\(\{\s*path:\s*'\/videos\/'\s*\+\s*item\.videoId,\s*query:\s*route\.query\s*\}\)/, 'related videos keep the original source and contextual query')
assert.match(viewSource, /<a\s+v-if="media\.external"\s+:href="media\.external"[^>]*target="_blank"\s+rel="noopener noreferrer"/, 'only a usable external lesson opens in a separate browser tab')
