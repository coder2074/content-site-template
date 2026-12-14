// lib/viewer.ts
// Which articles this page's visitor may see in lists, on login sites.
// proxy.ts marks each request with MEMBER_HEADER (and strips any incoming one).
// Static builds have no login: every list shows every article, as before.
import { headers } from 'next/headers'
import { accessStateFromConfig, MEMBER_HEADER, readableArticles } from './accessControl'
import { siteFileUrl } from './siteFiles'
import type { AccessControlConfig, ArticleMeta } from './types'

const isServerRendered = process.env.NEXT_PUBLIC_SERVER_RENDERED === 'true'

async function liveAccessControl(): Promise<AccessControlConfig | null> {
  try {
    // Same refresh as the proxy, so lists and article pages agree within a minute
    const response = await fetch(await siteFileUrl('access-control.json'), { next: { revalidate: 60 } })
    return response.ok ? ((await response.json()) as AccessControlConfig) : null
  } catch {
    return null
  }
}

/** The articles this visitor may see (members-only ones are hidden from everyone else). */
export async function articlesForVisitor<T extends ArticleMeta>(articles: T[]): Promise<T[]> {
  if (!isServerRendered) return articles
  const signedIn = (await headers()).get(MEMBER_HEADER) === '1'
  const state = accessStateFromConfig(await liveAccessControl(), true)
  return readableArticles(articles, state, { signedIn })
}
