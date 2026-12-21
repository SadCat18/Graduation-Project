const assert = require('assert')
const fs = require('fs')
const path = require('path')

const sourcePath = path.resolve(__dirname, '../src/views/AiCoachPage.vue')
const source = fs.readFileSync(sourcePath, 'utf8')

assert.match(source, /references:\s*Array\.isArray\(extra\.references\)/, 'assistant messages should store references from chat response')
assert.match(source, /\{\s*suggestions:\s*result\?\.suggestions\s*\|\|\s*\[\],\s*references:\s*result\?\.references\s*\|\|\s*\[\]\s*\}/s, 'sendMessage should pass response references into assistant message')
assert.match(source, /class="coach-references"/, 'AI coach should render a references block under assistant answers')
assert.match(source, /v-for="reference in extraReferences\(item\.references\)"/, 'secondary references remain available under the disclosure')
assert.match(source, /openReference\(primaryPractice\(item\.references\)\)/, 'an eligible task or trick has a single direct practice action')
assert.match(source, /function openReference\(reference\)/, 'AI coach should expose a reference opener')
assert.match(source, /router\.push\(reference\.routePath\)/, 'reference opener should route internal routePath references')

const historyLoader = source.slice(source.indexOf('async function openSession('), source.indexOf('async function sendMessage('))
assert.match(historyLoader, /api\.aiCoachSessionMessages\(sessionId\)/, 'history references must come from the saved session response')
assert.match(historyLoader, /references:\s*Array\.isArray\(item\.references\)\s*\?\s*item\.references\s*:\s*\[\]/, 'history should restore saved references and tolerate legacy responses')
assert.match(historyLoader, /suggestions:\s*Array\.isArray\(item\.suggestions\)\s*\?\s*item\.suggestions\s*:\s*\[\]/, 'history should restore follow-up suggestions and tolerate legacy responses')
