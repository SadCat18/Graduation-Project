const { expect, test } = require('@playwright/test')

for (const width of [390, 1440]) {
  test(`装备后台审核闭环、主题切换与页面布局（${width}px）`, async ({ page }) => {
    const pending = { origin: 'RIDER', proposal: { id: 11, status: 'PENDING', kind: 'CORRECTION', title: '52 mm 街式轮资料更正',
      details: '尺寸表和描述有出入，已附官方规格页。', observedDate: '2026-12-17',
      sourceUrl: 'https://brand.example/spec/wheels', targetEquipmentId: 42 } }
    const knowledge = { equipmentId: 42, equipmentName: '街式轮', category: '轮子', brand: '本地测试品牌',
      description: '旧资料：50 mm' }
    const writes = []
    await page.setViewportSize({ width, height: 880 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      localStorage.setItem('skate_token', 'GEAR_OFFLINE_ADMIN_ONLY')
      localStorage.setItem('skate_role', 'ADMIN')
      localStorage.setItem('skate_name', '管理员')
      localStorage.setItem('skatehub.color-mode', 'dark')
    })
    await page.route('**/api/**', async route => {
      const request = route.request(), { pathname } = new URL(request.url())
      const fulfill = data => route.fulfill({ json: { code: 200, data } })
      if (pathname === '/api/admin/gear-updates') return fulfill({ list: [pending], total: 1 })
      if (pathname === '/api/admin/gear-official/status') return fulfill({ enabled: true, configured: true,
        lastRun: [{ feedKey: 'board-brand', checkedAt: '2026-12-17T01:00:00Z', candidatesProcessed: 0, ok: false, message: '提供方暂未响应' }] })
      if (pathname === '/api/admin/gear-updates/11') return fulfill({ update: pending, current: { knowledge, product: null, variants: [], quotes: [] } })
      if (pathname === '/api/admin/gear-updates/11/preview') {
        writes.push({ stage: 'preview', body: request.postDataJSON() })
        return fulfill({ token: 'qa-preview-token', changes: [{ path: 'knowledge.description', before: '旧资料：50 mm', after: '规格：52 mm' }], errors: [] })
      }
      if (pathname === '/api/admin/gear-updates/11/review') {
        writes.push({ stage: 'review', body: request.postDataJSON() })
        return fulfill({ ...pending, proposal: { ...pending.proposal, status: 'APPROVED', publishedEquipmentId: 42 } })
      }
      return fulfill({ list: [], total: 0 })
    })
    await page.goto('/admin')
    await page.getByRole('navigation', { name: '后台功能' }).getByRole('button', { name: '装备更新', exact: true }).click()
    const panel = page.getByRole('region', { name: '装备更新工作台', exact: true })
    await expect(panel.getByRole('heading', { name: '更新线索', exact: true })).toBeVisible()
    await panel.locator('summary').click()
    await expect(panel.getByText('提供方暂未响应', { exact: false })).toBeVisible()
    await panel.getByRole('button', { name: /52 mm 街式轮资料更正/ }).click()
    await expect(panel.getByRole('link', { name: /打开原始来源/ })).toHaveAttribute('rel', 'noopener noreferrer')
    const editor = panel.getByRole('textbox', { name: '资料说明', exact: true })
    await expect(editor).toHaveValue('旧资料：50 mm')
    await editor.fill('规格：52 mm')
    await panel.getByRole('button', { name: '预览变更', exact: true }).click()
    await expect(panel.getByRole('heading', { name: '发布前核对' })).toBeVisible()
    await expect(panel.locator('pre').getByText('规格：52 mm')).toBeVisible()
    await expect(panel.getByRole('button', { name: '确认发布' })).toBeDisabled()
    const card = panel.locator('.evidence')
    const darkBg = await card.evaluate(element => getComputedStyle(element).backgroundColor)
    await expect(page.locator('.app-shell')).toHaveAttribute('data-color-mode', 'dark')
    await panel.getByRole('heading', { name: '发布前核对' }).scrollIntoViewIfNeeded()
    const darkPath = test.info().outputPath(`gear-review-dark-${width}.png`)
    await page.screenshot({ path: darkPath })
    await test.info().attach(`gear-review-dark-${width}`, { path: darkPath, contentType: 'image/png' })
    await page.locator('.nav-right').getByRole('button', { name: '深色模式' }).click()
    await expect(page.locator('.app-shell')).toHaveAttribute('data-color-mode', 'light')
    expect(await card.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(darkBg)
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBeTruthy()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy()
    await panel.getByRole('checkbox', { name: '我已核对原始来源及发布差异' }).check()
    await panel.getByRole('button', { name: '确认发布' }).click()
    await expect(panel.getByRole('link', { name: '查看已发布装备' })).toHaveAttribute('href', '/skate?tab=equipment&equipmentId=42')
    expect(writes.map(x => x.stage)).toEqual(['preview', 'review'])
    expect(writes[1].body).toEqual({ decision: 'APPROVE', note: null, previewToken: 'qa-preview-token', changes: writes[0].body.changes })
  })
}
