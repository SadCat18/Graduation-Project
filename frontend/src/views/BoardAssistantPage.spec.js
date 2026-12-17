import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BoardAssistantPage from './BoardAssistantPage.vue'
import BoardDemandForm from '../components/board/BoardDemandForm.vue'
import { storeContinuation } from '../board/state'
const {api,router}=vi.hoisted(()=>({api:{recommend:vi.fn(),evaluate:vi.fn(),save:vi.fn(),replacements:vi.fn(),compare:vi.fn()},router:{push:vi.fn()}}))
vi.mock('../api/board',()=>({boardApi:api}))
vi.mock('vue-router',()=>({useRouter:()=>router,onBeforeRouteLeave:guard=>{router.leaveGuard=guard}}))
const demand={budgetCents:10000,purpose:'ACTION',preference:'VALUE',recommendationType:'BOTH'}
const evaluation={kind:'ASSEMBLY',demand,selection:{kind:'ASSEMBLY',templateKey:'TEST',items:[{category:'WHEEL',variantKey:'TEST-W1'}]},items:[{category:'WHEEL',label:'TEST轮',variantKey:'TEST-W1',requiredQuantity:4,packageQuantity:4,packageCount:1}],totalCents:1000,calculationVersion:'new',validationState:'VERIFIED',checks:[],missing:[]}
const response={complete:{state:'DATA_INSUFFICIENT',plans:[]},assembly:{state:'READY',plans:[evaluation]}}
let wrapper
const button=text=>wrapper.findAll('button').find(b=>b.text()===text)
async function openPlan(){wrapper.findComponent(BoardDemandForm).vm.$emit('submit',demand);await flushPromises();await button('配件组装（1）').trigger('click');await button('查看方案 1').trigger('click')}
describe('SYNTHETIC frontend assistant state (not real catalog acceptance)',()=>{
  beforeEach(()=>{vi.resetAllMocks();localStorage.clear();sessionStorage.clear();sessionStorage.setItem('skate-board-search-notice-v1','accepted');api.recommend.mockResolvedValue(response);api.evaluate.mockResolvedValue(evaluation);wrapper=mount(BoardAssistantPage,{global:{stubs:{RouterLink:RouterLinkStub}}})})
  afterEach(()=>wrapper.unmount())
  it('retains each category no-result explanation and requires login for save',async()=>{
    wrapper.findComponent(BoardDemandForm).vm.$emit('submit',demand);await flushPromises()
    expect(wrapper.text()).toContain('资料不足不能视为预算不足')
    await button('配件组装（1）').trigger('click');await button('查看方案 1').trigger('click');await wrapper.find('form.board-item').trigger('submit');await flushPromises()
    expect(router.push).toHaveBeenCalledWith({path:'/login',query:{returnTo:'/board-assistant'}});expect(api.save).not.toHaveBeenCalled()
  })
  it('restores login context, recalculates without old token and never automatically saves',async()=>{
    wrapper.unmount();storeContinuation({demand,selection:evaluation.selection,name:'历史上下文',note:'备注',expectedCalculationVersion:'stale'})
    localStorage.setItem('skate_token','user');localStorage.setItem('skate_role','USER');wrapper=mount(BoardAssistantPage,{global:{stubs:{RouterLink:RouterLinkStub}}});await flushPromises()
    expect(api.evaluate).toHaveBeenCalledWith({demand,selection:evaluation.selection});expect(api.save).not.toHaveBeenCalled();expect(wrapper.text()).toContain('尚未保存')
    await wrapper.find('form.board-item').trigger('submit');await flushPromises();api.save.mockResolvedValue({key:'saved',snapshotState:'VERIFIED'});await button('确认保存当前结果').trigger('click');await flushPromises();expect(api.save.mock.calls[0][0].expectedCalculationVersion).toBe('new')
  })
  it('price conflict displays fresh result and requires prepare/confirm again',async()=>{
    localStorage.setItem('skate_token','user');localStorage.setItem('skate_role','USER');await openPlan();await wrapper.find('form.board-item').trigger('submit');await flushPromises()
    api.save.mockRejectedValue({errorCode:'PRICE_CHANGED',data:{evaluation:{...evaluation,totalCents:2000,calculationVersion:'changed'}}});await button('确认保存当前结果').trigger('click');await flushPromises()
    expect(wrapper.text()).toContain('¥20.00');expect(wrapper.text()).toContain('重新确认');expect(button('确认保存当前结果')).toBeUndefined();expect(wrapper.text()).not.toContain('已保存方案')
  })
  it('a response arriving after return cannot repopulate detail',async()=>{
    await openPlan();let finish;api.replacements.mockImplementation(()=>new Promise(resolve=>{finish=resolve}))
    await button('替换轮子').trigger('click');await button('返回推荐结果').trigger('click');finish({total:1,list:[evaluation]});await flushPromises();expect(wrapper.find('[data-testid="selected-plan"]').exists()).toBe(false);expect(wrapper.text()).not.toContain('检查替换')
  })
  it('linked adjustment is only evaluated after explicit confirmation',async()=>{
    localStorage.setItem('skate_token','user');localStorage.setItem('skate_role','USER')
    await openPlan();const suggestion={...evaluation.selection,items:[{category:'WHEEL',variantKey:'SYN-V-WHEEL-ALT'},{category:'RISER',variantKey:'SYN-V-RISER'}]}
    const linked={...evaluation,calculationVersion:'CANDIDATE-OLD',selection:{...evaluation.selection,items:[{category:'WHEEL',variantKey:'SYN-V-WHEEL-ALT'}]},requiresConfirmation:true,proposedAdjustments:[{reasonCode:'ADJUSTMENT_REQUIRED',selection:suggestion}]}
    const fresh={...evaluation,selection:suggestion,calculationVersion:'LINKED-FRESH',requiresConfirmation:false}
    // This contract double rejects an old selection token; unconditional 200 would hide T07-R1.
    api.evaluate.mockImplementation(async payload=>{
      expect(payload.selection).toEqual(suggestion)
      if(payload.expectedCalculationVersion && payload.expectedCalculationVersion !== 'LINKED-FRESH') throw {errorCode:'PRICE_CHANGED',data:{evaluation:fresh}}
      return fresh
    })
    api.save.mockImplementation(async payload=>{expect(payload.selection).toEqual(suggestion);expect(payload.expectedCalculationVersion).toBe('LINKED-FRESH');return {key:'saved',snapshotState:'VERIFIED'}})
    api.replacements.mockResolvedValue({total:1,list:[linked]});await button('替换轮子').trigger('click');await flushPromises();await button('检查替换 1').trigger('click')
    expect(api.evaluate).not.toHaveBeenCalled();expect(wrapper.text()).toContain('垫片规格已变更');expect(wrapper.text()).not.toContain('SYN-V-RISER');await button('确认建议 1 并重算').trigger('click');await flushPromises()
    expect(api.evaluate.mock.calls[0][0].selection.items).toHaveLength(2);expect(api.evaluate.mock.calls[0][0]).not.toHaveProperty('expectedCalculationVersion');expect(wrapper.text()).not.toContain('价格已变化')
    await wrapper.find('form.board-item').trigger('submit');await flushPromises();expect(api.evaluate.mock.calls[1][0].expectedCalculationVersion).toBe('LINKED-FRESH');await button('确认保存当前结果').trigger('click');await flushPromises();expect(api.save).toHaveBeenCalledTimes(1)
  })
  it('single-item replacement still checks its candidate version and shows price conflict',async()=>{
    await openPlan();const single={...evaluation,calculationVersion:'SINGLE-CANDIDATE',selection:{...evaluation.selection,items:[{category:'WHEEL',variantKey:'SYN-V-WHEEL-ALT'}]}}
    api.replacements.mockResolvedValue({total:1,list:[single]});api.evaluate.mockRejectedValue({errorCode:'PRICE_CHANGED',data:{evaluation:{...single,calculationVersion:'SINGLE-NEW'}}})
    await button('替换轮子').trigger('click');await flushPromises();await button('检查替换 1').trigger('click');await button('确认单项替换并重算').trigger('click');await flushPromises();expect(api.evaluate.mock.calls[0][0].expectedCalculationVersion).toBe('SINGLE-CANDIDATE');expect(wrapper.text()).toContain('价格已变化');expect(api.save).not.toHaveBeenCalled()
  })
  it('incomplete continuation remains a visibly priced-null draft',async()=>{
    wrapper.unmount();storeContinuation({demand,selection:evaluation.selection,name:'合成资料不足草稿'})
    api.evaluate.mockResolvedValue({...evaluation,totalCents:null,knownSubtotalCents:500,validationState:'INSUFFICIENT_DATA',missing:['WHEEL:VALID_QUOTE_REQUIRED']})
    localStorage.setItem('skate_token','user');localStorage.setItem('skate_role','USER');wrapper=mount(BoardAssistantPage,{global:{stubs:{RouterLink:RouterLinkStub}}});await flushPromises()
    expect(wrapper.text()).toContain('已知小计 ¥5.00');expect(wrapper.text()).toContain('仅保存为草稿');expect(wrapper.text()).toContain('缺少有效')
  })
  it('clears a successful comparison before retry and keeps it cleared on failure',async()=>{
    wrapper.findComponent(BoardDemandForm).vm.$emit('submit',demand);await flushPromises();await button('配件组装（1）').trigger('click');await button('加入对比').trigger('click')
    api.compare.mockResolvedValue({evaluations:[evaluation]});await button('重新计算并对比').trigger('click');await flushPromises();expect(wrapper.find('table').exists()).toBe(true)
    api.compare.mockRejectedValue(new Error('比较失败'));await button('重新计算并对比').trigger('click');expect(wrapper.find('table').exists()).toBe(false);await flushPromises();expect(wrapper.find('table').exists()).toBe(false);expect(wrapper.text()).toContain('比较失败')
  })
  it('removing a selected plan discards the comparison in flight',async()=>{
    wrapper.findComponent(BoardDemandForm).vm.$emit('submit',demand);await flushPromises();await button('配件组装（1）').trigger('click');await button('加入对比').trigger('click');let finish
    api.compare.mockImplementation(()=>new Promise(resolve=>{finish=resolve}));await button('重新计算并对比').trigger('click');await button('移除 1').trigger('click');finish({evaluations:[evaluation]});await flushPromises();expect(wrapper.find('table').exists()).toBe(false)
  })
  it('locks local return, route leave and repeated submission until save result arrives',async()=>{
    localStorage.setItem('skate_token','user');localStorage.setItem('skate_role','USER');await openPlan();await wrapper.find('form.board-item').trigger('submit');await flushPromises();let finish
    api.save.mockImplementation(()=>new Promise(resolve=>{finish=resolve}));await button('确认保存当前结果').trigger('click');expect(button('返回推荐结果').attributes('disabled')).toBeDefined();await button('返回推荐结果').trigger('click');await wrapper.find('form.board-item').trigger('submit');expect(api.save).toHaveBeenCalledTimes(1);expect(router.leaveGuard()).toBe(false)
    const leaving=new Event('beforeunload',{cancelable:true});window.dispatchEvent(leaving);expect(leaving.defaultPrevented).toBe(true)
    finish({key:'SAVED',snapshotState:'VERIFIED'});await flushPromises();expect(wrapper.text()).toContain('已保存方案');expect(wrapper.findAllComponents(RouterLinkStub).find(link=>link.text()==='前往我的方案')?.props('to')).toBe('/profile/board-plans');expect(wrapper.find('[data-testid="selected-plan"]').exists()).toBe(true);expect(router.leaveGuard()).toBe(true)
  })
  it('uncertain write outcome blocks retry and persists across remount',async()=>{
    localStorage.setItem('skate_token','user');localStorage.setItem('skate_role','USER');await openPlan();await wrapper.find('form.board-item').trigger('submit');await flushPromises();api.save.mockRejectedValue(new Error('timeout'));await button('确认保存当前结果').trigger('click');await flushPromises();expect(wrapper.text()).toContain('本次保存结果未知');expect(wrapper.text()).not.toContain('timeout');await wrapper.find('form.board-item').trigger('submit');expect(api.save).toHaveBeenCalledTimes(1)
    wrapper.unmount();wrapper=mount(BoardAssistantPage,{global:{stubs:{RouterLink:RouterLinkStub}}});await flushPromises();expect(wrapper.text()).toContain('本次保存结果未知');expect(button('保存方案').attributes('disabled')).toBeDefined();await button('我已核对记录，结束本次未知操作').trigger('click');expect(wrapper.find('[data-testid="selected-plan"]').exists()).toBe(false);expect(api.save).toHaveBeenCalledTimes(1)
  })
  it('invalidates ¥600 after editing to ¥50 even after prepare', async () => {
    localStorage.setItem('skate_token','user')
    localStorage.setItem('skate_role','USER')
    const priced = { ...evaluation, kind:'COMPLETE', totalCents:58000, priceComplete:true,
      validationState:'MANUFACTURER_COMPLETE', budgetDeltaCents:2000, demand:{...demand, budgetCents:60000} }
    api.recommend.mockResolvedValue({complete:{state:'READY', plans:[priced]}})
    api.evaluate.mockResolvedValue(priced)
    await wrapper.get('input[inputmode=decimal]').setValue('600')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await button('查看方案 1').trigger('click')
    await wrapper.get('form.board-item').trigger('submit')
    await flushPromises()
    expect(button('确认保存当前结果')).toBeTruthy()
    await wrapper.get('input[inputmode=decimal]').setValue('50')
    expect(wrapper.text()).toContain('上次结果已失效')
    expect(wrapper.text()).not.toContain('预算剩余')
    expect(button('确认保存当前结果')).toBeUndefined()
    expect(button('查看方案 1')).toBeUndefined()
    expect(api.save).not.toHaveBeenCalled()
  })
  it('drops late recommendations on preference edits and late recalculations on optional edits', async () => {
    let finish
    api.recommend.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    wrapper.findComponent(BoardDemandForm).vm.$emit('submit', demand)
    await wrapper.findAll('select')[1].setValue('VALUE')
    finish(response)
    await flushPromises()
    expect(button('配件组装（1）')).toBeUndefined()
    localStorage.setItem('skate_token','user')
    localStorage.setItem('skate_role','USER')
    await openPlan()
    api.evaluate.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await wrapper.get('form.board-item').trigger('submit')
    await wrapper.findAll('input[inputmode=decimal]')[1].setValue('42')
    finish(evaluation)
    await flushPromises()
    expect(button('确认保存当前结果')).toBeUndefined()
    expect(wrapper.find('[data-testid=selected-plan]').exists()).toBe(false)
    expect(api.save).not.toHaveBeenCalled()
  })
  it('orders full quotes by price for VALUE without promoting partial quotes',async()=>{
    const complete = { ...evaluation, kind:'COMPLETE', priceComplete:true, validationState:'MANUFACTURER_COMPLETE' }
    const plans = [58000,32300,null].map((totalCents,i)=>({...complete,totalCents,knownSubtotalCents:100,selection:{kind:'COMPLETE',variantKey:String(i)}}))
    api.recommend.mockResolvedValue({complete:{state:'READY',plans}})
    wrapper.findComponent(BoardDemandForm).vm.$emit('submit',{...demand,budgetCents:60000})
    await flushPromises()
    expect(wrapper.get('[data-band=exact]').findAll('article.board-result-card')[0].text()).toContain('¥323.00')
    expect(wrapper.get('[data-band=pending]').text()).toContain('完整总价未知')
    expect(wrapper.get('.gear-headline').text()).toContain('2 套完整报价')
    expect(plans.map(p=>p.totalCents)).toEqual([58000,32300,null])
  })
  it('does not present missing quotes as zero and keeps incompatible plans visibly marked',async()=>{
    const plan = { ...evaluation, kind:'COMPLETE', totalCents:null, priceComplete:false, knownSubtotalCents:0,
      validationState:'INSUFFICIENT_DATA', selection:{kind:'COMPLETE',variantKey:'UNKNOWN'},
      items:[{category:'COMPLETE',label:'试验整板',lineTotalCents:null}] }
    const incompatible = {...plan, validationState:'INCOMPATIBLE', selection:{kind:'COMPLETE',variantKey:'BAD'}}
    api.recommend.mockResolvedValue({complete:{state:'READY',plans:[plan,incompatible]}})
    wrapper.findComponent(BoardDemandForm).vm.$emit('submit',{...demand,budgetCents:60000})
    await flushPromises()
    const pending = wrapper.get('[data-band=pending] article')
    expect(pending.text()).toContain('暂无可核报价')
    expect(pending.text()).not.toContain('¥0.00')
    expect(pending.text()).not.toContain('预算剩余')
    expect(wrapper.get('[data-band=incompatible] article').text()).toContain('明确不兼容')
  })
  it('lets an authenticated administrator use the same explicit member save flow',async()=>{
    localStorage.setItem('skate_token','admin');localStorage.setItem('skate_role','ADMIN')
    api.save.mockResolvedValue({key:'OWN-SNAPSHOT',snapshotState:'VERIFIED'})
    await openPlan()
    await wrapper.get('form.board-item').trigger('submit')
    await flushPromises()
    expect(api.save).not.toHaveBeenCalled()
    await button('确认保存当前结果').trigger('click')
    await flushPromises()
    expect(api.save).toHaveBeenCalledTimes(1)
    expect(router.push).not.toHaveBeenCalled()
  })
  it('replaces eight choices with one focused review showing old, new and missing prices', async () => {
    await openPlan()
    const pending = {...evaluation, totalCents:null, knownSubtotalCents:999, missing:['WHEEL:VALID_QUOTE_REQUIRED'],
      selection:{...evaluation.selection, items:[{category:'WHEEL',variantKey:'new'}]},
      items:[{category:'WHEEL',variantKey:'new',label:'另一款轮子'}]}
    api.replacements.mockResolvedValue({total:8,list:Array.from({length:8},(_,i)=>({...pending,selection:{...pending.selection,templateKey:String(i)}}))})
    await button('替换轮子').trigger('click')
    await flushPromises()
    await button('检查替换 1').trigger('click')
    const dialog = wrapper.get('dialog')
    expect(dialog.text()).toContain('原 · TEST轮')
    expect(dialog.text()).toContain('新 · 另一款轮子')
    expect(dialog.text()).toContain('无法比较整套差价')
    expect(dialog.findAll('article.gear-candidate')).toHaveLength(0)
    expect(api.evaluate).not.toHaveBeenCalled()
  })
})
