const { test, expect } = require('@playwright/test')
const { examples } = require('../tests/fixtures/training/service-examples.json')
const training = index => examples[index].response.data
const video = {videoId:2,title:'AI 老师：脚刹和低速控板',url:'https://www.bilibili.com',intro:'低速、安全减速。'}
const pump = {trickId:29,trickName:'Pump 泵速',difficultyLevel:2,category:'碗池动作',description:'保持低速并练习重心。'}
const tricks = Array.from({length:28},(_,i) => ({trickId:i+1,trickName:i ? '动作 '+i : 'Foot Brake 脚刹',difficultyLevel:1,category:'基础滑行'})).concat(pump)
const response = (route,data) => route.fulfill({json:{code:200,data}})
const coachSessions = [{sessionId:'A',title:'脚刹训练'}, {sessionId:'B',title:'装备选择'}]
async function setup(page, fixtures = {}) {
  const unknown = []
  await page.addInitScript(() => {
    localStorage.setItem('skate_token','OFFLINE_LEARN_TEST_ONLY')
    localStorage.setItem('skate_role','USER')
    localStorage.setItem('skate_name','学习验收')
  })
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname
    const values = {
      '/api/skate/tricks':tricks,'/api/public/videos':[video],'/api/public/videos/2':video,
      '/api/user/training-plans/current':null,'/api/skate/training-plans':[],
      '/api/user/training-guidance/current':null,'/api/user/training-guidance/templates':training(0),
      '/api/ai/coach/sessions':coachSessions,'/api/public/posts/categories':[],
      ...fixtures
    }
    if (Object.hasOwn(values,path)) return typeof values[path] === 'function'
      ? response(route, await values[path](url,route.request())) : response(route,values[path])
    unknown.push(path)
    return response(route,[])
  })
  return unknown
}
test('learning opens above forms; real tab key model and bottom action stays visible', async ({page}) => {
  await page.setViewportSize({width:1280,height:800})
  await setup(page)
  await page.goto('/skate?tab=tricks')
  await expect(page.getByRole('heading',{name:'学滑板',exact:true})).toBeInViewport()
  await expect(page.getByRole('heading',{name:'上板基础',exact:true})).toBeInViewport()
  const tab = page.getByRole('tab',{name:'学习路径'})
  await tab.press('ArrowRight')
  await expect(page.getByRole('tab',{name:'训练计划'})).toBeFocused()
  await expect(page.getByRole('tab',{name:'训练计划'})).toHaveAttribute('aria-selected','true')
  await expect(page.getByRole('tab',{name:'训练计划'})).toBeInViewport()
  await expect(page.getByRole('tabpanel')).toHaveAttribute('id','skate-panel-training')
  await page.getByRole('tab',{name:'训练计划'}).press('Home')
  await expect(tab).toHaveAttribute('aria-selected','true')
  const last = page.getByRole('button',{name:/Pump 泵速/})
  await last.scrollIntoViewIfNeeded()
  await last.click()
  await expect(last).toHaveAttribute('aria-pressed','true')
  await expect(last).toBeInViewport()
  await expect(page.getByRole('heading',{name:'Pump 泵速'})).toBeVisible()
  await page.getByText('记录练习',{exact:true}).click()
  await expect(page.getByLabel('添加照片或视频（选填）')).toHaveAttribute('type','file')
})
test('placeholder source never links to host homepage; real external URL and topic context survive', async ({page}) => {
  await page.setViewportSize({width:1280,height:800})
  await setup(page,{
    '/api/public/videos/3':{...video,videoId:3,title:'第一块滑板怎么选',url:'https://media.example.test/lesson/skate'}
  })
  await page.goto('/videos/2?from=skate&stage=braking')
  await expect(page.getByRole('heading',{name:video.title})).toBeInViewport()
  await expect(page.getByText('文字课',{exact:true})).toBeVisible()
  await expect(page.getByText('视频暂不可播放')).toHaveCount(0)
  await expect(page.getByRole('link',{name:'去学习路径练习'})).toHaveAttribute('href','/skate?tab=tricks&stage=braking')
  expect(await page.getByRole('link',{name:'打开原视频'}).count()).toBe(0)
  await expect(page.getByText(/后脚轻触地面/)).toBeVisible()
  await expect(page.getByText(/起跳前后脚是否稳定/)).toHaveCount(0)
  await page.getByRole('button',{name:'分享课程'}).click({trial:true})
  await page.getByRole('link',{name:'向 AI 提问'}).click()
  await expect(page.getByLabel('向 AI 滑板老师提问')).toHaveValue(/AI 老师：脚刹和低速控板/)
  await expect(page.getByRole('link',{name:'回看原课程'})).toHaveAttribute('href','/videos/2')
  await page.goto('/videos/3?from=skate')
  await expect(page.getByRole('link',{name:'打开原视频'})).toHaveAttribute('href','https://media.example.test/lesson/skate')
  await expect(page.getByText(/核对板面尺寸与桥宽/)).toBeVisible()
})
test('personal arrangement retains matching draft and rejects the old preview after edit', async ({page}) => {
  let previewed, writes = 0
  await setup(page,{
    '/api/user/training-guidance/plans/preview':(_url,req) => { previewed = req.postDataJSON();return training(2) },
    '/api/user/training-guidance/plans':() => { writes++; return training(3) }
  })
  await page.goto('/training-guidance')
  await expect(page.getByRole('heading',{name:'暂无进行中的训练'})).toBeVisible()
  await page.getByRole('button',{name:'按我的时间排练习'}).click()
  await page.getByLabel('训练模板').selectOption({index:1})
  await page.getByLabel('我的训练目标').fill('先练稳平地脚刹')
  await page.getByLabel('当前水平').selectOption('BEGINNER')
  await page.getByLabel('周四',{exact:true}).check()
  await page.getByRole('button',{name:'预览训练安排'}).click()
  await expect(page.getByRole('heading',{name:'排期预览（尚未建立）'})).toBeFocused()
  expect(previewed).toMatchObject({goal:'先练稳平地脚刹',trainingDays:[4]})
  await page.getByRole('button',{name:'今天练什么'}).click()
  await page.getByRole('button',{name:'按我的时间排练习'}).click()
  await expect(page.getByLabel('我的训练目标')).toHaveValue('先练稳平地脚刹')
  await expect(page.getByRole('button',{name:'确认建立计划'})).toBeEnabled()
  await page.getByLabel('我的训练目标').fill('改练转向')
  await expect(page.getByRole('button',{name:'确认建立计划'})).toHaveCount(0)
  expect(writes).toBe(0)
})
test('coach restores session-scoped draft and related content without a new AI request', async ({page}) => {
  let sent = 0
  const messages = question => [{role:'USER',content:question}, {role:'ASSISTANT',content:'前脚保持重心。',references:[{sourceType:'VIDEO',sourceId:2,title:video.title,routePath:'/videos/2'}]}]
  await setup(page,{
    '/api/ai/coach/sessions/A/messages':{title:'脚刹训练',messages:messages('怎么脚刹？')},
    '/api/ai/coach/sessions/B/messages':{title:'装备选择',messages:messages('装备怎么选？')},
    '/api/ai/coach/related-content':url => ({relatedVideos:url.searchParams.get('question').includes('脚刹')?[video]:[]}),
    '/api/ai/coach/chat':()=>{ sent++; return [] }
  })
  await page.goto('/ai-coach')
  const prompt = page.getByLabel('向 AI 滑板老师提问')
  await expect(page.getByRole('heading',{name:'脚刹训练'})).toBeVisible()
  await expect(page.getByText('查看参考资料（1）')).toBeVisible()
  await expect(page.getByRole('button',{name:new RegExp(video.title)})).toBeHidden()
  await page.getByText('查看参考资料（1）').click()
  await expect(page.getByRole('button',{name:new RegExp(video.title)})).toBeVisible()
  await prompt.fill('会话 A 尚未发送')
  await page.getByRole('button',{name:/^装备选择/}).click()
  await expect(prompt).toHaveValue('')
  await prompt.fill('会话 B 尚未发送')
  await page.getByRole('button',{name:/^脚刹训练/}).click()
  await expect(prompt).toHaveValue('会话 A 尚未发送')
  await page.getByRole('button',{name:'新建对话'}).click()
  await expect(prompt).toBeFocused()
  await prompt.fill('新对话，还没发送')
  await page.getByRole('button',{name:'新建对话'}).click()
  await expect(prompt).toHaveValue('新对话，还没发送')
  await page.reload()
  await expect(prompt).toHaveValue('新对话，还没发送')
  expect(sent).toBe(0)
})
test('ended events filter with Enter; equipment no results offers recovery and truthful source', async ({page}) => {
  const item = {equipment:{equipmentId:1,category:'工具',equipmentName:'滑板工具',buyUrl:'https://www.jd.com',priceRange:'30-60'}}
  let city
  await setup(page,{
    '/api/skate/events':url => { city=url.searchParams.get('city');return {list:[{event:{eventId:1,eventTitle:'往期测试赛事', city:'成都',status:'SIGNUP_OPEN'}, effectiveStatus:'ENDED'}]} },
    '/api/skate/equipments/categories':[{key:'工具',label:'工具'}],
    '/api/skate/equipments':url => ({list:url.searchParams.get('suitableLevel') ? []:[item]})
  })
  await page.goto('/skate?tab=events')
  await page.getByLabel('城市',{exact:true}).fill('成都')
  await page.getByLabel('城市',{exact:true}).press('Enter')
  await expect.poll(() => city).toBe('成都')
  await expect(page.getByRole('heading',{name:'历史赛事资料'})).toBeVisible()
  await expect(page.getByRole('button',{name:'报名',exact:true})).toHaveCount(0)
  await page.getByRole('tab',{name:'装备库'}).click()
  await page.getByLabel('装备分类').selectOption('工具')
  await page.getByLabel('适合水平').selectOption('进阶')
  await page.getByRole('button',{name:'筛选装备'}).click()
  await expect(page.getByText('当前筛选没有装备')).toBeVisible()
  await page.getByRole('button',{name:'清除筛选'}).click()
  await expect(page.getByRole('link',{name:'站点首页',exact:true})).toHaveAccessibleDescription('无商品报价')
  await expect(page.getByText('无商品报价')).toBeVisible()
})

test('mobile watch card preserves real metadata and accessible actions above the site dock', async ({page,context}) => {
  await page.setViewportSize({width:390,height:844})
  await context.grantPermissions(['clipboard-read','clipboard-write'])
  await setup(page,{
    '/api/public/videos/2':{...video,creatorSeries:'平地新手',trickTags:'脚刹，控板,脚刹',qualityScore:85},
    '/api/ai/coach/sessions':[]
  })
  await page.goto('/videos/2?from=skate&stage=braking')
  await page.getByRole('heading',{name:video.title}).waitFor()
  const controls = page.getByRole('group',{name:'视频操作'})
  await expect(controls).toBeInViewport()
  await expect(page.getByRole('link',{name:'向 AI 提问',exact:true})).toHaveCount(1)
  const dock = page.locator('.mobile-bottom-nav')
  if (await dock.isVisible()) expect((await controls.boundingBox()).y + (await controls.boundingBox()).height)
    .toBeLessThan((await dock.boundingBox()).y)
  await controls.getByRole('button',{name:'复制课程链接'}).click()
  await expect(page.getByRole('status')).toHaveText('已复制课程链接')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/videos\/2$/)
  await page.getByText('课程资料',{exact:true}).click()
  await expect(page.getByRole('list',{name:'动作标签'}).getByRole('listitem')).toHaveText(['脚刹','控板'])
  await expect(page.getByText(/资料完整度：85\/100/)).toBeVisible()
  await controls.getByRole('link',{name:'向 AI 提问'}).click()
  const input = page.getByRole('textbox',{name:'向 AI 滑板老师提问'})
  await expect(input).toHaveValue(/脚刹/)
  await expect(input).toBeInViewport()
  await input.click({trial:true})
  if (await dock.isVisible()) expect((await input.boundingBox()).y + (await input.boundingBox()).height / 2)
    .toBeLessThan((await dock.boundingBox()).y)
})

test.describe('touch layouts at phone widths', () => {
  test.use({ isMobile:true, hasTouch:true, deviceScaleFactor:2 })
  for (const [width,height] of [[320,568],[390,844]]) {
    test(`mobile learning menu and mixed long video title never widen the layout at ${width}px`, async ({page}) => {
      const title = '平地脚刹进阶：从站姿到安全减速的完整课 ' + 'FootBrakeSafetyLesson'.repeat(8)
      await page.setViewportSize({width,height})
      await setup(page,{ '/api/public/videos/2':{...video,title} })
      await page.goto('/skate?tab=tricks&stage=braking')
      const nav = page.getByRole('navigation',{name:'移动端主导航'})
      await nav.getByRole('button',{name:'学滑板'}).tap()
      await expect(nav.getByRole('link',{name:'学习路径及动作库'})).toHaveAttribute('aria-current','page')
      await nav.getByRole('link',{name:'训练计划'}).tap()
      await expect(page.getByRole('tab',{name:'训练计划'})).toHaveAttribute('aria-selected','true')
      await page.getByRole('tab',{name:'学习路径'}).tap()
      await page.getByRole('button',{name:/Pump 泵速/}).tap()
      const selected = page.getByRole('heading',{name:'Pump 泵速'})
      await expect(selected).toBeFocused()
      await expect(selected).toBeInViewport()
      expect(await page.evaluate(() => [innerWidth,document.documentElement.scrollWidth])).toEqual([width,width])
      await page.goto('/videos/2?from=skate&stage=braking')
      const heading = page.getByRole('heading',{name:title,exact:true})
      await expect(heading).toBeVisible()
      expect(await heading.evaluate(e => e.scrollWidth === e.clientWidth)).toBe(true)
      expect(await page.evaluate(() => [innerWidth,document.documentElement.scrollWidth])).toEqual([width,width])
      const actions = page.getByRole('group',{name:'视频操作'})
      const dockBox = await nav.boundingBox()
      const barBox = await actions.boundingBox()
      expect(barBox.y + barBox.height).toBeLessThan(dockBox.y)
      await actions.getByRole('button',{name:'复制课程链接'}).tap({trial:true})
      await actions.getByRole('link',{name:'向 AI 提问'}).tap()
      await expect(page.getByRole('textbox',{name:'向 AI 滑板老师提问'})).toHaveValue(/平地脚刹进阶/)
    })

    test(`mobile coach keeps the composing field and explicit send above the dock under a reduced viewport at ${width}px`,async({page})=>{
      await page.setViewportSize({width,height})
      let sends = 0
      await setup(page,{ '/api/ai/coach/sessions':[], '/api/ai/coach/chat':() => { sends++; return {sessionId:'local',reply:'测试到达。'} } })
      await page.goto('/ai-coach')
      const input = page.getByRole('textbox',{name:'向 AI 滑板老师提问'})
      await input.tap()
      await input.fill('这条是本地模拟输入，尚未发送。')
      // A viewport resize covers layout and target collisions, not the OS keyboard or IME.
      await page.setViewportSize({width,height:Math.round(height*.60)})
      await expect(input).toHaveValue('这条是本地模拟输入，尚未发送。')
      expect(sends).toBe(0)
      const send = page.getByRole('button',{name:'发送问题'})
      await expect.poll(()=>send.evaluate(e=>{
        const r = e.getBoundingClientRect(), dock = document.querySelector('.mobile-bottom-nav')?.getBoundingClientRect()
        const hit = document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)
        return {clickable:!!hit&&e.contains(hit),fullyAboveDock:!!dock&&r.bottom<=dock.top,minTapHeight:r.height>=44}
      })).toEqual({clickable:true,fullyAboveDock:true,minTapHeight:true})
      await send.tap()
      await expect.poll(()=>sends).toBe(1)
    })
  }
})

test.describe('learning recovery paths',()=>{
  test('coach leaves an empty successful-envelope response uncommitted and allows deliberate retry',async({page})=>{
    let sent=0
    const question='动作脚刹重心怎么练？'
    await setup(page,{
      '/api/ai/coach/sessions':[],
      '/api/ai/coach/chat':()=> (++sent === 1 ? {sessionId:'unconfirmed',reply:'   '} : {sessionId:'confirmed',reply:'低速练习，先稳住重心。'})
    })
    await page.goto('/ai-coach')
    const input=page.getByRole('textbox',{name:'向 AI 滑板老师提问'})
    await input.fill(question)
    await page.getByRole('button',{name:'发送问题'}).click()
    await expect(page.getByRole('alert')).toContainText('问题已保留')
    await expect(input).toHaveValue(question)
    await expect(page.getByRole('log',{name:'对话内容'}).getByText(question,{exact:true})).toHaveCount(0)
    expect(sent).toBe(1)
    await page.getByRole('button',{name:'发送问题'}).click()
    await expect(page.getByRole('log',{name:'对话内容'}).getByText('低速练习，先稳住重心。')).toBeVisible()
    await expect(input).toHaveValue('')
    expect(sent).toBe(2)
  })

  test('coach pending send does not delete its recoverable draft on reload',async({page})=>{
    const question='连接不稳定，这条还未确认'
    let pending
    await setup(page,{ '/api/ai/coach/sessions':[] })
    await page.route('**/api/ai/coach/chat',route=>{ pending=route })
    await page.goto('/ai-coach')
    const input=page.getByRole('textbox',{name:'向 AI 滑板老师提问'})
    await input.fill(question)
    await page.getByRole('button',{name:'发送问题'}).click()
    await expect.poll(()=>!!pending).toBe(true)
    await page.reload()
    try { await pending.abort() } catch { /* reload cancels the request in some engines */ }
    await expect(input).toHaveValue(question)
    await expect(page.getByRole('button',{name:'发送问题'})).toBeEnabled()
  })

  test('video loading error offers recovery and preserves the learning return stage',async({page})=>{
    let requests=0
    await page.setViewportSize({width:390,height:844})
    await page.addInitScript(() => Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('OFFLINE_CLIPBOARD_FIXTURE')}}}))
    await setup(page)
    await page.route('**/api/public/videos/2',route=> ++requests===1 ? route.abort() : response(route,video))
    await page.goto('/videos/2?from=skate&stage=braking')
    await expect(page.getByRole('heading',{name:'暂时找不到这节课'})).toBeVisible()
    await expect(page.getByRole('group',{name:'视频操作'})).toHaveCount(0)
    await page.getByRole('button',{name:'重新加载'}).click()
    await expect(page.getByRole('heading',{name:video.title})).toBeVisible()
    await page.getByRole('button',{name:'复制课程链接'}).click()
    await expect(page.getByRole('status')).toContainText('未能复制')
    await expect(page.getByText('已复制课程链接',{exact:true})).toHaveCount(0)
    await expect(page.getByRole('link',{name:'学习路径',exact:true})).toHaveAttribute('href','/skate?tab=tricks&stage=braking')
    await page.getByRole('link',{name:'学习路径',exact:true}).click()
    await expect(page.getByRole('heading',{name:'刹车控制',exact:true})).toBeVisible()
    expect(requests).toBe(2)
  })
})

test('failed coach history is distinct from a verified empty list and can be retried',async({page})=>{
  let reads=0
  await page.setViewportSize({width:390,height:844})
  await setup(page)
  await page.route('**/api/ai/coach/sessions',route=>++reads===1 ?
    route.fulfill({status:404,json:{message:'No static resource'}}) : response(route,[]))
  await page.goto('/ai-coach')
  await page.getByRole('button',{name:'会话列表',exact:true}).click()
  await expect(page.getByRole('alert')).toContainText('历史会话暂不可用')
  await expect(page.getByText('你还没有历史会话。',{exact:true})).toHaveCount(0)
  await page.getByRole('button',{name:'重新加载会话'}).click()
  await expect(page.getByText('你还没有历史会话。',{exact:true})).toBeVisible()
  expect(reads).toBe(2)
})

test('first mobile event action stays above the navigation even with a poster',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await setup(page,{'/api/skate/events':{list:[{
    event:{eventId:19,eventTitle:'公开练习活动',city:'成都',location:'滑板公园',startTime:'2026-12-19T15:00:00',coverUrl:'/favicon.ico',maxParticipants:20},
    effectiveStatus:'SIGNUP_OPEN',canSignup:true,signedCount:8
  }]}})
  await page.goto('/skate?tab=events')
  const action=page.getByRole('button',{name:'报名',exact:true})
  const dock=page.getByRole('navigation',{name:'移动端主导航'})
  await expect(action).toBeVisible()
  const actionBox=await action.boundingBox(),dockBox=await dock.boundingBox()
  expect(actionBox.y+actionBox.height).toBeLessThan(dockBox.y)
  await action.click({trial:true})
})

const coachRefs = [
  {sourceType:'TRICK',sourceId:1,title:'Foot Brake 脚刹',routePath:'/skate?tab=tricks&trickId=1'},
  {sourceType:'VIDEO',sourceId:2,title:video.title,routePath:'/videos/2'},
  {sourceType:'FAQ',sourceId:0,title:'安全提醒',routePath:''}
]
for (const width of [390,1366]) test('coach sources return to the same conversation at '+width, async ({page},info)=>{
  await page.setViewportSize({width,height:width===390?844:768})
  await page.emulateMedia({reducedMotion:'reduce'})
  const question='如何在平地低速减速？', reply='先练重心稳定，再让后脚轻触地面。'
  let sent=0, removed=false
  await setup(page,{
    '/api/ai/coach/sessions':()=>sent ? [{sessionId:'A',title:'另一段对话'},{sessionId:'B',title:'平地减速'}] : [],
    '/api/ai/coach/chat':()=>{ sent++; return {sessionId:'B',reply,references:coachRefs} },
    '/api/ai/coach/sessions/A/messages':{title:'另一段对话',messages:[]},
    '/api/ai/coach/sessions/B/messages':()=>({title:'平地减速',messages:[
      {role:'USER',content:question},{role:'ASSISTANT',content:reply,references:removed?[]:coachRefs}
    ]}),
    '/api/public/videos/2':()=>removed?null:video
  })
  const noOverflow=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
    [...document.querySelectorAll('.chat-body,.coach-reference-list')].every(el=>el.scrollWidth<=el.clientWidth))).toBe(true)
  const input=page.getByLabel('向 AI 滑板老师提问')
  const answer=page.locator('[data-latest-answer="true"]')
  const practice=answer.locator('.coach-practice')
  const source=answer.getByRole('button',{name:/脚刹和低速控板/})
  const restored=async()=>{
    await expect(page.getByRole('heading',{name:'平地减速'})).toBeVisible()
    await expect(answer).toContainText(reply)
    await expect(input).toHaveValue('还没发的追问')
    await expect.poll(()=>answer.evaluate(el=>el.contains(document.activeElement))).toBe(true)
    await expect(answer).toBeInViewport()
    await noOverflow()
  }
  await page.goto('/ai-coach')
  await input.fill(question)
  await page.getByRole('button',{name:'发送问题'}).click()
  await expect(practice).toHaveCount(1)
  await input.fill('还没发的追问')
  await practice.click()
  await expect(page.getByRole('heading',{name:'Foot Brake 脚刹',exact:true})).toBeFocused()
  await page.goBack()
  await restored()
  await answer.locator('.coach-references-title').click()
  await expect(source).toContainText('教学资料')
  await expect(answer.locator('span.coach-reference-card')).toContainText('安全提醒')
  await expect(answer.locator('button.coach-reference-card')).toHaveCount(1)
  await noOverflow()
  await page.screenshot({path:info.outputPath('sources.png')})
  await source.press('Enter')
  await expect(page).toHaveURL(/\/videos\/2\?from=ai-coach&session=B$/)
  await expect(page.getByText('文字课',{exact:true})).toBeVisible()
  await expect(page.locator('video,iframe')).toHaveCount(0)
  await expect(page.getByRole('heading',{name:video.title})).toBeFocused()
  await noOverflow()
  await page.screenshot({path:info.outputPath('lesson.png')})
  await page.getByRole('link',{name:'去学习路径练习'}).click()
  await expect(page).toHaveURL(/\/skate\?tab=tricks&stage=braking$/)
  await expect(page.getByRole('heading',{name:'Foot Brake 脚刹',exact:true})).toBeVisible()
  await noOverflow()
  await page.goBack()
  await expect(page.getByText('文字课',{exact:true})).toBeVisible()
  await page.getByRole('link',{name:'AI 滑板老师',exact:true}).click()
  await restored()
  await practice.press('Enter')
  await expect(page).toHaveURL(/\/skate\?tab=tricks&trickId=1$/)
  await expect(page.getByRole('heading',{name:'Foot Brake 脚刹',exact:true})).toBeFocused()
  await noOverflow()
  await page.screenshot({path:info.outputPath('practice.png')})
  await page.goBack()
  await restored()
  await page.screenshot({path:info.outputPath('return.png')})
  await page.route('**/api/ai/coach/chat', route => route.fulfill({json:{code:500,message:'模拟模型服务不可用'}}))
  await page.getByRole('button',{name:'发送问题'}).click()
  await expect(page.getByRole('alert')).toContainText('问题已保留')
  await expect(input).toHaveValue('还没发的追问')
  await expect(page.locator('.coach-practice,.coach-references,.related-card')).toHaveCount(0)
  await noOverflow()
  await page.screenshot({path:info.outputPath('failure.png')})
  await page.reload()
  await restored()
  removed=true
  await answer.locator('.coach-references-title').click()
  await source.click()
  await expect(page.getByRole('heading',{name:'暂时找不到这节课'})).toBeVisible()
  await expect(page.locator('video,iframe')).toHaveCount(0)
  await page.getByRole('link',{name:'AI 滑板老师',exact:true}).click()
  await restored()
  await expect(answer.locator('.coach-practice,.coach-references')).toHaveCount(0)
  expect(sent).toBe(1)
})
