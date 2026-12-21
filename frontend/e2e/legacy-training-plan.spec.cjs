const { test, expect } = require('@playwright/test')

test('incomplete legacy plan remains usable for an existing enrollment but cannot be rejoined', async ({ page }) => {
  const plan = { planId: 3, planName: '测试训练计划', durationDays: 3 }
  const first = { taskId: 1, dayNo: 1, taskTitle: '第一天训练', targetMinutes: 25 }
  const next = { taskId: 2, dayNo: 2, taskTitle: '第二天训练', targetMinutes: 30 }
  const tasks = [first, next]
  let active = true
  let submitted
  let quitCount = 0

  await page.addInitScript(() => {
    localStorage.setItem('skate_token', 'SYNTHETIC_TRAINING_ONLY')
    localStorage.setItem('skate_role', 'USER')
  })
  await page.route('**/api/**', route => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    let data = []
    if (pathname === '/api/skate/training-plans') data = [plan]
    if (pathname === '/api/skate/training-plans/3') data = { plan, tasks,
      scheduleCoverage: { declaredDays: 3, availableDays: [1, 2], missingDays: [3], complete: false } }
    if (pathname === '/api/user/training-plans/current' && active) {
      data = { plan, tasks, userPlan: { userPlanId: 8, planId: 3, completedDays: submitted ? 1 : 0 },
        records: submitted ? [{ taskId: first.taskId }] : [], nextTask: submitted ? next : first }
    }
    if (pathname === '/api/user/training-tasks/1/complete') {
      submitted = request.postDataJSON()
      data = { taskExpAwarded: 8 }
    }
    if (pathname === '/api/skate/training-plans/8/quit') {
      active = false
      quitCount++
    }
    return route.fulfill({ json: { code: 200, data } })
  })

  await page.goto('/skate?tab=training')
  await expect(page.getByRole('heading', { name: '继续训练' })).toBeVisible()
  await expect(page.getByText('已加入，可在上方继续。')).toBeVisible()
  await expect(page.getByLabel('实际时长')).toHaveValue('')
  await expect(page.getByRole('button', { name: '完成这节练习' })).toBeDisabled()
  await page.getByLabel('实际时长').fill('47')
  await page.getByRole('button', { name: '完成这节练习' }).click()
  await expect(page.locator('.today-card')).toContainText(next.taskTitle)
  await expect(page.getByLabel('实际时长')).toHaveValue('')
  expect(submitted.practiceMinutes).toBe(47)

  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('button', { name: '退出当前训练计划' }).click()
  expect(quitCount).toBe(0)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '退出当前训练计划' }).click()
  await expect(page.getByText('已退出当前训练计划')).toBeVisible()
  await expect(page.getByRole('button', { name: '加入训练计划' })).toHaveCount(0)
  await expect(page).toHaveURL(/tab=training/)
  expect(quitCount).toBe(1)
})
