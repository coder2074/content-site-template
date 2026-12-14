// lib/session.ts
// The signed-in visitor's session cookie on login sites (email magic links).
// Stateless: base64url(JSON {mid, email, exp}) + "." + base64url(HMAC-SHA256),
// signed with the site's SITE_LOGIN_SECRET. Web Crypto only, so proxy.ts and
// tests can use it. The proxy also asks the API whether the member still
// exists (lib/siteLogin.ts), so removing a member signs them out within a minute.

export const SESSION_COOKIE = 'site_session'
/** Not HttpOnly and holds nothing secret: lets the page show "Sign out" (components/SignOutLink.tsx). */
export const SIGNED_IN_COOKIE = 'site_signed_in'
export const SESSION_MAX_AGE_SECONDS = 14 * 24 * 60 * 60

export interface SessionData {
  /** Member id (site_members.id in the API) */
  mid: string
  email: string
  /** Expiry, seconds since the epoch */
  exp: number
}

const encoder = new TextEncoder()

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

function hmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage])
}

export async function signSession(data: SessionData, secret: string): Promise<string> {
  const payload = toBase64Url(encoder.encode(JSON.stringify(data)))
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), encoder.encode(payload))
  return `${payload}.${toBase64Url(new Uint8Array(signature))}`
}

/** The session in a cookie value, or null if it's missing, forged, malformed or expired. */
export async function readSession(
  value: string | undefined,
  secret: string | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<SessionData | null> {
  if (!value || !secret) return null
  const [payload, signature, extra] = value.split('.')
  if (!payload || !signature || extra !== undefined) return null
  const signatureBytes = fromBase64Url(signature)
  if (!signatureBytes) return null
  // crypto.subtle.verify compares in constant time
  const valid = await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), signatureBytes, encoder.encode(payload))
  if (!valid) return null
  const payloadBytes = fromBase64Url(payload)
  if (!payloadBytes) return null
  try {
    const data = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<SessionData>
    if (typeof data.mid !== 'string' || typeof data.email !== 'string' || typeof data.exp !== 'number') return null
    if (data.exp <= nowSeconds) return null
    return { mid: data.mid, email: data.email, exp: data.exp }
  } catch {
    return null
  }
}

export function newSession(memberId: string, email: string, nowSeconds: number = Math.floor(Date.now() / 1000)): SessionData {
  return { mid: memberId, email, exp: nowSeconds + SESSION_MAX_AGE_SECONDS }
}
