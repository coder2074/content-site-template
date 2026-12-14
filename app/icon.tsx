// app/icon.tsx
import { fetchThemeConfig } from '@/lib/s3'
import { mediaLinkPath, signedSiteFileUrl } from '@/lib/siteFiles'

export const dynamic = 'force-static'
export const contentType = 'image/png'
export const size = { width: 64, height: 64 }

export default async function Icon() {
  const themeConfig = await fetchThemeConfig()
  const faviconUrl = themeConfig.favicon?.url

  if (faviconUrl) {
    // Login sites: the favicon is a private file of the site, read with the read-only key
    const sitePath = mediaLinkPath(faviconUrl)
    const response = await fetch(sitePath ? await signedSiteFileUrl(sitePath) : faviconUrl)
    const buffer = await response.arrayBuffer()
    return new Response(buffer, {
      headers: { 'Content-Type': 'image/png' }
    })
  }

  return new Response(null, { status: 404 })
}