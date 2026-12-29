// View adapters only: sources, links and indicative prices never change evaluation.
import { itemName, specValue } from '../board/presentation'

export const studioCategoryLabels = Object.freeze({
  DECK:'板面', TRUCK:'滑板桥', WHEEL:'轮子', BEARING:'轴承',
  GRIP:'砂纸', HARDWARE:'桥钉', RISER:'垫片', COMPLETE:'整板'
})
export const studioDimensions = Object.freeze({
  DECK: {key:'widthInch',label:'板宽（in）',example:'8.25'},
  TRUCK: {key:'axleWidthInch',label:'轴宽（in）',example:'8.25'},
  WHEEL: {key:'diameterMm',label:'轮径（mm）',example:'54'},
  GRIP: {key:'widthInch',label:'砂纸宽（in）',example:'9'},
  RISER: {key:'heightMm',label:'垫片高（mm）',example:'3.175'}
})
const catalogKey = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_.-]{0,199}$/i.test(value)
export const studioCategory = value => typeof value === 'string' && Object.hasOwn(studioCategoryLabels,value) ? value : ''
export const studioKey = value => catalogKey(value) ? value : ''
const clean = text => typeof text === 'string' ? text.trim() : ''
const asArray = list => Array.isArray(list) ? list : []
const currencyCodes = { CNY:'¥', USD:'US$', EUR:'€', GBP:'£', JPY:'JP¥', CAD:'CA$', AUD:'AU$', HKD:'HK$', TWD:'NT$' }
const units = { PIECE:'件', DECK:'块板面', TRUCK:'只桥', WHEEL:'只轮', BEARING:'粒轴承', SHEET:'张', GRIP:'张',
  HARDWARE:'件固定件', BOLT_NUT_PAIR:'套螺栓与螺母', RISER:'片垫片', COMPLETE:'套整板' }
const colorArt = {
  DECK:'420,485,341', TRUCK:'451,451,490', WHEEL:'487,423,337',
  BEARING:'361,486,445', GRIP:'436,433,425', HARDWARE:'477,432,465',
  RISER:'292,486,410', COMPLETE:'341,465,420'
}
const finite = value => typeof value === 'number' && Number.isFinite(value)
const positive = value => finite(value) && value > 0
const format = value => finite(value) ? new Intl.NumberFormat('en-US',{maximumFractionDigits:3,useGrouping:false}).format(value) : ''

export function studioQuoteAmount(quote) {
  const currency = clean(quote?.currency).toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency) || currency === 'XXX') return '金额待核对'
  if (Number.isSafeInteger(quote.amountCents) && quote.amountCents >= 0) {
    return `${currencyCodes[currency] || currency+' '}${(quote.amountCents/100).toFixed(2)}`
  }
  const raw=clean(quote.displayPrice)
  if (!raw || !['RANGE','FROM'].includes(quote.priceKind)) return '暂无价格记录'
  return raw.toUpperCase().includes(currency) ? raw : `${raw}（${currency}）`
}
export function studioPackaging(quote) {
  return Number.isSafeInteger(quote?.packageQuantity) && quote.packageQuantity > 0
    && Object.hasOwn(units,quote.packageUnit) ? `每包 ${quote.packageQuantity} ${units[quote.packageUnit]}` : '包装数量待核对'
}
const quoteHasPackage = q => studioPackaging(q)!=='包装数量待核对'
export function studioSafeUrl(raw) {
  try {
    const url = new URL(raw)
    const host = url.hostname.toLowerCase()
    if (url.protocol!=='https:' || !host.includes('.') || !/[a-z]/i.test(host.split('.').pop() || '')
      || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || /\.(?:local|localhost|internal)$/.test(host)
      || url.username || url.password || url.port) return ''
    const path=decodeURIComponent(url.pathname).toLowerCase()
    if (path.split('/').some(segment=>['cart','checkout','order','buy-now','add-to-cart','purchase'].includes(segment))) return ''
    return url.href
  } catch { return '' }
}
export function studioItemTitle(item) {
  const product=item?.product || item || {}
  const model=clean(product.model), brand=clean(product.brand)
  if (model) return brand && !model.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${model}` : model
  return item?.label ? itemName(item) : studioCategoryLabels[item?.category] || '配件'
}
const fields = {
  DECK:[['widthInch','板宽','in'],['lengthInch','板长','in'],['wheelbaseInch','轴距','in']],
  TRUCK:[['sizeCode','型号'],['axleWidthInch','实际轴宽','in'],['heightMm','桥高','mm'],['construction','结构']],
  WHEEL:[['diameterMm','轮径','mm'],['hardness','硬度'],['widthMm','轮宽','mm'],['contactPatchMm','接地宽','mm'],['shape','轮形']],
  BEARING:[['standard','标准']],
  GRIP:[['widthInch','宽','in'],['lengthInch','长','in']],
  HARDWARE:[['lengthMm','长度','mm'],['headType','头型'],['nutsIncluded','含螺母']],
  RISER:[['heightMm','垫片高','mm']],
  COMPLETE:[['deckWidthInch','板宽','in'],['manufacturerComplete','厂家成品']]
}
function studioValue(value, unit) {
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (typeof value === 'number' && finite(value)) return [format(value),unit].filter(Boolean).join(' ')
  const known=clean(value)
  if (!known || ['UNKNOWN','N/A','UNRESOLVED','NONE'].includes(known.toUpperCase())) return ''
  return specValue(known)
}
export function studioSpecRows(item, includeUnknown=false) {
  const specs=item?.specs || {}
  const category = studioCategory(item?.category || item?.product?.category)
  const rows = (fields[category] || []).map(([key,label,unit]) => {
    const value = key === 'hardness' ? positive(specs.hardnessValue) && ['A','B'].includes(specs.hardnessScale)
      ? format(specs.hardnessValue)+specs.hardnessScale : ''
      : studioValue(specs[key],unit)
    return {key,label,value:value || '待核对',known:!!value}
  })
  if (category==='TRUCK') {
    const from=item?.compatibilityAdvice?.suggestedDeckMinInch ?? specs.deckMinInch
    const to=item?.compatibilityAdvice?.suggestedDeckMaxInch ?? specs.deckMaxInch
    if (positive(from)&&positive(to)&&from<=to) rows.push({key:'suggestedDeck',label:'来源建议板宽',
      value:`${format(from)}–${format(to)} in`,known:true})
  }
  return includeUnknown ? rows : rows.filter(row=>row.known)
}
export function studioVariantSummary(item) {
  const identity=clean(item?.identity?.graphic)
  const rows=studioSpecRows(item).slice(0,4)
  const bits=rows.map(row => row.key==='sizeCode' ? row.label+' '+row.value : row.value)
  if (identity) bits.push(identity)
  return bits.length ? bits.join(' · ') : item?.label ? itemName(item) : '暂无规格'
}
// A public label may include an internal importer suffix (e.g. / size-149-stage-11-standard).
// Use one short choice for the picker, but keep distinguishing values when two sizes coincide.
export function studioChoice(item, variants = []) {
  const compact=part => {
    const rows=studioSpecRows(part).filter(row=>!['suggestedDeck','nutsIncluded','construction','manufacturerComplete'].includes(row.key))
    return rows.slice(0,2).map(row=>row.value.replace(/ in$/, '″')).join(' · ')
  }
  const short=compact(item)
  if (short && !variants.some(other=>other.key!==item.key && compact(other)===short)) return short
  const summary=studioVariantSummary(item)
  if (variants.some(other=>other.key!==item.key && studioVariantSummary(other)===summary)) {
    return summary + ' · 款式 ' + (variants.findIndex(part=>part.key===item.key)+1)
  }
  return summary
}
export function studioPartName(item) {
  if (!item) return ''
  if (!item.product?.model || item.demo) return itemName(item)
  const title=studioItemTitle(item)
  const rows=studioSpecRows(item)
  if (!rows.length) return title
  const size=rows[0].value.replace(/ in$/, '″')
  return title.includes(size) || rows[0].key==='standard' ? title : title + ' · ' + size
}
export function studioImage(product) {
  if (product?.imageLicenseStatus!=='AUTHORIZED') return ''
  const url=studioSafeUrl(typeof product.imageSource==='string'?product.imageSource:product.imageSource?.url)
  return url && /\.(?:png|jpe?g|webp|avif)$/i.test(new URL(url).pathname) ? url : ''
}
export function studioArtColor(category) {
  const [r,g,b]=(colorArt[category] || colorArt.DECK).split(',').map(n=>Math.round(Number(n)/2))
  return { '--part-rgb':`${r} ${g} ${b}` }
}
function quoteBound(quote, item) { return !quote.variantKey || quote.variantKey===item.key }
const checkedDate = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0,10) : ''
function isStoreOrIndex(href) {
  const url=new URL(href)
  return /^(?:\/(?:index(?:\.html?)?|product\.html|catalog|products|shop|collections)?)\/?$/i.test(url.pathname)
    || /^\/collections\/[^/]+\/?$/i.test(url.pathname)
}
function knownMarketplaceProduct(href) {
  const url=new URL(href)
  return (url.hostname==='item.jd.com' && /^\/\d+\.html$/.test(url.pathname))
    || (['item.taobao.com','detail.tmall.com'].includes(url.hostname) && /^\/item\.htm$/.test(url.pathname)
      && /^\d+$/.test(url.searchParams.get('id') || ''))
    || /\/products\/[^/]+\/?$/.test(url.pathname)
}
function buildChannel(kind, label, href, quote, extra={}) {
  return {kind,label,href,domain:href ? new URL(href).hostname.replace(/^www\./,'') : '',
    price:quote ? studioQuoteAmount(quote) : '',
    packaging:quote ? studioPackaging(quote) : '',
    checkedAt:checkedDate(extra.checkedAt || quote?.collectedAt || quote?.collectedDate),
    ...extra}
}
const channelOrder = ['EXACT','PRODUCT','OUT_OF_STOCK','FOREIGN','RECORDED','STORE','SPEC','HISTORICAL']
export function studioChannels(item) {
  if (!item || item.demo) return []
  const result=[]
  const seen=new Map()
  const push = row => {
    // The same URL can be a brand’s specs and a recorded listing; keep the better classified use.
    const key=row.href || `${row.kind}:${row.label}:${row.price}`
    const previous=seen.get(key)
    if (previous===undefined) { seen.set(key,result.length);result.push(row) }
    else if (channelOrder.indexOf(row.kind)<channelOrder.indexOf(result[previous].kind)) result[previous]=row
  }
  const quotes=asArray(item.displayQuotes).filter(q=>q && quoteBound(q,item))
  // Resolve verified metadata first so an older source cannot mask a checked link.
  for (const quote of quotes) {
    const channel=quote.purchaseChannel
    const href=studioSafeUrl(channel?.url)
    if (channel?.status!=='CHECKED' || !href) continue
    const local=channel.market==='CN'
    const exact=quote.variantKey===item.key && channel.targetType==='VARIANT_PAGE' && !isStoreOrIndex(href)
      && quoteHasPackage(quote) && !!clean(channel.variantLabel) && !item.historicalOnly
    const store=channel.targetType==='STORE_PAGE'||isStoreOrIndex(href)
    const matched=clean(channel.variantLabel)
    const note=channel.availability==='OUT_OF_STOCK'?'暂时缺货'
      : !store && !exact && matched ? '选择规格：'+matched : ''
    let kind=local ? (store?'STORE':exact?'EXACT':'PRODUCT') : 'FOREIGN'
    if (local && channel.availability==='OUT_OF_STOCK' && !store) kind='OUT_OF_STOCK'
    let label = ({EXACT:'查看该规格',PRODUCT:'商品页 · 需选规格',STORE:'查看店铺主页',
      OUT_OF_STOCK:'查看缺货记录',FOREIGN:channel.market==='OVERSEAS'?'海外商家':'商家 · 地区未标明'})[kind]
    push(buildChannel(kind,label,href,quote,{
      title: clean(channel.displayName), market:channel.market, variantLabel:matched, note,
      checkedAt: checkedDate(channel.checkedAt), availability: channel.availability,
      // Price freshness and link freshness are independent. Only known current estimates carry inline prices.
      price: (local && (quote.exactPriceEligible===true || quote.referencePriceEligible===true) && quoteHasPackage(quote))
        ? studioQuoteAmount(quote) : '',
      priceKind: quote.exactPriceEligible===true?'已核对价格':'参考价',
      active: kind==='EXACT' || kind==='PRODUCT' && quoteHasPackage(quote)
    }))
  }
  for (const quote of quotes) {
    for (const src of asArray(quote.sources)) {
      const href = studioSafeUrl(src?.url)
      if (!href) continue
      const store = isStoreOrIndex(href)
      const expired = quote.historicalOnly || quote.referenceTemporalStatus==='EXPIRED' || quote.purchaseChannel?.status==='EXPIRED'
      const foreign=quote.market==='OVERSEAS'
      const listing=!store && knownMarketplaceProduct(href)
      // A few original sources explicitly belong to a different SKU; never offer them for the selected one.
      if (quote.key==='TRUCK-001--cn-price') continue
      const kind=expired?'HISTORICAL':foreign?'FOREIGN':store?'STORE':listing?'RECORDED':'SPEC'
      const label = {HISTORICAL:'查看历史来源',FOREIGN:'海外商品资料',
        STORE:'查看品牌或店铺目录',RECORDED:'商品资料 · 需选规格',SPEC:'查看原资料'}[kind]
      const note=expired?'历史价格':''
      push(buildChannel(kind,label,href,quote,{market:quote.market,note,checkedAt:checkedDate(src?.collectedDate || src?.collectedAt || quote.collectedDate || quote.collectedAt),
        price: ['HISTORICAL','FOREIGN','RECORDED'].includes(kind) ? studioQuoteAmount(quote) : '', active:false}))
    }
  }
  for (const source of asArray(item.sources)) {
    const href=studioSafeUrl(source?.url)
    if (href) push(buildChannel('SPEC','查看品牌与规格资料',href,null,{
      title:clean(source.title),checkedAt:checkedDate(source.checkedAt || source.collectedAt || source.collectedDate),
      note:'',active:false
    }))
  }
  return result.sort((a,b)=>channelOrder.indexOf(a.kind)-channelOrder.indexOf(b.kind))
}
export function studioCatalogCards(rows) {
  return asArray(rows).filter(row=>row && catalogKey(row.key) && studioCategory(row.category)).map(row=>{
    const {variants,displayQuotes,...product}=row
    const valid=asArray(variants).filter(v=>v&&catalogKey(v.key)&&v.productKey===product.key&&v.active!==false&&!v.historicalOnly)
    return { product, variants:valid.map(v=>({...v,category:product.category,product,
      displayQuotes:asArray(displayQuotes).filter(q=>q&&quoteBound(q,v)),
      sources:[...asArray(v.sources),...asArray(product.sources)]})) }
  })
}
export function studioDemoCards(items, category='') {
  const families=new Map()
  for (const item of asArray(items)) {
    if (!item || !studioCategory(item.category) || (category&&item.category!==category)||!catalogKey(item.key)) continue
    const family=studioKey(item.productKey)||item.key
    const existing=families.get(family)
    const product=existing?.product || {key:family,category:item.category,brand:'',
      model:clean(item.product?.model)||itemName(item).split(' · ')[0],demo:true}
    const variant={...item,product,productKey:family,demo:true,displayQuotes:[],sources:asArray(item.sources)}
    if (existing) {
      if (!existing.variants.some(row=>row.key===item.key)) existing.variants.push(variant)
    } else families.set(family,{product,variants:[variant]})
  }
  return Array.from(families.values())
}
