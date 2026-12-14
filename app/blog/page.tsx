// app/blog/page.tsx
import { fetchSiteConfig, fetchSiteContent, getSiteBaseUrl } from '@/lib/s3'
import { ArticleMeta } from '@/lib/types'
import Link from 'next/link'
import type { Metadata } from 'next'
import ArticleCard from '@/components/ArticleCard'
import { blogTitle as getBlogTitle } from '@/lib/blogSection'
import { articlesForVisitor } from '@/lib/viewer'

export async function generateMetadata(): Promise<Metadata> {
  const [siteContent, baseUrl] = await Promise.all([
    fetchSiteContent(),
    getSiteBaseUrl(),
  ])
  const blogTitle = getBlogTitle(siteContent)
  return {
    title: blogTitle,
    description: siteContent.metaDescription,
    alternates: {
      canonical: `${baseUrl}/blog/`,
    },
  }
}

export default async function BlogPage() {
  const [siteConfig, siteContent] = await Promise.all([
    fetchSiteConfig(),
    fetchSiteContent(),
  ])

  const blogTitle = getBlogTitle(siteContent)
  const blogSubtitle = siteContent.blogSection?.subtitle || ''

  const allArticles: ArticleMeta[] = (await articlesForVisitor(siteConfig.articles || []))
    .filter((a: ArticleMeta) => a.status === 'published')
    .sort((a: ArticleMeta, b: ArticleMeta) =>
      new Date(b.published_date).getTime() - new Date(a.published_date).getTime()
    )

  const allTags = Array.from(
    new Set(allArticles.flatMap((a: ArticleMeta) => a.tags))
  ).sort()

  return (
    <div className="mx-auto px-4 py-12" style={{ maxWidth: 'var(--layout-max-width)' }}>

      {/* Page Header */}
      <div className="mb-12 text-center">
        <h1
          className="text-5xl font-black mb-4"
          style={{ color: 'var(--color-text-primary)', fontFamily: 'var(--font-heading)' }}
        >
          {blogTitle}
        </h1>
        {blogSubtitle && (
          <p className="text-xl max-w-2xl mx-auto" style={{ color: 'var(--color-text-secondary)' }}>
            {blogSubtitle}
          </p>
        )}
      </div>

      {/* Tag Filter Row */}
      {allTags.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-10 justify-center">
          <span
            className="px-4 py-2 rounded-full text-sm font-semibold"
            style={{ backgroundColor: 'var(--color-button-background)', color: 'var(--color-button-text)' }}
          >
            All
          </span>
          {allTags.map(tag => (
            <Link
              key={tag}
              href={`/blog/tag/${tag}`}
              className="px-4 py-2 rounded-full text-sm font-semibold capitalize transition hover:opacity-80"
              style={{
                backgroundColor: 'var(--color-bg-primary)',
                color: 'var(--color-text-secondary)',
                border: '1px solid var(--color-tag)',
              }}
            >
              {tag}
            </Link>
          ))}
        </div>
      )}

      {allArticles.length === 0 && (
        <div className="text-center py-20">
          <p style={{ color: 'var(--color-text-secondary)' }}>No articles published yet.</p>
        </div>
      )}

      {allArticles.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {allArticles.map(article => (
            <ArticleCard key={article.article_id} article={article} contentTypeLabels={siteContent.contentTypeLabels} />
          ))}
        </div>
      )}
    </div>
  )
}