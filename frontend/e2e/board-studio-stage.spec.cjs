const { test, expect } = require('@playwright/test')
const deckKey = 'DECK-001--width-8-25-length-31-95-wheelbase-14-25'
const truckKey = size => 'TRUCK-001--size-' + size + '-stage-11-standard'
const wheelKey = size => 'WHEEL-001--diameter-' + size + '-hardness-99a-shape-formula-four-classic'
const modelFile = (name) => '/board-studio/parts/v1/' + name + '.glb'
const selectedFile = file => file.startsWith('/board-studio/parts/v1/')
const record = page => {
  const files = []
  page.on('request', r => { const file = new URL(r.url()).pathname; if (selectedFile(file)) files.push(file) })
  return files
}
async function expectDemoModels(stage) {
  await expect(stage).toHaveAttribute('data-model-deck', deckKey)
  await expect(stage).toHaveAttribute('data-model-truck', truckKey(144))
  await expect(stage).toHaveAttribute('data-model-wheel', wheelKey(52))
}
async function tryPart(drawer, slot, key) {
  await drawer.getByRole('button', { name: (slot === 'truck' ? /^桥，已选/ : /^轮子，已选/) }).click()
  const card = drawer.locator('.studio-part-card').first()
  await card.getByRole('combobox', { name: /规格/ }).selectOption(key)
  await card.getByRole('button', { name: '试装', exact: true }).click()
}

// This exercises production-stage interactions while keeping database writes and
// storefront navigation out of the visual fixture.
async function openStudio(page, { fallback = false } = {}) {
  if (fallback) await page.addInitScript(() => {
    const native = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function(type,...options) {
      return type === 'webgl2' || type === 'webgl' ? null : native.call(this,type,...options)
    }
  })
  await page.route('**/*', route => {
    const url=new URL(route.request().url())
    if (!['127.0.0.1','localhost'].includes(url.hostname)) return route.abort()
    if (url.pathname.startsWith('/api/')) {
      return route.fulfill({json:{code:200,data:{list:[],total:0}}})
    }
    return route.continue()
  })
  await page.goto('/board-studio')
  return page.getByTestId('board-stage')
}

test('studio first paints the exact demo poster and explicitly activates real 3D when available', async ({page}) => {
  await page.setViewportSize({width:1440,height:900})
  await page.emulateMedia({reducedMotion:'reduce'})
  const errors=[]; page.on('pageerror',error=>errors.push(error.message))
  const requests = record(page)
  const stage=await openStudio(page)
  expect(requests).toEqual([])
  await expect(stage).toHaveAttribute('data-render-state','static')
  await expect(stage.locator('img[data-testid="studio-stage-fallback"]')).toBeVisible()
  await expect(stage.getByTestId('studio-renderer')).toHaveCount(0)
  await page.getByTestId('studio-live-toggle').click()
  await expect(stage).toHaveAttribute('data-render-state',/^(live|fallback)$/, {timeout:15000})
  if (process.env.STUDIO_EXPECT_WEBGL === '1') await expect(stage).toHaveAttribute('data-render-state','live')
  if (await stage.getAttribute('data-render-state')==='fallback') {
    await expect(stage.locator('img[data-testid="studio-stage-fallback"]')).toBeVisible()
    expect(requests).toEqual([])
  } else {
    await expectDemoModels(stage)
    expect(requests).toHaveLength(3)
    const canvas=stage.getByTestId('studio-renderer')
    await expect(canvas).toBeInViewport()
    await expect(stage.locator('.board-hotspot')).toHaveCount(0)
    await page.getByTestId('studio-picker-open').click()
    await expect(stage.locator('.board-hotspot.selected')).toHaveCSS('overflow','visible')
    await expect(stage.locator('.board-hotspot.selected')).toHaveCSS('translate','-50% -50%')
    const before=Number(await stage.getAttribute('data-frame-count'))
    expect(before).toBeGreaterThanOrEqual(1)
    await canvas.focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(async()=>Number(await stage.getAttribute('data-frame-count'))).toBeGreaterThan(before)
    await page.getByRole('combobox',{name:'预览视角'}).selectOption('exploded')
    await expect(stage).toHaveAttribute('data-view','exploded')
    await expect.poll(async()=>Number(await stage.getAttribute('data-frame-count'))).toBeGreaterThan(before+1)
    const after=await stage.getAttribute('data-frame-count')
    await page.waitForTimeout(225)
    expect(await stage.getAttribute('data-frame-count')).toBe(after)
  }
  expect(errors).toEqual([])
})

test('fallback accepts view and slot actions on mobile; empty workbench never displays demo parts', async ({ page }) => {
  await page.setViewportSize({width:390,height:844})
  const requests = record(page)
  const stage=await openStudio(page,{fallback:true})
  await page.getByTestId('studio-live-toggle').click()
  await expect(stage).toHaveAttribute('data-render-state','fallback')
  await expect(stage.locator('img[data-testid="studio-stage-fallback"]')).toBeVisible()
  await expect(stage.getByTestId('studio-renderer')).toHaveCount(0)
  await page.getByRole('combobox',{name:'预览视角'}).selectOption('exploded')
  await expect(stage).toHaveAttribute('data-view','exploded')
  await stage.getByRole('button',{name:'选择轮子'}).focus()
  await page.keyboard.press('Enter')
  const drawer=page.getByRole('dialog',{name:'挑选配件'})
  await expect(drawer).toBeVisible()
  await drawer.getByRole('button',{name:/^桥，已选/}).click()
  const pair=drawer.locator('.studio-part-card').first()
  await pair.getByRole('combobox',{name:/规格/}).selectOption('TRUCK-001--size-149-stage-11-standard')
  await pair.getByRole('button',{name:'试装',exact:true}).click()
  await expect(stage).toHaveAttribute('data-axle-width','21.590')
  await expect(stage.locator('svg[aria-label="滑板预览图"]')).toBeVisible()
  await expect(stage.locator('[data-projected-part=TRUCK]').first()).toBeVisible()
  await expect(stage.locator('img')).toHaveCount(0)
  await page.getByRole('button',{name:'更多搭配选项'}).click()
  await page.getByRole('button',{name:'从空白开始',exact:true}).click()
  await page.getByRole('button',{name:'关闭挑选配件'}).click()
  await expect(stage.getByText('还没选配件')).toBeVisible()
  await expect(stage.locator('[data-projected-part=WHEEL]')).toHaveCount(0)
  await expect(stage.locator('img')).toHaveCount(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(requests).toEqual([])
})


test('exact street bridge and wheels load on demand without moving the camera', async ({page}) => {
  await page.setViewportSize({width:1440,height:900})
  await page.emulateMedia({reducedMotion:'reduce'})
  const requests = record(page)
  const errors=[]; page.on('pageerror', error=>errors.push(error.message))
  const stage = await openStudio(page)
  await page.getByTestId('studio-live-toggle').click()
  await expect(stage).toHaveAttribute('data-render-state',/^(live|fallback)$/,{timeout:20000})
  if (process.env.STUDIO_EXPECT_WEBGL==='1') await expect(stage).toHaveAttribute('data-render-state','live')
  if ((await stage.getAttribute('data-render-state'))==='fallback') {
    expect(requests).toEqual([])
    await expect(stage.getByTestId('studio-stage-fallback')).toBeVisible()
    return
  }
  await expectDemoModels(stage)
  const closedPose=await stage.getAttribute('data-camera-pose')
  await page.getByTestId('studio-picker-open').click()
  const drawer = page.getByRole('dialog',{name:'挑选配件'})
  await expect(drawer).toBeVisible()
  // Native dialog visibility can precede the ResizeObserver-driven canvas fit.
  // Compare the two parts against the same already resized camera.
  await expect.poll(async()=>await stage.getAttribute('data-camera-pose')).not.toBe(closedPose)
  const pose=await stage.getAttribute('data-camera-pose')
  expect(pose).toBeTruthy()
  await tryPart(drawer,'truck',truckKey(149))
  await expect(stage).toHaveAttribute('data-model-truck',truckKey(149))
  await expect(stage).toHaveAttribute('data-axle-width','21.590')
  await expect(stage).toHaveAttribute('data-camera-pose',pose)
  await tryPart(drawer,'wheel',wheelKey(54))
  await expect(stage).toHaveAttribute('data-model-wheel',wheelKey(54))
  await expect(stage).toHaveAttribute('data-wheel-diameter','5.40')
  await expect(stage).toHaveAttribute('data-camera-pose',pose)
  await tryPart(drawer,'truck',truckKey(144))
  await expect(stage).toHaveAttribute('data-model-truck',truckKey(144))
  expect(requests.slice().sort()).toEqual([
    'deck-powell-flight-243-k26-825','truck-independent-stage11-standard-144',
    'truck-independent-stage11-standard-149','wheel-spitfire-f4-classic-99a-52','wheel-spitfire-f4-classic-99a-54'
  ].map(modelFile).sort())
  expect(errors).toEqual([])
})

test('late GLB and failed GLB preserve the current 3D selection and fallback', async ({page}) => {
  await page.setViewportSize({width:1440,height:900})
  await page.emulateMedia({reducedMotion:'reduce'})
  const requests = record(page), errors=[]
  page.on('pageerror', error=>errors.push(error.message))
  const stage = await openStudio(page)
  const delayed = modelFile('truck-independent-stage11-standard-149')
  const bad = modelFile('wheel-spitfire-f4-classic-99a-54')
  let release
  await page.route('**'+delayed, async route => { await new Promise(resolve=>{release=resolve}); await route.continue() })
  await page.route('**'+bad, route => route.fulfill({status:200,contentType:'text/html',body:'not a model'}))
  await page.getByTestId('studio-live-toggle').click()
  await expect(stage).toHaveAttribute('data-render-state',/^(live|fallback)$/,{timeout:20000})
  if (process.env.STUDIO_EXPECT_WEBGL==='1') await expect(stage).toHaveAttribute('data-render-state','live')
  if ((await stage.getAttribute('data-render-state'))==='fallback') {
    expect(requests).toEqual([])
    return
  }
  await expectDemoModels(stage)
  await page.getByTestId('studio-picker-open').click()
  const drawer = page.getByRole('dialog',{name:'挑选配件'})
  try {
    await tryPart(drawer,'truck',truckKey(149))
    await expect.poll(()=>typeof release).toBe('function')
    await expect(stage).not.toHaveAttribute('data-model-truck',/.+/)
    await tryPart(drawer,'truck',truckKey(144))
    await expect(stage).toHaveAttribute('data-model-truck',truckKey(144))
    const finished = page.waitForResponse(r=>new URL(r.url()).pathname===delayed)
    release(); release=null
    await finished
    await page.waitForTimeout(120)
    await expect(stage).toHaveAttribute('data-model-truck',truckKey(144))
    await tryPart(drawer,'truck',truckKey(149))
    await expect(stage).toHaveAttribute('data-model-truck',truckKey(149))
    expect(requests.filter(file=>file===delayed)).toHaveLength(1)
    const failed = page.waitForResponse(r=>new URL(r.url()).pathname===bad)
    await tryPart(drawer,'wheel',wheelKey(54))
    await failed
    await expect(stage).toHaveAttribute('data-wheel-diameter','5.40')
    await expect(stage).not.toHaveAttribute('data-model-wheel',/.+/)
    await expect(stage).toHaveAttribute('data-model-truck',truckKey(149))
    await expect(stage).toHaveAttribute('data-render-state','live')
    expect(errors).toEqual([])
  } finally { release?.() }
})
