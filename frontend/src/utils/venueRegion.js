const clean = value => typeof value === 'string' ? value.trim() : ''

export function normalizeCity(input, directory) {
  const raw = clean(input)
  const match = directory.filter(row => row.city === raw || row.city === `${raw}市`)
  return match.length === 1 ? match[0].city : raw
}

// Legacy places have name and address but no structured region or coordinates.
// Only accept an unambiguous administrative prefix. Never infer a city from the title.
export function venueRegion(place, directory = []) {
  const address = clean(place?.address)
  const province = clean(place?.province)
  const city = normalizeCity(place?.city, directory)
  const district = clean(place?.district)
  const candidates = directory.filter(row => {
    if (province && row.province !== province) return false
    if (city) return city === row.city
    return address.startsWith(row.city) || address.startsWith(row.province + row.city)
  })
  if (candidates.length !== 1) return { province, city, district }
  const match = candidates[0]
  const rest = address.startsWith(match.province + match.city)
    ? address.slice(match.province.length + match.city.length)
    : address.startsWith(match.city) ? address.slice(match.city.length) : ''
  const districts = match.districts.filter(name => district ? district === name : rest.startsWith(name))
  return { province: match.province, city: match.city, district: districts.length === 1 ? districts[0] : '' }
}

export function venueMatches(place, filter, directory) {
  if (!filter.city && !filter.district) return true
  const { city, district } = venueRegion(place, directory)
  return (!filter.city || city === normalizeCity(filter.city, directory)) && (!filter.district || district === filter.district)
}

export function locationPoint(item) {
  if (item?.longitude == null || item?.latitude == null) return null
  if ([item.latitude, item.longitude].some(x => !['number', 'string'].includes(typeof x) || !String(x).trim())) return null
  const lng = Number(item.longitude), lat = Number(item.latitude)
  if (!(Math.abs(lng) <= 180 && Math.abs(lat) <= 90) || (!lng && !lat)) return null
  return [lng, lat]
}

export function mapSearchLink(item) {
  const text = [item?.city, item?.name || item?.place, item?.address].map(clean).filter(Boolean).join(' ')
  return text ? `https://uri.amap.com/search?keyword=${encodeURIComponent(text)}&callnative=0` : ''
}

// Keep a distinct meeting venue but don't repeat region prefixes already in an address.
export function activityAddressLabel(item) {
  const primary = [...new Set([clean(item?.place), clean(item?.address)].filter(Boolean))]
  const region = [...new Set([clean(item?.city), clean(item?.district)].filter(Boolean))]
    .filter(name => !primary.some(text => text.includes(name)))
  return [...region, ...primary].join(' · ')
}
