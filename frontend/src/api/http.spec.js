import { afterEach, beforeEach, expect, it } from 'vitest'
import http from './http'
import { api } from './index'
import { getRole, getToken, setAuth } from '../utils/auth'

const adapter = http.defaults.adapter
beforeEach(() => {
  window.history.replaceState({}, '', '/login')
  setAuth('SESSION_A', 'ADMIN', 'local-test')
})
afterEach(() => {
  http.defaults.adapter = adapter
  localStorage.clear()
  window.history.replaceState({}, '', '/')
})

function fail(config, code, asEnvelope) {
  const data = { code, message: '拒绝请求' }
  if (asEnvelope) return { status: 200, config, data }
  throw { response: { status: code, config, data } }
}

for (const asEnvelope of [false, true]) {
  const kind = asEnvelope ? 'application code' : 'HTTP status'
  it(kind + ' 403 rejects the request without logging out', async () => {
    http.defaults.adapter = async config => fail(config, 403, asEnvelope)
    await expect(http.get('/api/user/my-content')).rejects.toThrow('拒绝请求')
    expect(getToken()).toBe('SESSION_A')
    expect(getRole()).toBe('ADMIN')
  })

  it(kind + ' 401 clears the current session', async () => {
    http.defaults.adapter = async config => fail(config, 401, asEnvelope)
    await expect(http.get('/api/user/profile')).rejects.toThrow('拒绝请求')
    expect(getToken()).toBe('')
    expect(getRole()).toBe('')
  })

  it(kind + ' 401 from a previous login cannot clear the new session', async () => {
    let sent
    http.defaults.adapter = async config => {
      sent = config.headers.Authorization
      return fail(config, 401, asEnvelope)
    }
    const pending = http.get('/api/user/my-content')
    setAuth('SESSION_B', 'USER', 'other-local-user')
    await expect(pending).rejects.toThrow('拒绝请求')
    expect(sent).toBe('Bearer SESSION_A')
    expect(getToken()).toBe('SESSION_B')
    expect(getRole()).toBe('USER')
  })
}

it('removes the upload timeout only for private videos', async () => {
  const timeouts = []
  http.defaults.adapter = async config => {
    timeouts.push(config.timeout)
    return { status: 200, config, data: { code: 200, data: {} } }
  }
  for (const type of ['video/mp4', 'video/quicktime', 'video/x-m4v', 'video/webm', 'image/jpeg', 'application/pdf', 'audio/wav']) {
    await api.sendPrivateAttachment(7, new File(['a'], 'sample', { type }))
  }
  expect(timeouts).toEqual([0, 0, 0, 0, 120000, 120000, 120000])
})
