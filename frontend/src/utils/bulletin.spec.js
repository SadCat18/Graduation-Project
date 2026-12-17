import { describe, expect, it } from 'vitest'
import { bulletinQuery, isHistoricalBulletin } from './bulletinDisplay'
import { prepareBulletin } from './bulletinSubmission'

const form = {
  title: ' 平地公开课 ', content: ' 自带护具。 ', imageUrls: '/upload/images/example.jpg',
  bulletinType: '活动通知', region: '成都市成华区',
  start: '2027-01-09T15:00', end: '2027-01-09T17:00', deadline: '2027-01-08T18:00'
}

describe('bulletin list state', () => {
  it('round-trips only valid list parameters and clamps page numbers', () => {
    const state = { type: '官方公告', sort: 'hot', archive: '1', page: '2' }
    expect(bulletinQuery({ ...state, returnTo: 'https://example.invalid' })).toEqual(state)
    expect(bulletinQuery({ type: ['赛事快讯'], sort: 'city', archive: true, page: '-2' })).toEqual({})
    expect(bulletinQuery({ page: '199' }, 3)).toEqual({ page: '3' })
    expect(bulletinQuery({ page: '2' }, 0)).toEqual({})
  })

  it('groups time-sensitive and relative notices by age without expiring evergreen material', () => {
    const now = Date.parse('2026-12-17T11:00:00Z')
    const old = { title: '护具选择指南', createTime: '2026-04-01T10:00:00Z' }
    expect(isHistoricalBulletin({ ...old, bulletinType: '场地通知' }, now)).toBe(true)
    expect(isHistoricalBulletin({ ...old, bulletinType: '经验分享' }, now)).toBe(false)
    expect(isHistoricalBulletin({ title: '本周试滑', createTime: '2026-12-06T08:00:00Z' }, now)).toBe(true)
    expect(isHistoricalBulletin({ title: '本周试滑', createTime: null }, now)).toBe(false)
  })
})

describe('bulletin submission through the existing body-only API', () => {
  it('adds the displayed event details once without adding unsupported fields or mutating the draft', () => {
    const first = prepareBulletin(form)
    expect(first.errors).toEqual({})
    expect(first.payload).toEqual({
      title: '平地公开课', bulletinType: form.bulletinType, imageUrls: form.imageUrls,
      content: '地区：成都市成华区\n开始时间：2027-01-09 15:00\n结束时间：2027-01-09 17:00\n报名截止：2027-01-08 18:00\n\n自带护具。'
    })
    expect(prepareBulletin(form)).toEqual(first)
    expect(form.content).toBe(' 自带护具。 ')
  })

  it('drops invisible event values on category changes, even when the draft still has dates', () => {
    const inactive = { ...form, end: 'bad-date' }
    expect(prepareBulletin({ ...inactive, bulletinType: '经验分享' }).payload.content).toBe('自带护具。')
    expect(prepareBulletin({ ...inactive, bulletinType: '同城动态' }).payload.content).toBe('地区：成都市成华区\n\n自带护具。')
    const place = prepareBulletin({ ...form, bulletinType: '场地通知', end: '' })
    expect(place.errors).toEqual({})
    expect(place.payload.content).toContain('生效时间')
    expect(place.payload.content).not.toContain('报名截止')
  })

  it('rejects missing event facts, impossible dates, reversed windows and late deadlines', () => {
    expect(Object.keys(prepareBulletin({ ...form, region: ' ', start: '', end: '' }).errors)).toEqual(['region', 'start', 'end'])
    expect(prepareBulletin({ ...form, start: '2027-02-29T15:00' }).errors.start).toBeTruthy()
    expect(prepareBulletin({ ...form, end: form.start }).errors.end).toBeTruthy()
    expect(prepareBulletin({ ...form, deadline: '2027-01-10T15:00' }).errors.deadline).toBeTruthy()
  })

  it('validates the combined payload, not just the visible body length', () => {
    const tooLong = prepareBulletin({ ...form, content: '滑'.repeat(5000) })
    expect(tooLong.errors.content).toMatch(/5000/)
    expect(prepareBulletin({ ...form, content: '\n' }).errors.content).toBeTruthy()
  })
})
