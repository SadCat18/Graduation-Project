import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { demoSelection, studyParts } from './studioDemo'
import { packageSelection,readBuild,recipePath,variantItem } from './studioRecipe'
import { useBoardStudio } from './useBoardStudio'
import { chooseBrowsePart,hasBrowseDraft } from './studioBrowseSession'

const mock=vi.hoisted(()=>({
  router:{push:vi.fn()}, route:{query:{},fullPath:'/board-studio'},
  recommend:vi.fn(), api:{evaluate:vi.fn(),save:vi.fn(),variant:vi.fn(),plan:vi.fn()},
  auth:{token:'',role:''}
}))
vi.mock('vue-router',()=>({useRoute:()=>mock.route,useRouter:()=>mock.router}))
vi.mock('../api/board',()=>({boardApi:mock.api}))
vi.mock('../api/studio',()=>({studioApi:{recommend:mock.recommend}}))
vi.mock('../utils/auth',()=>({getToken:()=>mock.auth.token,getRole:()=>mock.auth.role,getAuthChangedEventName:()=> 'auth-changed-test'}))

describe('studio assembly, sharing and save',()=>{
  let w, studio
  const flush=async()=>{await vi.advanceTimersByTimeAsync(270);await flushPromises()}
  function mountStudio(){w=mount({setup(){studio=useBoardStudio();return()=>null}});return studio}
  beforeEach(()=>{
    vi.useFakeTimers();mock.route=reactive({query:{},fullPath:'/board-studio'})
    mock.auth.token='';mock.auth.role='';sessionStorage.clear()
    mock.api.evaluate.mockResolvedValue({calculationVersion:'a'.repeat(64),validationState:'INSUFFICIENT_DATA',totalCents:null})
    mock.api.save.mockResolvedValue({key:'my-secret-snapshot'})
    mock.api.variant.mockImplementation(key=>{
      const item=Object.values(studyParts).flat().find(p=>p.key===key)
      return item ? Promise.resolve({variant:{...item,active:true},product:{category:item.category,key:item.productKey,active:true}})
        : Promise.reject({status:404})
    })
  })
  afterEach(()=>{w?.unmount();vi.useRealTimers();vi.clearAllMocks()})
  it('undo and reset preserve lock intentions; a single part swap changes only that slot, without resetting the camera',()=>{
    const s=mountStudio()
    const deck=s.selection.value.DECK; s.setView('exploded'); s.toggleLock('TRUCK')
    expect(s.setPart('TRUCK',studyParts.TRUCK[1])).toBe(false)
    s.toggleLock('TRUCK'); expect(s.setPart('TRUCK',studyParts.TRUCK[1])).toBe(true)
    expect(s.selection.value.DECK).toBe(deck)
    expect(s.selection.value.TRUCK.key).toBe(studyParts.TRUCK[1].key)
    expect(s.view.value).toBe('exploded')
    s.undo();expect(s.selection.value.TRUCK.key).toBe(studyParts.TRUCK[0].key)
    s.startBlank();expect(Object.keys(s.selection.value)).toHaveLength(0)
    s.reset();expect(s.status.value).toBe('demo')
  })
  it('edits the demo directly and can undo the first replacement without saving',async()=>{
    const s=mountStudio()
    expect(s.status.value).toBe('demo')
    s.setPart('TRUCK',studyParts.TRUCK[1])
    expect(s.status.value).toBe('editing')
    await flush()
    expect(s.selection.value.TRUCK.key).toBe(studyParts.TRUCK[1].key)
    s.undo()
    expect(s.status.value).toBe('demo')
    expect(s.selection.value.TRUCK.key).toBe(studyParts.TRUCK[0].key)
    expect(mock.api.save).not.toHaveBeenCalled()
  })
  it('ignores preferences as dimensions, keeps official prices unknown, saves only a server-calculated snapshot',async()=>{
    mock.auth.token='viewer';mock.auth.role='USER'
    const s=mountStudio();s.startDemo();await flush()
    const req=mock.api.evaluate.mock.calls.at(-1)[0]
    expect(req.demand).toMatchObject({pricingPolicy:'KNOWN_PACKAGES',budgetCents:null})
    expect(req.selection.items).toHaveLength(6)
    expect(s.evaluation.value.totalCents).toBeNull()
    s.buildName.value='私密标题'
    await s.save(); await s.save()
    expect(mock.api.save).toHaveBeenCalledTimes(1)
    expect(mock.api.save.mock.calls[0][0]).toMatchObject({name:'私密标题',expectedCalculationVersion:'a'.repeat(64)})
    expect(s.share()).not.toContain('私密')
    expect(s.share()).not.toContain('my-secret-snapshot')
    expect(decodeURI(s.share())).toContain('t=TRUCK-001')
  })
  it('guest saves a draft only for deliberate login return and does not auto-submit',async()=>{
    const s=mountStudio();s.startDemo();await s.save()
    expect(mock.router.push).toHaveBeenCalledWith({path:'/login',query:{returnTo:'/board-studio'}})
    expect(mock.api.save).not.toHaveBeenCalled()
    w.unmount();mock.auth.token='viewer';mock.auth.role='USER'
    const restored=mountStudio();await flushPromises()
    expect(restored.status.value).toBe('editing')
    expect(restored.selection.value.TRUCK.key).toBe(studyParts.TRUCK[0].key)
    expect(mock.api.save).not.toHaveBeenCalled()
  })
  it('ignores a late evaluation after a part is changed',async()=>{
    const s=mountStudio()
    let first;mock.api.evaluate.mockImplementationOnce(()=>new Promise(r=>{first=r}))
    s.startDemo();await flush()
    expect(s.evaluationLoading.value).toBe(true)
    s.setPart('TRUCK',studyParts.TRUCK[1]);await flush()
    first({calculationVersion:'z'.repeat(64)});await flushPromises()
    expect(s.evaluation.value.calculationVersion).toBe('a'.repeat(64))
  })
  it('guided alternatives cannot replace a newly locked component or insert an unresolved variant',async()=>{
    const s=mountStudio();s.startDemo();s.toggleLock('TRUCK')
    mock.recommend.mockResolvedValue({state:'OK',alternatives:[{selection:{TRUCK:studyParts.TRUCK[1].key}}]})
    await s.requestGuide({purpose:'ACTION',surface:'ROUGH',budgetCents:52000})
    expect(mock.recommend).toHaveBeenCalledWith({purpose:'ACTION',surface:'ROUGH',budgetCents:52000,lockedSelection:{TRUCK:studyParts.TRUCK[0].key}})
    expect(await s.applyGuide(s.guidedResults.value[0])).toBe(false)
    expect(await s.applyGuide({selection:{TRUCK:studyParts.TRUCK[0].key,WHEEL:'missing'}})).toBe(false)
    expect(s.selection.value.TRUCK.key).toBe(studyParts.TRUCK[0].key)
    expect(await s.applyGuide({selection:{TRUCK:studyParts.TRUCK[0].key,WHEEL:studyParts.WHEEL[1].key}})).toBe(true)
  })
  it('private snapshot reopening never overwrites historical selection or publishes a private key',async()=>{
    mock.auth.token='viewer';mock.auth.role='USER'
    mock.route.query={plan:'my-secret-snapshot'}
    mock.api.plan.mockResolvedValue({snapshot:{name:'原方案',selection:packageSelection(demoSelection()),demand:{studioSurface:'ROUGH'}}})
    const s=mountStudio();await flushPromises()
    expect(s.buildName.value).toBe('原方案')
    expect(s.demand.value.surface).toBe('ROUGH')
    expect(s.share()).not.toContain('my-secret-snapshot')
    expect(mock.api.save).not.toHaveBeenCalled()
  })
  it('returns from the standalone catalog without losing other choices, locks or camera',async()=>{
    const first=mountStudio();first.startDemo();first.toggleLock('DECK');first.setView('side')
    await flushPromises()
    first.beginBrowse()
    expect(hasBrowseDraft()).toBe(true)
    expect(chooseBrowsePart(studyParts.DECK[0])).toBe(false)
    expect(chooseBrowsePart(studyParts.TRUCK[1])).toBe(true)
    w.unmount()
    mock.route.query={browse:'return'}
    const returned=mountStudio();await flushPromises()
    expect(returned.selection.value.TRUCK.key).toBe(studyParts.TRUCK[1].key)
    expect(returned.selection.value.WHEEL.key).toBe(studyParts.WHEEL[0].key)
    expect(returned.lockedCategories.value.has('DECK')).toBe(true)
    expect(returned.view.value).toBe('side')
    returned.undo()
    expect(returned.selection.value.TRUCK.key).toBe(studyParts.TRUCK[0].key)
  })
  it('updates official demo metadata only for unchanged items',async()=>{
    const first=mountStudio()
    let complete
    const late=mock.api.variant.getMockImplementation()
    mock.api.variant.mockImplementation(key=>key===studyParts.TRUCK[0].key?new Promise(r=>{complete=r}):late(key))
    first.startDemo()
    first.setPart('TRUCK',studyParts.TRUCK[1])
    complete({variant:{key:studyParts.TRUCK[0].key},product:{category:'TRUCK'},displayQuotes:[{key:'old-quote'}]})
    await flushPromises()
    expect(first.selection.value.TRUCK.key).toBe(studyParts.TRUCK[1].key)
    expect(first.selection.value.DECK.referenceOnly).toBe(false)
  })
  it('validates categories in shared variant records and parses only stable URL parameters',()=>{
    expect(readBuild({d:'valid-key',t:['a','b'],w:'http://evil.example',extra:'x'})).toEqual({DECK:'valid-key'})
    expect(recipePath({DECK:{key:'deck-test',label:'不可公开'},TRUCK:{key:'bad/evil'}})).toBe('/board-studio?d=deck-test')
    expect(variantItem({variant:{key:'variant-a'},product:{category:'WHEEL'}},'TRUCK')).toBeNull()
  })
})
