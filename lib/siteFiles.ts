// lib/siteFiles.ts
// Where the site's S3 files are read from, and the links its pages use for them.
//
// Static builds (no login): unchanged. Files are public-read; pages fetch
// `${CONTENT_BASE_URL}/<path>` and link images straight to S3.
//
// Login builds (NEXT_PUBLIC_SERVER_RENDERED=true): every file of the site is
// private in S3. The server reads them with a read-only AWS key
// (SITE_READ_AWS_ACCESS_KEY_ID / SITE_READ_AWS_SECRET_ACCESS_KEY, set by the API
// at publish) through pre-signed links, and pages link images to the site's own
// `/media/<path>` route, which checks access (proxy.ts) and redirects to a
// short-lived signed link.
//
// A signed link is made at the start of the hour and works for two hours, so
// it stays the same for an hour: Next's fetch cache (keyed by URL) keeps
// working, and each file is re-read at most once an hour.

const isServerRendered = process.env.NEXT_PUBLIC_SERVER_RENDERED === 'true'

export const MEDIA_PREFIX = '/media/'
const SIGNED_LINK_SECONDS = 2 * 60 * 60

export interface ContentLocation {
  /** e.g. https://bucket.s3.us-east-1.amazonaws.com */
  origin: string
  host: string
  bucket: string
  region: string
  /** The site's folder, e.g. `a1b2c3d4/my-site` (no slashes at the ends) */
  prefix: string
}

/** CONTENT_BASE_URL = https://<bucket>.s3.<region>.amazonaws.com/<site folder> (set by the API). */
export function parseContentBaseUrl(url: string | undefined): ContentLocation | null {
  if (!url) return null
  const match = /^https:\/\/([^/.]+(?:\.[^/.]+)*?)\.s3[.-]([a-z0-9-]+)\.amazonaws\.com\/(.+?)\/*$/.exec(url)
  if (!match) return null
  const [, bucket, region, prefix] = match
  const host = `${bucket}.s3.${region}.amazonaws.com`
  return { origin: `https://${host}`, host, bucket, region, prefix }
}

export interface ReadKey {
  accessKeyId: string
  secretAccessKey: string
}

export function siteReadKey(env: Record<string, string | undefined> = process.env): ReadKey | null {
  const accessKeyId = env.SITE_READ_AWS_ACCESS_KEY_ID
  const secretAccessKey = env.SITE_READ_AWS_SECRET_ACCESS_KEY
  return accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : null
}

// ── AWS Signature V4, query-string form (pre-signed GET), Web Crypto only ──

const encoder = new TextEncoder()

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('')
}

async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
}

async function hmac(key: ArrayBuffer | Uint8Array, text: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(text))
}

/** RFC 3986 encoding as AWS wants it (keeps A-Z a-z 0-9 - _ . ~, and `/` in paths). */
function awsEncode(text: string, keepSlash: boolean): string {
  return Array.from(encoder.encode(text), byte => {
    const ch = String.fromCharCode(byte)
    if (/[A-Za-z0-9\-_.~]/.test(ch) || (keepSlash && ch === '/')) return ch
    return '%' + byte.toString(16).toUpperCase().padStart(2, '0')
  }).join('')
}

function amzDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

/** The start of the hour: signed links stay the same for an hour (see the top of this file). */
export function signingTime(now: Date): Date {
  const t = new Date(now)
  t.setUTCMinutes(0, 0, 0)
  return t
}

/** A pre-signed GET link for `key` (the full S3 key) on `host`. */
export async function presignGet(
  host: string,
  region: string,
  key: string,
  readKey: ReadKey,
  signedAt: Date,
  expiresSeconds: number,
): Promise<string> {
  const datetime = amzDate(signedAt)
  const date = datetime.slice(0, 8)
  const scope = `${date}/${region}/s3/aws4_request`
  const path = '/' + awsEncode(key, true)
  const params: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${readKey.accessKeyId}/${scope}`],
    ['X-Amz-Date', datetime],
    ['X-Amz-Expires', String(expiresSeconds)],
    ['X-Amz-SignedHeaders', 'host'],
  ]
  const query = params
    .map(([k, v]) => `${awsEncode(k, false)}=${awsEncode(v, false)}`)
    .sort()
    .join('&')
  const canonicalRequest = ['GET', path, query, `host:${host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const stringToSign = ['AWS4-HMAC-SHA256', datetime, scope, await sha256Hex(canonicalRequest)].join('\n')

  let signingKey = await hmac(encoder.encode(`AWS4${readKey.secretAccessKey}`), date)
  for (const part of [region, 's3', 'aws4_request']) signingKey = await hmac(signingKey, part)
  const signature = toHex(await hmac(signingKey, stringToSign))

  return `https://${host}${path}?${query}&X-Amz-Signature=${signature}`
}

// ── What the site uses ──────────────────────────────────────────────────────

function loginLocation(): { location: ContentLocation; readKey: ReadKey } {
  const location = parseContentBaseUrl(process.env.CONTENT_BASE_URL)
  const readKey = siteReadKey()
  if (!location || !readKey) {
    throw new Error(
      'This is a login site, so its files are private: it needs CONTENT_BASE_URL and the read-only key ' +
      '(SITE_READ_AWS_ACCESS_KEY_ID, SITE_READ_AWS_SECRET_ACCESS_KEY). The API sets them at publish; ' +
      'add the key in the admin (Site Settings → Read-only AWS key) and publish again.',
    )
  }
  return { location, readKey }
}

/** A signed link to `path` inside the site's folder (login builds), valid for at least an hour. */
export async function signedSiteFileUrl(path: string, now: Date = new Date()): Promise<string> {
  const { location, readKey } = loginLocation()
  return presignGet(location.host, location.region, `${location.prefix}/${path}`, readKey, signingTime(now), SIGNED_LINK_SECONDS)
}

/** Where the server reads `path` (e.g. `site-config.json`) from. */
export async function siteFileUrl(path: string): Promise<string> {
  if (!isServerRendered) return `${process.env.CONTENT_BASE_URL}/${path}`
  return signedSiteFileUrl(path)
}

function siteLinkPattern(baseUrl: string | undefined, flags: string): RegExp | null {
  const location = parseContentBaseUrl(baseUrl)
  if (!location) return null
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(
    `https://${escape(location.bucket)}\\.s3(?:[.-][a-z0-9-]+)?\\.amazonaws\\.com/${escape(location.prefix)}/([^?#\\s"')<>]+)`,
    flags,
  )
}

/**
 * The link a page uses for a file of the site. On login builds a link into the
 * site's own folder (either S3 host form) becomes `/media/<path>`; any other
 * link (Amazon product images, other sites) and every static-build link stay
 * as they are.
 */
export function siteMediaUrl(url: string, serverRendered: boolean = isServerRendered, baseUrl: string | undefined = process.env.CONTENT_BASE_URL): string {
  if (!serverRendered || !url) return url
  const pattern = siteLinkPattern(baseUrl, '')
  const match = pattern?.exec(url)
  return match && match.index === 0 ? `${MEDIA_PREFIX}${match[1]}` : url
}

/**
 * Every link into the site's folder anywhere in a JSON file (logo and favicon
 * urls, item images, images inside an article's markdown, JSON-LD) becomes
 * `/media/<path>` on login builds. Static builds: unchanged.
 */
export function rewriteSiteLinks<T>(value: T, serverRendered: boolean = isServerRendered, baseUrl: string | undefined = process.env.CONTENT_BASE_URL): T {
  if (!serverRendered) return value
  const pattern = siteLinkPattern(baseUrl, 'g')
  if (!pattern) return value
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.replace(pattern, (_m, path: string) => `${MEDIA_PREFIX}${path}`)
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]))
    }
    return v
  }
  return walk(value) as T
}

/**
 * The link to a file of the site by its path in the folder (e.g.
 * `articles/x/images/hero.jpg`). Login builds: `/media/<path>` (works in client
 * components too, which don't have CONTENT_BASE_URL).
 */
export function siteMediaPath(path: string, serverRendered: boolean = isServerRendered): string {
  return serverRendered ? `${MEDIA_PREFIX}${path}` : `${process.env.CONTENT_BASE_URL}/${path}`
}

/** `/media/…` (or any site-relative link) → absolute on `siteBaseUrl`, for og:image. */
export function absoluteUrl(url: string, siteBaseUrl: string): string {
  return url.startsWith('/') ? `${siteBaseUrl}${url}` : url
}

/** Every string that is a `/media/…` link in a JSON-LD block → absolute on `siteBaseUrl`. */
export function absoluteMediaLinks<T>(value: T, siteBaseUrl: string): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.startsWith(MEDIA_PREFIX) ? `${siteBaseUrl}${v}` : v
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]))
    }
    return v
  }
  return walk(value) as T
}

/** The file path inside the site's folder for a `/media/<path>` link, else null. */
export function mediaLinkPath(url: string): string | null {
  return url.startsWith(MEDIA_PREFIX) ? url.slice(MEDIA_PREFIX.length) : null
}
