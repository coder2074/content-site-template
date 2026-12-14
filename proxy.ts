import { NextResponse, type NextRequest } from 'next/server'
import { decideAccess, loadAccessState, matchRoute, PUBLIC_HOME_HEADER, SIGN_IN_PATH } from '@/lib/accessControl'
import { AUTH_PATH_PREFIX, handleAuthRoute } from '@/lib/authRoutes'
import { readSession, SESSION_COOKIE } from '@/lib/session'
import { isMember, siteLoginEnv } from '@/lib/siteLogin'

/** Signed in = a valid, unexpired session cookie for someone who is still a member. */
async function isSignedIn(request: NextRequest): Promise<boolean> {
  const env = siteLoginEnv()
  if (!env) return false
  const session = await readSession(request.cookies.get(SESSION_COOKIE)?.value, env.secret)
  if (!session) return false
  return isMember(env, session.mid)
}

// Runs only on server-rendered (login) builds. The rules live in lib/accessControl.ts,
// sign-in (email magic links) in lib/authRoutes.ts and lib/session.ts.
// If access-control.json can't be read, it fails closed: sign-in is required.
export default async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  if (pathname.startsWith(AUTH_PATH_PREFIX)) {
    return handleAuthRoute(request)
  }

  // Never trust this header from the outside; only this proxy sets it.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.delete(PUBLIC_HOME_HEADER)

  const state = await loadAccessState(process.env.CONTENT_BASE_URL, fetch)
  const signedIn = state.kind === 'off' ? false : await isSignedIn(request)
  const decision = decideAccess(state, pathname, signedIn)

  if (decision === 'sign-in') {
    const signIn = new URL(SIGN_IN_PATH, request.url)
    if (pathname !== '/') signIn.searchParams.set('next', pathname)
    return NextResponse.redirect(signIn)
  }

  if (decision === 'public-home') {
    requestHeaders.set(PUBLIC_HOME_HEADER, '1')
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  if (matchRoute(pathname, '/sign-in(.*)')) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  }
  return response
}

export const config = {
  matcher: [
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
  ],
}
