const types = {
  POST: '帖子', ACTIVITY: '活动', PLACE: '场地', VIDEO: '教学', TRICK: '动作', NEWS: '资讯', BULLETIN: '快讯'
}

// Preserve each distinct destination. Only fold same-title news for display;
// similarly named venues, posts and tutorials can be completely different.
export function groupResults(rows) {
  const seen = new Set()
  const sameTitle = new Map()
  const result = []
  for (const row of rows) {
    const path = row?.routePath
    if (typeof path !== 'string' || !/^\/(?!\/)/.test(path) || /[\\\u0000-\u001f]/.test(path) || seen.has(path)) continue
    seen.add(path)
    const title = String(row.title || '').trim() || types[row.type] || '查看详情'
    const text = String(row.summary || '').trim()
    const summary = text === title || /^(\d)\1{5,}$/.test(text) ? '' : text
    const item = {
      label: types[row.type] || '内容',
      time: String(row.createTime || '').slice(0, 10),
      title, summary, path
    }
    const key = row.type === 'NEWS' && row.title && title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
    if (key && sameTitle.has(key)) {
      sameTitle.get(key).related.push(item)
      continue
    }
    const group = { ...item, related: [] }
    if (key) sameTitle.set(key, group)
    result.push(group)
  }
  return result
}

export function resultLocation(router, path) {
  const target = router.resolve(path)
  if (/^\/videos\//.test(target.path)) {
    return { path: target.path, query: { ...target.query, from: 'home' }, hash: target.hash }
  }
  if (/^\/(?:community\/post|news|bulletins)\//.test(target.path)) {
    return { path: target.path, query: { ...target.query, source: 'home-search' }, hash: target.hash }
  }
  return path
}

/** Keep enough context to explain a match without dumping the full post. */
export function searchExcerpt(value, keyword, limit = 88) {
  const text = String(value || '').trim().replace(/\s+/g, ' ')
  const needle = String(keyword || '').trim()
  const match = needle ? text.search(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu')) : -1
  const chars = Array.from(text)
  const index = match < 0 ? -1 : Array.from(text.slice(0, match)).length
  const length = Array.from(needle).length
  const start = index > Math.floor(limit / 2) ? index - Math.floor(limit / 3) : 0
  const end = Math.min(chars.length, start + limit)
  const slice = (from, to) => chars.slice(from, to).join('')
  const head = start ? '…' : ''
  const tail = end < chars.length ? '…' : ''
  if (match < 0) return { before: head + slice(start, end) + tail, match: '', after: '' }
  return {
    before: head + slice(start, index),
    match: slice(index, Math.min(index + length, end)),
    after: slice(index + length, end) + tail
  }
}
