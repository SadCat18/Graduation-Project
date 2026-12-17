const {test,expect}=require('@playwright/test')
const board=require('../tests/fixtures/public-remediation-20261023/reference-examples.json').sameCatalogAfterExpiry
const wood={placeId:10,name:'WOOD PARK 滑板运动公园',address:'成都市武侯区交子大道399号',localReviewSummary:{score:null,count:0,source:'LOCAL_REVIEWS'}}
const archived={activityId:6,title:'东郊慢滑',place:'东郊滑板公园',city:'成都市',district:'成华区',activityTime:'2026-01-01T15:00:00',activityStatus:'ENDED',longitude:104.12,latitude:30.67}
const response=data=>({json:{code:200,data}})
async function localOnly(page, router=()=>undefined){
  await page.addInitScript(()=>{
    localStorage.setItem('skate_token','TOUCH_FIXTURE_ONLY')
    localStorage.setItem('skate_role','USER')
    localStorage.setItem('skate_name','本地触摸测试')
  })
  await page.clock.setFixedTime(new Date('2026-12-17T10:11:00+08:00'))
  const writes=[]
  await page.route('**/*', route=>{
    const req=route.request(), url=new URL(req.url()), p=url.pathname
    if(!['127.0.0.1','localhost'].includes(url.hostname)) return route.abort()
    if(!p.startsWith('/api/')) return route.continue()
    if(req.method()!=='GET') writes.push(p)
    const payload=router(p,url) ?? (p.endsWith('/recommend')?{complete:{state:'NOT_REQUESTED',plans:[]},assembly:{state:'DATA_INSUFFICIENT',plans:[board]}}:
      p.endsWith('/replacements')?{list:[board],total:1}:p==='/api/public/places'?[wood]:
      ['/api/public/activities','/api/activities'].includes(p)?{list:url.searchParams.get('expired')==='true'?[archived]:[],total:1}:
      p==='/api/messages/unread-count'?{unreadCount:0}:[])
    return route.fulfill(response(payload))
  })
  return writes
}
async function onScreen(locator){
  await expect(locator).toBeInViewport({ratio:.9})
  expect(await locator.evaluate(el=>{
    const r=el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  })).toBe(true)
}
async function noWidePage(page){
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
}
for(const [width,height] of [[320,568],[390,844]]){
  test.describe('Explore touch '+width+'px',()=>{
    test.use({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
    test('board result return and replacement drawer remain reachable',async({page})=>{
      await localOnly(page)
      await page.goto('/board-assistant')
      const btn=name=>page.getByRole('button',{name,exact:true})
      await btn('¥800').tap()
      await expect(page.getByPlaceholder('例如 600.00')).toHaveValue('800')
      await page.getByPlaceholder('例如 600.00').fill('600')
      await page.getByLabel('推荐类型').selectOption('ASSEMBLY')
      await btn('查找方案').tap()
      await btn('查看方案 1').tap()
      const back=btn('返回推荐结果')
      await onScreen(back)
      const replace=btn('替换轴承')
      await replace.tap()
      const drawer=page.getByRole('dialog',{name:'替换轴承'})
      await expect(drawer.getByRole('heading')).toBeFocused()
      await onScreen(drawer.getByRole('button',{name:'关闭',exact:true}))
      await drawer.getByRole('button',{name:'关闭',exact:true}).tap()
      await expect(replace).toBeFocused()
      await back.tap()
      await expect(btn('查看方案 1')).toBeFocused()
      await noWidePage(page)
    })
    test('map fallback reveals its mobile panel and the activity list can be restored',async({page})=>{
      await localOnly(page)
      const btn=name=>page.getByRole('button',{name,exact:true})
      await page.goto('/activities?city=%E6%88%90%E9%83%BD%E5%B8%82&expiry=expired')
      await btn('地图定位：东郊慢滑').tap()
      await expect(btn('重试地图')).toBeVisible()
      await onScreen(page.getByRole('heading',{name:'活动地图',exact:true}))
      await onScreen(btn('地图与场地'))
      await btn('活动列表').tap()
      await expect(page.getByRole('link',{name:'东郊慢滑',exact:true})).toBeVisible()
      await noWidePage(page)
    })
    test('a chosen venue leads back to visible location fields, not submission',async({page})=>{
      const writes=await localOnly(page)
      const btn=name=>page.getByRole('button',{name,exact:true})
      await page.goto('/activities/publish')
      await page.locator('#event-title').fill('低速控板线下练习')
      await page.locator('#event-type').fill('街式')
      await page.locator('#event-time').fill('2027-01-12T15:36')
      await page.locator('#event-desc').fill('请在入口集合，带好头盔、护腕和饮用水。')
      await btn('下一步：集合地点').tap()
      await btn('使用').tap()
      await expect(page.locator('#event-city')).toHaveValue('成都市')
      await expect(page.getByLabel('区县',{exact:true})).toHaveValue('武侯区')
      await expect(page.getByRole('heading',{name:'集合地点',exact:true})).toBeFocused()
      await onScreen(page.locator('#event-city'))
      await btn('预览活动').tap()
      await expect(btn('确认发布活动')).toBeVisible()
      await expect(page.getByText('2027年1月12日 15:36（北京时间）',{exact:true})).toBeVisible()
      expect(writes).not.toContain('/api/activities')
      await noWidePage(page)
    })
  })
}
