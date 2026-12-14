'use client'

// "Sign out" in the footer of a login site, shown while the visitor is signed in.
// The session cookie is HttpOnly; the page sees the non-secret marker cookie
// set next to it (lib/session.ts). Static builds have no login and render nothing.

import { useSyncExternalStore } from 'react'
import { SIGNED_IN_COOKIE } from '@/lib/session'

const serverRendered = process.env.NEXT_PUBLIC_SERVER_RENDERED === 'true'
const subscribeNothing = () => () => {}

function hasSignedInCookie(): boolean {
  return document.cookie.split(';').some(part => part.trim().startsWith(`${SIGNED_IN_COOKIE}=1`))
}

export default function SignOutLink() {
  const signedIn = useSyncExternalStore(subscribeNothing, hasSignedInCookie, () => false)
  if (!serverRendered || !signedIn) return null

  async function signOut() {
    await fetch('/auth/sign-out/', { method: 'POST' }).catch(() => null)
    window.location.assign('/')
  }

  return (
    <button type="button" onClick={signOut} className="mt-2 underline hover:text-white transition">
      Sign out
    </button>
  )
}
