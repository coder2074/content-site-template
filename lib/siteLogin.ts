// lib/siteLogin.ts
// Server-side calls from a login site to the API's /api/site-login (members,
// one-time sign-in links). Used by proxy.ts only. The site authenticates with
// SITE_ID + SITE_LOGIN_SECRET; the API sets these (and SITE_LOGIN_API_URL) on
// Vercel at publish when access control is on.

export interface SiteLoginEnv {
  apiUrl: string
  siteId: string
  secret: string
}

/** The login env vars, or null if any is missing (then nobody can sign in: fail closed). */
export function siteLoginEnv(env: Record<string, string | undefined> = process.env): SiteLoginEnv | null {
  const apiUrl = env.SITE_LOGIN_API_URL
  const siteId = env.SITE_ID
  const secret = env.SITE_LOGIN_SECRET
  if (!apiUrl || !siteId || !secret) return null
  return { apiUrl: apiUrl.replace(/\/+$/, ''), siteId, secret }
}

type FetchLike = (url: string, init?: RequestInit & { next?: { revalidate?: number } }) => Promise<Response>

function headers(env: SiteLoginEnv): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'X-Site-Id': env.siteId,
    Authorization: `Bearer ${env.secret}`,
  }
}

export interface ApiResult<T> {
  ok: boolean
  status: number
  data: T | null
  /** The API's message for the visitor (detail), when it sent one */
  message: string | null
}

async function call<T>(fetchFn: FetchLike, url: string, init: RequestInit & { next?: { revalidate?: number } }): Promise<ApiResult<T>> {
  try {
    const res = await fetchFn(url, init)
    const body = (await res.json().catch(() => null)) as (T & { detail?: unknown }) | null
    const detail = body && typeof body.detail === 'string' ? body.detail : null
    return { ok: res.ok, status: res.status, data: res.ok ? body : null, message: detail }
  } catch {
    return { ok: false, status: 0, data: null, message: null }
  }
}

/** Ask the API to email a sign-in link. Non-members get the same answer (nothing is sent). */
export function requestLink(env: SiteLoginEnv, email: string, origin: string, clientIp: string | null, fetchFn: FetchLike = fetch) {
  return call<{ success: boolean }>(fetchFn, `${env.apiUrl}/api/site-login/request-link`, {
    method: 'POST',
    headers: headers(env),
    body: JSON.stringify({ email, origin, client_ip: clientIp }),
    cache: 'no-store',
  })
}

/** Use up a sign-in token; on success the API names the member. */
export function verifyToken(env: SiteLoginEnv, token: string, fetchFn: FetchLike = fetch) {
  return call<{ member_id: string; email: string }>(fetchFn, `${env.apiUrl}/api/site-login/verify`, {
    method: 'POST',
    headers: headers(env),
    body: JSON.stringify({ token }),
    cache: 'no-store',
  })
}

/**
 * Is this still a member? Cached for 60 s, so a removed member is signed out within
 * about a minute. The API always answers 200 with is_member: Next's fetch cache only
 * replaces a cached answer with a successful response (a 404 would keep the old yes),
 * and it keeps the last answer while the API is unreachable.
 * Anything but a yes (no, error with nothing cached) = not signed in: fails closed.
 */
export async function isMember(env: SiteLoginEnv, memberId: string, fetchFn: FetchLike = fetch): Promise<boolean> {
  const result = await call<{ member_id: string; is_member: boolean }>(
    fetchFn,
    `${env.apiUrl}/api/site-login/members/${encodeURIComponent(memberId)}`,
    { headers: headers(env), next: { revalidate: 60 } },
  )
  return result.ok && result.data?.member_id === memberId && result.data.is_member === true
}
