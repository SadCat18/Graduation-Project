// Size model for the original street-deck visualization. Rendering uses centimetres;
// catalog facts remain in their original units and the purchase/fit rule services are independent.
export const STUDIO_SLOTS = Object.freeze({
  DECK: '板面', TRUCK: '桥', WHEEL: '轮子', BEARING: '轴承', GRIP: '砂纸', HARDWARE: '桥钉', RISER: '垫片'
})
export const STAGE_VIEWS = Object.freeze(['assembled', 'top', 'exploded', 'side'])
export const INCH_CM = 2.54
const RAILS = [
  [[0, -1], [.63, -1], [.932, -.887], [.966, -.700]],
  [[.966, -.700], [.988, -.515], [1, -.25], [1, 0]],
  [[1, 0], [1, .267], [.998, .520], [.986, .696]],
  [[.986, .696], [.956, .89], [.625, 1], [0, 1]],
  [[0, 1], [-.625, 1], [-.956, .89], [-.986, .696]],
  [[-.986, .696], [-.998, .520], [-1, .267], [-1, 0]],
  [[-1, 0], [-1, -.25], [-.988, -.515], [-.966, -.700]],
  [[-.966, -.700], [-.932, -.887], [-.63, -1], [0, -1]]
]
export function normalizeStageView(view) { return STAGE_VIEWS.includes(view) ? view : 'assembled' }

export function normalizeBoardScene(selection = {}) {
  const item = category => !!selection?.[category]?.key
  const present = Object.fromEntries(Object.keys(STUDIO_SLOTS).map(category => [category, item(category)]))
  const assumed = []
  function read(category, key, fallback, bounds) {
    const raw = selection?.[category]?.specs?.[key]
    const value = typeof raw === 'number' ? raw
      : typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw.trim()) ? Number(raw) : NaN
    if (Number.isFinite(value) && value >= bounds[0] && value <= bounds[1]) return value
    if (present[category]) assumed.push(category + '.' + key)
    return fallback
  }
  const deckWidth = read('DECK', 'widthInch', 8.25, [4.5, 12]) * INCH_CM
  const deckLength = read('DECK', 'lengthInch', 31.95, [20, 42]) * INCH_CM
  const deckWheelbase = read('DECK', 'wheelbaseInch', 14.25, [9, deckLength / INCH_CM * .68]) * INCH_CM
  const axleWidth = read('TRUCK', 'axleWidthInch', 8.25, [4, 13]) * INCH_CM
  const truckHeight = read('TRUCK', 'heightMm', 55, [35, 95]) / 10
  const wheelDiameter = read('WHEEL', 'diameterMm', 52, [35, 80]) / 10
  const wheelWidth = read('WHEEL', 'widthMm', 32, [16, 58]) / 10
  let contact = selection?.WHEEL?.specs?.contactPatchMm
  contact = contact == null || contact === '' ? NaN : Number(contact) / 10
  const wheelContact = Number.isFinite(contact) && contact >= .5 && contact <= wheelWidth ? contact : wheelWidth * .52
  const hardwareLength = read('HARDWARE', 'lengthMm', 25.4, [14, 90]) / 10
  const riser = present.RISER ? read('RISER', 'heightMm', 3.175, [1, 25]) / 10 : 0
  const gripWidth = present.GRIP ? read('GRIP', 'widthInch', 9, [4.5, 14]) * INCH_CM : deckWidth
  const gripLength = present.GRIP ? read('GRIP', 'lengthInch', 33, [14, 50]) * INCH_CM : deckLength
  const dimensions = { deckWidth, deckLength, deckWheelbase, deckThickness: 1.04, axleWidth, truckHeight, wheelDiameter,
    wheelWidth, wheelContact, hardwareLength, riser, gripWidth, gripLength }
  return { present, dimensions, assumed,
    signature: JSON.stringify([Object.keys(STUDIO_SLOTS).map(key => selection?.[key]?.key || null), dimensions]) }
}

export function deckOutline({ deckWidth, deckLength }, stepsPerCurve = 8) {
  return RAILS.flatMap(curve => Array.from({ length: stepsPerCurve }, (_, index) => {
    const t = index / stepsPerCurve, u = 1 - t
    const coord = col => curve[0][col] * u ** 3 + 3 * curve[1][col] * u ** 2 * t +
      3 * curve[2][col] * u * t ** 2 + curve[3][col] * t ** 3
    const z = coord(1)
    return [coord(0) * deckWidth / 2, z * deckLength * (z >= 0 ? .503 : .497)]
  }))
}

export function deckSurfaceHeight(x, z, { deckWidth, deckLength }) {
  const length = deckLength * (z >= 0 ? .503 : .497)
  const kickStart = length * (z >= 0 ? .576 : .581)
  const u = Math.min(1, Math.max(0, (Math.abs(z) - kickStart) / (length - kickStart)))
  const kick = deckLength * (z >= 0 ? .084 : .077) * u ** 1.22
  const concave = Math.min(1, Math.abs(x) / (deckWidth / 2)) ** 2 * deckWidth * .055
  return concave * (1 - u ** 2) + kick
}
