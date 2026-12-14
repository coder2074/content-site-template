import { describe, expect, it } from 'vitest'
import {
  accessStateFromConfig,
  decideAccess,
  isPublicPath,
  loadAccessState,
  matchRoute,
  robotsRules,
  type AccessState,
} from './accessControl'
import type { AccessControlConfig } from './types'

function config(overrides: Partial<AccessControlConfig> = {}): AccessControlConfig {
  return {
    schema_version: '1.0',
    enabled: true,
    mode: 'full',
    protected_routes: [],
    public_routes: [],
    last_updated: '2026-12-14T00:00:00Z',
    ...overrides,
  }
}

const on = (overrides: Partial<AccessControlConfig> = {}): AccessState => ({ kind: 'on', config: config(overrides) })
const unreadable: AccessState = { kind: 'unreadable' }

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('loadAccessState (proxy fails closed)', () => {
  const base = 'https://bucket.s3.amazonaws.com/user/site'

  it('reads an enabled config', async () => {
    const state = await loadAccessState(base, async () => jsonResponse(config()))
    expect(state.kind).toBe('on')
  })

  it('treats enabled: false as no login', async () => {
    const state = await loadAccessState(base, async () => jsonResponse(config({ enabled: false })))
    expect(state).toEqual({ kind: 'off' })
  })

  it.each([
    ['a network error', async () => { throw new Error('network down') }],
    ['a 404', async () => new Response('Not Found', { status: 404 })],
    ['a 403', async () => new Response('Forbidden', { status: 403 })],
    ['a 500', async () => new Response('Error', { status: 500 })],
    ['invalid JSON', async () => new Response('<html>', { status: 200 })],
    ['a JSON null', async () => jsonResponse(null)],
  ])('is unreadable on %s', async (_, fetchFn) => {
    expect(await loadAccessState(base, fetchFn)).toEqual(unreadable)
  })

  it('is unreadable without a content base URL', async () => {
    expect(await loadAccessState(undefined, async () => jsonResponse(config()))).toEqual(unreadable)
  })

  it('sends a signed-out visitor to sign-in when the config is unreadable', async () => {
    const state = await loadAccessState(base, async () => { throw new Error('S3 unreachable') })
    expect(decideAccess(state, '/', false)).toBe('sign-in')
    expect(decideAccess(state, '/blog/lemon-bars/', false)).toBe('sign-in')
    expect(decideAccess(state, '/sign-in/', false)).toBe('allow')
    expect(decideAccess(state, '/blog/lemon-bars/', true)).toBe('allow')
  })
})

describe('decideAccess', () => {
  it('lets everything through without login', () => {
    expect(decideAccess({ kind: 'off' }, '/blog/x/', false)).toBe('allow')
  })

  it('full mode: sign-in for every page except sign-in, robots.txt and the sitemap', () => {
    const state = on()
    expect(decideAccess(state, '/', false)).toBe('sign-in')
    expect(decideAccess(state, '/blog/', false)).toBe('sign-in')
    expect(decideAccess(state, '/sign-in/', false)).toBe('allow')
    expect(decideAccess(state, '/robots.txt', false)).toBe('allow')
    expect(decideAccess(state, '/sitemap.xml', false)).toBe('allow')
    expect(decideAccess(state, '/blog/', true)).toBe('allow')
  })

  it('public home: only / is public, articles stay protected', () => {
    const state = on({ public_home: true })
    expect(decideAccess(state, '/', false)).toBe('public-home')
    expect(decideAccess(state, '/blog/', false)).toBe('sign-in')
    expect(decideAccess(state, '/blog/lemon-bars/', false)).toBe('sign-in')
    expect(decideAccess(state, '/', true)).toBe('allow')
  })

  it('public home applies in every mode', () => {
    expect(decideAccess(on({ mode: 'protected_routes', protected_routes: ['/blog(.*)'], public_home: true }), '/', false))
      .toBe('public-home')
    expect(decideAccess(on({ mode: 'public_routes', public_routes: ['/'], public_home: true }), '/', false))
      .toBe('public-home')
  })

  it('protected_routes mode', () => {
    const state = on({ mode: 'protected_routes', protected_routes: ['/blog(.*)', '/members'] })
    expect(decideAccess(state, '/', false)).toBe('allow')
    expect(decideAccess(state, '/blog/', false)).toBe('sign-in')
    expect(decideAccess(state, '/blog/x/', false)).toBe('sign-in')
    expect(decideAccess(state, '/members/', false)).toBe('sign-in')
    expect(decideAccess(state, '/blogger/', false)).toBe('allow')
  })

  it('public_routes mode', () => {
    const state = on({ mode: 'public_routes', public_routes: ['/about', '/contact(.*)'] })
    expect(decideAccess(state, '/about/', false)).toBe('allow')
    expect(decideAccess(state, '/contact/', false)).toBe('allow')
    expect(decideAccess(state, '/', false)).toBe('sign-in')
    expect(decideAccess(state, '/blog/x/', false)).toBe('sign-in')
  })

  it('fails closed on an unknown mode', () => {
    const state = on({ mode: 'members' as AccessControlConfig['mode'] })
    expect(decideAccess(state, '/blog/', false)).toBe('sign-in')
  })
})

describe('matchRoute', () => {
  it('ignores the trailing slash on exact paths', () => {
    expect(matchRoute('/about/', '/about')).toBe(true)
    expect(matchRoute('/about', '/about/')).toBe(true)
    expect(matchRoute('/', '/')).toBe(true)
    expect(matchRoute('/about/team/', '/about')).toBe(false)
  })

  it('matches a prefix pattern and everything under it', () => {
    expect(matchRoute('/blog', '/blog(.*)')).toBe(true)
    expect(matchRoute('/blog/x/', '/blog(.*)')).toBe(true)
    expect(matchRoute('/blogger/', '/blog(.*)')).toBe(false)
    expect(matchRoute('/anything/', '/(.*)')).toBe(true)
  })
})

describe('accessStateFromConfig (robots and sitemap at build time)', () => {
  it('static builds have no login, whatever the file says', () => {
    expect(accessStateFromConfig(config(), false)).toEqual({ kind: 'off' })
    expect(accessStateFromConfig(null, false)).toEqual({ kind: 'off' })
  })

  it('login builds: missing or unreadable file fails closed', () => {
    expect(accessStateFromConfig(null, true)).toEqual(unreadable)
    expect(accessStateFromConfig(config({ enabled: false }), true)).toEqual({ kind: 'off' })
    expect(accessStateFromConfig(config(), true).kind).toBe('on')
  })
})

describe('isPublicPath (sitemap)', () => {
  it('full mode with a public home lists only /', () => {
    const state = on({ public_home: true })
    expect(isPublicPath(state, '/')).toBe(true)
    expect(isPublicPath(state, '/blog/')).toBe(false)
    expect(isPublicPath(state, '/blog/lemon-bars/')).toBe(false)
    expect(isPublicPath(state, '/desserts/')).toBe(false)
  })

  it('full mode without a public home lists nothing', () => {
    expect(isPublicPath(on(), '/')).toBe(false)
  })

  it('unreadable lists nothing', () => {
    expect(isPublicPath(unreadable, '/')).toBe(false)
  })
})

describe('robotsRules', () => {
  it('no login: allow everything (as before)', () => {
    expect(robotsRules({ kind: 'off' })).toEqual({ userAgent: '*', allow: ['/'] })
  })

  it('full mode: disallow all but keep sign-in crawlable (for its noindex)', () => {
    expect(robotsRules(on())).toEqual({ userAgent: '*', allow: ['/sign-in/'], disallow: ['/'] })
  })

  it('full mode with a public home: allow only the home page and sign-in', () => {
    expect(robotsRules(on({ public_home: true }))).toEqual({
      userAgent: '*',
      allow: ['/$', '/sign-in/'],
      disallow: ['/'],
    })
  })

  it('unreadable: disallow all but sign-in', () => {
    expect(robotsRules(unreadable)).toEqual({ userAgent: '*', allow: ['/sign-in/'], disallow: ['/'] })
  })

  it('protected_routes: disallow the protected routes only', () => {
    expect(robotsRules(on({ mode: 'protected_routes', protected_routes: ['/blog(.*)', '/members'] }))).toEqual({
      userAgent: '*',
      allow: ['/'],
      disallow: ['/blog$', '/blog/', '/members$', '/members/$'],
    })
  })

  it('protected_routes protecting everything: like full mode', () => {
    expect(robotsRules(on({ mode: 'protected_routes', protected_routes: ['/(.*)'], public_home: true }))).toEqual({
      userAgent: '*',
      allow: ['/sign-in/', '/$'],
      disallow: ['/'],
    })
  })

  it('public_routes: disallow all, allow the public routes and sign-in', () => {
    expect(robotsRules(on({ mode: 'public_routes', public_routes: ['/', '/about'] }))).toEqual({
      userAgent: '*',
      allow: ['/$', '/about$', '/about/$', '/sign-in/'],
      disallow: ['/'],
    })
  })

  it('never disallows the sign-in page', () => {
    for (const state of [on(), on({ public_home: true }), unreadable, on({ mode: 'public_routes' })]) {
      expect(robotsRules(state).disallow ?? []).not.toContain('/sign-in/')
      expect(robotsRules(state).allow).toContain('/sign-in/')
    }
  })
})
