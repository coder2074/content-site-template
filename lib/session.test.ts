import { describe, expect, it } from 'vitest'
import { newSession, readSession, SESSION_MAX_AGE_SECONDS, signSession } from './session'
import { safeNextPath } from './signInRedirect'

const SECRET = 'a-long-test-secret-for-the-site'
const NOW = 1_800_000_000

describe('session cookie', () => {
  it('round-trips a session, including non-ASCII emails', async () => {
    const session = newSession('member-1', 'nonnà@example.com', NOW)
    expect(session.exp).toBe(NOW + SESSION_MAX_AGE_SECONDS)
    const cookie = await signSession(session, SECRET)
    expect(await readSession(cookie, SECRET, NOW + 1)).toEqual(session)
  })

  it('rejects a cookie signed with another secret', async () => {
    const cookie = await signSession(newSession('m', 'x@example.com', NOW), 'other-secret')
    expect(await readSession(cookie, SECRET, NOW)).toBeNull()
  })

  it('rejects a tampered payload', async () => {
    const cookie = await signSession(newSession('m', 'x@example.com', NOW), SECRET)
    const [, signature] = cookie.split('.')
    const forged = btoa(JSON.stringify({ mid: 'admin', email: 'x@example.com', exp: NOW + 999 })).replace(/=+$/, '')
    expect(await readSession(`${forged}.${signature}`, SECRET, NOW)).toBeNull()
  })

  it('rejects an expired session', async () => {
    const cookie = await signSession(newSession('m', 'x@example.com', NOW), SECRET)
    expect(await readSession(cookie, SECRET, NOW + SESSION_MAX_AGE_SECONDS)).toBeNull()
  })

  it.each([undefined, '', 'abc', 'a.b.c', '!!!.###', 'e30.'])('rejects malformed value %j', async value => {
    expect(await readSession(value, SECRET, NOW)).toBeNull()
  })

  it('rejects everything without a secret', async () => {
    const cookie = await signSession(newSession('m', 'x@example.com', NOW), SECRET)
    expect(await readSession(cookie, undefined, NOW)).toBeNull()
  })

  it('rejects a signed payload with the wrong shape', async () => {
    const cookie = await signSession({ mid: 'm', email: 'x@example.com', exp: 'never' } as never, SECRET)
    expect(await readSession(cookie, SECRET, NOW)).toBeNull()
  })
})

describe('safeNextPath', () => {
  it.each([
    ['/blog/lasagna/', '/blog/lasagna/'],
    ['/blog/?tag=soup', '/blog/?tag=soup'],
    [null, '/'],
    ['', '/'],
    ['https://evil.example', '/'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    ['/sign-in/', '/'],
    ['/auth/verify/', '/'],
    ['/a\nb', '/'],
  ])('%j → %j', (input, expected) => {
    expect(safeNextPath(input)).toBe(expected)
  })
})
