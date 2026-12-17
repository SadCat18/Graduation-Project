const { test, expect } = require('@playwright/test')

const item = i => ({ equipment:{ equipmentId:i, equipmentName:`型号 ${i}`, category:'轮子',brand:'品牌甲',description:'这里是规格选购说明。' }, favorited:i===31 })
async function setup(page, {failDetail = false, signedIn = true} = {}) {
  const calls = []
  if (signedIn) await page.addInitScript(() => {
    localStorage.setItem('skate_token','ISOLATED_EQUIPMENT_FIXTURE')
    localStorage.setItem('skate_role','USER')
  })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (!['localhost','127.0.0.1'].includes(url.hostname)) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const method = route.request().method()
    calls.push({ path:url.pathname, method, query:Object.fromEntries(url.searchParams),
      data:method==='POST' ? route.request().postDataJSON() : null })
    let data = []
    if (url.pathname === '/api/skate/equipments') {
      const p = Number(url.searchParams.get('page') || 1), keyword = url.searchParams.get('keyword')
      const matches = Array.from({length:32},(_,i) => item(i+1)).filter(row => !keyword || row.equipment.equipmentName.includes(keyword))
      data = {list:matches.slice((p-1)*12,p*12),total:matches.length}
    } else if (url.pathname === '/api/skate/equipments/categories') data = [{key:'轮子',label:'轮子'}]
    else if (url.pathname === '/api/skate/equipments/31') {
      if (failDetail) return route.fulfill({json:{code:400,message:'装备已下架'}})
      data = item(31)
    } else if (url.pathname === '/api/user/equipment-favorites') data = [item(31)]
    else if (url.pathname === '/api/user/gear-updates') data = method === 'POST' ? {id:2,status:'PENDING'} : {
      list:[{id:2,title:'型号 31 · 资料纠错',status:'PENDING'}],total:1
    }
    return route.fulfill({json:{code:200,data}})
  })
  return calls
}

for (const width of [390, 1440]) {
  test('direct equipment link, community entry and review-only correction at '+width, async ({page}) => {
    await page.setViewportSize({width,height:860})
    const calls = await setup(page)
    await page.goto('/skate?tab=equipment&equipmentId=31')
    await expect(page.getByRole('heading',{name:'型号 31'})).toBeVisible()
    expect(calls.filter(call => call.path==='/api/skate/equipments')).toHaveLength(0)
    await expect(page.getByRole('link',{name:'看同款讨论'})).toHaveAttribute('href','/community?equipmentId=31')
    await expect(page.getByRole('link',{name:'问问滑友'})).toHaveAttribute('href','/community/publish?equipmentId=31')
    await page.getByRole('button',{name:'装备信息有误？'}).click()
    await page.getByLabel('哪里需要修改？').fill('轮径应是 58 mm')
    await page.getByLabel('来源链接').fill('https://brand.example/model31')
    await page.getByLabel('核对日期').fill('2026-12-17')
    await page.getByRole('button',{name:'提交待审'}).click()
    await expect(page.getByText('线索已提交，管理员核对后才会更新装备资料。')).toBeVisible()
    expect(calls.filter(call => call.method==='POST')).toEqual([{
      path:'/api/user/gear-updates',method:'POST',query:{},
      data:{targetEquipmentId:31,kind:'CORRECTION',title:'型号 31 · 资料纠错',details:'轮径应是 58 mm',sourceUrl:'https://brand.example/model31',observedDate:'2026-12-17'}
    }])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

test('equipment pagination, eventual search, and deliberate return', async ({page}) => {
  const calls = await setup(page)
  await page.goto('/skate?tab=equipment')
  await expect(page.locator('.equipment-card')).toHaveCount(12)
  await page.getByRole('button',{name:'下一页'}).click()
  await expect(page.getByRole('link',{name:'型号 13',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'下一页'}).click()
  await expect(page.getByRole('link',{name:'型号 31',exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'下一页'})).toBeDisabled()
  await page.getByRole('link',{name:'型号 31',exact:true}).click()
  await expect(page.getByRole('heading',{name:'型号 31'})).toBeVisible()
  await page.getByRole('link',{name:'返回装备库'}).click()
  await expect(page.getByRole('link',{name:'型号 31',exact:true})).toBeVisible()
  await page.getByRole('searchbox',{name:'搜索品牌或型号'}).fill('31')
  await page.getByRole('button',{name:'筛选装备'}).click()
  await expect(page.locator('.equipment-card')).toHaveCount(1)
  expect(calls.filter(call=>call.path==='/api/skate/equipments').map(call=>call.query)).toEqual([
    {page:'1',size:'12'}, {page:'2',size:'12'}, {page:'3',size:'12'}, {page:'1',size:'12',keyword:'31'}
  ])
})

test('profile equipment favorites directly link to the exact item and can be removed', async ({page}) => {
  await setup(page)
  await page.goto('/profile?tab=content&view=equipment')
  await expect(page.getByRole('link',{name:'型号 31'})).toHaveAttribute('href','/skate?tab=equipment&equipmentId=31')
  await page.getByRole('button',{name:'移除收藏',exact:true}).click()
  await expect(page.getByText('还没有收藏装备。')).toBeVisible()
})

test('a rider can open the submitted clue and see that it is pending review', async ({page}) => {
  await setup(page)
  await page.goto('/profile?tab=content&view=equipment#gear-review-history')
  await expect(page.getByText('型号 31 · 资料纠错',{exact:true})).toBeVisible()
  await expect(page.getByText('待审核',{exact:true})).toBeVisible()
  await expect(page.getByRole('link',{name:'查看已更新的资料'})).toHaveCount(0)
})

test('unavailable equipment does not silently show a different one', async ({page}) => {
  const calls = await setup(page,{failDetail:true,signedIn:false})
  await page.goto('/skate?tab=equipment&equipmentId=31')
  await expect(page.getByText('暂时打不开这件装备，可能已下架。')).toBeVisible()
  await expect(page.getByRole('link',{name:'问问滑友'})).toHaveCount(0)
  expect(calls.filter(call => call.path === '/api/skate/equipments')).toHaveLength(0)
})
