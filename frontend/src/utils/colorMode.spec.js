import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COLOR_MODE_KEY, readColorMode, writeColorMode } from './colorMode'
import { clearAuth } from './auth'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

describe('color mode', () => {
  it('keeps the original light mode when no valid preference exists', () => {
    expect(readColorMode()).toBe('light')
    localStorage.setItem(COLOR_MODE_KEY, 'garbage')
    expect(readColorMode()).toBe('light')
  })
  it('saves dark mode independently of the authentication namespace', () => {
    writeColorMode('dark')
    clearAuth()
    expect(readColorMode()).toBe('dark')
    writeColorMode('light')
    expect(readColorMode()).toBe('light')
  })
  it('does not throw when local storage is unavailable', () => {
    const denied = () => { throw new Error('blocked') }
    vi.stubGlobal('localStorage', { getItem: denied, setItem: denied })
    expect(readColorMode()).toBe('light')
    expect(() => writeColorMode('dark')).not.toThrow()
  })
})
