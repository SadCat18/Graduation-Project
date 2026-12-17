import { describe, expect, it } from 'vitest'
import { studioCatalogCards,studioChannels,studioChoice,studioDemoCards,studioPartName,studioImage,studioQuoteAmount,
  studioSafeUrl,studioSpecRows,studioVariantSummary } from './catalog'

const model={
  key:'TRUCK-test',category:'TRUCK',brand:'Example',model:'Truck family',imageLicenseStatus:'UNAUTHORIZED',
  imageSource:{url:'https://assets.example.test/deck.png'},
  sources:[{url:'https://brand.example.test/size-table',title:'Manufacturer sizes'}],
  variants:[
    {key:'test-144',productKey:'TRUCK-test',label:'144',specs:{sizeCode:'144',axleWidthInch:8.25,heightMm:55,construction:'Standard'}},
    {key:'test-149',productKey:'TRUCK-test',label:'149',specs:{sizeCode:'149',axleWidthInch:8.5,heightMm:55}},
    {key:'test-old',productKey:'TRUCK-test',label:'Archived',active:false,historicalOnly:true,specs:{}}
  ]
}
const quote=(extra={})=>({key:'q-test',variantKey:'test-144',active:true,market:'CN',currency:'CNY',amountCents:12000,
  packageQuantity:2,packageUnit:'TRUCK',priceKind:'EXACT', referencePriceEligible:true, sources:[],...extra})
const channel=(extra={})=>({url:'https://shop.example.test/products/truck?variant=144',targetType:'VARIANT_PAGE',
  displayName:'Dealer',market:'CN',variantLabel:'144 Standard',availability:'UNKNOWN',status:'CHECKED',
  checkedAt:'2026-12-17T05:00:00Z',...extra})

describe('studio catalog view evidence',()=>{
  it('uses readable dimensions, not imported labels, and never collapses different choices',()=>{
    const { variants }=studioCatalogCards([model])[0]
    const truck={...variants[0],label:'Truck family / size-144-stage-11-standard'}
    expect(studioPartName(truck)).toBe('Example Truck family · 144')
    expect(studioChoice(truck,variants)).toBe('144 · 8.25″')
    const graphic={...truck,key:'test-144-extra',identity:{graphic:'Silver'}}
    expect(studioChoice(graphic,[truck,graphic])).toContain('Silver')
    const sameSize=[truck,{...truck,key:'other-id'}]
    const names=sameSize.map(item=>studioChoice(item,sameSize))
    expect(new Set(names).size).toBe(2)
    expect(names.join('')).not.toMatch(/size-144|other-id|test-144/)
  })
  it('does not show another variant quote or archived selectable SKU',()=>{
    const cards=studioCatalogCards([{...model,displayQuotes:[quote(),quote({variantKey:'test-149',amountCents:13500})]}])
    expect(cards[0].variants.map(item=>item.key)).toEqual(['test-144','test-149'])
    expect(cards[0].variants.map(item=>item.displayQuotes[0].amountCents)).toEqual([12000,13500])
    expect(studioVariantSummary(cards[0].variants[0])).toContain('8.25 in')
    expect(studioSpecRows(cards[0].variants[1],true)).toContainEqual({key:'construction',label:'结构',value:'待核对',known:false})
    expect(studioImage(model)).toBe('')
    expect(studioImage({...model,imageLicenseStatus:'AUTHORIZED'})).toBe('https://assets.example.test/deck.png')
  })
  it('only current attested variant and known package earn exact domestic status',()=>{
    const items=studioCatalogCards([{...model,displayQuotes:[quote({purchaseChannel:channel()})]}])[0].variants
    expect(studioChannels(items[0])[0]).toMatchObject({kind:'EXACT',label:'查看该规格',active:true,packaging:'每包 2 只桥',price:'¥120.00'})
    expect(studioChannels(items[1]).every(entry=>entry.kind!=='EXACT')).toBe(true)
    const bad={...items[0],displayQuotes:[quote({packageQuantity:null,purchaseChannel:channel()})]}
    expect(studioChannels(bad)[0]).toMatchObject({kind:'PRODUCT',packaging:'包装数量待核对',price:''})
  })
  it('makes historical sources, overseas prices and generic pages distinct',()=>{
    const candidates=[
      quote({key:'q1',sources:[{url:'https://www.jd.com'}]}),
      quote({key:'q2',currency:'USD',market:'OVERSEAS',amountCents:8995,sources:[{url:'https://shop.example.test/products/old'}]}),
      quote({key:'q3',currency:'EUR',market:'OVERSEAS',amountCents:3800,referenceTemporalStatus:'EXPIRED',
        sources:[{url:'https://shop.example.test/products/history'}]}),
      quote({key:'q4',purchaseChannel:channel({availability:'OUT_OF_STOCK'})}),
      quote({key:'q5',purchaseChannel:channel({url:'https://shop.example.test/products'})})
    ]
    const cards=studioCatalogCards([{...model,displayQuotes:candidates}])
    const result=studioChannels(cards[0].variants[0])
    expect(result.map(c=>c.kind)).toEqual(['OUT_OF_STOCK','FOREIGN','STORE','STORE','SPEC','HISTORICAL'])
    expect(result.find(c=>c.kind==='FOREIGN')).toMatchObject({price:'US$89.95',active:false})
    expect(result.find(c=>c.kind==='HISTORICAL')).toMatchObject({price:'€38.00',active:false})
    expect(result.filter(c=>c.active)).toHaveLength(0)
    expect(studioQuoteAmount({currency:'JPY',amountCents:250000})).toBe('JP¥2500.00')
    expect(studioQuoteAmount({currency:'USD',amountCents:null})).toBe('暂无价格记录')
  })
  it('never treats rejected unsafe links or demonstration media as buying channels',()=>{
    for (const unsafe of ['http://shop.example.test','https://shop.example.test@else.example.test',
      'https://127.0.0.1/','https://router.local','https://shop.example.test:444/path','https://shop.example.test/cart/add','javascript:void(0)']) {
      expect(studioSafeUrl(unsafe)).toBe('')
    }
    const demo=studioDemoCards(model.variants.slice(0,2).map(item=>({...item,category:'TRUCK',sources:model.sources})), 'TRUCK')
    expect(demo).toHaveLength(1)
    expect(demo[0].variants).toHaveLength(2)
    expect(demo[0].variants[0].sources).toEqual(model.sources)
    expect(studioChannels(demo[0].variants[0])).toHaveLength(0)
  })
})
