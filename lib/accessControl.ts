// lib/accessControl.ts
// One set of access rules for login sites (access-control.json), shared by
// proxy.ts (who may open a page), app/robots.ts and app/sitemap.ts (what
// crawlers are told about). No Clerk imports here, so static builds can use it.

import type { AccessControlConfig } from './types'

export const SIGN_IN_PATH = '/sign-in/'

/** Set by proxy.ts on `/` for a signed-out visitor when the site has a public home page. */
export const PUBLIC_HOME_HEADER = 'x-public-home'

/** Paths anyone may open, whatever the config says. */
const ALWAYS_PUBLIC_PATTERNS = ['/sign-in(.*)', '/robots.txt', '/sitemap.xml']

/**
 * - `off`: no login on this site (no file, or `enabled: false`).
 * - `on`: login with this config.
 * - `unreadable`: a login site whose access-control.json couldn't be read.
 *   Fails closed: every page except the always-public ones needs sign-in.
 */
export type AccessState =
  | { kind: 'off' }
  | { kind: 'on'; config: AccessControlConfig }
  | { kind: 'unreadable' }

export type AccessDecision = 'allow' | 'public-home' | 'sign-in'

/**
 * State from a config read at build time (robots, sitemap). Static builds have no
 * login (no proxy runs), so they are always `off` and stay exactly as before.
 * On a server-rendered (login) build, `fetchAccessControl()` returning null (any
 * failure, incl. a missing file) means unreadable.
 */
export function accessStateFromConfig(
  config: AccessControlConfig | null,
  serverRendered: boolean,
): AccessState {
  if (!serverRendered) return { kind: 'off' }
  if (!config) return { kind: 'unreadable' }
  return config.enabled ? { kind: 'on', config } : { kind: 'off' }
}

type FetchLike = (url: string, init?: RequestInit & { next?: { revalidate?: number } }) => Promise<Response>

/** Read access-control.json for the proxy. Any failure (no base URL, network, non-2xx incl. 404, bad JSON) = unreadable. */
export async function loadAccessState(baseUrl: string | undefined, fetchFn: FetchLike): Promise<AccessState> {
  if (!baseUrl) return { kind: 'unreadable' }
  try {
    const res = await fetchFn(`${baseUrl}/access-control.json`, { next: { revalidate: 60 } })
    if (!res.ok) return { kind: 'unreadable' }
    const config = (await res.json()) as AccessControlConfig | null
    if (!config || typeof config !== 'object') return { kind: 'unreadable' }
    return accessStateFromConfig(config, true)
  } catch {
    return { kind: 'unreadable' }
  }
}

/** `/blog/` → `/blog`; `/` stays `/`. URLs end in a slash (trailingSlash: true); patterns usually don't. */
function normalizePath(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
}

/** `/blog(.*)` matches `/blog` and everything under it; anything else is an exact path. */
export function matchRoute(pathname: string, pattern: string): boolean {
  const path = normalizePath(pathname)
  if (pattern.endsWith('(.*)')) {
    const prefix = normalizePath(pattern.slice(0, -4))
    if (prefix === '' || prefix === '/') return true
    return path === prefix || path.startsWith(prefix + '/')
  }
  return path === normalizePath(pattern)
}

function isAlwaysPublic(pathname: string): boolean {
  return ALWAYS_PUBLIC_PATTERNS.some(pattern => matchRoute(pathname, pattern))
}

function modeRequiresAuth(config: AccessControlConfig, pathname: string): boolean {
  switch (config.mode) {
    case 'full':
      return true
    case 'protected_routes':
      return (config.protected_routes || []).some(pattern => matchRoute(pathname, pattern))
    case 'public_routes':
      return !(config.public_routes || []).some(pattern => matchRoute(pathname, pattern))
    default:
      return true // unknown mode: fail closed
  }
}

/** What a visitor to `pathname` gets. */
export function decideAccess(state: AccessState, pathname: string, signedIn: boolean): AccessDecision {
  if (state.kind === 'off' || isAlwaysPublic(pathname)) return 'allow'
  if (signedIn) return 'allow'
  if (state.kind === 'unreadable') return 'sign-in'
  if (state.config.public_home && normalizePath(pathname) === '/') return 'public-home'
  return modeRequiresAuth(state.config, pathname) ? 'sign-in' : 'allow'
}

/** Can a signed-out visitor (e.g. a crawler) open this page? Used for the sitemap. */
export function isPublicPath(state: AccessState, pathname: string): boolean {
  return decideAccess(state, pathname, false) !== 'sign-in'
}

export interface RobotsRule {
  userAgent: string
  allow?: string[]
  disallow?: string[]
}

/** robots.txt paths for one route pattern (URLs end in a slash). */
function patternToRobotsPaths(pattern: string): string[] {
  if (pattern.endsWith('(.*)')) {
    const prefix = normalizePath(pattern.slice(0, -4))
    if (prefix === '' || prefix === '/') return ['/']
    return [`${prefix}$`, `${prefix}/`]
  }
  const path = normalizePath(pattern)
  return path === '/' ? ['/$'] : [`${path}$`, `${path}/$`]
}

/**
 * robots.txt rules. No login = allow everything (as before). Login sites: protected
 * routes are disallowed; the sign-in page stays crawlable so search engines can see
 * its noindex (Google can't read a noindex on a page robots.txt blocks).
 * Longest match wins, so `Allow: /$` opens the public home page under `Disallow: /`.
 */
export function robotsRules(state: AccessState): RobotsRule {
  if (state.kind === 'off') return { userAgent: '*', allow: ['/'] }
  if (state.kind === 'unreadable') return { userAgent: '*', allow: [SIGN_IN_PATH], disallow: ['/'] }

  const { config } = state
  const publicHome = config.public_home ? ['/$'] : []

  if (config.mode === 'protected_routes') {
    const disallow = (config.protected_routes || [])
      .flatMap(patternToRobotsPaths)
      .filter(path => !(config.public_home && path === '/$'))
    const allow = [...(disallow.includes('/') ? [SIGN_IN_PATH, ...publicHome] : ['/'])]
    return disallow.length > 0 ? { userAgent: '*', allow, disallow } : { userAgent: '*', allow }
  }

  if (config.mode === 'public_routes') {
    const allow = [...(config.public_routes || []).flatMap(patternToRobotsPaths), ...publicHome, SIGN_IN_PATH]
    return { userAgent: '*', allow: Array.from(new Set(allow)), disallow: ['/'] }
  }

  // full (and unknown modes, failing closed)
  return { userAgent: '*', allow: [...publicHome, SIGN_IN_PATH], disallow: ['/'] }
}
