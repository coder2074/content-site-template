// app/page.tsx
import CategoryCard from '@/components/CategoryCard'
import { fetchSiteConfig, fetchSiteContent, fetchThemeConfig, getCategoryLogoUrl, getSiteBaseUrl } from '@/lib/s3'
import { Category, ArticleMeta } from '@/lib/types'
import Link from 'next/link'
import ArticleCard from '@/components/ArticleCard'
import { Metadata } from 'next'
import { FEATURED_GRID_COLUMNS, resolveFeaturedArticlesConfig, selectFeaturedArticles } from '@/lib/featuredArticles'
import HomeHero from '@/components/HomeHero'
import HomeAbout from '@/components/HomeAbout'
import PublicHome from '@/components/PublicHome'
import { PUBLIC_HOME_HEADER } from '@/lib/accessControl'
import { headers } from 'next/headers'
import { articlesForVisitor } from '@/lib/viewer'

const isServerRendered = process.env.NEXT_PUBLIC_SERVER_RENDERED === 'true'

export async function generateMetadata(): Promise<Metadata> {
  const baseUrl = await getSiteBaseUrl()

  return {
    alternates: { 
      canonical: `${baseUrl}/`,
    },
  }
}

export default async function HomePage() {
  // Login sites with a public home page: proxy.ts marks a signed-out visitor's request.
  // Checked before site-config.json is read, so the public page can't show its content.
  if (isServerRendered && (await headers()).get(PUBLIC_HOME_HEADER) === '1') {
    const [siteContent, themeConfig] = await Promise.all([fetchSiteContent(), fetchThemeConfig()])
    return <PublicHome siteContent={siteContent} themeConfig={themeConfig} />
  }

  const siteConfig = await fetchSiteConfig()
  const themeConfig = await fetchThemeConfig()
  const siteContent = await fetchSiteContent()

  const stats = siteConfig.stats || {
    total_items_analyzed: 0,
    total_items_featured: 0,
    total_pages: 0,
    total_categories: 0
  }

  const selectivityRate = stats.total_items_analyzed > 0
    ? ((stats.total_items_featured / stats.total_items_analyzed) * 100).toFixed(1)
    : 0

  const { components } = themeConfig
  const { hero: heroTheme, trustBadges, categoriesSection } = components
  const { hero: heroContent, trustIndicators, about } = siteContent

  const featuredConfig = resolveFeaturedArticlesConfig(components.featuredArticles)
  const featuredArticles: ArticleMeta[] = selectFeaturedArticles(
    await articlesForVisitor(siteConfig.articles || []), featuredConfig)

  return (
    <div className="mx-auto px-4 py-16" style={{ maxWidth: 'var(--layout-max-width)' }}>

      <HomeHero heroTheme={heroTheme} heroContent={heroContent} cta={heroContent.cta} />

      {/* Trust Badges (hidden when there's nothing to show: no stats and no trust indicators) */}
      {trustBadges.enabled && (stats.total_items_analyzed > 0 || trustIndicators.length > 0) && (
        <div className="flex flex-wrap justify-center gap-8 mb-16 pb-12 border-b"
          style={{ borderColor: 'var(--color-bg-secondary)' }}>
          {stats.total_items_analyzed > 0 ? (
            <>
              <div className="text-center">
                <div className="text-3xl font-bold mb-1" style={{ color: 'var(--color-primary)' }}>
                  {stats.total_items_analyzed.toLocaleString()}+
                </div>
                <div className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
                  {siteContent.badgeLabels?.itemsAnalyzed || 'Items Analyzed'}
                </div>
              </div>
              <div className="text-center">
                <div className="text-3xl font-bold mb-1" style={{ color: 'var(--color-primary)' }}>
                  {stats.total_items_featured}
                </div>
                <div className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
                  {siteContent.badgeLabels?.itemsFeatured || 'Expert Picks'}
                </div>
              </div>
              <div className="text-center">
                <div className="text-3xl font-bold mb-1" style={{ color: 'var(--color-primary)' }}>
                  Top {selectivityRate}%
                </div>
                <div className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
                  {siteContent.badgeLabels?.selectivity || 'Selected'}
                </div>
              </div>
            </>
          ) : (
            <>
              {trustIndicators.map((indicator, index) => (
                <div key={index} className="flex items-center gap-2">
                  <span className="text-2xl" style={{ color: 'var(--color-checkmark)' }}>✓</span>
                  <span className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                    {indicator}
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {/* Categories */}
      {categoriesSection.enabled && siteConfig.categories.length > 0 && (
        <div id="categories">
          <h2 className="text-3xl font-bold text-center mb-10" style={{ color: 'var(--color-text-primary)' }}>
            {siteContent.categoriesSection.title}
          </h2>
          <div
            className="mx-auto"
            style={{
              display: 'grid',
              gridTemplateColumns: categoriesSection.layout === 'grid' ? 'repeat(auto-fill, minmax(300px, 320px))' : '1fr',
              gap: categoriesSection.gap,
              maxWidth: '1024px',
              justifyContent: 'center'
            }}
          >
            {siteConfig.categories.map((category: Category) => (
              <CategoryCard
                key={category.category_id}
                category={category}
                logoUrl={getCategoryLogoUrl(category.category_id)}
                layout={categoriesSection.layout || 'grid'}
                gap={categoriesSection.gap || '2rem'}
                animationEnabled={themeConfig.animations?.enabled || false}
                animationDuration={themeConfig.animations?.duration || '300ms'}
              />
            ))}
          </div>
        </div>
      )}

      {/* Featured Articles */}
      {featuredArticles.length > 0 && (
        <div className="mt-20">
          <div className="flex items-center justify-between mb-8">
            <h2 className="text-3xl font-bold" style={{ color: 'var(--color-text-primary)' }}>
              {siteContent.featuredArticlesLabel || 'Getting Started'}
            </h2>
            {featuredConfig.showViewAllLink && (
              <Link href="/blog" className="text-sm font-semibold hover:underline"
                style={{ color: 'var(--color-link)' }}>
                {siteContent.viewAllArticlesLabel || 'View all guides →'}
              </Link>
            )}
          </div>
          <div className={`grid ${FEATURED_GRID_COLUMNS[featuredConfig.columns]}`} style={{ gap: featuredConfig.gap }}>
            {featuredArticles.map(article => (
              <ArticleCard key={article.article_id} article={article} contentTypeLabels={siteContent.contentTypeLabels} />
            ))}
          </div>
        </div>
      )}

      <HomeAbout about={about} />
    </div>
  )
}
