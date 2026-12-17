const { test, expect } = require('@playwright/test')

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
  const stage=await openStudio(page)
  await expect(stage).toHaveAttribute('data-render-state','static')
  await expect(stage.locator('img[data-testid="studio-stage-fallback"]')).toBeVisible()
  await expect(stage.getByTestId('studio-renderer')).toHaveCount(0)
  await page.getByTestId('studio-live-toggle').click()
  await expect(stage).toHaveAttribute('data-render-state',/^(live|fallback)$/, {timeout:15000})
  if (process.env.STUDIO_EXPECT_WEBGL === '1') await expect(stage).toHaveAttribute('data-render-state','live')
  if (await stage.getAttribute('data-render-state')==='fallback') {
    await expect(stage.locator('img[data-testid="studio-stage-fallback"]')).toBeVisible()
  } else {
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
})
