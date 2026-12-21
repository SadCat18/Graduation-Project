const { test, expect } = require('@playwright/test')

const ollie = { trickId: 1, trickName: 'Ollie', difficultyLevel: 2, category: '平地' }
const brake = { trickId: 21, trickName: 'Foot Brake 脚刹', difficultyLevel: 1, category: '基础滑行' }
const plans = Array.from({ length: 9 }, (_, index) => ({ planId: index + 1, planName: '新手训练 ' + (index + 1), durationDays: 3, difficultyLevel: 1 }))

async function setup(page, fixtures = {}) {
  const reads = [], writes = [], errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('skate_token', 'ISOLATED_LEARNING_FIXTURE')
    localStorage.setItem('skate_role', 'USER')
  })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort()
    const path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    if (route.request().method() === 'GET') reads.push(path)
    else writes.push(path)
    const data = {
      '/api/public/posts': { list: [], total: 0 },
      '/api/skate/tricks': [ollie, brake],
      '/api/skate/training-plans': plans,
      '/api/user/training-plans/current': null,
      ...fixtures
    }[path]
    return route.fulfill({ json: { code: 200, data: typeof data === 'function' ? await data() : data === undefined ? [] : data } })
  })
  return { reads, writes, errors }
}

for (const width of [390, 1280]) {
  test('home braking link selects the right log; filters and stage switches retain drafts at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    const { reads, writes, errors } = await setup(page)
    await page.goto('/')
    await page.getByRole('link', { name: '练习脚刹' }).click()
    await expect(page.getByRole('heading', { name: '刹车控制' })).toBeInViewport()
    await expect(page.locator('#action-record')).toContainText('Foot Brake')
    await expect(page.locator('.trick-scroll [aria-pressed=true]')).toContainText('Foot Brake')
    await expect.poll(() => reads.filter(path => path.endsWith('/checkins'))).toEqual(['/api/skate/tricks/21/checkins'])
    await expect(page.getByRole('figure', { name: '脚刹动作分解' })).toBeVisible()
    await page.getByText('记录练习', { exact: true }).click()
    await expect(page.getByLabel('练习时长（分钟）')).toHaveValue('')
    await expect(page.getByRole('button', { name: '提交动作打卡' })).toBeDisabled()
    const content = page.getByLabel('练习心得')
    await content.fill('后脚轻触地面')
    await page.getByLabel('查找动作').fill('不存在的动作')
    await expect(page.getByText('没有找到匹配的动作。')).toBeVisible()
    await expect(page.getByText(/不在筛选结果中/)).toContainText('Foot Brake')
    await expect(page.getByRole('button', { name: '提交动作打卡' })).toHaveCount(0)
    await page.getByRole('button', { name: '清除筛选' }).click()
    await expect(content).toHaveValue('后脚轻触地面')
    await page.getByRole('button', { name: /Ollie 基础/ }).click()
    await expect(page.locator('#action-record')).toContainText('Ollie')
    await expect(content).toHaveValue('')
    await page.getByRole('button', { name: '开始练习' }).click()
    await expect(page).toHaveURL(/trickId=1/)
    await page.getByRole('button', { name: /刹车控制/ }).click()
    await expect(page).not.toHaveURL(/trickId=/)
    await page.getByText('记录练习', { exact: true }).click()
    await expect(content).toHaveValue('后脚轻触地面')
    await expect(page.locator('.action-detail')).toContainText('Foot Brake')
    expect(writes.filter(path => path.endsWith('/checkin'))).toEqual([])
    expect(errors).toEqual([])
  })
}

test('specific action wins; missing stage exercise does not pick an unrelated first row', async ({ page }) => {
  const { reads } = await setup(page, { '/api/skate/tricks': [ollie] })
  await page.goto('/skate?tab=tricks&stage=braking&trickId=1')
  await expect(page.locator('#action-record')).toContainText('Ollie')
  await expect(page.getByRole('heading', { name: 'Ollie 基础' })).toBeVisible()
  await page.goto('/skate?tab=tricks&stage=braking')
  await expect(page.locator('#action-record')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '提交动作打卡' })).toHaveCount(0)
  expect(reads.filter(path => path.endsWith('/checkins'))).toHaveLength(1)
})

function planDetail(index) {
  const complete = index === 7
  const availableDays = complete ? [1, 2, 3] : [1, 2]
  return {
    plan: plans[index-1],
    tasks: availableDays.map(dayNo => ({ dayNo, taskId: dayNo, taskTitle: '第' + dayNo + '组练习', targetMinutes: 15 })),
    scheduleCoverage: { declaredDays: 3, availableDays, missingDays: complete ? [] : [3], complete }
  }
}
test('unopened plans make no detail requests; availability is reported only after preview', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 })
  const { reads, errors } = await setup(page, {
    '/api/skate/training-plans/1': planDetail(1),
    '/api/skate/training-plans/7': planDetail(7)
  })
  const details = () => reads.filter(path => path.startsWith('/api/skate/training-plans/'))
  await page.goto('/skate?tab=training')
  await expect(page.locator('.plan-picker .list-row')).toHaveCount(9)
  expect(details()).toEqual([])
  await expect(page.getByRole('button', { name: '加入训练计划' })).toHaveCount(0)
  const first = page.getByRole('button', { name: /^新手训练 1/ })
  await first.click()
  await expect(page.getByLabel('计划可用状态')).toContainText('2/3 天可看，暂不能加入')
  await expect(page.locator('#plan-preview')).toBeInViewport()
  await expect(page.getByRole('button', { name: '加入训练计划' })).toHaveCount(0)
  await page.getByRole('button', { name: /^新手训练 7/ }).click()
  await expect(page.getByLabel('计划可用状态')).toContainText('3 天练习 · 可以开始')
  await expect(page.getByRole('button', { name: '加入训练计划' })).toBeEnabled()
  await expect(first).toContainText('仅供预览')
  expect(details()).toEqual(['/api/skate/training-plans/1', '/api/skate/training-plans/7'])
  expect(errors).toEqual([])
})

test('only the joined plan is previewed by default and an explicit plan takes precedence', async ({ page }) => {
  const { reads } = await setup(page, {
    '/api/user/training-plans/current': { userPlan: { userPlanId: 10, planId: 7, completedDays: 1 }, plan: plans[6] },
    '/api/skate/training-plans/7': planDetail(7),
    '/api/skate/training-plans/1': planDetail(1)
  })
  await page.goto('/skate?tab=training')
  await expect(page.locator('#plan-preview')).toHaveText('新手训练 7')
  await expect(page.getByText('已加入，可在上方继续。')).toBeVisible()
  await page.goto('/skate?tab=training&planId=1')
  await expect(page.locator('#plan-preview')).toHaveText('新手训练 1')
  await expect(page.getByRole('button', { name: '加入训练计划' })).toHaveCount(0)
  expect(reads.filter(path => path.startsWith('/api/skate/training-plans/'))).toEqual(['/api/skate/training-plans/7', '/api/skate/training-plans/1'])
})

test('gear uses one loading state and one price note; old panel responses do not replace the current tab', async ({ page }) => {
  let finish
  const response = new Promise(resolve => { finish = resolve })
  const { reads } = await setup(page, {
    '/api/skate/equipments': () => response,
    '/api/skate/equipments/categories': [{ key: '工具', label: '工具' }],
    '/api/skate/events': { list: [] }
  })
  await page.goto('/skate?tab=equipment')
  await expect(page.getByRole('tabpanel').getByRole('status')).toHaveCount(1)
  expect(reads).not.toContain('/api/skate/tricks')
  await page.getByRole('tab', { name: '赛事活动' }).click()
  await expect(page.getByText('暂无符合筛选条件的赛事。')).toBeVisible()
  finish({ list: [1, 2].map(id => ({ equipment: { equipmentId: id, equipmentName: '工具' + id, category: '工具', priceRange: '30-60', suitableLevel: '新手/进阶', buyUrl: 'https://www.jd.com' } })) })
  await page.getByRole('tab', { name: '装备库' }).click()
  await expect(page.locator('.equipment-card')).toHaveCount(2)
  await expect(page.getByText(/不是实时售价/)).toHaveCount(1)
  await expect(page.getByText('无商品报价')).toHaveCount(1)
  await expect(page.getByRole('link', { name: '站点首页' }).last()).toHaveAccessibleDescription('无商品报价')
  await expect(page.locator('.equipment-card').first()).toContainText('新手/进阶')
  expect(reads.filter(path => path === '/api/skate/equipments')).toHaveLength(1)
})

test('the named starter is only highlighted after its complete schedule is verified', async ({ page }) => {
  const intro = { ...plans[6], planName: 'AI 老师新手安全 3 天计划' }
  const { reads } = await setup(page, {
    '/api/skate/training-plans': [...plans.slice(0,6), intro, ...plans.slice(7)],
    '/api/skate/training-plans/7': { ...planDetail(7), plan: intro }
  })
  await page.goto('/skate?tab=training')
  await expect(page.locator('.plan-picker .list-row').first()).toContainText('推荐入门')
  await expect(page.getByRole('button', { name: '加入训练计划' })).toBeEnabled()
  expect(reads.filter(path => path.startsWith('/api/skate/training-plans/'))).toEqual(['/api/skate/training-plans/7'])
})
