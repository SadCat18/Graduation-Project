// LocalDateTime from the activity API is a China wall clock, never the viewer's time zone.
// Offset-bearing timestamps (including saved board snapshots) already represent an instant.
export function chinaTimestamp(value) {
  if (typeof value !== 'string') return NaN
  const text = value.trim().replace(' ', 'T')
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i.test(text)) return NaN
  return Date.parse(/(Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text}+08:00`)
}

const chinaClock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
})

export function formatChinaTime(value) {
  const valueMs = chinaTimestamp(value)
  if (!Number.isFinite(valueMs)) return '时间待确认'
  const parts = Object.fromEntries(chinaClock.formatToParts(valueMs).map(part => [part.type, part.value]))
  return `${parts.year}年${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute}（北京时间）`
}

// Never "correct" historical user prose. Warn when it cites clock times that omit the registered time.
export function hasDifferentTime(time, ...descriptions) {
  const stamp = chinaTimestamp(time)
  if (!Number.isFinite(stamp)) return false
  const at = formatChinaTime(time).match(/\d{2}:\d{2}/)?.[0]
  const mentions = [...descriptions.join(' ').matchAll(/(?:^|[^\d])([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)/g)]
  return mentions.length > 0 && !mentions.some(([,hour,minute]) => `${hour.padStart(2,'0')}:${minute}` === at)
}
