// ============================================================================
// FILE: lib/s3.ts
// No key transformation — snake_case from Python backend used directly.
// ============================================================================
import { rewriteSiteLinks, siteFileUrl, siteMediaPath, siteMediaUrl } from './siteFiles'
import { SiteConfig, PageContent, ThemeConfig, SiteContent, CategoryContent, ArticleContent, AccessControlConfig } from './types'


export async function fetchSiteConfig(): Promise<SiteConfig> {
  const url = await siteFileUrl(`site-config.json`)
  const response = await fetch(url, { cache: 'force-cache' })
  if (!response.ok) throw new Error(`Failed to fetch site config: ${response.statusText}`)
  return rewriteSiteLinks(await response.json())
}

export async function fetchThemeConfig(): Promise<ThemeConfig> {
  const url = await siteFileUrl(`theme-config.json`)
  // (no URL in the log: on login sites it is a signed link)
  try {
    const response = await fetch(url, { cache: 'force-cache' })
    if (!response.ok) return getDefaultThemeConfig()
    return rewriteSiteLinks(await response.json())
  } catch {
    return getDefaultThemeConfig()
  }
}

export async function fetchSiteContent(): Promise<SiteContent> {
  const url = await siteFileUrl(`site-content.json`)
  const response = await fetch(url, { cache: 'force-cache' })
  if (!response.ok) throw new Error(`Failed to fetch site content: ${response.statusText}`)
  return rewriteSiteLinks(await response.json())
}

export async function getSiteBaseUrl(): Promise<string> {
  const siteContent = await fetchSiteContent()
  return siteContent.branding?.customDomain
    ? `https://${siteContent.branding.customDomain}`
    : 'https://yourdomain.com'
}

export async function fetchAccessControl(): Promise<AccessControlConfig | null> {
  try {
    const url = await siteFileUrl(`access-control.json`)
    const response = await fetch(url, { cache: 'force-cache'})
    if (!response.ok) return null
    return rewriteSiteLinks(await response.json())
  } catch {
    return null
  }
}

export async function fetchCategoryContent(categoryId: string): Promise<CategoryContent | null> {
  try {
    const url = await siteFileUrl(`categories/${categoryId}/category-content.json`)
    const response = await fetch(url, { cache: 'force-cache' })
    if (!response.ok) return null
    return rewriteSiteLinks(await response.json())
  } catch {
    return null
  }
}

export async function fetchPageContent(category: string, page: string): Promise<PageContent> {
  const url = await siteFileUrl(`categories/${category}/pages/${page}/page-content.json`)
  const response = await fetch(url, { cache: 'force-cache' })
  if (!response.ok) throw new Error(`Failed to fetch page content: ${response.statusText}`)
  return rewriteSiteLinks(await response.json())
}

export function getLogoUrl(path: string): string {
  return siteMediaPath(path)
}

export function getCategoryLogoUrl(categoryId: string): string {
  return siteMediaPath(`categories/${categoryId}/category-logo-image.png`)
}

export function getPageLogoUrl(categoryId: string, pageId: string): string {
  return siteMediaPath(`categories/${categoryId}/pages/${pageId}/page-logo-image.png`)
}

export function getSiteHeaderLogoUrl(siteId?: string): string {
  if (!siteId) return ''
  return siteMediaUrl(`${process.env.CONTENT_BASE_URL}/${siteId}/site-header-logo-image.png`)
}

export function hasSiteLogo(themeConfig: any): boolean {
  return !!(themeConfig.logo && themeConfig.logo.url)
}

export async function fetchArticleContent(slug: string): Promise<ArticleContent> {
  const url = await siteFileUrl(`articles/${slug}/article-content.json`)
  const response = await fetch(url, { cache: 'force-cache' })
  if (!response.ok) throw new Error(`Failed to fetch article content: ${response.statusText}`)
  return rewriteSiteLinks(await response.json())
}

export function getArticleImageUrl(articleSlug: string): string {
  return siteMediaPath(`articles/${articleSlug}/images/hero.jpg`)
}

function getDefaultThemeConfig(): ThemeConfig {
  return {
    schemaVersion: "1.0",
    lastUpdated: new Date().toISOString(),
    colors: { primary: "#2563eb", secondary: "#8b5cf6", accent: "#f59e0b" },
    typography: { fontFamily: "Inter", headingFont: "Inter", bodyFont: "Inter" },
    layout: { maxWidth: "1280px", containerPadding: "2rem", headerHeight: "80px" },
    components: {
      hero: {
        badge: { enabled: true, text: "✨ Updated for 2026", style: "blue", position: "top" },
        layout: "centered",
        backgroundStyle: "gradient",
      },
      trustBadges: { enabled: true, mode: "auto", style: "minimal" },
      categoriesSection: { enabled: true, title: "Browse by Category", layout: "grid", columns: 3, gap: "2rem" }
    },
    animations: { enabled: true, duration: "300ms" }
  }
}