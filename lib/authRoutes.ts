// lib/authRoutes.ts
// The sign-in endpoints of a login site, answered by proxy.ts (server-rendered
// builds only; static builds have no login, so nothing here runs there):
//   POST /auth/request-link/  {email}  email a one-time link (API decides if the address is a member)
//   POST /auth/verify/        {token}  use up the link's token, set the session cookie
//   POST /auth/sign-out/               clear the session cookie
// Same-origin POSTs only (Origin must be this site), on top of SameSite=Lax cookies.

import { NextResponse, type NextRequest } from 'next/server'
import {
  newSession,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  signSession,
  SIGNED_IN_COOKIE,
} from './session'
import { requestLink, siteLoginEnv, verifyToken, type SiteLoginEnv } from './siteLogin'

export const AUTH_PATH_PREFIX = '/auth/'

const GENERIC_ERROR = "Couldn't reach the sign-in service. Try again in a minute."
const INVALID_LINK = 'This sign-in link is invalid or has expired. Ask for a new one.'

function json(body: Record<string, unknown>, status = 200): NextResponse {
  const response = NextResponse.json(body, { status })
  response.headers.set('Cache-Control', 'no-store')
  response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  return response
}

function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin')
  return !!origin && origin === request.nextUrl.origin
}

function clientIp(request: NextRequest): string | null {
  const forwarded = request.headers.get('x-forwarded-for')
  return forwarded ? forwarded.split(',')[0].trim() || null : null
}

async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body = await request.json()
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function cookieOptions(request: NextRequest, httpOnly: boolean, maxAge: number) {
  return {
    httpOnly,
    secure: request.nextUrl.protocol === 'https:',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  }
}

async function handleRequestLink(request: NextRequest, env: SiteLoginEnv): Promise<NextResponse> {
  const { email } = await readJson(request)
  if (typeof email !== 'string' || !email.trim()) return json({ error: 'Enter your email address.' }, 422)
  const result = await requestLink(env, email.trim(), request.nextUrl.origin, clientIp(request))
  if (result.ok) return json({ ok: true })
  if ([422, 429, 503].includes(result.status) && result.message) return json({ error: result.message }, result.status)
  return json({ error: GENERIC_ERROR }, 502)
}

async function handleVerify(request: NextRequest, env: SiteLoginEnv): Promise<NextResponse> {
  const { token } = await readJson(request)
  if (typeof token !== 'string' || !token) return json({ error: INVALID_LINK }, 401)
  const result = await verifyToken(env, token)
  if (!result.ok || !result.data) {
    return result.status === 401 ? json({ error: INVALID_LINK }, 401) : json({ error: GENERIC_ERROR }, 502)
  }
  const cookie = await signSession(newSession(result.data.member_id, result.data.email), env.secret)
  const response = json({ ok: true })
  response.cookies.set(SESSION_COOKIE, cookie, cookieOptions(request, true, SESSION_MAX_AGE_SECONDS))
  response.cookies.set(SIGNED_IN_COOKIE, '1', cookieOptions(request, false, SESSION_MAX_AGE_SECONDS))
  return response
}

function handleSignOut(request: NextRequest): NextResponse {
  const response = json({ ok: true })
  response.cookies.set(SESSION_COOKIE, '', cookieOptions(request, true, 0))
  response.cookies.set(SIGNED_IN_COOKIE, '', cookieOptions(request, false, 0))
  return response
}

/** Answer a request under /auth/. */
export async function handleAuthRoute(request: NextRequest): Promise<NextResponse> {
  const path = request.nextUrl.pathname.replace(/\/+$/, '')
  if (request.method !== 'POST') return json({ error: 'Not found' }, 404)
  if (!sameOrigin(request)) return json({ error: 'Cross-origin request rejected' }, 403)

  if (path === '/auth/sign-out') return handleSignOut(request)

  const env = siteLoginEnv()
  if (!env) return json({ error: "Sign-in isn't set up on this site yet." }, 503)
  if (path === '/auth/request-link') return handleRequestLink(request, env)
  if (path === '/auth/verify') return handleVerify(request, env)
  return json({ error: 'Not found' }, 404)
}
