import { mount,flushPromises } from '@vue/test-utils'
import { describe,it,expect,vi,beforeEach } from 'vitest'
import StudioPartsPicker from './StudioPartsPicker.vue'
import { boardApi } from '../../api/board'

vi.mock('../../api/board',()=>({boardApi:{catalog:vi.fn()}}))

function family(category,key='family') {
  return { key,brand:'Fixture',model:category+' Testing',category,displayQuotes:[],
    variants:[ {key:key+'-1',productKey:key,label:'Option 1',specs:{}},
      {key:key+'-2',productKey:key,label:'Option 2',specs:{}} ]}
}
beforeEach(()=>vi.resetAllMocks())
describe('part catalogue and picker',()=>{
  it('uses server pagination and emits only the chosen exact variant',async()=>{
    boardApi.catalog.mockResolvedValueOnce({total:9,list:[family('TRUCK')]}).mockResolvedValueOnce({total:9,list:[family('TRUCK','later')]})
    const wrapper=mount(StudioPartsPicker,{props:{category:'TRUCK'}})
    await flushPromises()
    expect(boardApi.catalog).toHaveBeenLastCalledWith({category:'TRUCK',page:1,size:8})
    await wrapper.get('select[aria-label]').setValue('family-2')
    await wrapper.get('.studio-part-pick').trigger('click')
    expect(wrapper.emitted('pick')[0][0]).toMatchObject({category:'TRUCK',key:'family-2',productKey:'family'})
    await wrapper.get('.studio-catalog-paging button:last-child').trigger('click')
    await flushPromises()
    expect(boardApi.catalog).toHaveBeenLastCalledWith({category:'TRUCK',page:2,size:8})
    expect(wrapper.text()).toContain('2 / 2')
    wrapper.unmount()
  })
  it('adds keyword, brand and server dimension without leaking old filters',async()=>{
    boardApi.catalog.mockResolvedValue({total:0,list:[]})
    const wrapper=mount(StudioPartsPicker,{props:{category:'WHEEL'}})
    await flushPromises()
    await wrapper.get('[aria-label="品牌、型号或规格名称"]').setValue(' Spitfire ')
    await wrapper.get('input[placeholder="如 Independent"]').setValue('Spitfire')
    await wrapper.get('input[placeholder="54"]').setValue('54')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(boardApi.catalog).toHaveBeenLastCalledWith({category:'WHEEL',keyword:'Spitfire',brand:'Spitfire',dimension:'diameterMm',measure:'54',page:1,size:8})
    await wrapper.setProps({category:'TRUCK'})
    await flushPromises()
    expect(boardApi.catalog).toHaveBeenLastCalledWith({category:'TRUCK',keyword:'Spitfire',brand:'Spitfire',page:1,size:8})
    wrapper.unmount()
  })
  it('does not replace a new category with an earlier network response',async()=>{
    let finish
    boardApi.catalog.mockReturnValueOnce(new Promise(resolve=>{finish=resolve}))
      .mockResolvedValueOnce({total:1,list:[family('WHEEL','wheel')]})
    const wrapper=mount(StudioPartsPicker,{props:{category:'DECK'}})
    await wrapper.setProps({category:'WHEEL'})
    await flushPromises()
    finish({total:1,list:[family('DECK','deck')]})
    await flushPromises()
    expect(wrapper.text()).toContain('Fixture WHEEL')
    expect(wrapper.text()).not.toContain('Fixture DECK')
    wrapper.unmount()
  })
  it('a locked slot still permits browsing, filtering and comparing', async()=>{
    boardApi.catalog.mockResolvedValue({total:1,list:[family('TRUCK')]})
    const wrapper=mount(StudioPartsPicker,{props:{category:'TRUCK',locked:true}})
    await flushPromises()
    await wrapper.get('select[aria-label]').setValue('family-2')
    expect(wrapper.get('.studio-part-pick').attributes()).toHaveProperty('disabled')
    await wrapper.get('.studio-part-compare').trigger('click')
    expect(wrapper.emitted('compare')[0][0]).toMatchObject({key:'family-2'})
    await wrapper.get('input[type="search"]').setValue('search')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(boardApi.catalog).toHaveBeenLastCalledWith({category:'TRUCK',page:1,size:8,keyword:'search'})
    wrapper.unmount()
  })
  it('genuine empty catalog offers only labeled structure demonstrations, never search results',async()=>{
    boardApi.catalog.mockResolvedValue({total:0,list:[]})
    const demo={key:'demo-1',label:'练习示意',category:'DECK',specs:{}}
    const wrapper=mount(StudioPartsPicker,{props:{category:'DECK',demoCandidates:[demo],compact:true}})
    await flushPromises()
    expect(wrapper.text()).toContain('不是商品')
    expect(wrapper.find('h2').exists()).toBe(false)
    await wrapper.get('.studio-part-pick').trigger('click')
    expect(wrapper.emitted('pick')[0][0]).toMatchObject({demo:true,displayQuotes:[]})
    await wrapper.get('input[type="search"]').setValue('unavailable')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('没有匹配的配件')
    expect(wrapper.text()).not.toContain('练习示意')
    wrapper.unmount()
  })
})
