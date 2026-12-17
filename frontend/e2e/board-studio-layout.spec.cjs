const { test, expect } = require('@playwright/test')

const fixtureScript = ({ dark, disable3d }) => {
  localStorage.setItem('skatehub.color-mode', dark ? 'dark' : 'light')
  if (disable3d) {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...options) {
      if (/^webgl/i.test(type)) return null
      return getContext.call(this, type, ...options)
    }
  }
}

async function offline(page, { dark = true, disable3d = false } = {}) {
  const requests = [], errors = [], apiWrites = [], catalogReads = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(fixtureScript, { dark, disable3d })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/*', async route => {
    const request = route.request(), { hostname, pathname } = new URL(request.url())
    if (!['127.0.0.1', 'localhost'].includes(hostname)) return route.abort()
    if (!pathname.startsWith('/api/')) {
      requests.push(pathname)
      return route.continue()
    }
    if (request.method() !== 'GET') apiWrites.push(pathname)
    if (pathname.endsWith('/catalog')) catalogReads.push(pathname)
    const data = ['/catalog', '/posts', '/activities'].some(suffix => pathname.endsWith(suffix)) ? { list: [], total: 0 } : []
    return route.fulfill({ json: { code: 200, data } })
  })
  return { requests, errors, apiWrites, catalogReads }
}

async function geometry(page) {
  return page.evaluate(() => {
    const box = selector => {
      const node = document.querySelector(selector)
      if (!node) return null
      const r = node.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom, right: r.right }
    }
    return {
      panel: box('.studio-visual'), picker: box('#studio-picker-drawer[open]'), preview: box('.board-stage-visual'),
      view: box('.studio-preview-controls'), toggle: box('[data-testid=studio-live-toggle]'),
      bar: box('.studio-toolbar'), dock: box('.mobile-bottom-nav'),
      canvas: box('[data-testid=studio-renderer]'),
      overflows: document.documentElement.scrollWidth > innerWidth,
      viewport: innerHeight
    }
  })
}

for (const width of [1440, 390, 320]) {
  test('studio worktable keeps preview and tools usable at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 676 : width === 390 ? 844 : 900 })
    const { errors, requests, apiWrites, catalogReads } = await offline(page, { dark: width !== 320 })
    await page.goto('/board-studio')
    const studio = page.getByTestId('board-studio'), stage = page.getByTestId('board-stage')
    await expect(studio).toBeVisible()
    await expect(stage).toHaveAttribute('data-render-state', 'static')
    await expect(studio.getByTestId('studio-preview-status')).toHaveText('示范板')
    const tones = await studio.locator('.studio-visual').evaluate(node =>
      getComputedStyle(node).backgroundImage.match(/rgb\((\d+), (\d+), (\d+)\)/)?.slice(1).map(Number))
    expect(tones?.length).toBe(3)
    const strongest = Math.max(...tones)
    if (width === 320) expect(strongest).toBeGreaterThan(190)
    else expect(strongest).toBeLessThan(95)
    const initial = await geometry(page)
    expect(initial.overflows).toBe(false)
    expect(initial.preview.height).toBeGreaterThan(width < 400 ? 150 : 360)
    expect(initial.preview.bottom).toBeLessThanOrEqual(initial.view.y)
    expect(initial.toggle.y - initial.view.y).toBeLessThan(12)
    expect(initial.toggle.bottom).toBeLessThan(initial.viewport)
    expect(initial.picker).toBeNull()
    expect(initial.bar.bottom).toBeLessThan(initial.viewport)
    if (width < 400) expect(initial.bar.bottom).toBeLessThan(initial.dock.y)
    await expect(studio.getByRole('button', { name: '帮我搭配' })).toHaveCount(0)
    await expect(studio.getByRole('button', { name: '配件与渠道' })).toHaveCount(0)
    await expect(studio.getByRole('group', { name: '配件部位' })).toHaveCount(0)
    await expect(studio.locator('.studio-part-card')).toHaveCount(0)
    expect(catalogReads).toEqual([])
    const opening = studio.getByTestId('studio-picker-open')
    await expect(opening).toHaveText('开始装板')
    await opening.click()
    const drawer = studio.getByRole('dialog', { name: '挑选配件' })
    await expect(drawer).toBeVisible()
    await expect(drawer.getByRole('group', { name: '配件部位' })).toBeVisible()
    await expect(drawer.getByRole('searchbox', { name: '品牌、型号或规格名称' })).toBeVisible()
    expect(catalogReads.length).toBeGreaterThanOrEqual(1)
    const bounds = await geometry(page)
    if (width === 1440) {
      expect(bounds.picker.x).toBeGreaterThan(bounds.preview.right)
      expect(bounds.preview.width).toBeGreaterThan(660)
      expect(await drawer.evaluate(element => element.matches(':modal'))).toBe(false)
      await page.keyboard.press('Escape')
    } else {
      expect(bounds.picker.bottom).toBeCloseTo(initial.viewport, 0)
      expect(bounds.preview.bottom - bounds.picker.y).toBeLessThan(16)
      expect(await drawer.evaluate(element => element.matches(':modal'))).toBe(true)
      await drawer.getByRole('button', { name: '关闭挑选配件' }).click()
    }
    await expect(drawer).toHaveCount(0)
    await expect(opening).toBeFocused()
    for (const view of ['top', 'side', 'exploded', 'assembled']) {
      await studio.getByRole('combobox', { name: '预览视角' }).selectOption(view)
      await expect(stage).toHaveAttribute('data-view', view)
    }
    expect(requests.filter(path => path.includes('skate-board-3d'))).toEqual([])
    expect(apiWrites).toEqual([])
    expect(errors).toEqual([])
  })
}

test('no WebGL keeps actual controls and shares only configuration keys', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { errors, apiWrites, requests } = await offline(page, { disable3d: true })
  for (const path of ['/', '/parts', '/board-studio']) await page.goto(path)
  const stage = page.getByTestId('board-stage')
  await expect(stage).toHaveAttribute('data-render-state', 'static')
  expect(requests.filter(path => path.includes('skate-board-3d'))).toEqual([])
  await page.getByTestId('studio-live-toggle').click()
  await expect(stage).toHaveAttribute('data-render-state', 'fallback')
  await expect(page.getByTestId('studio-renderer')).toHaveCount(0)
  await page.getByRole('combobox', { name: '预览视角' }).selectOption('exploded')
  await expect(stage).toHaveAttribute('data-view', 'exploded')
  await page.getByTestId('studio-picker-open').click()
  await page.getByRole('button', { name: '更多搭配选项' }).click()
  await page.getByRole('button', { name: '分享搭配', exact: true }).click()
  const url = new URL(await page.getByLabel('搭配链接', { exact: true }).inputValue())
  expect(url.pathname).toBe('/board-studio')
  expect([...url.searchParams.keys()].sort()).toEqual(['b', 'd', 'g', 'h', 't', 'w'])
  expect(apiWrites).toEqual([])
  expect(errors).toEqual([])
})

for (const width of [1440, 390]) {
  test('enabled preview stays within the worktable at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    const { errors } = await offline(page)
    await page.goto('/board-studio')
    const stage = page.getByTestId('board-stage')
    await page.getByTestId('studio-live-toggle').click()
    await expect(stage).toHaveAttribute('data-render-state', /^(live|fallback)$/, { timeout: 20000 })
    if (process.env.STUDIO_REQUIRE_WEBGL === '1') await expect(stage).toHaveAttribute('data-render-state', 'live')
    if ((await stage.getAttribute('data-render-state')) === 'live') {
      const bounds = await geometry(page)
      expect(bounds.canvas.width).toBeGreaterThan(315)
      expect(bounds.canvas.height).toBeGreaterThan(150)
      expect(bounds.canvas.y).toBeGreaterThanOrEqual(bounds.panel.y)
      expect(bounds.canvas.bottom).toBeLessThanOrEqual(bounds.view.y)
      expect(bounds.canvas.bottom).toBeLessThan(bounds.viewport)
      expect(bounds.overflows).toBe(false)
    } else {
      await expect(page.getByTestId('studio-stage-fallback')).toBeVisible()
    }
    expect(errors).toEqual([])
  })
}

test('editor follows viewport changes, preserves the chosen part and closes in focus order', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await offline(page)
  await page.goto('/board-studio')
  const stage = page.getByTestId('board-stage')
  const opening = page.getByTestId('studio-picker-open')
  await opening.click()
  const drawer = page.getByRole('dialog', { name: '挑选配件' })
  await drawer.getByRole('button', {name: /轮子，已选/}).click()
  await expect(drawer.getByRole('button', {name: /轮子，已选/})).toHaveAttribute('aria-pressed','true')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => drawer.evaluate(el => el.matches(':modal'))).toBe(true)
  await expect(drawer.getByRole('button', {name: /轮子，已选/})).toHaveAttribute('aria-pressed','true')
  await drawer.getByRole('button', {name:'帮我搭配',exact:true}).click()
  const guide=page.getByRole('dialog',{name:'帮我搭配'})
  await expect(guide).toBeVisible()
  await guide.getByRole('button',{name:'关闭帮我搭配'}).click()
  await expect(guide).toHaveCount(0)
  await expect(drawer).toBeVisible()
  await drawer.getByRole('button',{name:'关闭挑选配件'}).click()
  await expect(opening).toBeFocused()
  await expect(stage).toHaveAttribute('data-view','assembled')
})
