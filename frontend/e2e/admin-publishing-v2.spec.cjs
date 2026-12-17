const { test, expect } = require('@playwright/test')
const runtimeErrors = new WeakMap()
test.beforeEach(({ page }) => {
  const errors = []
  runtimeErrors.set(page, errors)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push({ text:message.text(), location:message.location() }) })
})
test.afterEach(({ page }) => expect(runtimeErrors.get(page)).toEqual([]))

const ok = data => ({ code: 200, message: 'OFFLINE_ADMIN_FIXTURE', data })
const zero = { userTotal: 0, postTotal: 0, commentTotal: 0, activityTotal: 0, noticeTotal: 0, bulletinTotal: 0, newsTotal: 0, bannerTotal: 0, signTotal: 0 }
const days = [1,2,3].map(n => ({ date: '2026-12-0'+n, newUsers:n+1, newPosts:n, newActivities:n, newSigns:3*n }))
const trends = { trend7d:days, previousTrend7d:days, trend30d:days, previousTrend30d:days,
  activityConversion:{ views:50, signs:5, rate:10 }, activityConversion30d:{ views:70, signs:7, rate:10 },
  bulletinTypeRatio:[{ type:'场地动态', count:2 }], hotPosts:[], hotActivities:[] }
async function setup(page, { role='ADMIN', startDark=false, failDashboard=false, noData=false } = {}) {
  let release, nextId=80
  const paused = new Promise(resolve => {release=resolve})
  const state = { notices: [], news: [], calls: [], release, failCreate: false, deferAi:false,
    failDashboard, noData, failReadOnce:false, releaseAi:null, dashboardFailureDelivered:0 }
  await page.addInitScript(({ role, startDark }) => {
    if (role) {
      localStorage.setItem('skate_token', 'OFFLINE_ADMIN_'+role)
      localStorage.setItem('skate_role', role)
      localStorage.setItem('skate_name', '演示账号')
    }
    if (startDark && !sessionStorage.getItem('installed-theme')) {
      localStorage.setItem('skatehub.color-mode', 'dark')
      sessionStorage.setItem('installed-theme','yes')
    }
  },{ role, startDark })
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, method=req.method()
    if (url.origin === 'https://www.beian.gov.cn' && p === '/img/ghs.png' && req.resourceType() === 'image') {
      return route.fulfill({ contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"/>' })
    }
    if (!['127.0.0.1','localhost'].includes(url.hostname)) return route.abort()
    if (!p.startsWith('/api/')) return route.continue()
    let data=[]
    const body = method === 'GET' ? null : req.postDataJSON()
    state.calls.push({ method,p,body })
    if (p === '/api/auth/captcha') {
      return route.fulfill({ contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg" width="110" height="44"/>' })
    }
    if (p === '/api/admin/stats') data = state.noData ? zero : { ...zero, userTotal:41, postTotal:35, signTotal:3 }
    if (p === '/api/admin/analytics') {
      await paused
      if (state.failDashboard) {
        state.failDashboard=false
        await route.fulfill({ json:{code:503,message:'测试：数据暂未返回'} })
        state.dashboardFailureDelivered++
        return
      }
      data=state.noData ? { ...trends, trend7d:[], previousTrend7d:[], activityConversion:{} } : trends
    }
    if (p === '/api/admin/activities') data={list:[],total:0}
    if (p === '/api/messages/unread-count') data={ unreadCount:0 }
    if (p === '/api/admin/news/ai-preview') {
      if (state.deferAi) await new Promise(resolve => {state.releaseAi=resolve})
      state.deferAi=false
      data={success:true,aiTitle:'校对后的入门课程',aiSummary:'站内编辑建议',aiCategory:'技巧教学',aiTranslatedContent:'核对后的正文'}
    }
    if (p==='/api/admin/notices' || p==='/api/admin/news') {
      const isNews=p.endsWith('/news'), idKey=isNews?'newsId':'noticeId', collection=isNews?state.news:state.notices
      if (method === 'GET') {
        if (state.failReadOnce && !isNews && collection.length) {
          state.failReadOnce=false
          return route.fulfill({json:{code:503,message:'测试：回读暂不可用'}})
        }
        data=collection
      } else {
        if (state.failCreate) { state.failCreate=false; return route.fulfill({json:{code:400,message:'测试：提交未接受'}}) }
        data={...body,[idKey]:nextId++}
        collection.unshift(data)
      }
    }
    const news = p.match(/^\/api\/admin\/news\/(\d+)(\/review)?$/)
    if (news) {
      const row=state.news.find(n=>n.newsId===Number(news[1]))
      if (!row) return route.fulfill({json:{code:404,message:'测试：记录不存在'}})
      if (method==='PUT') Object.assign(row,body)
      data=row
    }
    if (/^\/api\/admin\/notices\/\d+$/.test(p) && method==='PUT') {
      const row=state.notices.find(n=>n.noticeId===Number(p.split('/').at(-1)))
      if (!row) return route.fulfill({json:{code:404,message:'测试：记录不存在'}})
      Object.assign(row,body)
      data=row
    }
    return route.fulfill({json:ok(data)})
  })
  return state
}

test('工作台加载、失败和真实零值不混淆；发布和审核首屏可达',async({page},info)=>{
  await page.setViewportSize({width:1440,height:900})
  const s=await setup(page,{failDashboard:true,noData:true})
  await page.goto('/admin')
  await expect(page.getByText('正在加载工作台',{exact:true})).toBeVisible()
  await expect(page.getByText('运营正常',{exact:true})).toHaveCount(0)
  await expect(page.locator('.kpi-card').first().locator(':scope > strong')).toHaveText('—')
  await expect(page.getByRole('button',{name:/新建公告/})).toBeInViewport()
  await expect(page.getByRole('button',{name:/新建资讯/})).toBeInViewport()
  s.release()
  await expect.poll(() => s.dashboardFailureDelivered, { timeout:12000 }).toBe(1)
  await expect(page.getByText('数据暂不可用',{exact:true})).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('测试：数据暂未返回')
  await expect(page.getByText('当前没有待办',{exact:true})).toHaveCount(0)
  const refresh=page.getByRole('button',{name:'刷新工作台',exact:true})
  await expect(refresh).toHaveCount(1)
  await refresh.click()
  await expect(page.getByText('运营正常',{exact:true})).toBeVisible()
  await expect(page.locator('.kpi-card').first().locator(':scope > strong')).toHaveText('0')
  const kp = await page.locator('.dashboard-kpis').boundingBox()
  expect(kp.y+kp.height).toBeLessThanOrEqual(900)
  await page.screenshot({path:info.outputPath('desktop-ready.png')})
  await page.getByRole('button',{name:/资讯审核/}).click()
  await expect(page.getByRole('heading',{level:1,name:'发布管理'})).toBeVisible()
  await expect(page.locator('.news-status-select')).toHaveValue('0')
})

test('窄屏公告：切标签及刷新恢复草稿、预览无写入、失败保留、回读后才成功',async({page},info)=>{
  await page.setViewportSize({width:390,height:844})
  const s=await setup(page)
  s.release()
  await page.goto('/admin')
  await page.getByRole('button',{name:/新建公告/}).click()
  const title=page.getByLabel('公告标题'), content=page.getByLabel('公告正文')
  await title.fill('东郊场地通知')
  await content.fill('周末活动提前半小时。')
  await page.getByRole('navigation',{name:'发布内容类型'}).getByRole('button',{name:'资讯',exact:true}).click()
  await page.getByRole('navigation',{name:'发布内容类型'}).getByRole('button',{name:'公告',exact:true}).click()
  await page.getByRole('button',{name:'新建公告',exact:true}).click()
  await expect(title).toHaveValue('东郊场地通知')
  await page.reload()
  await page.getByRole('button',{name:/新建公告/}).click()
  await expect(content).toHaveValue('周末活动提前半小时。')
  const preview = page.getByRole('button',{name:'预览并发布'})
  await preview.click()
  let dialog=page.getByRole('dialog',{name:'预览发布公告'})
  await expect(dialog).toContainText('东郊场地通知')
  expect(s.calls.filter(c=>c.method==='POST'&&c.p==='/api/admin/notices')).toHaveLength(0)
  s.failCreate=true
  await dialog.getByRole('button',{name:'确认发布公告'}).click()
  await expect(dialog.getByRole('alert')).toContainText('草稿已保留')
  await dialog.getByRole('button',{name:'返回编辑'}).click()
  await expect(title).toHaveValue('东郊场地通知')
  await preview.click()
  s.failReadOnce=true
  await dialog.getByRole('button',{name:'确认发布公告'}).click()
  await expect(dialog.getByRole('alert')).toContainText('不要重复提交')
  await expect(dialog.getByRole('button',{name:'确认发布公告'})).toHaveCount(0)
  await dialog.getByRole('button',{name:'重新核对结果'}).click()
  await expect(page.getByText('公告已发布，已核对服务端记录。',{exact:true})).toBeVisible()
  expect(s.calls.filter(c=>c.method==='POST'&&c.p==='/api/admin/notices')).toHaveLength(2)
  expect(s.notices).toMatchObject([{title:'东郊场地通知',content:'周末活动提前半小时。',status:'0'}])
  await expect(page.getByRole('heading',{name:'公告列表'})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390)
  await page.screenshot({path:info.outputPath('mobile-notice-confirmed.png')})
})

test('资讯：AI 只是建议、旧返回不可覆盖、草稿单独审核、保存字段后才发布',async({page},info)=>{
  const s=await setup(page,{startDark:true})
  s.release()
  await page.setViewportSize({width:1280,height:800})
  await page.goto('/admin')
  await page.getByRole('button',{name:/新建资讯/}).click()
  const title=page.getByLabel('资讯标题'), content=page.getByLabel('资讯正文')
  await title.fill('周六的教学活动')
  await content.fill('原始课程资料')
  s.deferAi=true
  const ai=page.getByRole('button',{name:'获取 AI 建议'})
  await ai.click()
  await expect.poll(()=>typeof s.releaseAi).toBe('function')
  await content.fill('更新过的原始课程资料')
  s.releaseAi()
  await expect(page.getByText('输入已变化，本次 AI 建议未采用。')).toBeVisible()
  await expect(content).toHaveValue('更新过的原始课程资料')
  await ai.click()
  await expect(page.getByText('建议摘要',{exact:true})).toBeVisible()
  await expect(content).toHaveValue('更新过的原始课程资料')
  expect(s.news).toHaveLength(0)
  await page.getByRole('button',{name:'采用以上建议'}).click()
  await expect(content).toHaveValue('核对后的正文')
  await page.getByRole('button',{name:'保存为待审核'}).click()
  const draft=page.getByRole('dialog',{name:'核对草稿资讯'})
  await expect(draft).toContainText('确认后进入待审核列表，不会发布。')
  await draft.getByRole('button',{name:'确认保存草稿'}).click()
  await expect(page.getByText('资讯已保存到待审核列表，未公开。',{exact:true})).toBeVisible()
  expect(s.news).toMatchObject([{title:'校对后的入门课程',summary:'站内编辑建议',category:'技巧教学',content:'核对后的正文',originContent:'更新过的原始课程资料',status:'0'}])
  await page.getByRole('button',{name:'查看详情',exact:true}).click()
  const review=page.getByRole('dialog',{name:'资讯审核详情'})
  await expect(review.getByLabel('展示标题')).toHaveValue('校对后的入门课程')
  await expect(review.getByLabel('展示摘要')).toHaveValue('站内编辑建议')
  await review.getByLabel('展示标题').fill('编辑核对后的标题')
  await review.getByRole('button',{name:'关闭对话框'}).click()
  await page.getByRole('button',{name:'查看详情',exact:true}).click()
  await expect(review.getByLabel('展示标题')).toHaveValue('编辑核对后的标题')
  const approve=review.getByRole('button',{name:'审核并发布',exact:true})
  await expect(approve).toBeDisabled()
  await expect(review.getByRole('button',{name:'更新 AI 建议'})).toBeDisabled()
  await review.getByRole('button',{name:'核对并保存修正'}).click()
  const decision=page.getByRole('dialog',{name:'核对资讯操作'})
  await expect(decision).toContainText('编辑核对后的标题')
  await decision.getByRole('button',{name:'确认保存修正'}).click()
  await expect(review.getByText('展示内容已保存，已核对服务端记录。',{exact:true})).toBeVisible()
  expect(s.news[0].status).toBe('0')
  await approve.click()
  await expect(decision).toContainText('已保存的版本将对外公开')
  expect(s.news[0].status).toBe('0')
  await decision.getByRole('button',{name:'确认审核并发布'}).click()
  await expect(review.getByText('资讯已审核通过并发布。',{exact:true})).toBeVisible()
  expect(s.news[0]).toMatchObject({status:'1',title:'编辑核对后的标题',aiSummary:'站内编辑建议'})
  await expect(review).toHaveCSS('background-color','rgb(27, 39, 34)')
  await page.screenshot({path:info.outputPath('desktop-dark-review.png')})
})

test('全局亮暗影响后台、切换后图表仍挂载、刷新不重置并保留正常拒绝访问',async({browser,page},info)=>{
  const s=await setup(page)
  s.release()
  await page.setViewportSize({width:1440,height:900})
  await page.goto('/admin')
  const shell=page.locator('.app-shell')
  const toggle=page.getByRole('button',{name:'深色模式'})
  await expect(shell).toHaveAttribute('data-color-mode','light')
  await expect(page.locator('.trend-chart canvas').first()).toBeVisible()
  await toggle.click()
  await expect(shell).toHaveAttribute('data-color-mode','dark')
  await expect(page.locator('.priority-panel')).toHaveCSS('background-color','rgb(27, 39, 34)')
  await expect(page.locator('.trend-chart canvas').first()).toBeVisible()
  await page.getByRole('button',{name:'运营分析',exact:true}).click()
  await expect(page.locator('.donut-chart canvas').first()).toBeVisible()
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-pressed','true')
  await page.locator('.dashboard-trend').scrollIntoViewIfNeeded()
  await page.screenshot({path:info.outputPath('admin-dark-charts.png')})
  const guest=await browser.newPage()
  try {
    const g=await setup(guest,{role:''})
    g.release()
    await guest.goto(new URL('/admin',page.url()).href)
    await expect(guest.getByRole('heading',{name:'登录',exact:true})).toBeVisible()
    await guest.getByRole('button',{name:'管理员登录',exact:true}).click()
    await expect(guest.getByRole('heading',{name:'管理员登录'})).toBeVisible()
    expect(g.calls.filter(c=>c.p.startsWith('/api/admin'))).toHaveLength(0)
  } finally { await guest.close() }
})


test('320px 后台横向模块栏保留可见名称，内部滚动后可打开发布管理', async ({page})=>{
  await page.setViewportSize({width:320,height:568})
  const s=await setup(page)
  s.release()
  await page.goto('/admin')
  const nav=page.getByRole('navigation',{name:'后台功能'})
  const home=nav.getByRole('button',{name:'工作台',exact:true})
  await expect(home).toHaveAttribute('aria-current','page')
  await expect(home.locator('strong')).toBeVisible()
  const publish=nav.getByRole('button',{name:'发布管理',exact:true})
  await publish.scrollIntoViewIfNeeded()
  await expect(publish.locator('strong')).toBeVisible()
  await expect(publish).toBeInViewport()
  await publish.click()
  await expect(page.getByRole('heading',{level:1,name:'发布管理',exact:true})).toBeVisible()
  await expect(publish).toHaveAttribute('aria-current','page')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320)
})
