// components/HomeAbout.tsx
// The home page About section (Content Settings → About). Shared by the normal
// home page and the public home page of login sites.
import type { SiteContent } from '@/lib/types'

export default function HomeAbout({ about }: { about: SiteContent['about'] }) {
  if (!about || !about.content) return null
  return (
    <div
      id="about"
      className="mt-12 md:mt-20 p-6 md:p-8 rounded-xl scroll-mt-20"
      style={{ backgroundColor: 'var(--color-bg-primary)', maxWidth: '56rem', margin: '3rem auto 0' }}
    >
      <h2 className="text-3xl font-bold mb-6" style={{ color: 'var(--color-text-primary)' }}>
        {about.title}
      </h2>
      <div className="prose prose-lg max-w-none" style={{ color: 'var(--color-text-secondary)' }}
        dangerouslySetInnerHTML={{ __html: about.content }} />
    </div>
  )
}
