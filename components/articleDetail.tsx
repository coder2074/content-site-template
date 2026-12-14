// components/articleDetail.tsx
// Article type → detail block on the article page (app/blog/[slug]/page.tsx).
// Each entry says where its block goes relative to the body and renders it
// from its own content_type_data block. The page renders whatever entry the
// article's type has; it never checks types itself.
import { ComponentType } from 'react'
import { ArticleContent, ArticleContentType, ArticleContentTypeData, ArticleMeta, ContentTypeLabels } from '@/lib/types'
import RecipeCard from '@/components/RecipeCard'
import PortfolioItemCard from '@/components/PortfolioItemCard'

export interface ArticleDetailProps {
  content: ArticleContent
  article: ArticleMeta
  labels?: ContentTypeLabels
}

export interface ArticleDetailEntry {
  position: 'above-body' | 'below-body'
  Component: ComponentType<ArticleDetailProps>
}

// One entry per structured type in ArticleContentTypeData: `satisfies` makes the
// build fail when a type there has no detail block.
const DETAIL_BY_TYPE = {
  recipe: {
    position: 'below-body',
    Component: function RecipeDetail({ content }) {
      const recipe = content.content_type_data?.recipe
      return recipe ? <RecipeCard recipe={recipe} /> : null
    },
  },
  portfolio_item: {
    position: 'above-body',
    Component: function PortfolioItemDetail({ content, labels }) {
      const item = content.content_type_data?.portfolio_item
      return item ? <PortfolioItemCard item={item} labels={labels} /> : null
    },
  },
} satisfies Record<keyof ArticleContentTypeData, ArticleDetailEntry>

// Looked up by any article type; types without structured data have no entry.
export const ARTICLE_DETAIL: Partial<Record<ArticleContentType, ArticleDetailEntry>> = DETAIL_BY_TYPE
