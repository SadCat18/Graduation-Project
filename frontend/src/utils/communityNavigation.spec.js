import { describe, expect, it } from 'vitest'
import {
  communityPostLocation, communityRefreshVersion, markCommunityListStale, pickCommunityQuery
} from './communityNavigation.mjs'

describe('community navigation', () => {
  it('preserves only category, sort, page, and keyword on detail links', () => {
    const query = { category: '技巧交流', sort: 'hot', page: '03', keyword: ' ollie ', next: '/admin' }
    expect(communityPostLocation(42, query)).toEqual({
      path: '/community/post/42',
      query: { category: '技巧交流', sort: 'hot', page: '3', keyword: 'ollie' }
    })
  })

  it('discards repeated filters and uses default values for invalid filters', () => {
    expect(pickCommunityQuery({ category: ['技巧交流'], sort: 'unknown', page: ['3'], keyword: 'a'.repeat(201) })).toEqual({})
    expect(pickCommunityQuery({ page: '0', category: '' })).toEqual({})
    expect(communityPostLocation(undefined, {})).toBeNull()
    expect(communityPostLocation('9007199254740993', {})).toBeNull()
    expect(pickCommunityQuery({ sort: 'latest', page: '1' })).toEqual({ sort: 'latest', page: '1' })
  })

  it('invalidates a cached list after a successful publish', () => {
    const cachedVersion = communityRefreshVersion()
    markCommunityListStale()
    expect(communityRefreshVersion()).toBe(cachedVersion + 1)
  })
})
