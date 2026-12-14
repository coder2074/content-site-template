// app/robots.ts
import type { MetadataRoute } from 'next'
import { fetchAccessControl, fetchSiteConfig, fetchSiteContent } from '@/lib/s3'
import { accessStateFromConfig, readableArticles, robotsRules } from '@/lib/accessControl'

export const dynamic = 'force-static'

const isServerRendered = process.env.NEXT_PUBLIC_SERVER_RENDERED === 'true'

// Built at publish: after changing access control, Publish Changes to update it.

export default async function robots(): Promise<MetadataRoute.Robots> {
  const [siteContent, accessControl] = await Promise.all([fetchSiteContent(), fetchAccessControl()])
  const accessState = accessStateFromConfig(accessControl, isServerRendered)
  // Public articles on login sites are allowed even under a disallowed /blog
  const publicArticleSlugs = accessState.kind === 'on'
    ? readableArticles(
        ((await fetchSiteConfig()).articles || []).filter(a => a.status === 'published'),
        accessState,
        { signedIn: false },
      ).map(a => a.article_slug)
    : []

  const SITE_URL = siteContent.branding?.customDomain
    ? `https://${siteContent.branding.customDomain}`
    : 'https://yourdomain.com'

  return {
    rules: robotsRules(accessState, publicArticleSlugs),
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}