import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ActivityPublishPage from './ActivityPublishPage.vue'
import { regionOptions } from '../utils/regions'

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('../utils/auth', () => ({ getToken: () => 'test', getName: () => 'demo' }))
vi.mock('../api', () => ({ api: { places: vi.fn().mockRejectedValue(new Error('recommendations offline')) } }))
vi.mock('../utils/amap', () => ({ loadAMap: vi.fn().mockRejectedValue(new Error('map key offline')) }))
vi.mock('../utils/regions', () => ({ regionOptions: vi.fn(), cityDirectory: vi.fn().mockResolvedValue([]) }))

describe('activity publish locations', () => {
  let wrapper
  beforeEach(() => {
    regionOptions.mockImplementation(async (level) => level === 'province' ? ['浙江省', '上海市'] : [])
  })
  afterEach(() => wrapper?.unmount())

  it('offers local choices when map and place recommendations are unavailable', async () => {
    wrapper = mount(ActivityPublishPage)
    await flushPromises()
    expect(wrapper.get('select[aria-label="省份"]').text()).toContain('浙江省')
    await wrapper.findAll('button').find(b => b.text() === '加载地图').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('地图暂不可用')
    expect(wrapper.find('input[placeholder="详细地址"]').exists()).toBe(true)
  })

  it('drops an old city response after the user switches province', async () => {
    let finishFirst
    regionOptions.mockImplementation((level, province) => {
      if (level === 'province') return Promise.resolve(['浙江省', '上海市'])
      if (level === 'city' && province === '浙江省') return new Promise(resolve => { finishFirst = resolve })
      if (level === 'city') return Promise.resolve(['上海市'])
      return Promise.resolve(['徐汇区'])
    })
    wrapper = mount(ActivityPublishPage)
    await flushPromises()
    const province = wrapper.get('select[aria-label="省份"]')
    await province.setValue('浙江省')
    await province.setValue('上海市')
    await flushPromises()
    finishFirst(['杭州市'])
    await flushPromises()
    expect(wrapper.get('select[aria-label="城市"]').text()).not.toContain('杭州市')
    expect(wrapper.get('select[aria-label="城市"]').element.value).toBe('上海市')
    expect(wrapper.get('select[aria-label="区县"]').text()).toContain('徐汇区')
  })

  it('shows manual input on a region load failure and retries the local dataset', async () => {
    regionOptions.mockRejectedValueOnce(new Error('offline'))
    wrapper = mount(ActivityPublishPage)
    await flushPromises()
    expect(wrapper.find('input[aria-label="城市"]').exists()).toBe(true)
    const retry = wrapper.findAll('button').find(button => button.text() === '重新加载地区')
    await retry.trigger('click')
    await flushPromises()
    expect(wrapper.get('select[aria-label="省份"]').text()).toContain('浙江省')
  })
})
