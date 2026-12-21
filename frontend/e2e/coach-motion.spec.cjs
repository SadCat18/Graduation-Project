const { test, expect } = require('@playwright/test')

const question = '我刚开始练双翘，低速脚刹总站不稳，能给我一个十分钟的安全练习吗？'
const answer = {
  sessionId: 'foot-brake',
  reply: '这十分钟只练一件事：后脚碰到地面时，前脚还能稳稳留在板上。\n0–2分钟｜穿好护具，在平整空地扶着固定栏杆，先练前脚承重。\n2–5分钟｜板停稳后，试着让后脚轻触地面。\n5–10分钟｜站稳后再尝试低速滑行，后脚轻轻蹭地减速。\n安全提醒：重心不稳就先下板，今天不用勉强练完。',
  suggestions: ['前脚应该放在哪里？', '后脚一落地就晃怎么办？'],
  references: [
    {sourceType: 'TRICK', sourceId: 1, title: 'Foot Brake 脚刹', routePath: '/skate?tab=tricks&trickId=1'},
    {sourceType: 'FAQ', sourceId: 2, title: '平地练习注意事项'}
  ]
}
const related = { relatedVideos: [{videoId: 2, title: '脚刹和低速控板', url: 'https://www.bilibili.com'}] }
const ok = (route, data) => route.fulfill({ json: {code: 200, data} })
const bounds = node => node.boundingBox()
const right = box => box.x + box.width
const sameEdge = (a, b) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1)

for (const [width, height, theme, reduce] of [[1366,768,'light',false],[1366,768,'dark',false],[390,844,'dark',false],[320,568,'light',true]]) {
  test(`coach shows a single pending question and respects motion preferences at ${width}px (${theme})`, async ({page}, info) => {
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
    if (theme === 'dark') {
      await expect(send).toHaveCSS('background-color', 'rgb(36, 85, 65)')
      await expect(send).toHaveCSS('color', 'rgb(244, 244, 245)')
      if (width > 1000) {
        await send.hover()
        await expect(send).toHaveCSS('background-color', 'rgb(44, 99, 76)')
        await expect(send).toHaveCSS('color', 'rgb(244, 244, 245)')
        await input.press('Tab')
        await expect(send).toBeFocused()
        await expect(send).toHaveCSS('outline-color', 'rgb(169, 213, 188)')
      }
    }
    await send.click()
    await expect.poll(() => sends).toBe(1)

    const waiting = log.getByRole('status')
    await expect(waiting).toBeInViewport({ratio:0.95})
    await expect(waiting).toContainText('正在准备回答')
    await expect(log.getByText(question,{exact:true})).toHaveCount(1)
    await expect(input).toHaveValue('')
    await expect(input).toBeDisabled()
    await expect(page.locator('.coach-studio')).not.toContainText(/草稿|开始第一段对话|没有历史会话|从下面选一个问题/)
    if (theme === 'dark') {
      const styles = await page.locator('.app-shell').evaluate(shell => {
        const css = getComputedStyle(shell)
        return [css.colorScheme, css.getPropertyValue('--lg-bg').trim()]
      })
      expect(styles).toEqual(['dark', '#101113'])
      await expect(page.locator('.chat-card')).toHaveCSS('background-color', 'rgb(25, 27, 31)')
      await expect(log.locator('.message-user .message-card')).toHaveCSS('background-color', 'rgb(39, 42, 48)')
      await expect(waiting.locator('.coach-wait-bubble')).toHaveCSS('background-color', 'rgb(25, 27, 31)')
      await expect(waiting.locator('.wait-deck path').first()).toHaveCSS('fill', 'rgb(150, 196, 170)')
      await expect(page.getByRole('button', {name:'等待回复'})).toHaveCSS('background-color', 'rgb(34, 37, 42)')
      await expect(input).toHaveCSS('background-color', 'rgb(34, 37, 42)')
      if (width < 500) {
        const selected = page.locator('.mobile-switch button.active')
        await expect(selected).toHaveCSS('background-color', 'rgb(36, 85, 65)')
        await expect(selected).toHaveCSS('color', 'rgb(244, 244, 245)')
        await expect(selected).toHaveCSS('border-top-color', 'rgb(112, 147, 127)')
        await expect(page.locator('.mobile-bottom-nav .has-current')).toHaveCSS('background-color', 'rgb(39, 42, 48)')
        await expect(page.locator('.mobile-bottom-nav .has-current svg')).toHaveCSS('color', 'rgb(150, 196, 170)')
      }
    }
    const [field, action, waitBubble, userBubble] = await Promise.all([
      bounds(input), bounds(page.getByRole('button',{name:'等待回复'})),
      bounds(waiting.locator('.coach-wait-bubble')), bounds(log.locator('.message-user .message-card'))
    ])
    const userAvatar = log.locator('.message-user .avatar-chip')
    const authorRail = width > 520 ? 43 : 0
    sameEdge(waitBubble.x, field.x + authorRail)
    sameEdge(right(userBubble) + authorRail, right(action))
    if (width > 520) sameEdge(right(await bounds(userAvatar)), right(action))
    const deck = waiting.locator('.wait-deck')
    expect(await deck.evaluate(node => getComputedStyle(node).animationName !== 'none')).toBe(!reduce)
    await page.screenshot({path: info.outputPath('waiting.png')})

    answered = true
    await ok(pending, answer)
    await expect(waiting).toHaveCount(0)
    await expect(log.locator('.is-interval')).toHaveCount(3)
    await expect(log.locator('.is-interval').first()).toBeInViewport()
    await expect(input).toBeEnabled()
    await expect(log.getByRole('button',{name:'去练习：Foot Brake 脚刹'})).toBeVisible()
    await expect(log.getByText('平地练习注意事项')).toBeHidden()
    await log.getByText('查看参考资料（1）',{exact:true}).click()
    await expect(log.getByText('平地练习注意事项')).toBeVisible()
    await expect(log.getByRole('button',{name:/平地练习注意事项/})).toHaveCount(0)
    await expect(log.locator('.related-card')).toHaveCount(0)
    const replyRail = (await bounds(log.locator('.message-assistant .message-card'))).x
    sameEdge(replyRail, waitBubble.x)
    if (width > 520) sameEdge((await bounds(log.locator('.message-assistant .avatar-chip'))).x, field.x)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({path: info.outputPath('answer.png')})
    await log.getByText('继续问',{exact:true}).click()
    await log.getByRole('button',{name:answer.suggestions[0]}).click()
    await expect(input).toHaveValue(answer.suggestions[0])
    expect(sends).toBe(1)
  })
}

test('coach aligns saved-message placeholders and caps long bubbles instead of the transcript', async ({page}) => {
  await page.setViewportSize({width:1600,height:800})
  let history
  const longQuestion = question.repeat(18)
  const longReply = '穿好护具，在平地把重心留在板上，确认可以随时停下，再开始练习。'.repeat(24)
  await page.addInitScript(() => {
    localStorage.setItem('skate_token','OFFLINE_COACH_TEST_ONLY')
    localStorage.setItem('skate_role','USER')
    localStorage.setItem('skate_name','对齐测试')
  })
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/ai/coach/sessions') return ok(route,[{sessionId:'long',title:'长消息回归'}])
    if (path === '/api/ai/coach/sessions/long/messages') { history=route; return }
    return ok(route,[])
  })
  await page.goto('/ai-coach')
  const input=page.getByRole('textbox',{name:'向 AI 滑板老师提问'})
  const log=page.getByRole('log',{name:'对话内容'})
  const placeholder=log.getByRole('status')
  await expect(placeholder).toContainText('正在载入历史消息')
  sameEdge((await bounds(placeholder)).x,(await bounds(input)).x+43)
  await ok(history, { title:'长消息回归', messages:[{role:'USER',content:longQuestion},{role:'ASSISTANT',content:longReply}] })
  await expect(log.getByText(longReply,{exact:true})).toBeVisible()
  const assistant=await bounds(log.locator('.message-assistant .message-card'))
  const user=await bounds(log.locator('.message-user .message-card'))
  const row=await bounds(log.locator('.message-assistant'))
  sameEdge(assistant.x,row.x+43)
  sameEdge(right(user)+43,right(row))
  expect(assistant.width).toBeLessThanOrEqual(705)
  expect(user.width).toBeLessThanOrEqual(609)
  expect(row.width).toBeGreaterThan(850)
  expect(await log.evaluate(el => el.scrollHeight>el.clientHeight && el.scrollWidth===el.clientWidth)).toBe(true)
})
