import { NextResponse, type NextRequest } from 'next/server'
import {
  articleSlugFromPath,
  canReadMedia,
  decideAccess,
  isMember,
  loadAccessState,
  loadArticleList,
  matchRoute,
  MEMBER_HEADER,
  PUBLIC_HOME_HEADER,
  SIGN_IN_PATH,
  type SiteFileSource,
} from '@/lib/accessControl'
import { AUTH_PATH_PREFIX, handleAuthRoute } from '@/lib/authRoutes'
import { readSession, SESSION_COOKIE } from '@/lib/session'
import { isMember as isListedMember, siteLoginEnv } from '@/lib/siteLogin'
import { MEDIA_PREFIX, signedSiteFileUrl } from '@/lib/siteFiles'

/** Signed in = a valid, unexpired session cookie for someone who is still on the Members list. */
async function isSignedIn(request: NextRequest): Promise<boolean> {
  const env = siteLoginEnv()
  if (!env) return false
  const session = await readSession(request.cookies.get(SESSION_COOKIE)?.value, env.secret)
  if (!session) return false
  return isListedMember(env, session.mid)
}

// The site's files are private: read them through signed links (lib/siteFiles.ts).
// Without the read-only key this throws, which the loaders treat as unreadable (fail closed).
const siteFiles: SiteFileSource = path => signedSiteFileUrl(path)

/** `/media/<path>`: a file of the site, if this visitor may see it (lib/accessControl.ts → canReadMedia). */
async function mediaResponse(pathname: string, request: NextRequest): Promise<NextResponse> {
  let path: string
  try {
    path = decodeURIComponent(pathname.slice(MEDIA_PREFIX.length))
  } catch {
    return new NextResponse('Not found', { status: 404 })
  }
  const state = await loadAccessState(siteFiles, fetch)
  const signedIn = state.kind === 'off' ? false : await isSignedIn(request)
  const articles = path.startsWith('articles/') && state.kind === 'on' && !signedIn
    ? await loadArticleList(siteFiles, fetch)
    : null
  if (!canReadMedia(path, state, signedIn, articles)) {
    return new NextResponse('Not found', { status: 404 })
  }
  try {
    const response = NextResponse.redirect(await signedSiteFileUrl(path), 307)
    // The signed link works for at least an hour, and it's this visitor's answer
    response.headers.set('Cache-Control', 'private, max-age=3600')
    return response
  } catch {
    return new NextResponse('Not found', { status: 404 })
  }
}

// Runs only on server-rendered (login) builds. The rules live in lib/accessControl.ts,
// sign-in (email magic links) in lib/authRoutes.ts and lib/session.ts, file access
// in lib/siteFiles.ts. If access-control.json (or, for an article, site-config.json)
// can't be read, it fails closed: sign-in is required.
export default async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  if (pathname.startsWith(AUTH_PATH_PREFIX)) {
    return handleAuthRoute(request)
  }
  if (pathname.startsWith(MEDIA_PREFIX)) {
    return mediaResponse(pathname, request)
  }

  // Never trust these headers from the outside; only this proxy sets them.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.delete(PUBLIC_HOME_HEADER)
  requestHeaders.delete(MEMBER_HEADER)

  const state = await loadAccessState(siteFiles, fetch)
  const signedIn = state.kind === 'off' ? false : await isSignedIn(request)
  // Article pages follow the article's own visibility
  const articles = articleSlugFromPath(pathname) !== null && state.kind === 'on' && !signedIn
    ? await loadArticleList(siteFiles, fetch)
    : null
  const decision = decideAccess(state, pathname, signedIn, articles)

  if (decision === 'sign-in') {
    const signIn = new URL(SIGN_IN_PATH, request.url)
    if (pathname !== '/') signIn.searchParams.set('next', pathname)
    return NextResponse.redirect(signIn)
  }

  if (decision === 'public-home') {
    requestHeaders.set(PUBLIC_HOME_HEADER, '1')
  }
  // Pages that list articles hide members-only ones from everyone else (lib/viewer.ts)
  requestHeaders.set(MEMBER_HEADER, isMember({ signedIn }) ? '1' : '0')

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  if (matchRoute(pathname, '/sign-in(.*)')) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  }
  return response
}

export const config = {
  matcher: [
    '/media/:path*',
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
  ],
}
