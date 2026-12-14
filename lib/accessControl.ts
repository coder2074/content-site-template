// lib/accessControl.ts
// One set of access rules for login sites (access-control.json), shared by
// proxy.ts (who may open a page or a file), the pages that list articles,
// app/robots.ts and app/sitemap.ts (what crawlers are told about).
//
// Pages other than articles follow the route lists (mode, protected / public
// routes, public home). Articles follow their own visibility: the article's
// `visibility` in site-config.json, or the site's `default_visibility` when it's
// `default` (the API's services/visibility.py has the same rules).

import type { AccessControlConfig, ArticleMeta, SiteVisibility } from './types'

export const SIGN_IN_PATH = '/sign-in/'

/** Set by proxy.ts on `/` for a signed-out visitor when the site has a public home page. */
export const PUBLIC_HOME_HEADER = 'x-public-home'

/** Set by proxy.ts on every request of a login site: `1` for a member, `0` otherwise. */
export const MEMBER_HEADER = 'x-site-member'

// ── Who is a member, and which articles they can read ──────────────────────

export interface Viewer {
  signedIn: boolean
}

/**
 * Members-only content is for members. Today a member is anyone signed in
 * (sign-in is limited to the site's Members list). This is the one place a
 * paid tier would change.
 */
export function isMember(viewer: Viewer): boolean {
  return viewer.signedIn
}

/**
 * `public` or `members` for an article. Missing values: article = `default`,
 * site default = `public`. A value the API never writes (a hand-edited file)
 * counts as `members`: when unsure, nobody signed out reads it.
 */
export function effectiveVisibility(article: Pick<ArticleMeta, 'visibility'>, config: AccessControlConfig | null): SiteVisibility {
  const own = article.visibility ?? 'default'
  if (own === 'public' || own === 'members') return own
  if (own !== 'default') return 'members'
  const siteDefault = config?.default_visibility ?? 'public'
  return siteDefault === 'public' || siteDefault === 'members' ? siteDefault : 'members'
}

export function canReadArticle(article: Pick<ArticleMeta, 'visibility'>, config: AccessControlConfig | null, viewer: Viewer): boolean {
  return effectiveVisibility(article, config) === 'public' || isMember(viewer)
}

/**
 * The articles a visitor may see in lists (home featured section, /blog, tag
 * pages, related articles, sitemap). No login on the site: all of them.
 */
export function readableArticles<T extends Pick<ArticleMeta, 'visibility'>>(articles: T[], state: AccessState, viewer: Viewer): T[] {
  if (state.kind === 'off') return articles
  if (state.kind === 'unreadable') return isMember(viewer) ? articles : []
  return articles.filter(a => canReadArticle(a, state.config, viewer))
}

/** `/blog/<slug>/` → `<slug>`; tag pages (`/blog/tag/...`) and anything else → null. */
export function articleSlugFromPath(pathname: string): string | null {
  const match = /^\/blog\/([^/]+)\/?$/.exec(pathname)
  if (!match || match[1] === 'tag') return null
  return decodeURIComponent(match[1])
}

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

/** The site's article list, for article pages; null if site-config.json couldn't be read. */
export type ArticleList = Pick<ArticleMeta, 'article_slug' | 'visibility'>[] | null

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

/** Where a site file is read from: the content base URL, or a function giving a (signed) link to a path. */
export type SiteFileSource = string | ((path: string) => Promise<string>) | undefined

async function fileUrl(source: SiteFileSource, path: string): Promise<string | null> {
  if (!source) return null
  return typeof source === 'string' ? `${source}/${path}` : source(path)
}

/** Read access-control.json for the proxy. Any failure (no base URL, network, non-2xx incl. 404, bad JSON) = unreadable. */
export async function loadAccessState(source: SiteFileSource, fetchFn: FetchLike): Promise<AccessState> {
  try {
    const url = await fileUrl(source, 'access-control.json')
    if (!url) return { kind: 'unreadable' }
    const res = await fetchFn(url, { next: { revalidate: 60 } })
    if (!res.ok) return { kind: 'unreadable' }
    const config = (await res.json()) as AccessControlConfig | null
    if (!config || typeof config !== 'object') return { kind: 'unreadable' }
    return accessStateFromConfig(config, true)
  } catch {
    return { kind: 'unreadable' }
  }
}

/** The article list from site-config.json for the proxy (refreshed every 60 s); null on any failure. */
export async function loadArticleList(source: SiteFileSource, fetchFn: FetchLike): Promise<ArticleList> {
  try {
    const url = await fileUrl(source, 'site-config.json')
    if (!url) return null
    const res = await fetchFn(url, { next: { revalidate: 60 } })
    if (!res.ok) return null
    const config = (await res.json()) as { articles?: ArticleMeta[] } | null
    if (!config || typeof config !== 'object') return null
    return (config.articles || []).map(a => ({ article_slug: a.article_slug, visibility: a.visibility }))
  } catch {
    return null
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

/**
 * What a visitor to `pathname` gets. Article pages (`/blog/<slug>/`) follow the
 * article's visibility (`articles`, null = couldn't be read = sign-in); an
 * unknown slug is let through to the page's 404. Other pages follow the routes.
 */
export function decideAccess(state: AccessState, pathname: string, signedIn: boolean, articles: ArticleList = null): AccessDecision {
  if (state.kind === 'off' || isAlwaysPublic(pathname)) return 'allow'
  const viewer = { signedIn }
  if (isMember(viewer)) return 'allow'
  if (state.kind === 'unreadable') return 'sign-in'

  const slug = articleSlugFromPath(pathname)
  if (slug !== null) {
    if (!articles) return 'sign-in'
    const article = articles.find(a => a.article_slug === slug)
    if (!article) return 'allow'
    return canReadArticle(article, state.config, viewer) ? 'allow' : 'sign-in'
  }

  if (state.config.public_home && normalizePath(pathname) === '/') return 'public-home'
  return modeRequiresAuth(state.config, pathname) ? 'sign-in' : 'allow'
}

/** Can a signed-out visitor (e.g. a crawler) open this page? Used for the sitemap. */
export function isPublicPath(state: AccessState, pathname: string, articles: ArticleList = null): boolean {
  return decideAccess(state, pathname, false, articles) !== 'sign-in'
}

// ── Files: the /media/ route ────────────────────────────────────────────────

const MEDIA_EXTENSIONS = /\.(jpe?g|png|webp|gif|svg|avif|ico|mp4|webm|mov|m4v)$/i

/**
 * Can this visitor open `path` (a file in the site's folder, from `/media/<path>`)?
 * - only images and videos (never the JSON files, e.g. media-library.json);
 * - `articles/<slug>/…`: that article's visibility;
 * - `media/uploads/…` (library originals that unsaved articles may still link to): members only;
 * - anything else (logo, favicon, category and page images): everyone.
 */
export function canReadMedia(path: string, state: AccessState, signedIn: boolean, articles: ArticleList): boolean {
  if (!path || path.includes('..') || path.includes('\\') || path.startsWith('/') || path.includes('//')) return false
  if (!MEDIA_EXTENSIONS.test(path)) return false
  if (state.kind === 'off') return true
  const viewer = { signedIn }

  const article = /^articles\/([^/]+)\//.exec(path)
  if (article) {
    if (isMember(viewer)) return true
    if (state.kind === 'unreadable' || !articles) return false
    const entry = articles.find(a => a.article_slug === article[1])
    return !!entry && canReadArticle(entry, state.config, viewer)
  }
  if (path.startsWith('media/')) return isMember(viewer)
  return true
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
export function robotsRules(state: AccessState, publicArticleSlugs: string[] = []): RobotsRule {
  if (state.kind === 'off') return { userAgent: '*', allow: ['/'] }
  if (state.kind === 'unreadable') return { userAgent: '*', allow: [SIGN_IN_PATH], disallow: ['/'] }

  const rule = robotsRulesForRoutes(state.config)
  // Public articles are open whatever the routes say. Members-only ones aren't
  // listed (that would publish their addresses); they redirect to the noindex sign-in page.
  if (rule.disallow && publicArticleSlugs.length > 0) {
    const articles = publicArticleSlugs.map(slug => `/blog/${slug}/`)
    rule.allow = Array.from(new Set([...(rule.allow ?? []), ...articles]))
  }
  return rule
}

function robotsRulesForRoutes(config: AccessControlConfig): RobotsRule {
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
