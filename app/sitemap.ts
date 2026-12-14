import type { MetadataRoute } from 'next'
import { fetchAccessControl, fetchSiteConfig, fetchSiteContent, fetchCategoryContent } from '@/lib/s3'
import { accessStateFromConfig, isPublicPath, readableArticles } from '@/lib/accessControl'

export const dynamic = 'force-static'

const isServerRendered = process.env.NEXT_PUBLIC_SERVER_RENDERED === 'true'

// Lists only pages a signed-out visitor can open: on login sites, protected pages
// and members-only articles are left out. Built at publish.

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [siteConfig, siteContent, accessControl] = await Promise.all([
    fetchSiteConfig(),
    fetchSiteContent(),
    fetchAccessControl(),
  ])
  const accessState = accessStateFromConfig(accessControl, isServerRendered)

  const SITE_URL = siteContent.branding?.customDomain
    ? `https://${siteContent.branding.customDomain}`
    : 'https://yourdomain.com'

  // Homepage
  const routes: MetadataRoute.Sitemap = [
    {
      url: SITE_URL,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 1.0,
    },
  ]

  routes.push({
    url: `${SITE_URL}/blog/`,
    lastModified: new Date(),
    changeFrequency: 'weekly',
    priority: 0.8,
  })

  // Category pages
  for (const category of siteConfig.categories) {
    const categoryContent = await fetchCategoryContent(category.category_id)

    routes.push({
      url: `${SITE_URL}/${category.category_id}/`,
      lastModified: categoryContent?.last_updated
        ? new Date(categoryContent.last_updated)
        : new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    })

    for (const page of category.pages) {
      routes.push({
        url: `${SITE_URL}/${category.category_id}/${page.page_id}/`,
        lastModified: page.last_updated
          ? new Date(page.last_updated)
          : new Date(),
        changeFrequency: 'monthly',
        priority: 0.6,
      })
    }
  }

  // Articles
  const articles = readableArticles(siteConfig.articles || [], accessState, { signedIn: false })
  for (const article of articles) {
    if (article.status === 'published') {
      routes.push({
        url: `${SITE_URL}/blog/${article.article_id}/`,
        lastModified: article.last_updated
          ? new Date(article.last_updated)
          : new Date(),
        changeFrequency: 'monthly',
        priority: 0.7,
      })
    }
  }

  const articleList = (siteConfig.articles || []).map(a => ({ article_slug: a.article_slug, visibility: a.visibility }))
  return routes.filter(route =>
    isPublicPath(accessState, new URL(route.url, 'https://placeholder.invalid').pathname, articleList))
}