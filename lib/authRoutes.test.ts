import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { handleAuthRoute } from './authRoutes'
import { readSession, SESSION_COOKIE, SIGNED_IN_COOKIE } from './session'
import { isMember, siteLoginEnv } from './siteLogin'

const SITE = 'https://recipes.example.com'
const SECRET = 'a-long-test-secret-for-the-site'

function post(path: string, body: unknown, origin: string | null = SITE, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...extra }
  if (origin) headers.origin = origin
  return new NextRequest(`${SITE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
}

function apiReply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('auth routes', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.stubEnv('SITE_LOGIN_API_URL', 'https://api.example.com/')
    vi.stubEnv('SITE_ID', 'family-recipes')
    vi.stubEnv('SITE_LOGIN_SECRET', SECRET)
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockReset()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('request-link calls the API with the site credentials, origin and visitor IP', async () => {
    fetchMock.mockResolvedValue(apiReply(200, { success: true }))
    const res = await handleAuthRoute(post('/auth/request-link/', { email: ' x@example.com ' }, SITE, { 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }))
    expect(res.status).toBe(200)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.example.com/api/site-login/request-link')
    expect(init.headers).toMatchObject({ 'X-Site-Id': 'family-recipes', Authorization: `Bearer ${SECRET}` })
    expect(JSON.parse(init.body)).toEqual({ email: 'x@example.com', origin: SITE, client_ip: '1.2.3.4' })
  })

  it("request-link passes the API's message for rate limits", async () => {
    fetchMock.mockResolvedValue(apiReply(429, { detail: 'Too many sign-in requests.' }))
    const res = await handleAuthRoute(post('/auth/request-link/', { email: 'x@example.com' }))
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'Too many sign-in requests.' })
  })

  it('request-link: API down = a friendly 502', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))
    const res = await handleAuthRoute(post('/auth/request-link/', { email: 'x@example.com' }))
    expect(res.status).toBe(502)
  })

  it('verify sets a signed HttpOnly session cookie and the marker cookie', async () => {
    fetchMock.mockResolvedValue(apiReply(200, { member_id: 'm-1', email: 'x@example.com' }))
    const res = await handleAuthRoute(post('/auth/verify/', { token: 'tok' }))
    expect(res.status).toBe(200)
    const session = res.cookies.get(SESSION_COOKIE)!
    expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' })
    expect(await readSession(session.value, SECRET)).toMatchObject({ mid: 'm-1', email: 'x@example.com' })
    expect(res.cookies.get(SIGNED_IN_COOKIE)).toMatchObject({ value: '1', httpOnly: false })
  })

  it('verify: a used or expired token is a 401 and sets no cookie', async () => {
    fetchMock.mockResolvedValue(apiReply(401, { detail: 'invalid' }))
    const res = await handleAuthRoute(post('/auth/verify/', { token: 'tok' }))
    expect(res.status).toBe(401)
    expect(res.cookies.get(SESSION_COOKIE)).toBeUndefined()
  })

  it('sign-out clears both cookies', async () => {
    const res = await handleAuthRoute(post('/auth/sign-out/', {}))
    expect(res.cookies.get(SESSION_COOKIE)).toMatchObject({ value: '', maxAge: 0 })
    expect(res.cookies.get(SIGNED_IN_COOKIE)).toMatchObject({ value: '', maxAge: 0 })
  })

  it.each([null, 'https://evil.example'])('rejects cross-origin POSTs (origin %j)', async origin => {
    const res = await handleAuthRoute(post('/auth/verify/', { token: 'tok' }, origin))
    expect(res.status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('only POST, only known paths', async () => {
    const get = new NextRequest(`${SITE}/auth/verify/`)
    expect((await handleAuthRoute(get)).status).toBe(404)
    expect((await handleAuthRoute(post('/auth/other/', {}))).status).toBe(404)
  })

  it('without the login env vars, sign-in is unavailable (503)', async () => {
    vi.stubEnv('SITE_LOGIN_SECRET', '')
    const res = await handleAuthRoute(post('/auth/request-link/', { email: 'x@example.com' }))
    expect(res.status).toBe(503)
  })
})

describe('isMember', () => {
  const env = siteLoginEnv({ SITE_LOGIN_API_URL: 'https://api.example.com', SITE_ID: 's', SITE_LOGIN_SECRET: 'k' })!

  it('yes only for a 200 naming the same member, cached 60 s', async () => {
    const fetchFn = vi.fn().mockResolvedValue(apiReply(200, { member_id: 'm-1', is_member: true }))
    expect(await isMember(env, 'm-1', fetchFn)).toBe(true)
    expect(fetchFn.mock.calls[0][0]).toBe('https://api.example.com/api/site-login/members/m-1')
    expect(fetchFn.mock.calls[0][1].next).toEqual({ revalidate: 60 })
  })

  it('removed member, wrong member, error or API down = not signed in', async () => {
    expect(await isMember(env, 'm-1', vi.fn().mockResolvedValue(apiReply(200, { member_id: 'm-1', is_member: false })))).toBe(false)
    expect(await isMember(env, 'm-1', vi.fn().mockResolvedValue(apiReply(200, { member_id: 'm-2', is_member: true })))).toBe(false)
    expect(await isMember(env, 'm-1', vi.fn().mockResolvedValue(apiReply(404, { detail: 'Not a member' })))).toBe(false)
    expect(await isMember(env, 'm-1', vi.fn().mockRejectedValue(new Error('down')))).toBe(false)
  })

  it('siteLoginEnv needs all three values', () => {
    expect(siteLoginEnv({ SITE_ID: 's', SITE_LOGIN_SECRET: 'k' })).toBeNull()
  })
})
