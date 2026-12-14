// components/HomeHero.tsx
// The home page hero. Shared by the normal home page and the public home page of
// login sites, which passes its own button (Sign in).
import type { SiteContent, ThemeConfig } from '@/lib/types'

interface HomeHeroProps {
  heroTheme: ThemeConfig['components']['hero']
  heroContent: SiteContent['hero']
  cta: { url: string; text: string }
}

export default function HomeHero({ heroTheme, heroContent, cta }: HomeHeroProps) {
  const layout = (heroTheme.layout || 'centered') as 'centered' | 'left' | 'right'
  const heroAlignmentClass = { centered: 'text-center', left: 'text-left', right: 'text-right' }[layout]
  const heroContentMaxWidth = { centered: 'max-w-4xl mx-auto', left: 'max-w-4xl', right: 'max-w-4xl ml-auto' }[layout]

  return (
    <div
      className={`mb-8 md:mb-16 ${heroContentMaxWidth}`}
      style={{
        background: heroTheme.backgroundStyle === 'gradient'
          ? 'linear-gradient(135deg, var(--color-bg-primary) 0%, var(--color-bg-secondary) 100%)'
          : heroTheme.backgroundStyle === 'solid' ? 'var(--color-bg-primary)' : 'transparent',
        padding: heroTheme.backgroundStyle !== 'none' ? 'clamp(1.5rem, 4vw, 3rem)' : '0',
        borderRadius: heroTheme.backgroundStyle !== 'none' ? '1rem' : '0'
      }}
    >
      <div className={heroAlignmentClass}>
        {heroTheme.badge.enabled && (
          <div
            className="inline-block px-4 py-2 rounded-full text-sm font-semibold mb-4"
            style={{ backgroundColor: 'var(--color-badge)', color: 'white', opacity: 0.9 }}
          >
            {heroContent.badge.text}
          </div>
        )}
        <h1
          className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-black mb-6 leading-tight"
          style={{ color: 'var(--color-text-primary)', fontFamily: 'var(--font-heading)' }}
          dangerouslySetInnerHTML={{ __html: heroContent.headline }}
        />
        <p
          className="text-xl leading-relaxed mb-12"
          style={{
            color: 'var(--color-text-secondary)',
            maxWidth: heroTheme.layout === 'centered' ? '42rem' : 'none',
            marginLeft: heroTheme.layout === 'centered' ? 'auto' : '0',
            marginRight: heroTheme.layout === 'centered' ? 'auto' : '0'
          }}
        >
          {heroContent.subheadline}
        </p>
        <a
          href={cta.url}
          className="inline-block px-8 py-3 rounded-lg font-semibold transition-all duration-300 hover:scale-105 hover:shadow-lg"
          style={{ backgroundColor: 'var(--color-button-background)', color: 'var(--color-button-text)' }}
        >
          {cta.text}
        </a>
      </div>
    </div>
  )
}
