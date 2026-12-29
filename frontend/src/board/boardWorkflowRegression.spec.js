import { reactive } from 'vue'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BoardAssistantPage from '../views/BoardAssistantPage.vue'
import BoardPlansPage from '../views/BoardPlansPage.vue'
import BoardStudioPage from '../views/BoardStudioPage.vue'
import BoardDemandForm from '../components/board/BoardDemandForm.vue'
import BoardPricing from '../components/board/BoardPricing.vue'
import BoardItemFacts from '../components/board/BoardItemFacts.vue'
import BoardStage from '../components/studio/BoardStage.vue'
import { readContinuation, storeContinuation } from './state'

const mock = vi.hoisted(() => ({
  api: {
    recommend: vi.fn(), evaluate: vi.fn(), replacements: vi.fn(), compare: vi.fn(),
    save: vi.fn(), plans: vi.fn(), plan: vi.fn(), variant: vi.fn(), catalog: vi.fn()
  },
  studio: { recommend: vi.fn() },
  router: { push: vi.fn(), replace: vi.fn() },
  route: { query: {}, fullPath: '/board-studio' }
}))

vi.mock('../api/board', () => ({ boardApi: mock.api }))
vi.mock('../api/studio', () => ({ studioApi: mock.studio }))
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

const synDemand = (budgetCents = 78000) => ({ budgetCents, purpose: 'ACTION', preference: 'VALUE', recommendationType: 'ASSEMBLY' })
const synItem = (category, variantKey, label, requiredQuantity, packageQuantity, packageCount, lineTotalCents, specs = {}) => ({
  category, variantKey, productKey: `SYN-P-${category}`, label, requiredQuantity, packageQuantity, packageCount,
  amountCents: lineTotalCents == null ? null : Math.round(lineTotalCents / (packageCount || 1)),
  shippingCents: 0, taxCents: 0, lineTotalCents, specs,
  sources: [{ title: 'SYNTHETIC', url: 'https://example.invalid/syn', collectedDate: '2026-10-09', verificationStatus: 'VERIFIED' }]
})
const synPlan = ({ truckKey = 'SYN-V-TRUCK', truckPkg = 1, truckCount = 2, truckLine = 24000, budgetCents = 78000, deckKey = 'SYN-V-DECK', deckLabel = 'SYNTHETIC DECK', deckLine = 30000, validationState = 'VERIFIED', checks = [], missing = [], requiresConfirmation = false, proposedAdjustments = [], calculationVersion = 'v1' } = {}) => {
  const total = truckLine + deckLine + 8000 + 4000 + 2000 + 12000
  return {
    pricingMode: 'EXACT', priceAssumptions: [], kind: 'ASSEMBLY', templateKey: 'SYN-T',
    demand: synDemand(budgetCents),
    selection: {
      kind: 'ASSEMBLY', templateKey: 'SYN-T',
      items: [
        { category: 'BEARING', variantKey: 'SYN-V-BEARING' },
        { category: 'DECK', variantKey: deckKey },
        { category: 'GRIP', variantKey: 'SYN-V-GRIP' },
        { category: 'HARDWARE', variantKey: 'SYN-V-HARDWARE' },
        { category: 'TRUCK', variantKey: truckKey },
        { category: 'WHEEL', variantKey: 'SYN-V-WHEEL' }
      ]
    },
    items: [
      synItem('BEARING', 'SYN-V-BEARING', 'SYNTHETIC BEARING', 8, 8, 1, 8000, { standard: '608' }),
      synItem('DECK', deckKey, deckLabel, 1, 1, 1, deckLine, { widthInch: deckKey.includes('UNKNOWN') ? null : 8 }),
      synItem('GRIP', 'SYN-V-GRIP', 'SYNTHETIC GRIP', 1, 1, 1, 4000, { widthInch: 9, lengthInch: 33 }),
      synItem('HARDWARE', 'SYN-V-HARDWARE', 'SYNTHETIC HARDWARE', 8, 8, 1, 2000, { lengthMm: 25, nutsIncluded: true }),
      synItem('TRUCK', truckKey, truckPkg === 2 ? 'Synthetic TRUCK-PAIR' : 'SYNTHETIC TRUCK', 2, truckPkg, truckCount, truckLine, { axleWidthInch: 8 }),
      synItem('WHEEL', 'SYN-V-WHEEL', 'SYNTHETIC WHEEL', 4, 4, 1, 12000, { diameterMm: 52, hardnessValue: 99, hardnessScale: 'A' })
    ],
    checks, missing, reasons: [], knownSubtotalCents: total, priceComplete: true, totalCents: total,
    budgetDeltaCents: budgetCents - total, validationState, requiresConfirmation, proposedAdjustments, calculationVersion
  }
}

let wrapper
const btn = text => wrapper.findAll('button').find(b => b.text().trim() === text)

describe('T10 board & studio workflow regressions (B01-B08)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    sessionStorage.setItem('skate-board-search-notice-v1', 'accepted')
    mock.route = reactive({ query: {}, fullPath: '/board-studio' })
    mock.api.catalog.mockResolvedValue({ total: 0, list: [] })
  })
  afterEach(() => { wrapper?.unmount(); wrapper = null })

  it('B01 swap shows budget transition in confirm dialog and supports undo after apply', async () => {
    const beforePlan = synPlan({ calculationVersion: 'v-before' })
    const afterPlan = synPlan({ truckKey: 'SYN-V-TRUCK-PAIR', truckPkg: 2, truckCount: 1, truckLine: 22000, calculationVersion: 'v-after' })
    mock.api.recommend.mockResolvedValue({ complete: { state: 'NOT_REQUESTED', plans: [] }, assembly: { state: 'OK', plans: [beforePlan] } })
    mock.api.replacements.mockResolvedValue({ total: 2, list: [beforePlan, afterPlan], excludedCounts: {} })
    mock.api.evaluate.mockResolvedValue(afterPlan)

    wrapper = mount(BoardAssistantPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
    wrapper.findComponent(BoardDemandForm).vm.$emit('submit', synDemand(78000))
    await flushPromises()
    await btn('查看方案 1').trigger('click')
    expect(wrapper.text()).toContain('总价 ¥800.00')
    expect(wrapper.text()).toContain('超出预算 ¥20.00')

    await btn('替换桥').trigger('click')
    await flushPromises()
    await btn('检查替换 2').trigger('click')
    expect(wrapper.get('dialog').text()).toContain('总价 ¥780.00')
    expect(wrapper.get('dialog').text()).toContain('预算剩余 ¥0.00')

    await btn('确认单项替换并重算').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('总价 ¥780.00')
    expect(wrapper.text()).toContain('预算剩余 ¥0.00')

    await wrapper.get('[data-testid="undo-replacement"]').trigger('click')
    expect(wrapper.text()).toContain('总价 ¥800.00')
    expect(wrapper.text()).toContain('超出预算 ¥20.00')
    expect(wrapper.find('[data-testid="undo-replacement"]').exists()).toBe(false)
  })

  it('B02 comparison table and saved plans list display cent-level budget boundaries', async () => {
    const p1 = synPlan({ truckKey: 'SYN-V-TRUCK-PAIR', truckPkg: 2, truckCount: 1, truckLine: 22000, budgetCents: 77999 })
    const p2 = synPlan({ truckKey: 'SYN-V-TRUCK-PAIR', truckPkg: 2, truckCount: 1, truckLine: 22000, budgetCents: 78000 })
    const p3 = synPlan({ truckKey: 'SYN-V-TRUCK-PAIR', truckPkg: 2, truckCount: 1, truckLine: 22000, budgetCents: 78001 })
    const listPlans = [p1, p2, p3].map((p, i) => ({ ...p, selection: { ...p.selection, templateKey: `SYN-T-${i}` } }))
    mock.api.recommend.mockResolvedValue({ complete: { state: 'NOT_REQUESTED', plans: [] }, assembly: { state: 'OK', plans: listPlans } })
    mock.api.compare.mockResolvedValue({ evaluations: [p1, p2, p3] })

    wrapper = mount(BoardAssistantPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
    wrapper.findComponent(BoardDemandForm).vm.$emit('submit', synDemand(78000))
    await flushPromises()
    for (const b of wrapper.findAll('button').filter(b => b.text() === '加入对比')) await b.trigger('click')
    await btn('重新计算并对比').trigger('click')
    await flushPromises()
    const tableText = wrapper.get('table').text()
    expect(tableText).toContain('超出预算 ¥0.01')
    expect(tableText).toContain('预算剩余 ¥0.00')
    expect(tableText).toContain('预算剩余 ¥0.01')
    wrapper.unmount()

    localStorage.setItem('skate_token', 'tok')
    localStorage.setItem('skate_role', 'USER')
    mock.api.plans.mockResolvedValue({
      total: 3,
      list: [
        { ...p1, key: 'k1', name: 'pair-77999', createdAt: '2026-12-26T08:09:03Z', snapshotState: 'VERIFIED' },
        { ...p2, key: 'k2', name: 'pair-78000', createdAt: '2026-12-26T08:09:04Z', snapshotState: 'VERIFIED' },
        { ...p3, key: 'k3', name: 'pair-78001', createdAt: '2026-12-26T08:09:05Z', snapshotState: 'VERIFIED' }
      ]
    })
    wrapper = mount(BoardPlansPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
    await flushPromises()
    expect(wrapper.text()).toContain('超出预算 ¥0.01')
    expect(wrapper.text()).toContain('预算剩余 ¥0.00')
    expect(wrapper.text()).toContain('预算剩余 ¥0.01')
  })

  it('B03 missing prices never render ¥0.00 and quotes distinguish range, from, overseas and missing source', async () => {
    const emptyExact = {
      pricingMode: 'EXACT', totalCents: null, knownSubtotalCents: 0, priceComplete: false,
      validationState: 'INSUFFICIENT_DATA', items: [{ category: 'DECK', variantKey: 'SYN-V-DECK', lineTotalCents: null }],
      missing: ['DECK:VALID_QUOTE_REQUIRED'], checks: []
    }
    const wPricing = mount(BoardPricing, { props: { evaluation: emptyExact, showBudget: true, budgetCents: 78000 } })
    expect(wPricing.text()).toContain('暂无可核报价')
    expect(wPricing.text()).not.toContain('¥0.00')
    wPricing.unmount()

    const wFacts = mount(BoardItemFacts, {
      props: {
        lookup: false,
        item: {
          category: 'WHEEL', variantKey: 'WHEEL-001--52', specs: { diameterMm: 52 },
          displayQuotes: [
            { currency: 'CNY', amountCents: null, displayPrice: '240-270 CNY', priceKind: 'RANGE', market: 'CN', referenceTemporalStatus: 'UNBOUNDED', referencePriceEligible: false, sources: [{ title: '官网', url: 'https://example.invalid/q', collectedDate: '2026-10-09' }] },
            { currency: 'CNY', amountCents: null, displayPrice: '300起 CNY', priceKind: 'FROM', market: 'CN', referenceTemporalStatus: 'EXPIRED', historicalOnly: true, referencePriceEligible: false, sources: [] },
            { currency: 'USD', amountCents: 895, displayPrice: '8.95 USD', priceKind: 'EXACT', market: 'OVERSEAS', referenceTemporalStatus: 'UNBOUNDED', referencePriceEligible: false, sources: [{ title: 'NHS', url: 'https://example.invalid/us', collectedDate: '2026-10-09' }] }
          ]
        }
      }
    })
    const factsText = wFacts.text()
    expect(factsText).toContain('240-270 CNY')
    expect(factsText).not.toContain('CNY（CNY）')
    expect(factsText).toContain('区间价')
    expect(factsText).toContain('起步价')
    expect(factsText).toContain('海外')
    expect(factsText).toContain('未提供价格来源，不计入有效价格')
    wFacts.unmount()

    localStorage.setItem('skate_token', 'tok')
    localStorage.setItem('skate_role', 'USER')
    const draftEval = {
      ...emptyExact, kind: 'ASSEMBLY', pricingMode: 'REFERENCE', calculationVersion: 'v-draft',
      demand: { ...synDemand(78000), pricingPolicy: 'KNOWN_PACKAGES' },
      selection: { kind: 'ASSEMBLY', templateKey: null, items: [{ category: 'DECK', variantKey: 'SYN-V-DECK' }] }
    }
    storeContinuation({ demand: draftEval.demand, selection: draftEval.selection, name: 'wheel-52', note: '' })
    mock.api.evaluate.mockResolvedValue(draftEval)
    wrapper = mount(BoardAssistantPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
    await flushPromises()
    await wrapper.get('form.board-item').trigger('submit')
    await flushPromises()
    expect(wrapper.get('.gear-save-bar').text()).toContain('暂无可核报价')
    expect(wrapper.get('.gear-save-bar').text()).not.toContain('¥0.00')
  })

  it('B04 replacement candidates distinguish hard conflict vs unknown spec checks when missing is empty', async () => {
    const base = synPlan()
    const conflict = synPlan({
      deckKey: 'SYN-V-DECK-OUT', deckLabel: 'Synthetic DECK-OUT', deckLine: 27000,
      validationState: 'INCOMPATIBLE', requiresConfirmation: true,
      checks: [{ type: 'DECK_TRUCK_FIT', state: 'INCOMPATIBLE', explanation: '板宽超界' }],
      proposedAdjustments: [{ reasonCode: 'ADJUSTMENT_REQUIRED', message: '未找到可验证的单项联动' }]
    })
    const unknown = synPlan({
      deckKey: 'SYN-V-DECK-UNKNOWN', deckLabel: 'Synthetic DECK-UNKNOWN', deckLine: 28000,
      validationState: 'INSUFFICIENT_DATA',
      checks: [
        { type: 'DECK_TRUCK_FIT', state: 'INSUFFICIENT_DATA', explanation: '缺少板宽' },
        { type: 'GRIP_COVERAGE', state: 'INSUFFICIENT_DATA', explanation: '缺少板宽' }
      ]
    })
    mock.api.recommend.mockResolvedValue({ complete: { state: 'NOT_REQUESTED', plans: [] }, assembly: { state: 'OK', plans: [base] } })
    mock.api.replacements.mockResolvedValue({ total: 2, list: [conflict, unknown], excludedCounts: { INCOMPATIBLE: 1, INSUFFICIENT_DATA: 1 } })

    wrapper = mount(BoardAssistantPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
    wrapper.findComponent(BoardDemandForm).vm.$emit('submit', synDemand(78000))
    await flushPromises()
    await btn('查看方案 1').trigger('click')
    await btn('替换板面').trigger('click')
    await flushPromises()

    const cards = wrapper.findAll('article.gear-candidate')
    expect(cards[0].text()).toContain('冲突项：板面与桥适配')
    expect(cards[1].text()).toContain('待核检查：板面与桥适配、砂纸覆盖')
    expect(cards[1].text()).not.toContain('0 项资料待补')

    await btn('检查替换 1').trigger('click')
    expect(wrapper.get('dialog').text()).toContain('冲突项：板面与桥适配')
    expect(btn('确认单项替换并重算')).toBeUndefined()
    await btn('取消替换').trigger('click')
    expect(wrapper.text()).toContain('SYNTHETIC DECK')
  })

  it('B05 studio guide displays minimumFeasiblePlan shortfall, truncation notice and tentative status', async () => {
    const minPlan = synPlan({ truckKey: 'SYN-V-TRUCK-PAIR', truckPkg: 2, truckCount: 1, truckLine: 22000, budgetCents: 77999 })
    wrapper = mount(BoardStudioPage, { global: { stubs: { RouterLink: RouterLinkStub, BoardStage: true } } })
    await wrapper.get('[data-testid="studio-picker-open"]').trigger('click')
    await wrapper.get('[data-testid="studio-guide-open"]').trigger('click')

    mock.studio.recommend.mockResolvedValueOnce({
      state: 'BUDGET_INSUFFICIENT', searchTruncated: false, evaluatedCount: 8, evaluationLimit: 288,
      minimumFeasiblePlan: { selection: { DECK: 'SYN-V-DECK' }, evaluation: minPlan },
      shortfallCents: 1, alternatives: []
    })
    await wrapper.get('.studio-guide-form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-testid="studio-guide-minimum"]').text()).toContain('¥780.00')
    expect(wrapper.get('[data-testid="studio-guide-minimum"]').text()).toContain('超出预算 ¥0.01')

    mock.studio.recommend.mockResolvedValueOnce({
      state: 'INSUFFICIENT_DATA', searchTruncated: true, evaluatedCount: 288, evaluationLimit: 288,
      minimumFeasiblePlan: null, shortfallCents: null,
      alternatives: [{ tentative: true, budgetStatus: 'UNCONFIRMED', selection: { WHEEL: 'WHEEL-001--diameter-52-hardness-99a-shape-formula-four-classic' }, evaluation: { kind: 'ASSEMBLY', items: [], totalCents: null, knownSubtotalCents: 0, priceComplete: false } }]
    })
    await wrapper.get('.studio-guide-form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-testid="studio-guide-truncated"]').text()).toContain('未遍历全目录')
    expect(wrapper.get('[data-testid="studio-guide-dialog"]').text()).toContain('暂无总价 · 预算待确认')
  })

  it('B06 round-trip between studio and assistant preserves variantKey, KNOWN_PACKAGES and null budget', async () => {
    const wForm = mount(BoardDemandForm, { props: { initial: { budgetCents: null, purpose: 'ACTION', preference: 'UNSURE', recommendationType: 'ASSEMBLY' } } })
    expect(wForm.get('input[inputmode="decimal"]').element.value).toBe('')
    wForm.unmount()

    wrapper = mount(BoardStudioPage, { global: { stubs: { RouterLink: RouterLinkStub, BoardStage: true } } })
    await wrapper.get('[data-testid="studio-picker-open"]').trigger('click')
    await wrapper.get('.studio-edit-more').trigger('click')
    await wrapper.get('[data-testid="studio-to-assistant"]').trigger('click')
    await flushPromises()
    const savedCtx = readContinuation()
    expect(savedCtx.demand.pricingPolicy).toBe('KNOWN_PACKAGES')
    expect(savedCtx.selection.items.find(i => i.category === 'WHEEL').variantKey).toBe('WHEEL-001--diameter-52-hardness-99a-shape-formula-four-classic')
    expect(mock.router.push).toHaveBeenCalledWith('/board-assistant')
    wrapper.unmount()

    mock.api.evaluate.mockResolvedValue({
      kind: 'ASSEMBLY', pricingMode: 'REFERENCE', demand: savedCtx.demand, selection: savedCtx.selection,
      items: [synItem('WHEEL', 'WHEEL-001--diameter-52-hardness-99a-shape-formula-four-classic', 'Formula Four Classic', 4, null, null, null, { diameterMm: 52, widthMm: 32, contactPatchMm: 15.5, hardnessValue: 99, hardnessScale: 'A' })],
      checks: [], missing: ['WHEEL:VALID_QUOTE_REQUIRED'], knownSubtotalCents: 0, totalCents: null, priceComplete: false, validationState: 'INSUFFICIENT_DATA'
    })
    wrapper = mount(BoardAssistantPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
    await flushPromises()
    const studioLink = wrapper.get('[data-testid="open-in-studio"]')
    expect(String(studioLink.attributes('href') || wrapper.findComponent(RouterLinkStub).props('to'))).toBeTruthy()
    const linkStub = wrapper.get('[data-testid="selected-plan"]').findAllComponents(RouterLinkStub).find(l => l.attributes('data-testid') === 'open-in-studio')
    expect(String(linkStub.props('to'))).toContain('WHEEL-001--diameter-52-hardness-99a-shape-formula-four-classic')
  })

  it('B07 offline variant in studio preserves historical name without replacement and WebGL fallback explains 2D preview', async () => {
    localStorage.setItem('skate_token', 'tok')
    localStorage.setItem('skate_role', 'USER')
    const saved = synPlan({ truckKey: 'SYN-V-TRUCK-PAIR', truckPkg: 2, truckCount: 1, truckLine: 22000 })
    mock.route = reactive({ query: { plan: 'offline-plan-key' }, fullPath: '/board-studio?plan=offline-plan-key' })
    mock.api.plan.mockResolvedValue({ snapshot: { ...saved, key: 'offline-plan-key', name: '合成双支架' }, latestEvaluation: null })
    mock.api.variant.mockImplementation(key => {
      if (key === 'SYN-V-WHEEL') return Promise.resolve({ variant: { key, active: false }, product: { key: 'SYN-P-WHEEL', category: 'WHEEL', active: true } })
      const item = saved.items.find(i => i.variantKey === key)
      return Promise.resolve({ variant: { key, label: item.label, specs: item.specs, active: true }, product: { key: item.productKey, category: item.category, model: item.label, active: true } })
    })
    wrapper = mount(BoardStudioPage, { global: { stubs: { RouterLink: RouterLinkStub, BoardStage: true } } })
    await flushPromises()
    expect(wrapper.text()).toContain('未载入：轮子（原选：SYNTHETIC WHEEL，已下架或不可用）')
    expect(wrapper.text()).toContain('未自动替换')
    wrapper.unmount()

    const nativeGetContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = () => null
    try {
      wrapper = mount(BoardStage, { props: { selection: {}, view: 'assembled', interactive: true } })
      await flushPromises()
      expect(wrapper.attributes('data-render-state')).toBe('fallback')
      expect(wrapper.text()).toContain('当前环境不支持实时 3D，已切换为二维示意预览')
    } finally {
      HTMLCanvasElement.prototype.getContext = nativeGetContext
    }
  })
})
