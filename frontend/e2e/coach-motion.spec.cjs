const { test, expect } = require('@playwright/test')

const question = '我刚开始练双翘，低速脚刹总站不稳，能给我一个十分钟的安全练习吗？'
const answer = {
  sessionId: 'foot-brake',
  reply: '这十分钟只练一件事：后脚碰到地面时，前脚还能稳稳留在板上。\n0–2分钟｜穿好护具，在平整空地扶着固定栏杆，先练前脚承重。\n2–5分钟｜板停稳后，试着让后脚轻触地面。\n5–10分钟｜站稳后再尝试低速滑行，后脚轻轻蹭地减速。\n安全提醒：重心不稳就先下板，今天不用勉强练完。',
  suggestions: ['前脚应该放在哪里？', '后脚一落地就晃怎么办？'],
  references: [
    {sourceType: 'TRICK', sourceId: 1, title: 'Foot Brake 脚刹', routePath: '/skate?tab=tricks'},
    {sourceType: 'FAQ', sourceId: 2, title: '平地练习注意事项'}
  ]
}
const related = { relatedVideos: [{videoId: 2, title: '脚刹和低速控板', url: 'https://www.bilibili.com'}] }
const ok = (route, data) => route.fulfill({ json: {code: 200, data} })

for (const [width, height, theme, reduce] of [[1366,768,'light',false],[390,844,'dark',false],[320,568,'light',true]]) {
  test(`coach shows a single pending question and respects motion preferences at ${width}px`, async ({page}, info) => {
    let pending, sends = 0, answered = false
    await page.setViewportSize({width, height})
    await page.emulateMedia({reducedMotion: reduce ? 'reduce' : 'no-preference'})
    await page.addInitScript(theme => {
      localStorage.setItem('skate_token', 'OFFLINE_COACH_TEST_ONLY')
      localStorage.setItem('skate_role', 'USER')
      localStorage.setItem('skate_name', '滑板新手')
      localStorage.setItem('skatehub.color-mode', theme)
    }, theme)
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname
      if (path === '/api/ai/coach/chat') { sends++; pending = route; return }
      if (path === '/api/ai/coach/sessions' && answered)
        return ok(route, [{sessionId:answer.sessionId, title:'十分钟脚刹训练', updateTime:'2026-12-17T12:00:00'}])
      if (path === '/api/ai/coach/related-content') return ok(route, related)
      return ok(route, [])
    })

    await page.goto('/ai-coach')
    const input = page.getByRole('textbox', {name:'向 AI 滑板老师提问'})
    const log = page.getByRole('log',{name:'对话内容'})
    await input.fill(question)
    const send = page.getByRole('button', {name:'发送问题'})
    if (width > 1000) await expect(send).toBeInViewport({ratio:1})
    await send.click()
    await expect.poll(() => sends).toBe(1)

    const waiting = log.getByRole('status')
    await expect(waiting).toBeInViewport({ratio:0.95})
    await expect(waiting).toContainText('正在准备回答')
    await expect(log.getByText(question,{exact:true})).toHaveCount(1)
    await expect(input).toHaveValue('')
    await expect(input).toBeDisabled()
    await expect(page.locator('.coach-studio')).not.toContainText(/草稿|开始第一段对话|没有历史会话|从下面选一个问题/)
    const deck = waiting.locator('.wait-deck')
    expect(await deck.evaluate(node => getComputedStyle(node).animationName !== 'none')).toBe(!reduce)
    await page.screenshot({path: info.outputPath('waiting.png')})

    answered = true
    await ok(pending, answer)
    await expect(waiting).toHaveCount(0)
    await expect(log.locator('.is-interval')).toHaveCount(3)
    await expect(log.locator('.is-interval').first()).toBeInViewport()
    await expect(input).toBeEnabled()
    await expect(log.getByText('平地练习注意事项')).toBeVisible()
    await expect(log.getByRole('button',{name:/平地练习注意事项/})).toHaveCount(0)
    await expect(log.getByRole('button',{name:'脚刹和低速控板',exact:false})).toContainText('文字课程')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({path: info.outputPath('answer.png')})
    await log.getByRole('button',{name:answer.suggestions[0]}).click()
    await expect(input).toHaveValue(answer.suggestions[0])
    expect(sends).toBe(1)
  })
}
