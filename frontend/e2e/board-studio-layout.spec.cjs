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
  const requests = [], errors = [], apiWrites = []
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
    const data = ['/catalog', '/posts', '/activities'].some(suffix => pathname.endsWith(suffix)) ? { list: [], total: 0 } : []
    return route.fulfill({ json: { code: 200, data } })
  })
  return { requests, errors, apiWrites }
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
      panel: box('.studio-visual'), picker: box('.studio-selector'), preview: box('.board-stage-visual'),
      view: box('.studio-views'), toggle: box('[data-testid=studio-live-toggle]'),
      bar: box('.studio-action-bar'), dock: box('.mobile-bottom-nav'),
      canvas: box('[data-testid=studio-renderer]'),
      overflows: document.documentElement.scrollWidth > innerWidth,
      viewport: innerHeight
    }
  })
}

for (const width of [1440, 390, 320]) {
  test('studio worktable keeps preview and tools usable at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 676 : width === 390 ? 844 : 900 })
    const { errors, requests, apiWrites } = await offline(page, { dark: width !== 320 })
    await page.goto('/board-studio')
    const studio = page.getByTestId('board-studio'), stage = page.getByTestId('board-stage')
    await expect(studio).toBeVisible()
    await expect(stage).toHaveAttribute('data-render-state', 'static')
    await expect(studio.getByTestId('studio-preview-status')).toHaveText('示范板 · 未保存')
    const initial = await geometry(page)
    expect(initial.overflows).toBe(false)
    expect(initial.preview.height).toBeGreaterThan(width < 400 ? 150 : 360)
    expect(initial.preview.bottom).toBeLessThanOrEqual(initial.view.y)
    expect(initial.toggle.y - initial.view.y).toBeLessThan(12)
    expect(initial.toggle.bottom).toBeLessThan(initial.viewport)
    if (width === 1440) {
      expect(initial.picker.x).toBeGreaterThan(initial.panel.right)
      expect(initial.panel.height).toBeCloseTo(initial.picker.height, 0)
      expect(initial.panel.height).toBeLessThanOrEqual(560)
      expect(initial.bar.bottom).toBeLessThan(initial.viewport)
    } else {
      expect(initial.picker.y).toBeGreaterThan(initial.panel.bottom)
      expect(initial.bar.bottom <= initial.dock.y || width === 320).toBe(true)
      await studio.getByTestId('studio-picker-open').click()
      const drawer = studio.getByTestId('studio-picker-dialog')
      await expect(drawer).toBeVisible()
      const bounds = await drawer.boundingBox()
      expect(bounds.y + bounds.height).toBeCloseTo(initial.viewport, 0)
      await drawer.getByRole('button', { name: '关闭挑选配件' }).click()
      await expect(drawer).toHaveCount(0)
    }
    for (const [label, view] of [['俯视','top'],['侧面','side'],['拆解','exploded'],['整板','assembled']]) {
      await studio.getByRole('button', { name: label, exact: true }).click()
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
  await page.getByRole('button', { name: '拆解', exact: true }).click()
  await expect(stage).toHaveAttribute('data-view', 'exploded')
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
