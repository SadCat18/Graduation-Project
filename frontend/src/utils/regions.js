// Pinned MIT snapshot; provenance and coverage: public/regions/README.md.
// The snapshot includes both six-digit administrative codes and nine-digit township codes.
function requireRegionGroup(group) {
  if (!group || typeof group !== 'object' || Array.isArray(group) || !Object.keys(group).length ||
    Object.entries(group).some(([code, name]) => !/^\d{6}(?:\d{3})?$/.test(code) || typeof name !== 'string' || !name.trim())) {
    throw new Error('地区资料格式错误')
  }
  return group
}

async function fetchRegions() {
  const controller = new AbortController()
  let timer
  try {
    const data = await Promise.race([
      fetch('/regions/china-area-5.0.1.json', { signal: controller.signal }).then(async response => {
        if (!response.ok) throw new Error('地区资料加载失败')
        return response.json()
      }),
      new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('地区资料加载超时')) }, 10000) })
    ])
    requireRegionGroup(data?.['86'])
    return data
  } finally { clearTimeout(timer) }
}

function options(data, level, province, city) {
  const provinces = data['86']
  if (level === 'province') return Object.values(provinces)
  const provinceCode = Object.keys(provinces).find(key => provinces[key] === province)
  if (!provinceCode) throw new Error('省份资料不可用')
  const cities = requireRegionGroup(data[provinceCode])
  const municipality = ['110000', '120000', '310000', '500000'].includes(provinceCode)
  const directDistricts = ['810000', '820000'].includes(provinceCode)
  if (municipality || directDistricts) {
    if (level === 'city') return [province]
    if (city !== province) throw new Error('城市资料不可用')
    return directDistricts ? Object.values(cities) : Object.keys(cities).flatMap(code => Object.values(requireRegionGroup(data[code])))
  }
  const entries = Object.entries(cities).flatMap(([code, name]) =>
    /直辖县级行政区划/.test(name) ? Object.entries(requireRegionGroup(data[code])) : [[code, name]])
  if (level === 'city') return entries.map(([, name]) => name)
  const entry = entries.find(([, name]) => name === city)
  if (!entry) throw new Error('城市资料不可用')
  // A province-direct county is already the final level, not a missing district table.
  if (!Object.hasOwn(cities, entry[0])) return []
  return Object.values(requireRegionGroup(data[entry[0]])).filter(name => name !== '市辖区')
}

export async function regionOptions(level, province = '', city = '') {
  return options(await fetchRegions(), level, province, city)
}

export async function cityDirectory() {
  const data = await fetchRegions()
  return options(data, 'province').flatMap(province =>
    options(data, 'city', province).map(city => ({
      province, city, districts: options(data, 'district', province, city)
    }))
  )
}
