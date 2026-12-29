import { reactive } from 'vue'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BoardAssistantPage from '../views/BoardAssistantPage.vue'
import BoardStudioPage from '../views/BoardStudioPage.vue'
import { readContinuation, storeContinuation } from './state'

const mock = vi.hoisted(() => ({
  api: {
    recommend: vi.fn(), evaluate: vi.fn(), replacements: vi.fn(), compare: vi.fn(),
    save: vi.fn(), plans: vi.fn(), plan: vi.fn(), variant: vi.fn(), catalog: vi.fn()
  },
  studio: { recommend: vi.fn() },
  pmApi: { sendPrivateMessage: vi.fn() },
  router: { push: vi.fn(), replace: vi.fn() },
  route: { query: {}, fullPath: '/board-studio' }
}))

vi.mock('../api/board', () => ({ boardApi: mock.api }))
vi.mock('../api/studio', () => ({ studioApi: mock.studio }))
vi.mock('../api', () => ({ api: mock.pmApi }))
vi.mock('vue-router', () => ({
  useRouter: () => mock.router,
  useRoute: () => mock.route,
  onBeforeRouteLeave: vi.fn()
}))

if (typeof HTMLDialogElement !== 'undefined') {
  HTMLDialogElement.prototype.showModal ||= function () { this.open = true }
  HTMLDialogElement.prototype.show ||= function () { this.open = true }
  HTMLDialogElement.prototype.close ||= function () { this.open = false }
}
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })
}

function buildWheelPlan(mm) {
  const wheelKey = `SYN-V-WHEEL-${mm}`
  return {
    pricingMode: 'EXACT',
    priceAssumptions: [],
    kind: 'ASSEMBLY',
    templateKey: 'SYN-T',
    demand: { budgetCents: 78000, purpose: 'ACTION', preference: 'VALUE', recommendationType: 'ASSEMBLY', studioSurface: 'SMOOTH' },
    selection: {
      kind: 'ASSEMBLY',
      templateKey: 'SYN-T',
      items: [
        { category: 'BEARING', variantKey: 'SYN-V-BEARING' },
        { category: 'DECK', variantKey: 'SYN-V-DECK' },
        { category: 'GRIP', variantKey: 'SYN-V-GRIP' },
        { category: 'HARDWARE', variantKey: 'SYN-V-HARDWARE' },
        { category: 'TRUCK', variantKey: 'SYN-V-TRUCK' },
        { category: 'WHEEL', variantKey: wheelKey }
      ]
    },
    items: [
      { category: 'BEARING', variantKey: 'SYN-V-BEARING', label: 'BEARING', requiredQuantity: 8, packageQuantity: 8, packageCount: 1, lineTotalCents: 8000, specs: { standard: '608' } },
      { category: 'DECK', variantKey: 'SYN-V-DECK', label: 'DECK 8.0', requiredQuantity: 1, packageQuantity: 1, packageCount: 1, lineTotalCents: 30000, specs: { widthInch: 8 } },
      { category: 'GRIP', variantKey: 'SYN-V-GRIP', label: 'GRIP', requiredQuantity: 1, packageQuantity: 1, packageCount: 1, lineTotalCents: 4000, specs: { widthInch: 9, lengthInch: 33 } },
      { category: 'HARDWARE', variantKey: 'SYN-V-HARDWARE', label: 'HW', requiredQuantity: 8, packageQuantity: 8, packageCount: 1, lineTotalCents: 2000, specs: { lengthMm: 25, nutsIncluded: true } },
      { category: 'TRUCK', variantKey: 'SYN-V-TRUCK', label: 'TRUCK', requiredQuantity: 2, packageQuantity: 1, packageCount: 2, lineTotalCents: 24000, specs: { axleWidthInch: 8 } },
      { category: 'WHEEL', variantKey: wheelKey, label: `WHEEL ${mm}mm`, requiredQuantity: 4, packageQuantity: 4, packageCount: 1, lineTotalCents: 10000, specs: { diameterMm: mm, hardnessValue: 99, hardnessScale: 'A' } }
    ],
    checks: [],
    missing: [],
    reasons: [],
    knownSubtotalCents: 78000,
    priceComplete: true,
    totalCents: 78000,
    budgetDeltaCents: 0,
    validationState: 'VERIFIED',
    requiresConfirmation: false,
    proposedAdjustments: [],
    calculationVersion: `v-${mm}`
  }
}

let wrapper

describe('B06 non-empty demand roundtrip & MSG-403 shared board plan', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    sessionStorage.setItem('skate-board-search-notice-v1', 'accepted')
    mock.route = reactive({ query: {}, fullPath: '/board-studio' })
    mock.api.catalog.mockResolvedValue({ total: 0, list: [] })
  })
  afterEach(() => { wrapper?.unmount(); wrapper = null })

  for (const pref of ['EASY_START', 'VALUE', 'COMFORT', 'UNSURE']) {
    for (const openPlan of [false, true]) {
      for (const mm of [52, 54]) {
        it(`roundtrip retains ${mm}mm wheel, pref=${pref}, reopen=${openPlan}, budgetCents=78000, purpose=ACTION, surface=SMOOTH`, async () => {
          const fixture = buildWheelPlan(mm)
          fixture.demand.preference = pref
          storeContinuation({ demand: fixture.demand, selection: fixture.selection })
          mock.api.evaluate.mockResolvedValue(fixture)
          wrapper = mount(BoardAssistantPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
          await flushPromises()
          const target = wrapper.get('[data-testid="selected-plan"]')
            .findAllComponents(RouterLinkStub)
            .find(l => l.attributes('data-testid') === 'open-in-studio')
            .props('to')
          wrapper.unmount()

          if (openPlan) {
            localStorage.setItem('skate_token', 'simulated')
            mock.route.query = { plan: 'mock-saved' }
            mock.api.plan.mockResolvedValue({ snapshot: fixture })
          } else {
            mock.route.query = Object.fromEntries(new URL(target, 'http://localhost').searchParams)
          }
          mock.api.variant.mockImplementation(async key => {
            const item = fixture.items.find(x => x.variantKey === key)
            return { variant: { key, specs: item.specs }, product: { category: item.category } }
          })
          wrapper = mount(BoardStudioPage, { global: { stubs: { RouterLink: RouterLinkStub, BoardStage: true } } })
          await flushPromises()
          await wrapper.get('[data-testid="studio-picker-open"]').trigger('click')
          await wrapper.get('.studio-edit-more').trigger('click')
          await wrapper.get('[data-testid="studio-to-assistant"]').trigger('click')
          const result = readContinuation()
          expect(result.selection.items.find(x => x.category === 'WHEEL').variantKey).toBe(fixture.selection.items.find(x => x.category === 'WHEEL').variantKey)
          expect(result.demand.preference).toBe(pref)
          expect(result.demand.budgetCents).toBe(78000)
          expect(result.demand.purpose).toBe('ACTION')
          expect(result.demand.studioSurface).toBe('SMOOTH')
        })
      }
    }
  }

  it('MSG-403 blocks ADMIN from saving orphaned plan when attempting sendAdjustedCardBack', async () => {
    const fixture = buildWheelPlan(52)
    localStorage.setItem('skate_token', 'tok-admin')
    localStorage.setItem('skate_role', 'ADMIN')
    window.history.pushState({}, '', '/board-assistant?fromCard=1')
    sessionStorage.setItem('skatehub_pm_shared_board_plan', JSON.stringify({
      refId: 'plan-origin',
      name: '小林街式配置',
      demand: fixture.demand,
      selection: fixture.selection,
      conversationId: 88
    }))
    mock.api.evaluate.mockResolvedValue(fixture)

    wrapper = mount(BoardAssistantPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
    await flushPromises()
    const sendBackBtn = wrapper.findAll('button').find(b => b.text().includes('管理员私信不支持回发'))
    expect(sendBackBtn).toBeTruthy()
    expect(sendBackBtn.attributes('disabled')).toBeDefined()
    await wrapper.vm.sendAdjustedCardBack()
    await flushPromises()
    expect(mock.api.save).not.toHaveBeenCalled()
    expect(mock.pmApi.sendPrivateMessage).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('未保存孤立方案')
    window.history.pushState({}, '', '/')
  })

  it('MSG-403 restores shared board_plan selection and demand and sends adjusted card back to conversation', async () => {
    const fixture = buildWheelPlan(52)
    localStorage.setItem('skate_token', 'tok-board')
    window.history.pushState({}, '', '/board-assistant?fromCard=1')
    sessionStorage.setItem('skatehub_pm_shared_board_plan', JSON.stringify({
      refId: 'plan-origin',
      name: '小林街式配置',
      demand: fixture.demand,
      selection: fixture.selection,
      conversationId: 88
    }))
    mock.api.evaluate.mockResolvedValue(fixture)
    mock.api.save.mockResolvedValue({ key: 'plan-adjusted-99' })
    mock.pmApi.sendPrivateMessage.mockResolvedValue({ message: { messageId: 501 } })

    wrapper = mount(BoardAssistantPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
    await flushPromises()
    expect(mock.api.evaluate).toHaveBeenCalledWith({ demand: fixture.demand, selection: fixture.selection })
    expect(wrapper.text()).toContain('小林街式配置')

    const sendBackBtn = wrapper.findAll('button').find(b => b.text().includes('保存并发回原会话'))
    expect(sendBackBtn).toBeTruthy()
    await sendBackBtn.trigger('click')
    await flushPromises()
    expect(mock.pmApi.sendPrivateMessage).toHaveBeenCalledWith(88, {
      messageType: 'card',
      payload: { cardType: 'board_plan', refId: 'plan-adjusted-99' }
    })
    window.history.pushState({}, '', '/')
  })
})
