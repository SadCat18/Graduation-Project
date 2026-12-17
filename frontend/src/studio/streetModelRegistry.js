// Only explicitly registered catalog variant keys may use these original GLBs.
// These files illustrate published nominal dimensions, not an OEM mesh, actual artwork,
// product release/availability, a compatibility ruling, or new catalog data.
const freeze = value => {
  if (value && typeof value === 'object') {
    for (const field of Object.values(value)) freeze(field)
    Object.freeze(value)
  }
  return value
}

export const STREET_MODEL_METER_TO_SCENE = 100 // Existing studio scene geometry uses centimetres.
export const STREET_MODEL_ASSET_REVISION = 'v1'
export const STREET_MODEL_LICENSE = 'MIT'
export const STREET_MODEL_AXES = freeze({ up: '+Y', nose: '+Z', axle: 'X', handedness: 'right' })

export const STREET_MODELS = freeze([
  {
    "category": "DECK",
    "key": "DECK-001--width-8-25-length-31-95-wheelbase-14-25",
    "productKey": "DECK-001",
    "assetId": "deck-powell-flight-243-k26-825",
    "url": "/board-studio/parts/v1/deck-powell-flight-243-k26-825.glb",
    "sha256": "b0ba81cea07ad0f99ca3dca5fccdb8e08d639565f47607b09409d499ae9f3e19",
    "bytes": 248388,
    "units": "m",
    "dimensions": {
      "widthInch": 8.25,
      "lengthInch": 31.95,
      "wheelbaseInch": 14.25,
      "noseInch": 6.88,
      "tailInch": 6.63
    },
    "anchors": {
      "frontTruck": [
        0,
        -0.0103,
        0.205175
      ],
      "rearTruck": [
        0,
        -0.0103,
        -0.205175
      ],
      "gripNode": "Illustrative_grip_layer"
    },
    "sourceUrl": "https://powell-peralta.com/powell-peralta-skeleton-silver-foil-flight-skateboard-deck-8-25-k26",
    "sourceLabel": "Powell Peralta · Skeleton Silver Foil FLIGHT 官方尺寸",
    "studySourceUrl": "https://powell-peralta.com/powell-peralta-spencer-semien-dreads-flight-skateboard-deck-8-25-x-31-95-shape-243-k26"
  },
  {
    "category": "TRUCK",
    "key": "TRUCK-001--size-144-stage-11-standard",
    "productKey": "TRUCK-001",
    "assetId": "truck-independent-stage11-standard-144",
    "url": "/board-studio/parts/v1/truck-independent-stage11-standard-144.glb",
    "sha256": "8f9fa41fad549497ecfbccd02cda58ac93fba187798b14b709fc8e0b6674c12e",
    "bytes": 51896,
    "units": "m",
    "dimensions": {
      "axleWidthInch": 8.25,
      "heightMm": 55,
      "color": "polished silver"
    },
    "anchors": {
      "axle": [
        0,
        -0.055,
        0
      ],
      "shaftClearanceM": 0.0023,
      "frontRotateY": 0,
      "rearRotateY": 3.141592653589793
    },
    "sourceUrl": "https://nhsskatedirect.com/products/stage-11-polished-standard-skateboard-trucks-independent",
    "sourceLabel": "NHS · 品牌产品规格"
  },
  {
    "category": "TRUCK",
    "key": "TRUCK-001--size-149-stage-11-standard",
    "productKey": "TRUCK-001",
    "assetId": "truck-independent-stage11-standard-149",
    "url": "/board-studio/parts/v1/truck-independent-stage11-standard-149.glb",
    "sha256": "57ca9655b1566018d3b85ea0473297387ec3416ed13b6576007796eb9b2f40fe",
    "bytes": 51896,
    "units": "m",
    "dimensions": {
      "axleWidthInch": 8.5,
      "heightMm": 55,
      "color": "polished silver"
    },
    "anchors": {
      "axle": [
        0,
        -0.055,
        0
      ],
      "shaftClearanceM": 0.0023,
      "frontRotateY": 0,
      "rearRotateY": 3.141592653589793
    },
    "sourceUrl": "https://nhsskatedirect.com/products/stage-11-polished-standard-skateboard-trucks-independent",
    "sourceLabel": "NHS · 品牌产品规格"
  },
  {
    "category": "WHEEL",
    "key": "WHEEL-001--diameter-52-hardness-99a-shape-formula-four-classic",
    "productKey": "WHEEL-001",
    "assetId": "wheel-spitfire-f4-classic-99a-52",
    "url": "/board-studio/parts/v1/wheel-spitfire-f4-classic-99a-52.glb",
    "sha256": "040966800e94125baaba5220be5330fc1c1e1b7cafed0cabd8e743b08533eb1d",
    "bytes": 52220,
    "units": "m",
    "dimensions": {
      "diameterMm": 52,
      "widthMm": 32,
      "contactWidthMm": 15.5,
      "hardnessDuro": 99
    },
    "anchors": {
      "hub": [
        0,
        0,
        0
      ],
      "rightRotateY": 0,
      "leftRotateY": 3.141592653589793
    },
    "sourceUrl": "https://www.spitfirewheels.com/formulafour/",
    "sourceLabel": "Spitfire · Classic 官方规格"
  },
  {
    "category": "WHEEL",
    "key": "WHEEL-001--diameter-54-hardness-99a-shape-formula-four-classic",
    "productKey": "WHEEL-001",
    "assetId": "wheel-spitfire-f4-classic-99a-54",
    "url": "/board-studio/parts/v1/wheel-spitfire-f4-classic-99a-54.glb",
    "sha256": "48e80c3966ec701d53f92a011ce33c390815c6a12566287db48d52ae3c2ce8a4",
    "bytes": 52212,
    "units": "m",
    "dimensions": {
      "diameterMm": 54,
      "widthMm": 33.5,
      "contactWidthMm": 16.5,
      "hardnessDuro": 99
    },
    "anchors": {
      "hub": [
        0,
        0,
        0
      ],
      "rightRotateY": 0,
      "leftRotateY": 3.141592653589793
    },
    "sourceUrl": "https://www.spitfirewheels.com/formulafour/",
    "sourceLabel": "Spitfire · Classic 官方规格"
  }
])

const byKey = new Map(STREET_MODELS.map(model => [model.key, model]))
const matches = (v, expected) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v - expected) <= 1e-6

// Identity lookup only. Renderers should use streetModelForSelection when real specs are available.
export function streetModelFor(category, variantKey) {
  if (typeof category !== 'string' || typeof variantKey !== 'string') return null
  const model = byKey.get(variantKey)
  return model?.category === category ? model : null
}

// Fail closed on old/contradictory rows, including the v2 wheel sizes before the reviewed pilot overlay.
// Missing fields must not be satisfied by scene defaults or inferred from a similar name.
export function streetModelForSelection(category, selection) {
  const model = streetModelFor(category, selection?.key)
  const specs = selection?.specs
  if (!model || !specs || typeof specs !== 'object'
      || (selection.productKey != null && selection.productKey !== model.productKey)
      || (selection.category != null && selection.category !== category)) return null
  const d = model.dimensions
  if (category === 'DECK') {
    return matches(specs.widthInch, d.widthInch) && matches(specs.lengthInch, d.lengthInch) &&
      matches(specs.wheelbaseInch, d.wheelbaseInch)
      && (specs.noseInch == null || matches(specs.noseInch, d.noseInch))
      && (specs.tailInch == null || matches(specs.tailInch, d.tailInch)) ? model : null
  }
  if (category === 'TRUCK') {
    return matches(specs.axleWidthInch, d.axleWidthInch) && matches(specs.heightMm, d.heightMm) &&
      (specs.construction == null || specs.construction === 'Stage 11 Standard')
      && (specs.sizeCode == null || String(specs.sizeCode) === model.key.split('--size-')[1].split('-')[0]) ? model : null
  }
  return matches(specs.diameterMm, d.diameterMm) && matches(specs.widthMm, d.widthMm) &&
    matches(specs.contactPatchMm, d.contactWidthMm) && matches(specs.hardnessValue, d.hardnessDuro)
    && specs.hardnessScale === 'A' && (specs.shape == null || specs.shape === 'Formula Four Classic') ? model : null
}
