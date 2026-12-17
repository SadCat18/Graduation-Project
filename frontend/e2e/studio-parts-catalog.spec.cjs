const { expect,test } = require('@playwright/test')

const endpoint='/api/skate/board-assistant/catalog'
const fixture={
  key:'STUDIO-TEST-TRUCK',brand:'测试用品牌',model:'滑板桥测试款',category:'TRUCK',active:true,
  imageLicenseStatus:'UNAUTHORIZED',imageSource:{url:'https://invalid.example.test/copyright.png'},
  sources:[{url:'https://brand.example.test/truck-sizes',title:'测试尺寸表'}],
  variants:[
    {key:'STUDIO-TEST-144',productKey:'STUDIO-TEST-TRUCK',active:true,label:'144',specs:{sizeCode:'144',axleWidthInch:8.25,heightMm:55}},
    {key:'STUDIO-TEST-149',productKey:'STUDIO-TEST-TRUCK',active:true,label:'149',specs:{sizeCode:'149',axleWidthInch:8.5,heightMm:55}}
  ],
  displayQuotes:[
    {key:'SYNTHETIC-OVERSEAS',variantKey:'STUDIO-TEST-144',currency:'USD',market:'OVERSEAS',amountCents:4700,
      sources:[{url:'https://merchant.example.test/products/overseas-truck'}]},
    {key:'SYNTHETIC-HOME',variantKey:'STUDIO-TEST-144',currency:'CNY',market:'CN',amountCents:10000,
      sources:[{url:'https://www.jd.com'}]},
    {key:'SYNTHETIC-CHECKED-144',variantKey:'STUDIO-TEST-144',currency:'CNY',market:'CN',amountCents:23550,priceKind:'EXACT',
      packageUnit:'TRUCK',packageQuantity:2,referencePriceEligible:true,sources:[],
      purchaseChannel:{url:'https://merchant.example.test/products/truck?variant=144',targetType:'VARIANT_PAGE',displayName:'测试商家',
        market:'CN',variantLabel:'144',availability:'UNKNOWN',status:'CHECKED',checkedAt:'2026-12-17T02:00:00Z'}}
  ]
}
async function stub(page, blank=false) {
  const requests=[]
  await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url())
    if (url.pathname===endpoint) {
      requests.push(Object.fromEntries(url.searchParams))
      const selected=url.searchParams.get('variant')
      const variants=selected?fixture.variants.filter(v=>v.key===selected):fixture.variants
      const show=!blank&&variants.length>0
      await route.fulfill({json:{code:200,data:{total:show?1:0,list:show?[{...fixture,variants}]:[]}}})
      return
    }
    if (url.pathname.startsWith('/api/skate/board-assistant/variants/')) {
      const key=url.pathname.split('/').at(-1)
      const deck={key:'STUDIO-TEST-DECK',productKey:'STUDIO-TEST-DECK-FAMILY',active:true,
        label:'保留的板面',specs:{widthInch:8.25,wheelbaseInch:14.25}}
      const variant= key===deck.key ? deck : fixture.variants.find(item=>item.key===key)
      const product=variant===deck?{key:deck.productKey,active:true,category:'DECK',brand:'测试',model:'保留的板面'}:fixture
      await route.fulfill({json:{code:variant?200:404,data:variant?{variant,product,displayQuotes:[]}:null}})
      return
    }
    await route.fulfill({json:{code:200,data:[]}})
  })
  return requests
}
for(const width of [390,1440]) test(`published catalogue: exact item → compare widths → assembly at ${width}`,async({page})=>{
  await page.setViewportSize({width,height:930})
  const requests=await stub(page)
  await page.goto('/parts?category=TRUCK')
  await expect(page.getByRole('heading',{name:'滑板配件库',exact:true})).toBeVisible()
  const studio=page.locator('.studio-picker'), part=studio.locator('.studio-part-card').first()
  await expect(part.getByRole('heading',{name:/滑板桥测试款/})).toBeVisible()
  expect(requests[0]).toMatchObject({category:'TRUCK',page:'1'})
  expect(await part.locator('img[src*="copyright"]').count()).toBe(0)
  await part.getByText('详情',{exact:false}).click()
  await expect(part.getByRole('link',{name:'查看该规格',exact:true})).toHaveAttribute('href',/variant=144$/)
  await expect(part.getByText('US$47.00',{exact:false})).toBeVisible()
  await expect(part.getByText('查看品牌或店铺目录',{exact:true})).toBeVisible()
  await expect(part.getByText('¥47.00',{exact:false})).toHaveCount(0)
  await part.getByRole('button',{name:'对比',exact:true}).click()
  const options=part.getByRole('combobox',{name:/选择.*规格/})
  await options.selectOption('STUDIO-TEST-149')
  await expect(part.getByText('查看该规格',{exact:true})).toHaveCount(0)
  await part.getByRole('button',{name:'对比',exact:true}).click()
  await page.getByRole('button',{name:'查看对比',exact:true}).click()
  const compare=page.locator('.parts-compare-panel')
  await expect(compare.getByText('8.25 in',{exact:true})).toBeVisible()
  await expect(compare.getByText('8.5 in',{exact:true})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  await part.getByRole('button',{name:'去搭配',exact:true}).click()
  await expect(page).toHaveURL(/\/board-studio\?t=STUDIO-TEST-149$/)
})

test('blank publication does not promise products or purchase links',async({page})=>{
  const requests=await stub(page,true)
  await page.goto('/parts?variant=STUDIO-TEST-144&category=TRUCK')
  await expect(page.getByText('没有匹配的配件',{exact:true})).toBeVisible()
  expect(requests[0]).toMatchObject({variant:'STUDIO-TEST-144',category:'TRUCK'})
  await expect(page.getByRole('link',{name:/查看该规格|打开商品页/})).toHaveCount(0)
  await page.getByRole('button',{name:'清除筛选',exact:true}).click()
  await expect(page.getByText('暂无配件',{exact:true})).toBeVisible()
})


test('browsing from an active draft returns one changed part without discarding the others',async({page})=>{
  await page.setViewportSize({width:1440,height:900})
  await stub(page)
  await page.goto('/board-studio?d=STUDIO-TEST-DECK&t=STUDIO-TEST-144')
  await expect(page.getByTestId('board-stage')).toHaveAttribute('data-axle-width','20.955')
  await page.getByTestId('studio-picker-open').click()
  await page.getByRole('link',{name:/浏览配件库/}).click()
  await expect(page.getByRole('link',{name:'返回当前搭配'})).toBeVisible()
  await page.locator('.studio-part-card').first().getByRole('combobox',{name:/选择.*规格/}).selectOption('STUDIO-TEST-149')
  await page.locator('.studio-part-card').first().getByRole('button',{name:'换成此件',exact:true}).click()
  await expect(page).toHaveURL(/\/board-studio\?browse=return$/)
  await expect(page.getByTestId('board-stage')).toHaveAttribute('data-axle-width','21.590')
  await page.getByTestId('studio-picker-open').click()
  await expect(page.getByRole('button',{name:/板面，已选/})).toBeVisible()
})
