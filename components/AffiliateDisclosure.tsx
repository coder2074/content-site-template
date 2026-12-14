// components/AffiliateDisclosure.tsx
import { PageContent } from '@/lib/types'
import { affiliateDisclosureLines } from '@/lib/affiliateDisclosure'

export default function AffiliateDisclosure({ pageContent, footerNote }: { pageContent: PageContent; footerNote?: string | null }) {
  const lines = affiliateDisclosureLines(pageContent, footerNote)
  if (lines.length === 0) return null
  return (
    <aside aria-label="Affiliate disclosure" className="bg-blue-50 border-l-4 border-blue-600 p-4 mb-8 rounded-r">
      {lines.map((line, i) => (
        <p key={i} className="text-sm text-gray-700">{line}</p>
      ))}
    </aside>
  )
}
