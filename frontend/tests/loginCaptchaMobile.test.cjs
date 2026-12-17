const assert = require('assert')
const fs = require('fs')
const path = require('path')

const source = fs.readFileSync(path.resolve(__dirname, '../src/views/LoginPage.vue'), 'utf8')

assert.match(
  source,
  /\.captcha-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+max-content\s*;/,
  'captcha input can shrink without clipping the complete image and refresh control'
)
assert.match(
  source,
  /@media \(max-width:\s*520px\)\s*\{(?:(?!@media)[\s\S])*?\.captcha-image\s*\{[^}]*width:\s*86px/,
  'compact captcha image stays at a legible width'
)
assert.match(
  source,
  /@media \(max-width:\s*360px\)\s*\{\s*\.captcha-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/,
  'very narrow screens stack the input and captcha refresh control'
)
assert.match(source, /<label for="captcha">验证码<\/label>[\s\S]*?<input id="captcha"/,
  'captcha code has a programmatic label')
assert.match(source, /<button type="button" class="captcha-refresh" aria-label="[^"]+"[^>]*@click="refreshCaptcha"/,
  'captcha refresh is a labeled action independent of login submit')
