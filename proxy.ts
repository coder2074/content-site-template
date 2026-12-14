import { clerkMiddleware } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { decideAccess, loadAccessState, matchRoute, PUBLIC_HOME_HEADER, SIGN_IN_PATH } from '@/lib/accessControl'

// Runs only on server-rendered (login) builds. The rules live in lib/accessControl.ts.
// If access-control.json can't be read, it fails closed: sign-in is required.
export default clerkMiddleware(async (auth, request) => {
  const pathname = request.nextUrl.pathname

  // Never trust this header from the outside; only this proxy sets it.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.delete(PUBLIC_HOME_HEADER)

  const state = await loadAccessState(process.env.CONTENT_BASE_URL, fetch)
  const signedIn = state.kind === 'off' ? false : !!(await auth()).userId
  const decision = decideAccess(state, pathname, signedIn)

  if (decision === 'sign-in') {
    return NextResponse.redirect(new URL(SIGN_IN_PATH, request.url))
  }

  if (decision === 'public-home') {
    requestHeaders.set(PUBLIC_HOME_HEADER, '1')
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  if (matchRoute(pathname, '/sign-in(.*)')) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  }
  return response
})

export const config = {
  matcher: [
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
}
