import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Panel from './GearUpdatesPanel.vue'
import { gearAdmin } from '../../api/gearAdmin'

vi.mock('../../api/gearAdmin', () => ({
  gearAdmin: Object.fromEntries(['queue', 'create', 'detail', 'targets', 'preview', 'review', 'sources'].map(key => [key, vi.fn()]))
}))
const pending = { proposal: { id: 11, kind: 'CORRECTION', status: 'PENDING', targetEquipmentId: 42, title: '轮径纠错',
  details: '实际规格是 52 mm', observedDate: '2026-12-17', sourceUrl: 'https://brand.example/wheel' }, origin: 'RIDER' }
const knowledge = { equipmentId: 42, equipmentName: '街式轮', category: '轮子', brand: '品牌', description: '原有资料' }
const button = (wrapper, text) => wrapper.findAll('button').find(x => x.text() === text)
const mountPanel = async () => {
  const wrapper = mount(Panel, { global: { stubs: ['RouterLink', 'BoardEvaluation'] } })
  await flushPromises()
  return wrapper
}
const open = async wrapper => {
  await wrapper.find('.item').trigger('click')
  await flushPromises()
}

describe('装备资料审核', () => {
  beforeEach(() => {
    gearAdmin.queue.mockResolvedValue({ total: 1, list: [pending] })
    gearAdmin.sources.mockResolvedValue({ enabled: false, configured: false, lastRun: [] })
    gearAdmin.detail.mockResolvedValue({ update: pending, current: { knowledge, product: null, variants: [], quotes: [] } })
    gearAdmin.preview.mockResolvedValue({ token: 'preview-1', changes: [{ path: 'knowledge.description', before: '原有资料', after: '更正为 52 mm' }], errors: [] })
    gearAdmin.review.mockResolvedValue({ ...pending, proposal: { ...pending.proposal, status: 'APPROVED' } })
  })

  it('预览差异后还需核对来源，编辑后旧预览不能继续发布', async () => {
    const w = await mountPanel()
    expect(w.text()).toContain('采集未启用')
    await open(w)
    expect(w.get('a').attributes('href')).toBe('https://brand.example/wheel')
    const description = w.findAll('textarea').find(x => x.element.value === '原有资料')
    await description.setValue('更正为 52 mm')
    await w.get('form.edit-form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain('更正为 52 mm')
    expect(button(w, '确认发布').attributes('disabled')).toBeDefined()
    await w.get('.preview input[type=checkbox]').setValue(true)
    expect(button(w, '确认发布').attributes('disabled')).toBeUndefined()
    await description.setValue('改变后的文本')
    expect(button(w, '确认发布')).toBeUndefined()
    expect(gearAdmin.review).not.toHaveBeenCalled()
    await w.get('form.edit-form').trigger('submit')
    await flushPromises()
    await w.get('.preview input[type=checkbox]').setValue(true)
    await button(w, '确认发布').trigger('click')
    await flushPromises()
    expect(gearAdmin.review).toHaveBeenCalledWith(11, expect.objectContaining({ decision: 'APPROVE', previewToken: 'preview-1',
      changes: expect.objectContaining({ knowledge: expect.objectContaining({ description: '改变后的文本' }) }) }))
    expect(w.text()).toContain('已发布此次资料变更')
    w.unmount()
  })

  it('不采纳需要理由，不需要预览，也不自动改写数据', async () => {
    gearAdmin.review.mockResolvedValueOnce({ ...pending, proposal: { ...pending.proposal, status: 'REJECTED' } })
    const w = await mountPanel()
    await open(w)
    await button(w, '不采纳').trigger('click')
    expect(button(w, '确认不采纳').attributes('disabled')).toBeDefined()
    await w.findAll('textarea').at(-1).setValue('没有能对应此型号的证据')
    await button(w, '确认不采纳').trigger('click')
    await flushPromises()
    expect(gearAdmin.review).toHaveBeenCalledWith(11, { decision: 'REJECT', note: '没有能对应此型号的证据' })
    expect(gearAdmin.preview).not.toHaveBeenCalled()
    expect(w.text()).toContain('公开资料没有改变')
    w.unmount()
  })

  it('显示官方来源配置状态并能列出失败记录', async () => {
    gearAdmin.sources.mockResolvedValueOnce({ enabled: true, configured: true, lastRun: [{ feedKey: 'brand-a',
      checkedAt: '2026-12-17T03:08:01Z', candidatesProcessed: 0, ok: false, message: '来源超时' }] })
    const w = await mountPanel()
    expect(w.text()).toContain('仅生成待审核线索')
    expect(w.text()).toContain('来源超时')
    w.unmount()
  })
})
