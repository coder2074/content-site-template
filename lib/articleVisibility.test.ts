import { describe, expect, it } from 'vitest'
import {
  articleSlugFromPath,
  canReadMedia,
  decideAccess,
  effectiveVisibility,
  isPublicPath,
  loadArticleList,
  readableArticles,
  robotsRules,
  type AccessState,
  type ArticleList,
} from './accessControl'
import type { AccessControlConfig, ArticleVisibility } from './types'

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
const off: AccessState = { kind: 'off' }
const unreadable: AccessState = { kind: 'unreadable' }

const articles: ArticleList = [
  { article_slug: 'open', visibility: 'public' },
  { article_slug: 'locked', visibility: 'members' },
  { article_slug: 'site-default', visibility: 'default' },
  { article_slug: 'old', visibility: undefined },
]

const a = (slug: string, visibility?: ArticleVisibility) => ({ article_slug: slug, visibility })

describe('effectiveVisibility', () => {
  it('uses the article setting, then the site default, then public', () => {
    expect(effectiveVisibility(a('x', 'public'), config({ default_visibility: 'members' }))).toBe('public')
    expect(effectiveVisibility(a('x', 'members'), config())).toBe('members')
    expect(effectiveVisibility(a('x', 'default'), config({ default_visibility: 'members' }))).toBe('members')
    expect(effectiveVisibility(a('x'), config({ default_visibility: 'members' }))).toBe('members')
    expect(effectiveVisibility(a('x'), config())).toBe('public')
  })

  it('treats unknown values as members only (fails closed)', () => {
    expect(effectiveVisibility(a('x', 'secret' as ArticleVisibility), config())).toBe('members')
    expect(effectiveVisibility(a('x'), config({ default_visibility: 'x' as 'public' }))).toBe('members')
  })
})

describe('article pages follow visibility, not the route lists', () => {
  it('opens public articles to signed-out visitors even in full mode', () => {
    expect(decideAccess(on(), '/blog/open/', false, articles)).toBe('allow')
    expect(decideAccess(on(), '/blog/locked/', false, articles)).toBe('sign-in')
    expect(decideAccess(on(), '/blog/site-default/', false, articles)).toBe('allow')
    expect(decideAccess(on({ default_visibility: 'members' }), '/blog/site-default/', false, articles)).toBe('sign-in')
    expect(decideAccess(on({ default_visibility: 'members' }), '/blog/old/', false, articles)).toBe('sign-in')
  })

  it('lets members read everything', () => {
    expect(decideAccess(on({ default_visibility: 'members' }), '/blog/locked/', true, articles)).toBe('allow')
  })

  it('locks article pages when the article list could not be read', () => {
    expect(decideAccess(on(), '/blog/open/', false, null)).toBe('sign-in')
  })

  it('lets an unknown slug through to the 404', () => {
    expect(decideAccess(on(), '/blog/nope/', false, articles)).toBe('allow')
  })

  it('keeps route lists for other pages, including /blog and tag pages', () => {
    expect(decideAccess(on(), '/blog/', false, articles)).toBe('sign-in')
    expect(decideAccess(on(), '/blog/tag/soup/', false, articles)).toBe('sign-in')
    expect(decideAccess(on({ mode: 'protected_routes', protected_routes: ['/blog(.*)'] }), '/blog/open/', false, articles)).toBe('allow')
    expect(decideAccess(on({ mode: 'protected_routes', protected_routes: [] }), '/blog/locked/', false, articles)).toBe('sign-in')
  })

  it('changes nothing on sites without login', () => {
    expect(decideAccess(off, '/blog/locked/', false, articles)).toBe('allow')
  })

  it('finds the slug only on article pages', () => {
    expect(articleSlugFromPath('/blog/my-post/')).toBe('my-post')
    expect(articleSlugFromPath('/blog/my-post')).toBe('my-post')
    expect(articleSlugFromPath('/blog/')).toBeNull()
    expect(articleSlugFromPath('/blog/tag/')).toBeNull()
    expect(articleSlugFromPath('/blog/tag/soup/')).toBeNull()
    expect(articleSlugFromPath('/recipes/x/')).toBeNull()
  })
})

describe('readableArticles (lists)', () => {
  const list = [a('open', 'public'), a('locked', 'members'), a('d', 'default')]

  it('hides members-only articles from signed-out visitors', () => {
    expect(readableArticles(list, on(), { signedIn: false }).map(x => x.article_slug)).toEqual(['open', 'd'])
    expect(readableArticles(list, on({ default_visibility: 'members' }), { signedIn: false }).map(x => x.article_slug)).toEqual(['open'])
  })

  it('shows everything to members and on sites without login', () => {
    expect(readableArticles(list, on(), { signedIn: true })).toHaveLength(3)
    expect(readableArticles(list, off, { signedIn: false })).toHaveLength(3)
  })

  it('shows nothing to signed-out visitors when access control is unreadable', () => {
    expect(readableArticles(list, unreadable, { signedIn: false })).toEqual([])
  })
})

describe('sitemap and robots', () => {
  it('lists public articles and leaves members-only ones out', () => {
    expect(isPublicPath(on(), '/blog/open/', articles)).toBe(true)
    expect(isPublicPath(on(), '/blog/locked/', articles)).toBe(false)
  })

  it('allows public articles under a disallowed site', () => {
    const rule = robotsRules(on(), ['open'])
    expect(rule.allow).toContain('/blog/open/')
    expect(rule.disallow).toEqual(['/'])
    expect(JSON.stringify(rule)).not.toContain('locked')
  })

  it('leaves robots alone without login', () => {
    expect(robotsRules(off, ['open'])).toEqual({ userAgent: '*', allow: ['/'] })
  })
})

describe('canReadMedia (/media/ route)', () => {
  it('follows the article for its own images', () => {
    expect(canReadMedia('articles/open/images/hero.jpg', on(), false, articles)).toBe(true)
    expect(canReadMedia('articles/locked/images/hero.jpg', on(), false, articles)).toBe(false)
    expect(canReadMedia('articles/locked/images/hero.jpg', on(), true, articles)).toBe(true)
  })

  it('keeps library originals for members', () => {
    expect(canReadMedia('media/uploads/photo.jpg', on(), false, articles)).toBe(false)
    expect(canReadMedia('media/uploads/photo.jpg', on(), true, articles)).toBe(true)
  })

  it('opens site images (logo, category images) to everyone', () => {
    expect(canReadMedia('logo.png', on(), false, articles)).toBe(true)
    expect(canReadMedia('categories/c/category-logo-image.png', on(), false, articles)).toBe(true)
  })

  it('never serves JSON or odd paths', () => {
    for (const path of ['site-config.json', 'media/media-library.json', 'articles/open/article-content.json',
      '../other/logo.png', '/logo.png', 'a//b.png', 'a\\b.png', '']) {
      expect(canReadMedia(path, on(), true, articles)).toBe(false)
    }
  })
})

describe('loadArticleList', () => {
  it('keeps slug and visibility, and returns null on any failure', async () => {
    const ok = async () => new Response(JSON.stringify({ articles: [{ article_slug: 's', visibility: 'members', article_title: 'T' }] }))
    expect(await loadArticleList('https://b', ok)).toEqual([{ article_slug: 's', visibility: 'members' }])
    expect(await loadArticleList('https://b', async () => new Response('x', { status: 403 }))).toBeNull()
    expect(await loadArticleList(undefined, ok)).toBeNull()
    expect(await loadArticleList('https://b', async () => { throw new Error('down') })).toBeNull()
  })
})
