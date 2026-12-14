// The affiliate disclosure shown on product and service pages, above the
// first product link. Text: the page's own `disclosure` (the API writes one
// for physical_product and service_offer pages), else the site's footer note
// (Content Settings → Footer note). Pages with Amazon links also get Amazon's
// required line unless the text already has it.
import { Item, PageContent } from '@/lib/types'

export const AMAZON_ASSOCIATE_LINE = 'As an Amazon Associate I earn from qualifying purchases.'

const AMAZON_HOST = /(^|\.)(amazon\.[a-z.]+|amzn\.(to|com|eu))$/i

function isAmazonUrl(url: string | undefined): boolean {
  if (!url) return false
  try {
    return AMAZON_HOST.test(new URL(url).hostname)
  } catch {
    return false
  }
}

function itemHasAmazonLink(item: Item): boolean {
  const ctaHit = (item.cta ?? []).some(
    (cta) => cta.merchant?.toLowerCase().includes('amazon') || isAmazonUrl(cta.url)
  )
  const source = item.content_type_data?.commerce?.source
  return ctaHit || !!source?.merchant?.toLowerCase().includes('amazon') || isAmazonUrl(source?.url)
}

export function pageHasAmazonLinks(page: PageContent): boolean {
  return (page.items ?? []).some(itemHasAmazonLink) || isAmazonUrl(page.final_recommendation?.cta?.url)
}

/** The disclosure lines for a page, or [] when there's nothing to show. */
export function affiliateDisclosureLines(page: PageContent, footerNote?: string | null): string[] {
  const base = page.disclosure?.trim() || footerNote?.trim() || ''
  const lines = base ? [base] : []
  if (pageHasAmazonLinks(page) && !/amazon associate/i.test(base)) {
    lines.push(AMAZON_ASSOCIATE_LINE)
  }
  return lines
}
