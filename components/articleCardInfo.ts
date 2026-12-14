// components/articleCardInfo.ts
// Article type → card-info component. ArticleCard renders the entry for the
// article's type (if any) between the excerpt and the footer; it never checks
// types itself. Each card-info component lives next to its type's detail
// component and reads its own block from article.card_info.
import { ComponentType } from 'react'
import { ArticleCardInfo, ArticleContentType, ArticleMeta, ContentTypeLabels } from '@/lib/types'
import PortfolioItemCardInfo from '@/components/PortfolioItemCardInfo'

export interface ArticleCardInfoProps {
  article: ArticleMeta
  labels?: ContentTypeLabels
  compact?: boolean
}

// One entry per type in ArticleCardInfo (types whose model has card_summary()):
// `satisfies` makes the build fail when one has no component.
const CARD_INFO_BY_TYPE = {
  portfolio_item: PortfolioItemCardInfo,
} satisfies Record<keyof ArticleCardInfo, ComponentType<ArticleCardInfoProps>>

// Looked up by any article type; types without card info have no entry.
export const ARTICLE_CARD_INFO: Partial<Record<ArticleContentType, ComponentType<ArticleCardInfoProps>>> = CARD_INFO_BY_TYPE
