// components/PublicHome.tsx
// The home page a signed-out visitor sees on a login site with `public_home` on
// (access-control.json). It shows only the site's own hero and About text and a
// Sign in button. It must never read site-config.json (articles, categories, stats):
// nothing behind the login may appear here.
import HomeHero from '@/components/HomeHero'
import HomeAbout from '@/components/HomeAbout'
import { SIGN_IN_PATH } from '@/lib/accessControl'
import type { SiteContent, ThemeConfig } from '@/lib/types'

interface PublicHomeProps {
  siteContent: SiteContent
  themeConfig: ThemeConfig
}

export default function PublicHome({ siteContent, themeConfig }: PublicHomeProps) {
  return (
    <div className="mx-auto px-4 py-16" style={{ maxWidth: 'var(--layout-max-width)' }}>
      <HomeHero
        heroTheme={themeConfig.components.hero}
        heroContent={siteContent.hero}
        cta={{ url: SIGN_IN_PATH, text: 'Sign in' }}
      />
      <HomeAbout about={siteContent.about} />
    </div>
  )
}
