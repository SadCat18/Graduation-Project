export const categories = Object.freeze(['DECK', 'TRUCK', 'WHEEL', 'BEARING', 'GRIP', 'HARDWARE', 'RISER'])
export const requiredCategories = categories.slice(0, 6)
export const studioLabels = Object.freeze({
  DECK:'板面', TRUCK:'桥', WHEEL:'轮子', BEARING:'轴承', GRIP:'砂纸', HARDWARE:'桥钉', RISER:'垫片'
})
export const variantKeyValid = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(value)

const deckSource = 'https://powell-peralta.com/powell-peralta-spencer-semien-dreads-flight-skateboard-deck-8-25-x-31-95-shape-243-k26'
const bridgeBrand = 'https://independenttrucks.com/trucks#size-chart'
const bridgeSeller = 'https://nhsskatedirect.com/products/stage-11-polished-standard-skateboard-trucks-independent'
const source = (url, title) => ({url,title, type:'SPECIFICATION'})
const item = (category,key,label,specs,sources = []) => ({category,key,productKey:key.split('--')[0],label,specs,sources,displayQuotes:[],referenceOnly:true})
const bridge=(size, width)=>item('TRUCK', `TRUCK-001--size-${size}-stage-11-standard`, `Independent Stage 11 · ${size}`,
  {sizeCode:String(size),axleWidthInch:width,heightMm:55}, [source(bridgeBrand,'Independent 轴宽图表'),source(bridgeSeller,'NHS 配置指南')])
const wheel=size=>item('WHEEL',`WHEEL-001--diameter-${size}-hardness-99a-shape-formula-four-classic`, `Spitfire Formula Four Classic · ${size} mm`,
  {diameterMm:size,widthMm:size===52?32:33.5,contactPatchMm:size===52?15.5:16.5,hardnessValue:99,hardnessScale:'A'}, [source('https://www.spitfirewheels.com/formulafour/','Spitfire Formula Four 规格资料')])
export const studyParts=Object.freeze({
  DECK:[item('DECK','DECK-001--width-8-25-length-31-95-wheelbase-14-25','街式双翘 · 8.25″', {widthInch:8.25,lengthInch:31.95,wheelbaseInch:14.25, noseInch:6.88, tailInch:6.63}, [source(deckSource,'Powell Peralta 243 K26 规格')])],
  TRUCK:[bridge(144,8.25),bridge(149,8.50)],
  WHEEL:[wheel(52),wheel(54)],
  BEARING:[item('BEARING','BRG-001--8-pack','Bones REDS · 8 件',{}, [source('https://bonesbearings.com/bonesr-redsr-skateboard-bearings-8-pack','Bones REDS 规格')])],
  GRIP:[item('GRIP','GRIP-001--sheet-9-0x33-0','MOB Grip · 9″ × 33″',{widthInch:9,lengthInch:33}, [source('https://nhsskatedirect.com/products/9in-x-33in-sheet-mob-skateboard-grip-tape','MOB 砂纸规格')])],
  HARDWARE:[item('HARDWARE','HW-002--length-25-4mm-phillips','Independent 十字桥钉 · 1″',{lengthMm:25.4}, [source('https://nhsskatedirect.com/products/genuine-parts-1-in-phillips-hardware-black-pk-8-independent','Independent 桥钉规格')])],
  RISER:[]
})
export function demoSelection() { return Object.fromEntries(requiredCategories.map(c => [c,studyParts[c][0]])) }
